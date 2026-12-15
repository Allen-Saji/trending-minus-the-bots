import { describe, expect, it } from "vitest";
import { BUCKETS } from "./format";
import { cuesFor, discsFor, rulesFor } from "./story";
import type { Amount, Bucket } from "./types";

function report(found: Partial<Record<Bucket, Amount>>) {
  const buckets = Object.fromEntries(BUCKETS.map(b => [b, found[b] ?? { usd: 0, trades: 0 }])) as Record<Bucket, Amount>;
  const all = Object.values(buckets);
  return { buckets, total: { usd: all.reduce((a, b) => a + b.usd, 0), trades: all.reduce((a, b) => a + b.trades, 0), wallets: 1 }, findings: [] };
}

describe("rulesFor", () => {
  it("plays empty rules first, the largest find last, and lands on the real share", () => {
    const rules = rulesFor(report({
      unflagged: { usd: 12, trades: 4 }, coordinatedFleet: { usd: 80, trades: 90 }, arbitrage: { usd: 8, trades: 3 },
    }));
    expect(rules.at(-1)).toMatchObject({ bucket: "coordinatedFleet", left: .12 });
    expect(rules.at(-2)).toMatchObject({ bucket: "arbitrage", left: .92 });
    expect(rules.slice(0, -2).every(r => r.trades === 0 && r.left === 1)).toBe(true);
    expect(rules.some(r => r.bucket === "unresolved")).toBe(false);
  });
});

describe("cuesFor", () => {
  const rules = rulesFor(report({ unflagged: { usd: 1, trades: 1 }, routing: { usd: 1, trades: 1 } }));

  it("waits for data that has not arrived", () => {
    const cues = cuesFor({ pool: 900 }, []);
    expect(cues.pool).toBe(900);
    expect(cues.trades).toBe(Infinity);
    expect(cues.end).toBe(Infinity);
  });

  it("keeps every part in order for fast, slow and cached runs", () => {
    for (const arrived of [{ pool: 0, trades: 0, report: 0 }, { pool: 400, trades: 1_200, report: 5_000 }, { pool: 900, trades: 9_000, report: 40_000 }]) {
      const c = cuesFor(arrived, rules);
      const order = [c.pool, c.trades, c.open, ...c.rules, c.split, c.verdict, c.end];
      expect(order).toEqual([...order].sort((a, b) => a - b));
      expect(c.rules[0]).toBeGreaterThan(arrived.report);
    }
  });
});

describe("discsFor", () => {
  const shares = [{ group: "real", share: .12 }, { group: "manufactured", share: .86 }, { group: "mechanical", share: .02 }] as const;

  it.each([[1200, 420], [760, 300], [354, 330]])("fits discs and labels inside %i by %i without overlap", (w, h) => {
    const discs = discsFor(shares, { x: 10, y: 100, w, h });
    for (const d of discs) {
      expect(d.x - d.r).toBeGreaterThanOrEqual(10);
      expect(d.x + d.r).toBeLessThanOrEqual(10 + w);
      expect(d.y - d.r).toBeGreaterThanOrEqual(99);
      expect(d.y + d.r + 60).toBeLessThanOrEqual(101 + h);
    }
    for (const a of discs) for (const b of discs) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.r + b.r);
    expect(discs.find(d => d.group === "manufactured")!.r).toBeGreaterThan(discs.find(d => d.group === "real")!.r);
  });
});
