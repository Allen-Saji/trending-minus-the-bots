import { describe, expect, it, vi } from "vitest";
import { analyzePool } from "@/analysis/analyze-pool";
import type { Pool } from "@/lib/coingecko/types";
import { toTrade } from "@/lib/coingecko/mappers";
import { tradeResource } from "@/lib/coingecko/schemas";
import { parsedTransaction } from "@/lib/solana/schemas";
import { readFixture } from "../../test/support/fixtures";
import { buildReport } from "./build";
import { percent, price, usd } from "./format";
import { parsePoolInput } from "./pool-input";
import { windowMinutes } from "./service";

const JOB = "HAUVBmNthCFmG9SRXMvZ1GAXNpU955hkPdSAsC2cx4C8";

describe("pasted input", () => {
  it.each([
    [JOB, JOB],
    [`  ${JOB}\n`, JOB],
    [`https://www.geckoterminal.com/solana/pools/${JOB}?utm_source=x`, JOB],
    [`https://dexscreener.com/solana/${JOB.toLowerCase()}`, JOB.toLowerCase()],
    [`https://birdeye.so/token/${JOB}?ref=So11111111111111111111111111111111111111112`, JOB],
  ])("finds the address in %s", (text, address) => expect(parsePoolInput(text)).toEqual({ address }));

  it.each(["", "JOB", "https://dexscreener.com/solana", "0x6982508145454Ce325dDbE47a25d4ec3d2311933"])("explains what is wrong with %j", text => {
    expect(parsePoolInput(text)).toHaveProperty("error");
  });
});

it("reads an hour of a normal pool, less of a busy one and more of a quiet one", () => {
  const pool = (h1: number, h24: number) => {
    const side = (n: number) => ({ buys: n, sells: 0, buyers: null, sellers: null });
    return { transactions: { h1: side(h1), h24: side(h24) } };
  };
  expect(windowMinutes(pool(1000, 20_000))).toBe(60);
  expect(windowMinutes(pool(5000, 90_000))).toBe(30);
  expect(windowMinutes(pool(500_000, 900_000))).toBe(2);
  expect(windowMinutes(pool(3, 400))).toBe(1440);
  expect(windowMinutes(pool(3, 9000))).toBe(360);
});

it("never rounds a partial share to 0% or 100%", () => {
  expect([percent(0, 5), percent(1, 1000), percent(999, 1000), percent(5, 5), percent(1, 0)]).toEqual(["0%", "<1%", "99%", "100%", "0%"]);
  expect([usd(0.001), usd(12.345), usd(1234), usd(75_518)]).toEqual(["<$0.01", "$12.35", "$1,234", "$75.5K"]);
  expect(price(0.0000123456)).toBe("$0.00001235");
});

describe("report", () => {
  const load = (name: string) => {
    const f = readFixture(`pinned/${name}.json`) as { baseToken: string; trade: unknown; transaction: unknown };
    return { base: f.baseToken, trade: toTrade(tradeResource.parse(f.trade)), tx: parsedTransaction.parse(f.transaction) };
  };
  const cycle = load("two-pool-cycle"), purchase = load("relayed-fee-payer");
  const pool = {
    address: JOB, name: "TEST / SOL", dex: "pumpswap", createdAt: null, baseTokenAddress: cycle.base, quoteTokenAddress: "q", baseToken: null, quoteToken: null,
    priceUsd: 1, fdvUsd: null, marketCapUsd: null, reserveUsd: null, volumeUsd: { h1: 1, h6: 1, h24: 1 }, priceChange24hPct: null,
    transactions: { h1: { buys: 1, sells: 1, buyers: 1, sellers: 1 }, h24: { buys: 1, sells: 1, buyers: 1, sellers: 1 } },
  } satisfies Pool;
  const at = Math.floor(Math.min(cycle.trade.timestamp, purchase.trade.timestamp) / 1000);
  const data = { window: { from: at, to: at + 3600 }, tradesTruncated: false, transactionsTruncated: false, coveredSeconds: 3600 };
  const rpc = { getSignaturesForAddress: vi.fn(async () => []), getTransaction: async (hash: string) => [cycle, purchase].find(f => f.trade.txHash === hash)?.tx ?? null };

  it("accounts for every dollar in its groups, timeline and tools", async () => {
    const odd = { ...purchase.trade, id: "odd", txHash: "odd", volumeUsd: 1e6, isAnomalous: true };
    const report = buildReport(pool, data, await analyzePool([cycle.trade, purchase.trade, odd], cycle.base, rpc));
    const expected = cycle.trade.volumeUsd + purchase.trade.volumeUsd;
    const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
    expect(report.total).toMatchObject({ trades: 2, wallets: 2 });
    expect(report.total.usd).toBeCloseTo(expected);
    expect(sum(Object.values(report.groups).map(g => g.usd))).toBeCloseTo(expected);
    expect(sum(report.tools.map(t => t.usd))).toBeCloseTo(expected);
    expect(sum(report.timeline.map(s => s.real + s.manufactured + s.mechanical + s.sandwich + s.unresolved))).toBeCloseTo(expected);
    expect(report.coverage.mispriced).toEqual({ trades: 1, usd: 1e6 });
    expect(report.findings.map(f => f.kind)).toEqual(["arbitrage"]);
    expect(report.verdict.tone).toBe("thin");
    expect(JSON.parse(JSON.stringify(report))).toEqual(report);
  });

  it("handles a pool without trades", async () => {
    const report = buildReport(pool, data, await analyzePool([], cycle.base, rpc));
    expect(report.verdict).toMatchObject({ tone: "thin", headline: "No trades in the last 60 minutes." });
    expect(report.real).toMatchObject({ medianTradeUsd: null, topTenShare: null });
  });
});
