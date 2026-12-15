import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { analyzePool } from "@/analysis/analyze-pool";
import type { FundingResult } from "@/analysis/funding";
import { rankPools } from "@/analysis/rank";
import { fetchPoolWindow, recentWindow, type ObservationWindow } from "@/analysis/window";
import { CoinGeckoClient } from "@/lib/coingecko/client";
import type { PoolTrade, TrendingPool } from "@/lib/coingecko/types";
import { readServerEnv } from "@/lib/env";
import { GROUP_OF, GROUPS } from "@/report/format";
import { SolanaRpc, type IndexedTransaction } from "@/lib/solana/rpc";

/**
 * Snapshot of the current Solana trending pools over one common window.
 * Raw inputs are cached under .cache/windows/<window end>/ so the analysis can be
 * re-run offline with --replay. --publish also updates the landing page's list.
 */
const { values } = parseArgs({
  options: {
    pools: { type: "string", default: "20" },
    minutes: { type: "string", default: "15" },
    replay: { type: "string" },
    publish: { type: "boolean", default: false },
    "funding-checks": { type: "string", default: "20" },
  },
});

interface CachedWindow {
  pool: TrendingPool;
  window: ObservationWindow;
  trades: PoolTrade[];
  tradesTruncated: boolean;
  transactions: IndexedTransaction[];
  transactionsTruncated: boolean;
}

const CACHE = ".cache";
const FUNDING_CACHE = join(CACHE, "funding.json");

function loadFunding(): Map<string, FundingResult> {
  return existsSync(FUNDING_CACHE) ? new Map(Object.entries(JSON.parse(readFileSync(FUNDING_CACHE, "utf8")))) : new Map();
}

async function main() {
  const env = readServerEnv();
  const cg = new CoinGeckoClient({ apiKey: env.coingeckoApiKey });
  const rpc = new SolanaRpc({ url: env.solanaRpcUrl, requestsPerSecond: env.solanaRpcLabel === "public" ? 2 : 8 });
  if (env.solanaRpcLabel !== "helius") throw new Error("Snapshots need a Helius RPC URL for full window history");

  let windows: CachedWindow[];
  let dir: string;
  if (values.replay) {
    dir = join(CACHE, "windows", values.replay);
    windows = readdirSync(dir).filter(f => f.endsWith(".json")).map(f => JSON.parse(readFileSync(join(dir, f), "utf8")));
    windows.sort((a, b) => a.pool.rank - b.pool.rank);
  } else {
    const window = recentWindow(Number(values.minutes));
    dir = join(CACHE, "windows", String(window.to));
    mkdirSync(dir, { recursive: true });
    const trending = (await cg.trendingPools()).slice(0, Number(values.pools));
    windows = [];
    for (const pool of trending) {
      const w = await fetchPoolWindow(cg, rpc, pool, window);
      const cached: CachedWindow = {
        pool, window, trades: w.trades, tradesTruncated: w.tradesTruncated,
        transactions: [...w.transactions.values()], transactionsTruncated: w.transactionsTruncated,
      };
      writeFileSync(join(dir, `${String(pool.rank).padStart(2, "0")}-${pool.address}.json`), JSON.stringify(cached));
      windows.push(cached);
      console.error(`fetched #${pool.rank} ${pool.name}: ${w.trades.length} trades, ${w.transactions.size} txs, credits so far ${rpc.usage().credits}`);
    }
  }

  const fundingCache = loadFunding();
  const pools: (Awaited<ReturnType<typeof analyzePool>> & Record<"address" | "name", string> & { rank: number; truncated: boolean })[] = [];
  for (const w of windows) {
    const prefetched = new Map(w.transactions.map(tx => [tx.transaction.signatures[0], tx]));
    // Trades the window query missed are fetched one by one. Keep them, so a replay costs nothing.
    let added = 0;
    const reader = Object.create(rpc) as SolanaRpc;
    reader.getTransaction = async (signature: string) => {
      const tx = await rpc.getTransaction(signature);
      if (tx) {
        w.transactions.push({ ...tx, transactionIndex: -1 });
        added++;
      }
      return tx;
    };
    const report = await analyzePool(w.trades, w.pool.baseTokenAddress, reader, {
      pool: w.pool.address, prefetched, fundingCache, maxFundingChecks: Number(values["funding-checks"]),
      windowEnd: w.window.to,
      windowMs: (w.window.to - w.window.from) * 1000,
    });
    if (added) writeFileSync(join(dir, `${String(w.pool.rank).padStart(2, "0")}-${w.pool.address}.json`), JSON.stringify(w));
    writeFileSync(FUNDING_CACHE, JSON.stringify(Object.fromEntries(fundingCache)));
    const details = {
      rank: w.pool.rank, address: w.pool.address, name: w.pool.name, dex: w.pool.dex,
      baseToken: w.pool.baseTokenAddress, quoteToken: w.pool.quoteTokenAddress,
      reserveUsd: w.pool.reserveUsd, volume24hUsd: w.pool.volumeUsd.h24,
      truncated: w.tradesTruncated || w.transactionsTruncated,
    };
    pools.push({ ...details, ...report });
  }

  const window = windows[0]?.window;
  const ranking = rankPools(pools.map(p => ({ address: p.address, name: p.name, officialRank: p.rank, rows: p.rows })));
  mkdirSync("data/snapshots", { recursive: true });
  const out = join("data/snapshots", `${window ? new Date(window.to * 1000).toISOString().replace(/[:.]/g, "-") : "empty"}.json`);
  writeFileSync(out, JSON.stringify({ window, generatedAt: new Date().toISOString(), rpcUsage: rpc.usage(), ranking, pools }, null, 1));

  if (values.publish && window) {
    // The small summary the landing page shows. The full snapshot stays out of git.
    const summary = {
      window, generatedAt: new Date().toISOString(),
      pools: ranking.filter(r => r.totalUsd > 0).map(r => {
        const usd = { real: 0, manufactured: 0, mechanical: 0, sandwich: 0, unresolved: 0 };
        for (const row of pools.find(p => p.address === r.address)!.rows) usd[GROUP_OF[row.bucket]] += row.volumeUsd;
        for (const group of GROUPS) usd[group] = Math.round(usd[group] * 100) / 100;
        return { address: r.address, name: r.name, officialRank: r.officialRank, organicRank: r.organicRank, totalUsd: Math.round(r.totalUsd * 100) / 100, usd };
      }),
    };
    writeFileSync("src/data/trending.json", `${JSON.stringify(summary, null, 1)}\n`);
  }

  const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : "-");
  for (const p of pools) {
    const total = Object.values(p.volumeUsd).reduce((a, b) => a + b, 0);
    const v = p.volumeUsd;
    console.log([
      `#${p.rank}`.padEnd(4), p.name.slice(0, 22).padEnd(23), `${p.rows.length} trades`.padEnd(12), `$${Math.round(total)}`.padEnd(9),
      `arb ${pct(v.arbitrage, total)}`, `route ${pct(v.routing, total)}`, `mm ${pct(v.marketMaking, total)}`, `wash ${pct(v.suspectedWash, total)}`, `fleet ${pct(v.coordinatedFleet, total)}`,
      `pad ${pct(v.makerPadding, total)}`, `sand ${pct(v.possibleSandwich, total)}`, `unflag ${pct(v.unflagged, total)}`,
      `unres ${pct(v.unresolved, total)}`, p.truncated ? "TRUNCATED" : "",
    ].join(" "));
  }
  console.log("\nofficial -> organic");
  for (const r of ranking) {
    const flagged = r.totalUsd ? Math.round(((r.mechanicalUsd + r.manipulationUsd) / r.totalUsd) * 100) : 0;
    console.log(`#${r.officialRank} -> #${r.organicRank}  ${r.name.slice(0, 22).padEnd(23)} organic $${Math.round(r.organicUsd)} of $${Math.round(r.totalUsd)}, flagged ${flagged}%, trades ${r.trades.organic}/${r.trades.total}${r.lowCoverage ? " LOW COVERAGE" : ""}`);
  }
  console.log(`snapshot ${out}; rpc ${JSON.stringify(rpc.usage())}`);
}

main().catch((err: unknown) => {
  console.error("Snapshot failed", err instanceof Error ? `${err.name}: ${err.message.replace(/api-key=[^&\s"]+/g, "api-key=<redacted>")}` : "unknown error");
  process.exitCode = 1;
});
