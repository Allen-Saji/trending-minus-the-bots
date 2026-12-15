import type { PoolTrade } from "@/lib/coingecko/types";
import type { IndexedTransaction, SolanaRpc } from "@/lib/solana/rpc";
import type { ParsedTransaction } from "@/lib/solana/schemas";
import { resolveTrader, summarizeTransaction } from "@/lib/solana/transaction";
import { findCycle, findIndirect, findPassThrough, findRelayedHop, findVaultTrader, withNativeSol, WSOL, type Cycle, type PassThrough } from "./arbitrage";
import { inspectFirstFunding, inspectFunding, type Funding, type FundingResult } from "./funding";
import { confirmFleets, fleetCandidates, multiTokenWallets, type Fleet, type FleetTrade } from "./fleet";
import { churnEvidence, fundingClusters, marketMakerEvidence, paddingEvidence, washEvidence } from "./patterns";
import type { WalletTrade } from "./types";
import { computeWalletFeatures } from "./wallet-features";
import { findSpreadSandwiches, inspectSandwiches } from "./sandwich";
import { sampleTransactions } from "./sample";
import { identifyTool, transactionLayout, type Tool } from "./tooling";
import { toWalletTrades } from "./wallet-trades";

type Reader = Pick<SolanaRpc, "getTransaction" | "getSignaturesForAddress"> &
  Partial<Pick<SolanaRpc, "getBlockSignatures" | "getFirstTransactions" | "getRecentTransactions">>;
type Source = "unsampled" | "unavailable" | "failed" | "rpc-error" | "reported" | "signer-balance" | "cycle" | "pass-through" | "holder" | "vault" | "hop";
interface Attribution {
  source: Source;
  payer?: string;
  trader?: string;
  cycle?: Cycle;
  passThrough?: PassThrough;
  tool?: Tool;
  layout?: string;
}

export interface AnalysisOptions {
  maxTransactions?: number;
  maxFundingChecks?: number;
  maxBlockChecks?: number;
  /** Single-transaction lookups for trades missing from `prefetched`. Trades beyond it stay unresolved. */
  maxLookups?: number;
  /** The pool's own address, kept with the report. */
  pool?: string;
  /** Decoded transactions already fetched for this window, keyed by signature. Skips per-trade RPC calls. */
  prefetched?: ReadonlyMap<string, IndexedTransaction>;
  /** Length of the observation window. Defaults to the span of the trades. */
  windowMs?: number;
  /** Called when a check needs extra history, with what prompted it. */
  onSuspects?: (suspects: { kind: "circular" | "group"; wallets: number }) => void;
  /** End of the window in unix seconds. Wallet histories are read up to this point. */
  windowEnd?: number;
  /** First-funding results from earlier runs. Funding history never changes, so the caller may persist this. */
  fundingCache?: Map<string, FundingResult>;
}

/** Rate limiting lives in the RPC client. Also bound the number of in-flight requests. */
async function batch<T, R>(items: T[], fn: (item: T) => Promise<R>) {
  const result: R[] = [];
  for (let i = 0; i < items.length; i += 6) {
    result.push(...await Promise.all(items.slice(i, i + 6).map(fn)));
  }
  return result;
}

async function attribute(rpc: Reader, group: PoolTrade[], base: string): Promise<Attribution> {
  const [t] = group;
  const tx = await rpc.getTransaction(t.txHash);
  if (!tx?.meta || tx.transaction.signatures[0] !== t.txHash || group.some(row => tx.slot !== row.slot)) return { source: "unavailable" };
  return { ...attributeTrader(tx, group, base), tool: identifyTool(tx), layout: transactionLayout(tx) };
}

function attributeTrader(tx: ParsedTransaction, group: PoolTrade[], base: string): Attribution {
  const [t] = group;
  const amount = group.reduce((a, row) => a + (row.toToken === base ? row.toAmount : row.fromAmount), 0);
  const decoded = summarizeTransaction(tx);
  const summary = base === WSOL ? withNativeSol(decoded, amount) : decoded;
  const payer = summary.feePayer;
  if (summary.failed) return { source: "failed", payer };
  const quote = t.fromToken === base ? t.toToken : t.fromToken;
  if (group.some(row => (row.fromToken === base ? row.toToken : row.fromToken) !== quote)) return { source: "reported", payer };
  const cycle = findCycle(tx, summary, base, quote);
  if (cycle) return { source: "cycle", payer, trader: cycle.wallet, cycle };
  // No net position change for the signer: not demand for this token, whatever the profit.
  const passThrough = findPassThrough(tx, summary, base, quote);
  if (passThrough) return { source: "pass-through", payer, trader: passThrough.wallet, passThrough };
  const signers = summary.tokenDeltas.filter(d => d.mint === base && summary.signers.includes(d.owner));
  if (signers.length === 0) {
    const sides = new Set(group.map(row => row.kind));
    const indirect = sides.size === 1 ? findIndirect(summary, base, quote, amount, group[0].kind) : null;
    if (indirect) return { source: indirect.kind, payer, trader: indirect.wallet };
    const bought = t.toToken === base ? 1 : -1;
    const quoteAmount = group.reduce((a, row) => a + (row.toToken === base ? row.fromAmount : row.toAmount), 0);
    const vault = sides.size === 1 ? findVaultTrader(summary, base, quote, amount * bought, -quoteAmount * bought) : null;
    if (vault) return { source: "vault", payer, trader: vault };
    const relayed = sides.size === 1 ? findRelayedHop(summary, base, quote, amount * bought) : null;
    if (relayed) return { source: "hop", payer, trader: relayed };
  }
  if (signers.length !== 1 || group.some(row => (signers[0].delta > 0) !== (row.toToken === base))) {
    return { source: "reported", payer };
  }
  const { source, trader } = resolveTrader(summary, base, t.txFrom);
  return { source, payer, trader };
}

export type Bucket = "arbitrage" | "marketMaking" | "routing" | "possibleSandwich" | "suspectedWash" | "coordinatedFleet" | "makerPadding" | "unflagged" | "unresolved";

export function splitVolume(rows: readonly { bucket: Bucket; volumeUsd: number }[]) {
  const usd = { arbitrage: 0, marketMaking: 0, routing: 0, possibleSandwich: 0, suspectedWash: 0, coordinatedFleet: 0, makerPadding: 0, unflagged: 0, unresolved: 0 };
  for (const row of rows) usd[row.bucket] += row.volumeUsd;
  return usd;
}

/** Serve prefetched transactions first. Fall back to the RPC for anything the window query missed. */
function withPrefetched(rpc: Reader, prefetched: ReadonlyMap<string, IndexedTransaction>, maxLookups: number): Reader {
  const reader = Object.create(rpc) as Reader;
  let lookups = 0;
  reader.getTransaction = async (signature: string) => prefetched.get(signature) ?? (lookups++ < maxLookups ? rpc.getTransaction(signature) : null);
  return reader;
}

/** One pool and one observation window. No extrapolation from sampled signatures to other trades. */
export async function analyzePool(trades: readonly PoolTrade[], base: string, source: Reader, options: AnalysisOptions = {}) {
  const { prefetched, fundingCache } = options;
  const rpc = prefetched ? withPrefetched(source, prefetched, options.maxLookups ?? Number.MAX_SAFE_INTEGER) : source;
  const { maxTransactions = prefetched ? Number.MAX_SAFE_INTEGER : 120, maxFundingChecks = 20, maxBlockChecks = 4 } = options;
  for (const n of [maxTransactions, maxFundingChecks, maxBlockChecks]) {
    if (!Number.isSafeInteger(n) || n < 0) throw new RangeError("RPC limits must be non-negative integers");
  }
  if (trades.some(t => (t.fromToken !== base && t.toToken !== base) || t.volumeUsd < 0 || !Number.isFinite(t.volumeUsd))) {
    throw new Error("Invalid pool trade");
  }
  const all = [...new Map(trades.map(t => [t.id, t])).values()];
  // CoinGecko marks trades whose USD price it does not trust and leaves them out of its own volume. Do the same, and report them.
  const unique = all.filter(t => !t.isAnomalous);
  const mispriced = all.filter(t => t.isAnomalous);
  const grouped = new Map<string, PoolTrade[]>();
  for (const trade of unique) {
    const group = grouped.get(trade.txHash) ?? [];
    group.push(trade);
    grouped.set(trade.txHash, group);
  }
  const sample = sampleTransactions(unique, maxTransactions);
  const results = await batch(sample, async t => {
    try {
      return await attribute(rpc, grouped.get(t.txHash)!, base);
    } catch {
      return { source: "rpc-error" } as const;
    }
  });
  const evidence = new Map<string, Attribution>(sample.map((t, i) => [t.txHash, results[i]]));
  const resolved = new Map<string, string>();
  for (const [hash, a] of evidence) if (a.trader) resolved.set(hash, a.trader);
  const normalized = toWalletTrades(unique, base, resolved);
  const signerTrades = normalized.filter(t => evidence.get(t.txHash)?.source === "signer-balance");
  // A negative index marks a transaction fetched without its block position.
  const positions = prefetched && new Map([...prefetched].filter(([, tx]) => tx.transactionIndex >= 0).map(([hash, tx]) => [hash, tx.transactionIndex]));
  const sandwiches = await inspectSandwiches(unique, new Map(signerTrades.map(t => [t.txHash, t.wallet])), rpc, maxBlockChecks, positions);
  const outerLegs = new Set(sandwiches.matches.flatMap(m => [m.entry, m.exit]));
  const verified = signerTrades.filter(t => !outerLegs.has(t.txHash));
  // A partial observation of a known sender can hide intervening buys or sells.
  const partial = new Set(normalized.filter(t => {
    const source = evidence.get(t.txHash)?.source;
    return source !== "signer-balance" && source !== "cycle" && source !== "pass-through" && source !== "hop" && source !== "vault";
  }).map(t => t.wallet));
  const byWallet = new Map<string, WalletTrade[]>();
  for (const t of verified) {
    const group = byWallet.get(t.wallet) ?? [];
    group.push(t);
    byWallet.set(t.wallet, group);
  }
  const features = computeWalletFeatures(verified);
  const span = unique.reduce((r, t) => ({ min: Math.min(r.min, t.timestamp), max: Math.max(r.max, t.timestamp) }), { min: Infinity, max: -Infinity });
  const windowMs = options.windowMs ?? (unique.length ? span.max - span.min : 0);
  const wash = new Map<string, NonNullable<ReturnType<typeof washEvidence>>>();
  const churn = new Map<string, NonNullable<ReturnType<typeof churnEvidence>>>();
  const spam = new Map<string, NonNullable<ReturnType<typeof paddingEvidence>>>();
  const candidates = [];
  for (const f of features) {
    if (partial.has(f.wallet)) continue;
    const own = byWallet.get(f.wallet)!;
    const padded = paddingEvidence(own);
    if (padded) spam.set(f.wallet, padded);
    const churned = padded ? null : churnEvidence(own, verified, windowMs);
    if (churned) churn.set(f.wallet, churned);
    if (churned || padded) {
      // Wallet age and funder are evidence for the label, not part of the rule.
      candidates.push(f.wallet);
      continue;
    }
    const hit = washEvidence(own);
    if (hit) wash.set(f.wallet, hit);
    if (hit || (f.tradeCount === 1 && f.buyCount === 1 && f.tinyTradeCount === 1) ||
      (f.tradeCount >= 5 && (f.dominantSizeShare ?? 0) >= 0.8)) candidates.push(f.wallet);
  }
  const funding = new Map<string, Funding>();
  const cached = candidates.filter(w => fundingCache?.has(w));
  const checks = [...cached, ...candidates.filter(w => !fundingCache?.has(w)).slice(0, maxFundingChecks)];
  const receipts = await batch(checks, async (wallet): Promise<FundingResult> => {
    const hit = fundingCache?.get(wallet);
    if (hit) return hit;
    try {
      // Full history from the first transaction when the RPC supports it; else one capped page.
      const result = rpc.getFirstTransactions
        ? await inspectFirstFunding({ getFirstTransactions: rpc.getFirstTransactions.bind(rpc) }, wallet)
        : await inspectFunding(rpc, wallet);
      if (result.status !== "rpc-error") fundingCache?.set(wallet, result);
      return result;
    } catch {
      return { status: "rpc-error" };
    }
  });
  receipts.forEach((r, i) => { if (r.status === "direct") funding.set(checks[i], r.receipt); });
  const statusByWallet = new Map(checks.map((w, i) => [w, receipts[i].status]));
  const fundingStatus = Object.fromEntries(candidates.map(w => [w, statusByWallet.get(w) ?? "skipped"]));
  const clusters = fundingClusters(verified, funding);
  const padding = new Set(clusters.flatMap(c => c.padding));
  const spamSignatures = new Set([...spam.values()].flatMap(hit => hit.matched));
  const history = rpc.getRecentTransactions && { getRecentTransactions: rpc.getRecentTransactions.bind(rpc) };
  const makers = new Map<string, NonNullable<ReturnType<typeof marketMakerEvidence>>>();
  if (history && churn.size) options.onSuspects?.({ kind: "circular", wallets: churn.size });
  for (const wallet of history && churn.size ? await multiTokenWallets(history, [...churn.keys()], base, options.windowEnd) : []) {
    makers.set(wallet, churn.get(wallet)!);
    churn.delete(wallet);
  }
  // Attribute only the actual pairs. Other trades by the same wallet or
  // an unrelated member of a shared funding cluster remain unflagged.
  const washSignatures = new Set([
    ...[...wash.values()].flatMap(hit => hit.matched),
    ...clusters.flatMap(c => c.wash?.matched ?? []),
    ...[...churn.values()].flatMap(hit => hit.matched),
  ]);
  const vaultTrades = normalized.filter(t => evidence.get(t.txHash)?.source === "vault");
  for (const wallet of new Set(vaultTrades.map(t => t.wallet))) {
    const maker = marketMakerEvidence(vaultTrades.filter(t => t.wallet === wallet));
    if (maker) makers.set(wallet, maker);
  }
  const ruled = new Set([...churn.keys(), ...spam.keys(), ...wash.keys(), ...makers.keys()]);
  const spread = positions ? findSpreadSandwiches(
    unique.filter(t => !outerLegs.has(t.txHash)), new Map(verified.map(t => [t.txHash, t.wallet])), positions, ruled,
  ) : [];
  const spreadLegs = new Set(spread.flatMap(s => [...s.entries, ...s.exits]));
  // Trading apps build identical transactions for unrelated customers, so their users cannot form a candidate group.
  const fleetPool: FleetTrade[] = verified.flatMap(t => {
    const a = evidence.get(t.txHash);
    if (!a?.layout || a.tool?.kind === "app" || spreadLegs.has(t.txHash) || padding.has(t.wallet) || makers.has(t.wallet) ||
      spamSignatures.has(t.txHash) || washSignatures.has(t.txHash)) return [];
    return [{ ...t, layout: a.layout }];
  });
  const candidateFleets = fleetCandidates(fleetPool, unique.reduce((a, t) => a + t.volumeUsd, 0));
  if (history && candidateFleets.length) {
    options.onSuspects?.({ kind: "group", wallets: candidateFleets.reduce((a, f) => a + f.wallets.length, 0) });
  }
  const fleets: Fleet[] = history && candidateFleets.length ? await confirmFleets(history, candidateFleets, base, options.windowEnd) : [];
  const fleetSignatures = new Set(fleets.flatMap(f => f.matched));
  const rows = normalized.map((t, i) => {
    const a = evidence.get(t.txHash);
    const confirmed = a?.source === "signer-balance";
    let bucket: Bucket = "unresolved";
    if (a?.cycle) bucket = "arbitrage";
    else if (a?.passThrough) bucket = a.passThrough.kind === "same-pool" ? "suspectedWash" : a.passThrough.kind === "cycle" ? "arbitrage" : "routing";
    else if (a?.source === "hop") bucket = "routing";
    else if (a?.source === "vault") bucket = makers.has(t.wallet) ? "marketMaking" : "unflagged";
    // A directional trade delivered to a non-signing holder: real demand, but outside the wallet rules.
    else if (a?.source === "holder") bucket = "unflagged";
    else if (outerLegs.has(t.txHash) || spreadLegs.has(t.txHash)) bucket = "possibleSandwich";
    else if (confirmed) {
      if (padding.has(t.wallet) || spamSignatures.has(t.txHash)) bucket = "makerPadding";
      else if (makers.has(t.wallet)) bucket = "marketMaking";
      else if (washSignatures.has(t.txHash)) bucket = "suspectedWash";
      else if (fleetSignatures.has(t.txHash)) bucket = "coordinatedFleet";
      else bucket = "unflagged";
    }
    return {
      ...t, reported: unique[i].txFrom, payer: a?.payer, source: a?.source ?? "unsampled",
      cycle: a?.cycle, passThrough: a?.passThrough, tool: a?.tool, bucket,
      confidence: a?.cycle || a?.passThrough?.kind === "same-pool" || a?.passThrough?.kind === "cycle" ? "high"
        : (bucket === "unflagged" || bucket === "unresolved") ? null : "medium",
    } as const;
  });
  const volumeUsd = splitVolume(rows);
  const totalUsd = Object.values(volumeUsd).reduce((a,b) => a+b, 0);
  const unresolvedTrades = rows.filter(t => t.bucket === "unresolved").length;
  return {
    rows, volumeUsd, features, clusters, sandwiches: { ...sandwiches, spread }, fleets,
    mispriced: { trades: mispriced.length, usd: mispriced.reduce((a, t) => a + t.volumeUsd, 0) },
    wash: Object.fromEntries(wash), churn: Object.fromEntries(churn), makers: Object.fromEntries(makers), spam: Object.fromEntries(spam), funding: Object.fromEntries(funding), fundingStatus,
    coverage: {
      signatures: grouped.size, attempted: sample.length,
      rpcErrors: results.filter(a => a.source === "rpc-error").length,
      unresolvedTrades, unresolvedUsd: volumeUsd.unresolved,
      tradeCoverage: rows.length ? (rows.length - unresolvedTrades) / rows.length : null,
      volumeCoverage: totalUsd ? (totalUsd - volumeUsd.unresolved) / totalUsd : null,
      fundingCandidates: candidates.length, fundingChecks: checks.length,
      fundingErrors: receipts.filter(r => r.status === "rpc-error").length,
      fundingCapped: receipts.filter(r => r.status === "history-capped").length,
    },
  };
}
