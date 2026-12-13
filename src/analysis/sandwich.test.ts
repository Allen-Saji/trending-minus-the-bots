import { expect, it, vi } from "vitest";
import type { PoolTrade } from "@/lib/coingecko/types";
import { inspectSandwiches } from "./sandwich";

const first: PoolTrade = {
  id: "a", txHash: "a", slot: 1, timestamp: 1, txFrom: "payer",
  kind: "buy", fromToken: "quote", toToken: "base",
  fromAmount: 2, toAmount: 10, volumeUsd: 2, isAnomalous: false,
};
const middle = { ...first, id: "b", txHash: "b", toAmount: 9 };
const last = { ...first, id: "c", txHash: "c", kind: "sell" as const,
  fromToken: "base", toToken: "quote", fromAmount: 10, toAmount: 2.1 };
const trades = [last, middle, first];
const signers = new Map([["a","one"], ["b","two"], ["c","one"]]);
const rpc = { getBlockSignatures: vi.fn(async () => ["a","b","c"]) };

it("orders by block signatures, keeping only the two outside legs as suspects", async () => {
  const result = await inspectSandwiches(trades, signers, rpc, 1);
  expect(result.matches).toMatchObject([{ wallet: "one", entry: "a", middle: "b", exit: "c" }]);
  expect(result.matches[0].grossQuoteGain).toBeCloseTo(0.1);
});

it("requires order, adjacency, matched inventory and a worse middle fill", async () => {
  for (const order of [["c","b","a"], ["a","x","b","c"], ["a","c"]]) {
    rpc.getBlockSignatures.mockResolvedValueOnce(order);
    expect((await inspectSandwiches(trades, signers, rpc, 1)).matches).toEqual([]);
  }
  for (const rows of [[first, middle, {...last, fromAmount: 11}], [first, {...middle, toAmount: 11}, last],
    [first, middle, {...last, toAmount: 1.9}], [first, middle, {...last, slot: 2}]]) {
    expect((await inspectSandwiches(rows, signers, rpc, 1)).matches).toEqual([]);
  }
});

it("does not infer order from time or treat shared payers as traders", async () => {
  rpc.getBlockSignatures.mockClear();
  expect((await inspectSandwiches(trades, new Map(), rpc, 1)).candidates).toBe(0);
  expect((await inspectSandwiches(trades, signers, rpc, 0)).checked).toBe(0);
  expect(rpc.getBlockSignatures).not.toHaveBeenCalled();
  rpc.getBlockSignatures.mockRejectedValueOnce(new Error("unavailable"));
  expect(await inspectSandwiches(trades, signers, rpc, 1)).toMatchObject({ matches: [], unavailable: 1 });
});
