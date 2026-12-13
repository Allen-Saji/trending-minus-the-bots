import { expect, it, vi } from "vitest";
import type { PoolTrade } from "@/lib/coingecko/types";
import { parsedTransaction } from "@/lib/solana/schemas";
import fixture from "../../test/fixtures/pinned/indirect-attribution.json";
import { analyzePool } from "./analyze-pool";

const cases = fixture.cases.map(c => ({ ...c, trades: c.trades as PoolTrade[], tx: parsedTransaction.parse(c.transaction) }));
const get = (expected: string) => cases.find(c => c.expected === expected)!;
const reader = (tx: ReturnType<typeof parsedTransaction.parse>) => ({
  getTransaction: vi.fn(async () => tx),
  getSignaturesForAddress: vi.fn(async () => []),
});

it("credits a smart-wallet purchase to the account that received the tokens", async () => {
  const c = get("holder");
  const report = await analyzePool(c.trades, c.baseToken, reader(c.tx));
  expect(report.rows[0]).toMatchObject({ source: "holder", bucket: "unflagged" });
  // The receiving account is not a signer of the transaction.
  expect(c.tx.transaction.message.accountKeys.find(k => k.pubkey === report.rows[0].wallet)?.signer ?? false).toBe(false);
  expect(report.features).toEqual([]);
});

it("labels a pass through this pool on the way to a third token as routing", async () => {
  const c = get("hop");
  const report = await analyzePool(c.trades, c.baseToken, reader(c.tx));
  expect(report.rows[0]).toMatchObject({ source: "hop", bucket: "routing" });
});

it("recognizes an arbitrage route through a pool whose vault belongs to a shared authority", async () => {
  const c = get("pass-through");
  const report = await analyzePool(c.trades, c.baseToken, reader(c.tx));
  expect(report.rows[0]).toMatchObject({ source: "pass-through", bucket: "arbitrage" });
  expect(report.rows[0].passThrough?.kind).toBe("cycle");
  // Raydium AMM v4 vaults are owned by its authority, not by the pool account.
  expect(report.rows[0].passThrough?.to).not.toContain(c.pool);
});
