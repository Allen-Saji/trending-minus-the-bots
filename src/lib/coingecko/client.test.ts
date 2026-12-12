import { describe, expect, it } from "vitest";
import { listFixtures, queuedFetch, readFixture } from "../../../test/support/fixtures";
import { CoinGeckoClient, KEYLESS_ONCHAIN_BASE_URL, PRO_ONCHAIN_BASE_URL } from "./client";

const trendingFixture = readFixture("coingecko/trending-pools.json") as { data: unknown[] };
const tradesFile = listFixtures("coingecko", "trades-").find((f) => !f.includes("range"))!;
const tradesFixture = readFixture(tradesFile) as { data: unknown[] };

describe("CoinGeckoClient", () => {
  it("ranks trending pools in response order and joins token metadata", async () => {
    const f = queuedFetch([trendingFixture]);
    const pools = await new CoinGeckoClient({ fetchImpl: f.impl }).trendingPools();

    expect(pools).toHaveLength(trendingFixture.data.length);
    expect(pools.map((p) => p.rank)).toEqual(pools.map((_, i) => i + 1));
    for (const pool of pools) {
      expect(pool.baseToken?.address).toBe(pool.baseTokenAddress);
      expect(pool.quoteToken?.address).toBe(pool.quoteTokenAddress);
      expect(pool.volumeUsd.h24).toBeGreaterThanOrEqual(0);
      expect(pool.transactions.h24.buys).toBeGreaterThanOrEqual(0);
    }
    expect(f.urls[0]).toMatch(new RegExp(`^${KEYLESS_ONCHAIN_BASE_URL}/networks/solana/trending_pools\\?`));
  });

  it("sends the key as a header to the pro API, never in the URL", async () => {
    const f = queuedFetch([trendingFixture]);
    await new CoinGeckoClient({ apiKey: "test-key", fetchImpl: f.impl }).trendingPools();
    expect(f.urls[0].startsWith(PRO_ONCHAIN_BASE_URL)).toBe(true);
    expect(f.urls[0]).not.toContain("test-key");
    expect(f.headers[0].get("x-cg-pro-api-key")).toBe("test-key");
  });

  it("parses recorded trades into numeric, timestamped records", async () => {
    const f = queuedFetch([tradesFixture]);
    const pool = tradesFile.replace(/^.*trades-|\.json$/g, "");
    const trades = await new CoinGeckoClient({ fetchImpl: f.impl }).recentTrades(pool);

    expect(trades.length).toBe(tradesFixture.data.length);
    for (const t of trades) {
      expect(Number.isFinite(t.timestamp)).toBe(true);
      expect(t.volumeUsd).toBeGreaterThanOrEqual(0);
      expect(["buy", "sell"]).toContain(t.kind);
      expect(t.isAnomalous).toBe(false);
    }
  });

  it("follows the range cursor until it is exhausted", async () => {
    const page1 = { data: tradesFixture.data.slice(0, 2), meta: { next_cursor: "c1" } };
    const page2 = { data: tradesFixture.data.slice(2, 3), meta: { next_cursor: null } };
    const f = queuedFetch([page1, page2]);
    const client = new CoinGeckoClient({ apiKey: "k", fetchImpl: f.impl });

    const result = await client.tradesRange("pool", { from: new Date(0), to: new Date(3_600_000) });

    expect(result).toMatchObject({ pages: 2, truncated: false });
    expect(result.trades).toHaveLength(3);
    const first = new URL(f.urls[0]).searchParams;
    expect(first.get("from")).toBe("0");
    expect(first.get("to")).toBe("3600");
    expect(first.get("include_anomalous")).toBe("true");
    expect(first.get("cursor")).toBeNull();
    expect(new URL(f.urls[1]).searchParams.get("cursor")).toBe("c1");
  });

  it("reports truncation when the page cap stops pagination", async () => {
    const f = queuedFetch([{ data: tradesFixture.data.slice(0, 1), meta: { next_cursor: "more" } }]);
    const result = await new CoinGeckoClient({ apiKey: "k", fetchImpl: f.impl }).tradesRange("pool", {
      from: new Date(0),
      to: new Date(60_000),
      maxPages: 1,
    });
    expect(result).toMatchObject({ pages: 1, truncated: true });
  });

  it("rejects an inverted time window before calling the API", async () => {
    const f = queuedFetch([]);
    await expect(
      new CoinGeckoClient({ apiKey: "k", fetchImpl: f.impl }).tradesRange("pool", { from: new Date(10), to: new Date(5) }),
    ).rejects.toThrow(RangeError);
    expect(f.urls).toHaveLength(0);
  });

  it("raises a clear error when the response shape changes", async () => {
    const f = queuedFetch([{ data: [{ id: "x", type: "pool", attributes: {} }] }]);
    await expect(new CoinGeckoClient({ fetchImpl: f.impl }).trendingPools()).rejects.toThrow(/Unexpected CoinGecko response/);
  });
});
