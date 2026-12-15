import { describe, expect, it } from "vitest";
import type { TransactionSummary } from "@/lib/solana/transaction";
import { findRelayedHop, findVaultTrader, withNativeSol, WSOL } from "./arbitrage";
import { marketMakerEvidence } from "./patterns";

const summary = (deltas: [string, string, number][], sol: [string, number][] = []): TransactionSummary => ({
  signature: "s", slot: 1, blockTime: 1, failed: false, feeLamports: 5000, feePayer: "signer", signers: ["signer"], programIds: [],
  solDeltas: new Map(sol), tokenDeltas: deltas.map(([owner, mint, delta]) => ({ owner, mint, delta })),
});

describe("vault traders", () => {
  it("finds the account that exactly mirrors the pool", () => {
    expect(findVaultTrader(summary([["pool", "b", -100], ["pool", "q", 2], ["vault", "b", 100], ["vault", "q", -2]]), "b", "q", 100, -2)).toBe("vault");
  });

  it("rejects the second pool of a near break-even arbitrage route", () => {
    expect(findVaultTrader(summary([["pool", "b", -100], ["pool", "q", 2], ["other", "b", 100], ["other", "q", -2.004], ["signer", "q", 0.004]]), "b", "q", 100, -2)).toBeNull();
  });

  it("rejects an account that moved a third token", () => {
    expect(findVaultTrader(summary([["vault", "b", 100], ["vault", "q", -2], ["vault", "x", 1]]), "b", "q", 100, -2)).toBeNull();
  });

  it("calls a vault a market maker only when it trades both ways and stays flat", () => {
    const trades = (sells: number) => Array.from({ length: 40 }, (_, i) => ({
      id: `${i}`, txHash: `${i}`, timestamp: i * 1000, wallet: "vault", side: i < sells ? "sell" as const : "buy" as const,
      volumeUsd: 10, baseDelta: i < sells ? -1 : 1, isAnomalous: false,
    }));
    expect(marketMakerEvidence(trades(20))).toMatchObject({ buys: 20, sells: 20, netToGrossBase: 0 });
    expect(marketMakerEvidence(trades(5))).toBeNull();
    expect(marketMakerEvidence(trades(20).slice(11, 30))).toBeNull();
  });
});

describe("relayed routes", () => {
  it("recognizes the next pool on a route through this one", () => {
    expect(findRelayedHop(summary([["pool", "b", -10], ["pool", "q", 2], ["next", "b", 10], ["next", "z", -500], ["user", "z", 500], ["user", "q", -2.01]]), "b", "q", 10)).toBeNull();
    expect(findRelayedHop(summary([["pool", "b", -10], ["pool", "q", 2], ["next", "b", 10], ["next", "z", -500], ["user", "z", 500]]), "b", "q", 10)).toBe("signer");
  });

  it("does not mistake a smart wallet paying with another token for a route", () => {
    expect(findRelayedHop(summary([["pool", "b", -10], ["pool", "q", 2], ["smart", "b", 10], ["smart", "z", -500], ["other", "z", 500], ["other", "q", -2]]), "b", "q", 10)).toBeNull();
  });
});

it("counts native SOL as the traded token in SOL-based pools, but not fees", () => {
  const bought = withNativeSol(summary([["signer", "usdc", -200]], [["signer", 1_999_995_000]]), 2);
  expect(bought.tokenDeltas).toContainEqual({ owner: "signer", mint: WSOL, delta: 2 });
  const feeOnly = withNativeSol(summary([], [["signer", -2_044_280]]), 2);
  expect(feeOnly.tokenDeltas).toEqual([]);
});
