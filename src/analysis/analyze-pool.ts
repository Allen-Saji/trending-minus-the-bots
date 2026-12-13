import type { PoolTrade } from "@/lib/coingecko/types";
import type { SolanaRpc } from "@/lib/solana/rpc";
import { resolveTrader, summarizeTransaction } from "@/lib/solana/transaction";
import { findCycle, type Cycle } from "./arbitrage";
import { inspectFunding, type Funding, type FundingResult } from "./funding";
import { fundingClusters, washEvidence } from "./patterns";
import type { WalletTrade } from "./types";
import { computeWalletFeatures } from "./wallet-features";
import { inspectSandwiches } from "./sandwich";
import { sampleTransactions } from "./sample";
import { toWalletTrades } from "./wallet-trades";

type Reader = Pick<SolanaRpc, "getTransaction" | "getSignaturesForAddress"> & Partial<Pick<SolanaRpc, "getBlockSignatures">>;
type Source = "unsampled" | "unavailable" | "failed" | "rpc-error" | "reported" | "signer-balance" | "cycle";
interface Attribution {
  source: Source;
  payer?: string;
  trader?: string;
  cycle?: Cycle;
}

export interface AnalysisOptions {
  maxTransactions?: number;
  maxFundingChecks?: number;
  maxBlockChecks?: number;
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
  const summary = summarizeTransaction(tx);
  const payer = summary.feePayer;
  if (summary.failed) return { source: "failed", payer };
  const quote = t.fromToken === base ? t.toToken : t.fromToken;
  if (group.some(row => (row.fromToken === base ? row.toToken : row.fromToken) !== quote)) return { source: "reported", payer };
  const cycle = findCycle(tx, summary, base, quote);
  if (cycle) return { source: "cycle", payer, trader: cycle.wallet, cycle };
  const signers = summary.tokenDeltas.filter(d => d.mint === base && summary.signers.includes(d.owner));
  if (signers.length !== 1 || group.some(row => (signers[0].delta > 0) !== (row.toToken === base))) {
    return { source: "reported", payer };
  }
  const { source, trader } = resolveTrader(summary, base, t.txFrom);
  return { source, payer, trader };
}

export type Bucket = "arbitrage" | "possibleSandwich" | "suspectedWash" | "makerPadding" | "unflagged" | "unresolved";

export function splitVolume(rows: readonly { bucket: Bucket; volumeUsd: number }[]) {
  const usd = { arbitrage: 0, possibleSandwich: 0, suspectedWash: 0, makerPadding: 0, unflagged: 0, unresolved: 0 };
  for (const row of rows) usd[row.bucket] += row.volumeUsd;
  return usd;
}

/** One pool and one observation window. No extrapolation from sampled signatures to other trades. */
export async function analyzePool(trades: readonly PoolTrade[], base: string, rpc: Reader, options: AnalysisOptions = {}) {
  const { maxTransactions = 120, maxFundingChecks = 20, maxBlockChecks = 4 } = options;
  for (const n of [maxTransactions, maxFundingChecks, maxBlockChecks]) {
    if (!Number.isSafeInteger(n) || n < 0) throw new RangeError("RPC limits must be non-negative integers");
  }
  if (trades.some(t => (t.fromToken !== base && t.toToken !== base) || t.volumeUsd < 0 || !Number.isFinite(t.volumeUsd))) {
    throw new Error("Invalid pool trade");
  }
  const unique = [...new Map(trades.map(t => [t.id, t])).values()];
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
  const sandwiches = await inspectSandwiches(unique, new Map(signerTrades.map(t => [t.txHash, t.wallet])), rpc, maxBlockChecks);
  const outerLegs = new Set(sandwiches.matches.flatMap(m => [m.entry, m.exit]));
  const verified = signerTrades.filter(t => !outerLegs.has(t.txHash));
  // A partial observation of a known sender can hide intervening buys or sells.
  const partial = new Set(normalized.filter(t => {
    const source = evidence.get(t.txHash)?.source;
    return source !== "signer-balance" && source !== "cycle";
  }).map(t => t.wallet));
  const byWallet = new Map<string, WalletTrade[]>();
  for (const t of verified) {
    const group = byWallet.get(t.wallet) ?? [];
    group.push(t);
    byWallet.set(t.wallet, group);
  }
  const features = computeWalletFeatures(verified);
  const wash = new Map<string, NonNullable<ReturnType<typeof washEvidence>>>();
  const candidates = [];
  for (const f of features) {
    if (partial.has(f.wallet)) continue;
    const hit = washEvidence(byWallet.get(f.wallet)!);
    if (hit) wash.set(f.wallet, hit);
    if (hit || (f.tradeCount === 1 && f.buyCount === 1 && f.tinyTradeCount === 1) ||
      (f.tradeCount >= 5 && (f.dominantSizeShare ?? 0) >= 0.8)) candidates.push(f.wallet);
  }
  const funding = new Map<string, Funding>();
  const checks = candidates.slice(0, maxFundingChecks);
  const receipts = await batch(checks, async (wallet): Promise<FundingResult> => {
    try {
      return await inspectFunding(rpc, wallet);
    } catch {
      return { status: "rpc-error" };
    }
  });
  receipts.forEach((r, i) => { if (r.status === "direct") funding.set(checks[i], r.receipt); });
  const fundingStatus = Object.fromEntries(candidates.map((w, i) => [w, receipts[i]?.status ?? "skipped"]));
  const clusters = fundingClusters(verified, funding);
  const padding = new Set(clusters.flatMap(c => c.padding));
  // Attribute only the actual pairs. Other trades by the same wallet or
  // an unrelated member of a shared funding cluster remain unflagged.
  const washSignatures = new Set([
    ...[...wash.values()].flatMap(hit => hit.matched),
    ...clusters.flatMap(c => c.wash?.matched ?? []),
  ]);
  const rows = normalized.map((t, i) => {
    const a = evidence.get(t.txHash);
    const confirmed = a?.source === "signer-balance";
    let bucket: Bucket = "unresolved";
    if (a?.cycle) bucket = "arbitrage";
    else if (outerLegs.has(t.txHash)) bucket = "possibleSandwich";
    else if (confirmed) {
      if (padding.has(t.wallet)) bucket = "makerPadding";
      else if (washSignatures.has(t.txHash)) bucket = "suspectedWash";
      else bucket = "unflagged";
    }
    return {
      ...t, reported: unique[i].txFrom, payer: a?.payer, source: a?.source ?? "unsampled",
      cycle: a?.cycle, bucket, confidence: a?.cycle ? "high" : (bucket === "unflagged" || bucket === "unresolved") ? null : "medium",
    } as const;
  });
  const volumeUsd = splitVolume(rows);
  const totalUsd = Object.values(volumeUsd).reduce((a,b) => a+b, 0);
  const unresolvedTrades = rows.filter(t => t.bucket === "unresolved").length;
  return {
    rows, volumeUsd, features, clusters, sandwiches,
    wash: Object.fromEntries(wash), funding: Object.fromEntries(funding), fundingStatus,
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
