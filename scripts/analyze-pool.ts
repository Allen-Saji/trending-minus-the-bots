import { analyzePool } from "@/analysis/analyze-pool";
import { CoinGeckoClient } from "@/lib/coingecko/client";
import { readServerEnv } from "@/lib/env";
import { SolanaRpc } from "@/lib/solana/rpc";

async function main() {
  const address = process.argv[2];
  if (address && !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) throw new Error("Invalid pool address");
  const env = readServerEnv();
  const cg = new CoinGeckoClient({ apiKey: env.coingeckoApiKey });
  const rpc = new SolanaRpc({ url: env.solanaRpcUrl, requestsPerSecond: env.solanaRpcLabel === "public" ? 2 : 8 });
  const [pool] = address ? await cg.pools([address]) : await cg.trendingPools();
  if (!pool) throw new Error("Pool missing");
  const trades = await cg.recentTrades(pool.address);
  const report = await analyzePool(trades, pool.baseTokenAddress, rpc);
  console.log(JSON.stringify({ pool: pool.address, name: pool.name, ...report }, null, 2));
  if (report.coverage.attempted === 0 || report.coverage.rpcErrors === report.coverage.attempted) {
    process.exitCode = 1;
  }
}

main().catch((err: unknown) => {
  // RPC transport details can contain keys. Keep stdout reserved for the report.
  console.error("Pool analysis failed", err instanceof Error ? err.name : "unknown error");
  process.exitCode = 1;
});
