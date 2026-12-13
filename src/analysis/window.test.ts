import { expect, it, vi } from "vitest";
import type { PoolTrade } from "@/lib/coingecko/types";
import { parsedTransaction } from "@/lib/solana/schemas";
import fixture from "../../test/fixtures/pinned/indirect-attribution.json";
import { fetchPoolWindow, findBaseVault, recentWindow } from "./window";

const raydium = fixture.cases.find(c => c.expected === "pass-through")!;
const tx = parsedTransaction.parse(raydium.transaction);
const trade = raydium.trades[0] as PoolTrade;
const VAULT = "D7rw7fyEzo9EQcozjqAHJwbdbywGcSLw1at5MioZtMZ4";

it("finds the base vault of a pool whose vault belongs to a shared authority", () => {
  expect(findBaseVault(tx, trade, raydium.baseToken)).toBe(VAULT);
  expect(findBaseVault(tx, { ...trade, fromAmount: trade.fromAmount * 2 }, raydium.baseToken)).toBeNull();
});

it("reads the vault's history when the pool address returns none, without the owner-based filter", async () => {
  const window = { from: 100, to: 200 };
  const cg = { tradesRange: vi.fn(async () => ({ trades: [{ ...trade, timestamp: 150_000 }], pages: 1, truncated: false })) };
  const indexed = { ...tx, transactionIndex: 7 };
  const rpc = {
    getTransactionsForAddress: vi.fn(async (address: string) => ({
      transactions: address === VAULT ? [indexed] : [], paginationToken: null,
    })),
    getTransaction: vi.fn(async () => tx),
  };
  const w = await fetchPoolWindow(cg, rpc, { address: raydium.pool, baseTokenAddress: raydium.baseToken }, window);
  expect(w.historyAddress).toBe(VAULT);
  expect(w.transactions.get(trade.txHash)?.transactionIndex).toBe(7);
  expect(rpc.getTransactionsForAddress).toHaveBeenNthCalledWith(1, raydium.pool, expect.objectContaining({ mint: raydium.baseToken }));
  expect(rpc.getTransactionsForAddress).toHaveBeenNthCalledWith(2, VAULT, expect.objectContaining({ mint: undefined }));
});

it("keeps trades inside the half-open window and reports truncation", async () => {
  const cg = { tradesRange: vi.fn(async () => ({
    trades: [99_999, 100_000, 199_999, 200_000].map((timestamp, i) => ({ ...trade, id: String(i), timestamp })), pages: 2, truncated: true,
  })) };
  const page = { transactions: Array.from({ length: 100 }, (_, i) => ({ ...tx, transactionIndex: i, transaction: { ...tx.transaction, signatures: [`s${i}`] } })), paginationToken: "next" };
  const rpc = { getTransactionsForAddress: vi.fn(async () => page) };
  const w = await fetchPoolWindow(cg, rpc, { address: raydium.pool, baseTokenAddress: raydium.baseToken }, { from: 100, to: 200 }, { maxTransactionPages: 2 });
  expect(w.trades.map(t => t.timestamp)).toEqual([100_000, 199_999]);
  expect(w.tradesTruncated).toBe(true);
  expect(w.transactionsTruncated).toBe(true);
  expect(rpc.getTransactionsForAddress).toHaveBeenCalledTimes(2);
  expect(() => recentWindow(0)).toThrow(RangeError);
});
