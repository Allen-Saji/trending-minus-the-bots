import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { WalletTrade } from "./types";
import { computeWalletFeatures } from "./wallet-features";

let seq = 0;
function trade(wallet: string, side: "buy" | "sell", volumeUsd: number, timestamp: number, baseDelta?: number): WalletTrade {
  seq++;
  return {
    id: `t${seq}`,
    txHash: `tx${seq}`,
    timestamp,
    wallet,
    side,
    volumeUsd,
    baseDelta: baseDelta ?? (side === "buy" ? volumeUsd * 100 : -volumeUsd * 100),
    isAnomalous: false,
  };
}

describe("computeWalletFeatures", () => {
  it("scores a metronomic, same-size, two-sided wallet as flat and regular", () => {
    const trades = Array.from({ length: 20 }, (_, i) => trade("bot", i % 2 === 0 ? "buy" : "sell", 50, i * 30_000));
    const [f] = computeWalletFeatures(trades);

    expect(f).toMatchObject({ wallet: "bot", tradeCount: 20, buyCount: 10, sellCount: 10, grossUsd: 1000, netUsd: 0 });
    expect(f.netToGrossUsd).toBe(0);
    expect(f.netToGrossBase).toBe(0);
    expect(f.intervalCv).toBe(0);
    expect(f.sizeCv).toBe(0);
    expect(f.dominantSizeShare).toBe(1);
  });

  it("scores a one-sided accumulator with irregular timing and sizes as not flat", () => {
    const times = [0, 5_000, 140_000, 150_000, 900_000];
    const sizes = [12, 230, 45, 1_100, 80];
    const [f] = computeWalletFeatures(times.map((t, i) => trade("holder", "buy", sizes[i], t)));

    expect(f.netToGrossUsd).toBe(1);
    expect(f.netToGrossBase).toBe(1);
    expect(f.intervalCv!).toBeGreaterThan(1);
    expect(f.sizeCv!).toBeGreaterThan(1);
    expect(f.dominantSizeShare).toBe(0.2);
  });

  it("measures flatness in tokens separately from USD when the price moves", () => {
    // Buys 1000 tokens for $10, sells the same 1000 tokens for $20 after a pump.
    const [f] = computeWalletFeatures([trade("w", "buy", 10, 0, 1000), trade("w", "sell", 20, 60_000, -1000)]);
    expect(f.netToGrossBase).toBe(0);
    expect(f.netToGrossUsd).toBeCloseTo(1 / 3);
  });

  it("counts sub-dollar trades and leaves short-series statistics empty", () => {
    const [f] = computeWalletFeatures([trade("pad", "buy", 0.4, 0), trade("pad", "buy", 0, 1_000)]);
    expect(f.tinyTradeCount).toBe(2);
    expect(f.intervalCv).toBeNull();
  });

  it("sorts wallets by volume, largest first", () => {
    const features = computeWalletFeatures([trade("small", "buy", 5, 0), trade("big", "sell", 500, 0), trade("mid", "buy", 50, 0)]);
    expect(features.map((f) => f.wallet)).toEqual(["big", "mid", "small"]);
  });

  it("partitions the window: counts, volume and shares add up for any trade set", () => {
    const tradeArb = fc.record({
      wallet: fc.constantFrom("a", "b", "c", "d"),
      side: fc.constantFrom("buy" as const, "sell" as const),
      volumeUsd: fc.double({ min: 0, max: 1e6, noNaN: true }),
      timestamp: fc.integer({ min: 0, max: 86_400_000 }),
    });
    fc.assert(
      fc.property(fc.array(tradeArb, { minLength: 1, maxLength: 200 }), (raw) => {
        const trades = raw.map((r) => trade(r.wallet, r.side, r.volumeUsd, r.timestamp));
        const features = computeWalletFeatures(trades);
        const total = trades.reduce((s, t) => s + t.volumeUsd, 0);

        expect(features.reduce((s, f) => s + f.tradeCount, 0)).toBe(trades.length);
        expect(features.reduce((s, f) => s + f.grossUsd, 0)).toBeCloseTo(total, 6);
        if (total > 0) expect(features.reduce((s, f) => s + f.volumeShare, 0)).toBeCloseTo(1, 9);
        for (const f of features) {
          expect(f.buyCount + f.sellCount).toBe(f.tradeCount);
          expect(f.netToGrossUsd).toBeGreaterThanOrEqual(0);
          expect(f.netToGrossUsd).toBeLessThanOrEqual(1 + 1e-12);
          expect(f.firstTradeAt).toBeLessThanOrEqual(f.lastTradeAt);
        }
      }),
    );
  });
});
