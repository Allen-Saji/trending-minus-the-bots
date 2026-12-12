/**
 * Records real API responses into test/fixtures for offline tests.
 *
 *   pnpm fixtures:record
 *
 * Uses COINGECKO_API_KEY and HELIUS_API_KEY / SOLANA_RPC_URL from .env.local when
 * present. Responses are stored verbatim; request URLs and headers (which carry the
 * keys) are never written. Transaction fixtures are replaced on each run;
 * test/fixtures/pinned holds hand-picked cases that are never overwritten.
 */
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { CoinGeckoClient } from "@/lib/coingecko/client";
import { readServerEnv } from "@/lib/env";
import { SolanaRpc } from "@/lib/solana/rpc";
import { resolveTrader, summarizeTransaction } from "@/lib/solana/transaction";

const FIXTURES = path.join(process.cwd(), "test", "fixtures");
const POOLS_TO_RECORD = 2;
const TRANSACTIONS_PER_POOL = 12;

/** Wraps fetch so the most recent response body can be saved as-is. */
function recordingFetch() {
  let last: unknown;
  const impl: typeof fetch = async (input, init) => {
    const response = await fetch(input, init);
    const body = await response.clone().text();
    try {
      last = JSON.parse(body);
    } catch {
      last = undefined;
    }
    return response;
  };
  return { impl, last: () => last };
}

async function save(relative: string, data: unknown) {
  const file = path.join(FIXTURES, relative);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(data, null, 2)}\n`);
  console.log(`saved ${relative}`);
}

/** Transaction fixtures are tied to the trades recorded alongside them, so stale ones go. */
async function clearTransactionFixtures() {
  const dir = path.join(FIXTURES, "solana");
  await mkdir(dir, { recursive: true });
  for (const file of await readdir(dir)) {
    if (file.startsWith("tx-") && file.endsWith(".json")) await rm(path.join(dir, file));
  }
}

async function main() {
  const env = readServerEnv();
  const cgFetch = recordingFetch();
  const rpcFetch = recordingFetch();
  const coingecko = new CoinGeckoClient({ apiKey: env.coingeckoApiKey, fetchImpl: cgFetch.impl });
  const rpc = new SolanaRpc({ url: env.solanaRpcUrl, requestsPerSecond: env.solanaRpcLabel === "public" ? 2 : 8, fetchImpl: rpcFetch.impl });
  console.log(`coingecko: ${env.coingeckoApiKey ? "analyst key" : "keyless"}; solana rpc: ${env.solanaRpcLabel}`);

  await clearTransactionFixtures();
  const trending = await coingecko.trendingPools();
  await save("coingecko/trending-pools.json", cgFetch.last());

  const picked = trending.slice(0, POOLS_TO_RECORD);
  await coingecko.pools(picked.map((p) => p.address));
  await save("coingecko/pools-multi.json", cgFetch.last());

  for (const pool of picked) {
    const trades = await coingecko.recentTrades(pool.address);
    await save(`coingecko/trades-${pool.address}.json`, cgFetch.last());

    if (env.coingeckoApiKey) {
      const to = new Date();
      const from = new Date(to.getTime() - 15 * 60_000);
      await coingecko.tradesRange(pool.address, { from, to, maxPages: 1 });
      await save(`coingecko/trades-range-${pool.address}.json`, cgFetch.last());
      await coingecko.topTraders(pool.baseTokenAddress);
      await save(`coingecko/top-traders-${pool.baseTokenAddress}.json`, cgFetch.last());
    }

    const seen = new Set<string>();
    for (const trade of trades) {
      if (seen.size >= TRANSACTIONS_PER_POOL) break;
      if (seen.has(trade.txHash)) continue;
      seen.add(trade.txHash);
      const tx = await rpc.getTransaction(trade.txHash);
      if (!tx) continue;
      const resolved = resolveTrader(summarizeTransaction(tx), pool.baseTokenAddress, trade.txFrom);
      const tag = resolved.trader === trade.txFrom ? "" : " (trader differs from tx_from_address)";
      await save(`solana/tx-${trade.txHash}.json`, (rpcFetch.last() as { result: unknown }).result);
      if (tag) console.log(`  ${trade.txHash.slice(0, 12)}${tag}`);
    }
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
