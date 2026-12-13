import { describe, expect, it } from "vitest";
import fixture from "../../test/fixtures/pinned/churn-windows.json";
import { churnEvidence, paddingEvidence } from "./patterns";
import type { WalletTrade } from "./types";

const windows = fixture.windows as Record<"beat" | "adam" | "merkle", { pool: string; rows: WalletTrade[] }>;

function byWallet(rows: WalletTrade[]) {
  const map = new Map<string, WalletTrade[]>();
  for (const r of rows) map.set(r.wallet, [...(map.get(r.wallet) ?? []), r]);
  return map;
}

describe("churn on recorded trending pool windows", () => {
  it("flags only the position-flat high-frequency wallet in BEAT/SOL", () => {
    const { rows } = windows.beat;
    const hits = [...byWallet(rows)].map(([w, own]) => [w, churnEvidence(own, rows)] as const).filter(([, h]) => h);
    expect(hits.map(([w]) => w)).toEqual(["3CEWKkfeD9JyptkWh8xQHnLQCyVVfp2Q4ckxuZ8qnD8Q"]);
    const [, hit] = hits[0];
    expect(hit!.netToGrossBase).toBeLessThanOrEqual(0.15);
    expect(Math.min(hit!.buys, hit!.sells)).toBeGreaterThanOrEqual(hit!.trades * 0.25);
    // Its trades do not track other wallets' flow.
    expect(hit!.oppositeFollowShare).toBeLessThan(0.8);
  });

  it("does not flag two wallets that buy and sell in lockstep without trading against each other", () => {
    const { rows } = windows.adam;
    for (const [, own] of byWallet(rows)) expect(churnEvidence(own, rows)).toBeNull();
  });

  it("treats a wallet that answers other traders' flow as reactive, not churn", () => {
    const others: WalletTrade[] = [];
    const reactive: WalletTrade[] = [];
    for (let i = 0; i < 30; i++) {
      const side = i % 3 === 0 ? "sell" : "buy";
      others.push({ id: `o${i}`, txHash: `o${i}`, timestamp: i * 10_000, wallet: `user${i}`, side, volumeUsd: 50, baseDelta: side === "buy" ? 100 : -100, isAnomalous: false });
      const answer = side === "buy" ? "sell" : "buy";
      reactive.push({ id: `r${i}`, txHash: `r${i}`, timestamp: i * 10_000 + 400, wallet: "backrunner", side: answer, volumeUsd: 50, baseDelta: answer === "buy" ? 100 : -100, isAnomalous: false });
    }
    // Keep the backrunner flat so only the reaction test separates it.
    reactive.push({ ...reactive[0], id: "flat", txHash: "flat", timestamp: 400_000, side: "buy", baseDelta: 1000 });
    expect(churnEvidence(reactive, [...others, ...reactive])).toBeNull();
    const shuffled = reactive.map((t, i) => ({ ...t, timestamp: t.timestamp + 5_000 + (i % 7) * 100 }));
    expect(churnEvidence(shuffled, [...others, ...shuffled])).not.toBeNull();
  });

  it("requires a sustained rate, so an active trader with 32 flat trades in an hour is not churn", () => {
    const trades: WalletTrade[] = Array.from({ length: 32 }, (_, i) => ({
      id: String(i), txHash: String(i), timestamp: i * 110_000, wallet: "scalper",
      side: i % 2 ? "sell" : "buy", volumeUsd: 160, baseDelta: i % 2 ? -1000 : 1000, isAnomalous: false,
    }));
    expect(churnEvidence(trades, trades, 60 * 60_000)).toBeNull();
    // The same 32 trades packed into 15 minutes meet the rate.
    expect(churnEvidence(trades.map(t => ({ ...t, timestamp: t.timestamp / 8 })), trades, 15 * 60_000)).not.toBeNull();
  });

  it("flags sub-dollar trade spam in MERKLE/SOL and nothing else there", () => {
    const hits = [...byWallet(windows.merkle.rows)].map(([w, own]) => [w, paddingEvidence(own)] as const).filter(([, h]) => h);
    expect(hits).toHaveLength(1);
    expect(hits[0][0]).toBe("7ePNW3ZhR8MQnT2LBkba5Vchvjqmj33FS2caoYDzYuQ3");
    expect(hits[0][1]!.tinyTrades).toBeGreaterThanOrEqual(hits[0][1]!.trades * 0.8);
  });
});
