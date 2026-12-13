import fc from "fast-check";
import { expect, it } from "vitest";
import type { Bucket } from "./analyze-pool";
import { rankPools } from "./rank";

const pool = (name: string, officialRank: number, rows: [Bucket, number][]) => ({
  address: name, name, officialRank, rows: rows.map(([bucket, volumeUsd]) => ({ bucket, volumeUsd })),
});

it("moves a pool down when most of its volume is flagged", () => {
  const ranked = rankPools([
    pool("botted", 1, [["suspectedWash", 900], ["unflagged", 100]]),
    pool("quiet", 2, [["unflagged", 300]]),
  ]);
  expect(ranked.map(p => [p.name, p.organicRank])).toEqual([["quiet", 1], ["botted", 2]]);
  expect(ranked[1]).toMatchObject({ manipulationUsd: 900, organicUsd: 100, notFlaggedShare: 0.1 });
});

it("never removes unattributed volume, but discloses it and marks low coverage", () => {
  const [p] = rankPools([pool("unknown", 1, [["unresolved", 500], ["unflagged", 100]])]);
  expect(p).toMatchObject({ unverifiedUsd: 500, notFlaggedShare: 1, lowCoverage: true });
});

it("keeps the official order on ties and ranks pools without trades last", () => {
  const ranked = rankPools([pool("empty", 1, []), pool("b", 3, [["unflagged", 10]]), pool("a", 2, [["unflagged", 10]])]);
  expect(ranked.map(p => p.name)).toEqual(["a", "b", "empty"]);
  expect(ranked[2].notFlaggedShare).toBeNull();
});

it("splits every dollar into exactly one group", () => {
  const buckets: Bucket[] = ["arbitrage", "routing", "possibleSandwich", "suspectedWash", "makerPadding", "unflagged", "unresolved"];
  fc.assert(fc.property(fc.array(fc.tuple(fc.constantFrom(...buckets), fc.integer({ min: 0, max: 10_000 }))), rows => {
    const [p] = rankPools([pool("x", 1, rows)]);
    expect(p.organicUsd + p.unverifiedUsd + p.mechanicalUsd + p.manipulationUsd).toBe(p.totalUsd);
    expect(p.trades.organic + p.trades.unverified + p.trades.mechanical + p.trades.manipulation).toBe(p.trades.total);
  }));
});
