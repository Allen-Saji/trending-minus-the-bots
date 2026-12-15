import { describe, expect, it } from "vitest";
import type { PoolTrade } from "@/lib/coingecko/types";
import { findSpreadSandwiches } from "./sandwich";

type Step = [wallet: string, slot: number, kind: "buy" | "sell", base: number, quote: number];

function run(steps: Step[], skip?: Set<string>) {
  const trades = steps.map(([wallet, slot, kind, base, quote], i): PoolTrade => ({
    id: `${i}`, txHash: `t${i}`, slot, timestamp: slot * 400, txFrom: wallet, kind, volumeUsd: quote * 100,
    fromToken: kind === "buy" ? "q" : "b", toToken: kind === "buy" ? "b" : "q",
    fromAmount: kind === "buy" ? quote : base, toAmount: kind === "buy" ? base : quote, isAnomalous: false,
  }));
  return findSpreadSandwiches(trades, new Map(steps.map(([w], i) => [`t${i}`, w])), new Map(steps.map((_, i) => [`t${i}`, i])), skip);
}

const entry: Step = ["bot", 10, "buy", 100, 1];
const victim: Step = ["user", 11, "buy", 80, 1];

describe("sandwiches spread over several slots", () => {
  it("matches split exits against one entry", () => {
    expect(run([entry, victim, ["bot", 12, "sell", 60, 0.7], ["bot", 13, "sell", 40, 0.4]])).toMatchObject([
      { wallet: "bot", entries: ["t0"], victims: ["t1"], exits: ["t2", "t3"], slots: 4 },
    ]);
  });

  it.each<[string, Step[]]>([
    ["no profit", [entry, victim, ["bot", 12, "sell", 100, 0.9]]],
    ["no one in between", [entry, ["bot", 12, "sell", 100, 1.2]]],
    ["a better price in between", [entry, ["user", 11, "buy", 120, 1], ["bot", 12, "sell", 100, 1.2]]],
    ["too many slots", [entry, victim, ["bot", 19, "sell", 100, 1.2]]],
    ["a partial exit", [entry, victim, ["bot", 12, "sell", 50, 1.2]]],
  ])("rejects %s", (_, steps) => expect(run(steps)).toEqual([]));

  it("skips wallets another rule already explains", () => {
    expect(run([entry, victim, ["bot", 12, "sell", 100, 1.2]], new Set(["bot"]))).toEqual([]);
  });
});
