import { describe, expect, it, vi } from "vitest";
import type { IndexedTransaction } from "@/lib/solana/rpc";
import { confirmFleets, fleetCandidates, multiTokenWallets, otherTokenShare, type FleetTrade } from "./fleet";

const BASE = "base-token";
const WSOL = "So11111111111111111111111111111111111111112";

function trades(wallets: number, twoSided: number, layout = "budget,router", volumeUsd = 50): FleetTrade[] {
  return Array.from({ length: wallets }, (_, i) => (i < twoSided ? ["buy", "sell"] as const : ["buy"] as const).map(side => ({
    id: `${layout}${i}${side}`, txHash: `${layout}${i}${side}`, timestamp: i * 1000, wallet: `${layout}-w${i}`, side,
    volumeUsd, baseDelta: side === "buy" ? 1 : -1, isAnomalous: false, layout,
  }))).flat();
}

/** A transaction in which `wallet` gains one unit of each mint. */
function moved(wallet: string, ...mints: string[]) {
  return {
    meta: {
      preTokenBalances: [],
      postTokenBalances: mints.map((mint, i) => ({ accountIndex: i, owner: wallet, mint, uiTokenAmount: { amount: "1", decimals: 0 } })),
    },
  } as unknown as IndexedTransaction;
}

describe("coordinated wallet groups", () => {
  it("needs enough wallets, mostly two-sided, with a material share of the pool", () => {
    expect(fleetCandidates(trades(12, 10), 2000)).toMatchObject([{ twoSidedWallets: 10, volumeUsd: 1100 }]);
    expect(fleetCandidates(trades(9, 9), 1000)).toEqual([]);
    // The largest ordinary group measured had 27% two-sided wallets.
    expect(fleetCandidates(trades(40, 11), 2550)).toEqual([]);
    expect(fleetCandidates(trades(12, 12), 10_000)).toEqual([]);
  });

  it("does not merge wallets that build different transactions", () => {
    expect(fleetCandidates([...trades(6, 6, "a"), ...trades(6, 6, "b")], 1200)).toEqual([]);
  });

  it("ignores currencies and needs several token movements", () => {
    const history = [moved("w", BASE, WSOL), moved("w", BASE), moved("w", BASE), moved("w", "other"), moved("someone", "other")];
    expect(otherTokenShare("w", BASE, history)).toBe(0.25);
    expect(otherTokenShare("w", BASE, history.slice(0, 2))).toBeNull();
  });

  it("labels only groups whose wallets trade nothing else", async () => {
    const candidates = fleetCandidates(trades(20, 20), 2000);
    const single = { getRecentTransactions: vi.fn(async (w: string) => [moved(w, BASE), moved(w, BASE), moved(w, BASE)]) };
    expect(await confirmFleets(single, candidates, BASE, 99)).toMatchObject([{ sampled: 8, singleToken: 8 }]);
    expect(single.getRecentTransactions).toHaveBeenCalledWith(expect.any(String), { before: 99, limit: 50 });
    const active = { getRecentTransactions: async (w: string) => [moved(w, BASE), moved(w, "x"), moved(w, "y")] };
    expect(await confirmFleets(active, candidates, BASE)).toEqual([]);
    const offline = { getRecentTransactions: async () => { throw new Error("offline"); } };
    expect(await confirmFleets(offline, candidates, BASE)).toEqual([]);
  });

  it("separates bots that work across tokens, and leaves unreadable wallets alone", async () => {
    const rpc = {
      getRecentTransactions: async (w: string) => {
        if (w === "offline") throw new Error("offline");
        return w === "maker" ? [moved(w, "x"), moved(w, "y"), moved(w, BASE)] : [moved(w, BASE), moved(w, BASE), moved(w, BASE)];
      },
    };
    expect(await multiTokenWallets(rpc, ["maker", "churner", "offline"], BASE)).toEqual(["maker"]);
  });
});
