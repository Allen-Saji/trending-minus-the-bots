import "server-only";
import { analyzePool } from "@/analysis/analyze-pool";
import type { FundingResult } from "@/analysis/funding";
import { fetchPoolWindow, recentWindow } from "@/analysis/window";
import { CoinGeckoClient } from "@/lib/coingecko/client";
import type { Pool } from "@/lib/coingecko/types";
import { readServerEnv } from "@/lib/env";
import { SolanaRpc } from "@/lib/solana/rpc";
import { buildReport, poolFacts, tracePoint, traceSample } from "./build";
import { isLowercased, isSolanaAddress } from "./pool-input";
import type { PoolReport, ReportEvent } from "./types";

/** A problem the visitor can understand and act on. Other errors stay generic, because they may describe the RPC. */
export class ReportError extends Error {}

type Progress = Exclude<ReportEvent, { type: "report" | "error" }>;
type Listener = (event: Progress) => void;

interface Job {
  promise: Promise<PoolReport>;
  listeners: Set<Listener>;
  /** Everything sent so far, so a visitor who joins late sees the same story. */
  sent: Progress[];
}

const REPORT_TTL_MS = 5 * 60_000;
const MAX_CACHED_REPORTS = 100;
/** Aim for this many trades: enough for every rule, and done in well under a minute. */
const TARGET_TRADES = 2_500;
const HOURLY_CREDIT_BUDGET = 40_000;

interface Clients {
  cg: CoinGeckoClient;
  rpc: SolanaRpc;
}

let clients: Clients | undefined;
const reports = new Map<string, { at: number; report: PoolReport }>();
const running = new Map<string, Job>();
const fundingCache = new Map<string, FundingResult>();
let budget = { hour: 0, startCredits: 0 };

function getClients(): Clients {
  if (clients) return clients;
  const env = readServerEnv();
  if (!env.coingeckoApiKey || env.solanaRpcLabel !== "helius") {
    console.error("Pool reports need COINGECKO_API_KEY and a Helius RPC URL");
    throw new ReportError("This server is missing its data keys, so it cannot analyze pools right now.");
  }
  return clients = { cg: new CoinGeckoClient({ apiKey: env.coingeckoApiKey }), rpc: new SolanaRpc({ url: env.solanaRpcUrl, requestsPerSecond: 9 }) };
}

/** Stop before one busy hour can drain the monthly RPC allowance. */
function checkBudget(rpc: SolanaRpc) {
  const hour = Math.floor(Date.now() / 3_600_000);
  const { credits } = rpc.usage();
  if (budget.hour !== hour) budget = { hour, startCredits: credits };
  if (credits - budget.startCredits > HOURLY_CREDIT_BUDGET) throw new ReportError("Too many pools were analyzed this hour. Please try again a little later.");
}

/** Minutes to read: an hour by default, less for very busy pools, more for quiet ones. */
export function windowMinutes(pool: Pick<Pool, "transactions">): number {
  const { h1, h24 } = pool.transactions;
  const hour = h1.buys + h1.sells;
  const day = h24.buys + h24.sells;
  if (hour < 50) return day <= TARGET_TRADES ? 24 * 60 : 6 * 60;
  return Math.max(2, Math.min(60, Math.floor((TARGET_TRADES / hour) * 60)));
}

async function restoreCase(address: string): Promise<string> {
  const response = await fetch(`https://api.dexscreener.com/latest/dex/pairs/solana/${address}`, { signal: AbortSignal.timeout(8_000) }).catch(() => null);
  const body = response?.ok ? await response.json().catch(() => null) as { pairs?: { pairAddress?: unknown }[] | null } | null : null;
  const found = body?.pairs?.[0]?.pairAddress;
  if (typeof found === "string" && isSolanaAddress(found) && found.toLowerCase() === address) return found;
  throw new ReportError("That link has a lowercased address we could not restore. Copy the pair address from the page and paste that instead.");
}

async function findPool(cg: CoinGeckoClient, address: string): Promise<{ pool: Pool; fromToken: boolean }> {
  const [pool] = await cg.pools([address]);
  if (pool) return { pool, fromToken: false };
  const [busiest] = await cg.tokenPools(address);
  if (busiest) return { pool: busiest, fromToken: true };
  throw new ReportError("CoinGecko has no Solana pool or token at that address. Check that it is not a wallet address.");
}

async function run(input: string, emit: Listener): Promise<PoolReport> {
  const { cg, rpc } = getClients();
  checkBudget(rpc);
  const { pool, fromToken } = await findPool(cg, isSolanaAddress(input) ? input : await restoreCase(input));
  const minutes = windowMinutes(pool);
  emit({ type: "pool", pool: poolFacts(pool), minutes });

  const window = recentWindow(minutes);
  let opened = 0;
  const data = await fetchPoolWindow(cg, rpc, pool, window, {
    maxTradePages: 20, maxTransactionPages: 48, slices: 6,
    onTrades: trades => {
      const priced = trades.filter(t => !t.isAnomalous);
      emit({
        type: "trades", total: priced.length, usd: priced.reduce((a, t) => a + t.volumeUsd, 0),
        dots: traceSample(priced).map(t => [...tracePoint(t, window), t.toToken === pool.baseTokenAddress ? 1 : 0]),
      });
    },
    onTransactions: signatures => {
      opened += signatures.length;
      emit({ type: "transactions", opened, signatures: signatures.slice(-6) });
    },
  });

  emit({ type: "classify" });
  const analysis = await analyzePool(data.trades, pool.baseTokenAddress, rpc, {
    pool: pool.address, prefetched: data.transactions, fundingCache, maxFundingChecks: 8, maxLookups: 60,
    windowMs: data.coveredSeconds * 1000, windowEnd: window.to,
    onSuspects: suspects => emit({ type: "suspects", ...suspects }),
  });
  return buildReport(pool, data, analysis, { fromToken });
}

function start(address: string): Job {
  const listeners = new Set<Listener>();
  const sent: Progress[] = [];
  const emit: Listener = event => {
    sent.push(event);
    for (const listener of listeners) listener(event);
  };
  const promise = Promise.resolve().then(() => run(address, emit)).then(report => {
    for (const key of new Set([address, report.pool.address])) reports.set(key, { at: Date.now(), report });
    while (reports.size > MAX_CACHED_REPORTS) reports.delete(reports.keys().next().value!);
    return report;
  }).finally(() => running.delete(address));
  const job: Job = { promise, listeners, sent };
  running.set(address, job);
  return job;
}

/** One report per address at a time. Later visitors join the run in progress or get the recent result. */
export async function getReport(address: string, onProgress: Listener = () => {}): Promise<PoolReport> {
  if (!isSolanaAddress(address) && !isLowercased(address)) throw new ReportError("That does not look like a Solana address.");
  const cached = reports.get(address);
  if (cached && Date.now() - cached.at < REPORT_TTL_MS) return cached.report;

  const job = running.get(address) ?? start(address);
  job.listeners.add(onProgress);
  for (const event of job.sent) onProgress(event);
  try {
    return await job.promise;
  } finally {
    job.listeners.delete(onProgress);
  }
}
