import type { analyzePool } from "@/analysis/analyze-pool";
import type { ToolKind } from "@/analysis/tool-addresses";
import type { PoolWindow } from "@/analysis/window";
import type { Pool } from "@/lib/coingecko/types";
import { BUCKETS, count, duration, GROUP_OF, GROUPS, percent, usd } from "./format";
import type { Amount, Bucket, Finding, Group, PoolFacts, PoolReport, TimelineSlot, TraceDot, TradeRow, WalletRow } from "./types";

type Analysis = Awaited<ReturnType<typeof analyzePool>>;
type Row = Analysis["rows"][number];

const TIMELINE_SLOTS = 30;
const MAX_WALLETS = 25;
const TRADES_PER_BUCKET = 60;
const MIN_TRADES_FOR_VERDICT = 20;

const add = (rows: readonly Row[]) => rows.reduce((a, r) => a + r.volumeUsd, 0);
const amount = (rows: readonly Row[]): Amount => ({ usd: add(rows), trades: rows.length });

function groupBy<K>(rows: readonly Row[], key: (row: Row) => K): Map<K, Row[]> {
  const map = new Map<K, Row[]>();
  for (const row of rows) {
    const list = map.get(key(row));
    if (list) list.push(row);
    else map.set(key(row), [row]);
  }
  return map;
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function findings(analysis: Analysis): Finding[] {
  const byBucket = groupBy(analysis.rows, r => r.bucket);
  const result: Finding[] = [];
  const push = (kind: Finding["kind"], text: (rows: Row[], wallets: string[]) => Pick<Finding, "title" | "detail" | "evidence">) => {
    const rows = byBucket.get(kind);
    if (!rows?.length) return;
    const wallets = [...groupBy(rows, r => r.wallet)].sort((a, b) => add(b[1]) - add(a[1])).map(([w]) => w);
    const largest = [...rows].sort((a, b) => b.volumeUsd - a.volumeUsd);
    result.push({
      kind, ...text(rows, wallets), amount: amount(rows), wallets: wallets.slice(0, 5), walletCount: wallets.length,
      transactions: [...new Set(largest.map(r => r.txHash))].slice(0, 3),
    });
  };

  push("coordinatedFleet", () => {
    const wallets = analysis.fleets.reduce((a, f) => a + f.wallets.length, 0);
    const twoSided = analysis.fleets.reduce((a, f) => a + f.twoSidedWallets, 0);
    const sampled = analysis.fleets.reduce((a, f) => a + f.sampled, 0);
    const single = analysis.fleets.reduce((a, f) => a + f.singleToken, 0);
    return {
      title: `${count(wallets, "wallet")} trading like one group`,
      detail: "These wallets send transactions built the same way, buy and sell the same token, and do little else. That is how one operator running many wallets looks. It could also be a service trading for several clients.",
      evidence: [
        `${twoSided} of ${wallets} wallets both bought and sold in this window`,
        `${single} of ${sampled} wallets we checked traded only this token in their last 50 transactions`,
      ],
    };
  });
  push("suspectedWash", (rows, wallets) => {
    const churn = Object.values(analysis.churn).sort((a, b) => b.volumeUsd - a.volumeUsd);
    const rounds = Object.values(analysis.wash);
    const samePool = rows.filter(r => r.passThrough?.kind === "same-pool");
    const [top] = churn;
    const evidence = churn.slice(0, 3).map(c =>
      `${c.trades.toLocaleString("en-US")} trades: ${c.buys.toLocaleString("en-US")} buys and ${c.sells.toLocaleString("en-US")} sells, ending with ${percent(c.netToGrossBase, 1)} of the tokens it moved`);
    if (rounds.length) evidence.push(`${count(rounds.length, "wallet")} repeated equal buys and sells at a loss`);
    if (samePool.length) evidence.push(`${count(samePool.length, "trade")} bought from and sold back to this pool in a single transaction`);
    return {
      title: top ? `${count(churn.length, "wallet")} buying and selling in circles` : `${count(wallets.length, "wallet")} undoing their own trades`,
      detail: "The wallet trades constantly and ends up holding almost what it started with. The volume is real on paper, but nobody took a position. When recent history shows a bot mostly trades other tokens, we label it market making instead.",
      evidence,
    };
  });
  push("makerPadding", rows => ({
    title: `${count(rows.length, "tiny trade")} padding the count`,
    detail: "Many trades worth less than a dollar each. They barely move volume, but they make the pool look busy in lists that count trades or traders.",
    evidence: [`Median size ${usd(median(rows.map(r => r.volumeUsd)) ?? 0)}`],
  }));
  push("possibleSandwich", rows => {
    const spread = analysis.sandwiches.spread;
    const total = spread.length + analysis.sandwiches.matches.length;
    const victims = new Set([...spread.flatMap(s => s.victims), ...analysis.sandwiches.matches.map(m => m.middle)]).size;
    return {
      title: `${count(total, "possible sandwich", "possible sandwiches")}`,
      detail: "One wallet bought just before someone else, who then paid a higher price, and sold right after for a profit. A quick flip with lucky timing can look the same.",
      evidence: [`${count(victims, "trade")} filled at a worse price in between`, `${count(rows.length, "trade")} made by the wallets on the outside`],
    };
  });
  push("arbitrage", (rows, wallets) => ({
    title: `${count(rows.length, "arbitrage trade")} by ${count(wallets.length, "wallet")}`,
    detail: "Bots bought here and sold elsewhere, or the reverse, inside one transaction. This keeps prices in line between pools. Nobody ends up holding the token.",
    evidence: ["Each wallet finished the transaction with the same token balance it started with"],
  }));
  push("marketMaking", (rows, wallets) => ({
    title: `${count(wallets.length, "market-making bot")}`,
    detail: "A bot trades both ways all the time without building a large position. It works across many tokens, or from funds held by a program. Market makers and bots that balance prices with another exchange do this. It adds volume, but no lasting demand.",
    evidence: Object.values(analysis.makers).sort((a, b) => b.volumeUsd - a.volumeUsd).slice(0, 3).map(m =>
      `${m.buys.toLocaleString("en-US")} buys and ${m.sells.toLocaleString("en-US")} sells, ending with ${percent(m.netToGrossBase, 1)} of the tokens it moved`),
  }));
  push("routing", rows => ({
    title: `${count(rows.length, "swap")} passing through`,
    detail: "Someone swapped two other tokens and the route went through this pool. It is a genuine trade, but the demand was for a different token.",
    evidence: ["The trader's balance of this token did not change"],
  }));
  return result.sort((a, b) => b.amount.usd - a.amount.usd);
}

function verdict(groups: Record<Group, Amount>, total: Amount, found: Finding[], data: Pick<PoolWindow, "window" | "transactionsTruncated" | "coveredSeconds">): PoolReport["verdict"] {
  const span = duration(data.window.to - data.window.from);
  const period = data.transactionsTruncated ? `${duration(Math.max(60, data.coveredSeconds))} sampled across the last ${span}` : `the last ${span}`;
  if (total.trades === 0) return { tone: "thin", headline: `No trades in the last ${span}.`, summary: "There is nothing to analyze yet. Try again when the pool is active." };
  const share = total.usd ? groups.real.usd / total.usd : 0;
  const real = percent(groups.real.usd, total.usd);
  const lead = found[0] && found[0].amount.usd >= total.usd * 0.05 ? found[0] : undefined;
  const cause: Partial<Record<Finding["kind"], string>> = {
    coordinatedFleet: "a group of wallets that trade like one operator",
    suspectedWash: "wallets buying and selling in circles",
    makerPadding: "tiny trades that pad the count",
    arbitrage: "arbitrage bots",
    marketMaking: "market-making bots",
    routing: "swaps between other tokens that pass through",
    possibleSandwich: "possible sandwich trades",
  };
  const summary = `We read ${count(total.trades, "trade")} worth ${usd(total.usd)} from ${period}. ` + (lead
    ? `The biggest other source is ${cause[lead.kind]}: ${usd(lead.amount.usd)}, or ${percent(lead.amount.usd, total.usd)} of volume.`
    : "No single bot pattern made up more than 5% of volume.");
  if (total.trades < MIN_TRADES_FOR_VERDICT) return { tone: "thin", headline: "Too few trades for a firm answer.", summary };
  if (groups.unresolved.usd > total.usd * 0.2) {
    return { tone: "thin", headline: `${real} looks real, but we could not read ${percent(groups.unresolved.usd, total.usd)}.`, summary };
  }
  const tone = share >= 0.8 ? "real" : share >= 0.4 ? "mixed" : "bots";
  const headline = { real: `${real} of the volume looks real.`, mixed: `Only ${real} of the volume looks real.`, bots: `Just ${real} of the volume looks real.` }[tone];
  return { tone, headline, summary };
}

function timeline(rows: readonly Row[], window: PoolReport["window"]): TimelineSlot[] {
  const size = ((window.to - window.from) * 1000) / TIMELINE_SLOTS;
  const start = window.from * 1000;
  const slots = groupBy(rows, r => Math.min(TIMELINE_SLOTS - 1, Math.max(0, Math.floor((r.timestamp - start) / size))));
  return Array.from({ length: TIMELINE_SLOTS }, (_, i) => {
    const own = slots.get(i) ?? [];
    const slot: TimelineSlot = {
      from: start + i * size, trades: own.length, real: 0, manufactured: 0, mechanical: 0, sandwich: 0, unresolved: 0,
      priceUsd: median(own.filter(r => r.baseDelta && r.volumeUsd >= 1).map(r => r.volumeUsd / Math.abs(r.baseDelta))),
    };
    for (const r of own) slot[GROUP_OF[r.bucket]] += r.volumeUsd;
    return slot;
  });
}

function walletRows(rows: readonly Row[]): WalletRow[] {
  return [...groupBy(rows.filter(r => r.bucket !== "unresolved"), r => r.wallet)].map(([wallet, own]) => {
    const top = <K,>(key: (r: Row) => K) => [...groupBy(own, key)].sort((a, b) => add(b[1]) - add(a[1]))[0][0];
    const buys = own.filter(r => r.side === "buy");
    const sells = own.filter(r => r.side === "sell");
    return {
      wallet, bucket: top(r => r.bucket), tool: top(r => r.tool?.name ?? "Unknown"),
      buys: buys.length, sells: sells.length, usd: add(own), netUsd: add(buys) - add(sells),
    };
  }).sort((a, b) => b.usd - a.usd).slice(0, MAX_WALLETS);
}

/** Recent trades, with every category represented so each filter has something to show. */
function tradeRows(rows: readonly Row[]): TradeRow[] {
  return [...groupBy(rows, r => r.bucket).values()]
    .flatMap(list => [...list].sort((a, b) => b.timestamp - a.timestamp).slice(0, TRADES_PER_BUCKET))
    .sort((a, b) => b.timestamp - a.timestamp)
    .map(r => ({ tx: r.txHash, at: r.timestamp, side: r.side, usd: r.volumeUsd, wallet: r.wallet, bucket: r.bucket, tool: r.tool?.name ?? "Unknown" }));
}

const MAX_DOTS = 1_100;
const LARGEST_DOTS = 250;

/** The trades the live view draws: all of them, or the largest plus an even spread of the rest. */
export function traceSample<T extends { volumeUsd: number; isAnomalous: boolean }>(trades: readonly T[]): T[] {
  const usable = trades.filter(t => !t.isAnomalous);
  if (usable.length <= MAX_DOTS) return usable;
  const largest = new Set([...usable].sort((a, b) => b.volumeUsd - a.volumeUsd).slice(0, LARGEST_DOTS));
  const rest = usable.filter(t => !largest.has(t));
  const step = rest.length / (MAX_DOTS - LARGEST_DOTS);
  const kept = new Set(Array.from({ length: MAX_DOTS - LARGEST_DOTS }, (_, i) => rest[Math.floor(i * step)]));
  return usable.filter(t => largest.has(t) || kept.has(t));
}

export function tracePoint(trade: { timestamp: number; volumeUsd: number }, window: PoolReport["window"]): [at: number, usd: number] {
  const at = (trade.timestamp / 1000 - window.from) / (window.to - window.from);
  return [Math.round(Math.min(1, Math.max(0, at)) * 1e4) / 1e4, Math.round(trade.volumeUsd * 100) / 100];
}

function traceDots(rows: readonly Row[], window: PoolReport["window"]): TraceDot[] {
  const wallets = new Map<string, number>();
  return traceSample(rows).map(r => {
    if (!wallets.has(r.wallet)) wallets.set(r.wallet, wallets.size);
    return [...tracePoint(r, window), r.side === "buy" ? 1 : 0, wallets.get(r.wallet)!, BUCKETS.indexOf(r.bucket)];
  });
}

function toolRows(rows: readonly Row[]): PoolReport["tools"] {
  // Unlabeled programs are folded together: their addresses mean nothing at a glance.
  const name = (r: Row) => r.tool?.kind === "custom" ? "Unlabeled programs" : r.tool?.name ?? "Unknown";
  return [...groupBy(rows, name)].map(([tool, own]) => ({
    name: tool, kind: own[0].tool?.kind ?? ("unknown" as ToolKind), ...amount(own), wallets: new Set(own.map(r => r.wallet)).size,
  })).sort((a, b) => b.usd - a.usd);
}

export function poolFacts(pool: Pool): PoolFacts {
  return {
    address: pool.address, name: pool.name, dex: pool.dex, createdAt: pool.createdAt,
    token: {
      address: pool.baseTokenAddress, name: pool.baseToken?.name ?? pool.name,
      symbol: pool.baseToken?.symbol ?? pool.name.split(" / ")[0], imageUrl: pool.baseToken?.imageUrl ?? null,
    },
    priceUsd: pool.priceUsd, priceChange24hPct: pool.priceChange24hPct, fdvUsd: pool.fdvUsd,
    reserveUsd: pool.reserveUsd, volume24hUsd: pool.volumeUsd.h24,
  };
}

export function buildReport(
  pool: Pool, data: Pick<PoolWindow, "window" | "tradesTruncated" | "transactionsTruncated" | "coveredSeconds">, analysis: Analysis,
  options: { fromToken?: boolean; now?: Date } = {},
): PoolReport {
  const { rows } = analysis;
  const { window } = data;
  const buckets = Object.fromEntries(BUCKETS.map(b => [b, amount(rows.filter(r => r.bucket === b))])) as Record<Bucket, Amount>;
  const groups = Object.fromEntries(GROUPS.map(g => [g, amount(rows.filter(r => GROUP_OF[r.bucket] === g))])) as Record<Group, Amount>;
  const total = { ...amount(rows), wallets: new Set(rows.filter(r => r.bucket !== "unresolved").map(r => r.wallet)).size };
  const real = rows.filter(r => r.bucket === "unflagged");
  const realByWallet = [...groupBy(real, r => r.wallet).values()].map(add).sort((a, b) => b - a);
  const found = findings(analysis);
  return {
    pool: poolFacts(pool),
    fromToken: options.fromToken ?? false,
    window, generatedAt: (options.now ?? new Date()).toISOString(),
    total, groups, buckets, findings: found,
    verdict: verdict(groups, total, found, data),
    real: {
      buyUsd: add(real.filter(r => r.side === "buy")), sellUsd: add(real.filter(r => r.side === "sell")),
      wallets: realByWallet.length, medianTradeUsd: median(real.map(r => r.volumeUsd)),
      topTenShare: realByWallet.length && groups.real.usd ? realByWallet.slice(0, 10).reduce((a, b) => a + b, 0) / groups.real.usd : null,
    },
    tools: toolRows(rows), timeline: timeline(rows, window), wallets: walletRows(rows), trades: tradeRows(rows), trace: traceDots(rows, window),
    coverage: {
      volumeShare: analysis.coverage.volumeCoverage, truncated: data.tradesTruncated || data.transactionsTruncated, coveredSeconds: data.coveredSeconds,
      mispriced: analysis.mispriced,
    },
  };
}
