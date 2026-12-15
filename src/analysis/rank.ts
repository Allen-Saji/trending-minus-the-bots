import type { Bucket } from "./analyze-pool";

/** Below this share of USD volume attributed to a trader or route, a pool's position is marked uncertain. */
export const LOW_COVERAGE = 0.8;

const MECHANICAL: Bucket[] = ["arbitrage", "marketMaking", "routing", "possibleSandwich"];
const MANIPULATION: Bucket[] = ["suspectedWash", "coordinatedFleet", "makerPadding"];

export interface RankInput {
  address: string;
  name: string;
  officialRank: number;
  rows: readonly { bucket: Bucket; volumeUsd: number }[];
}

export interface RankedPool {
  address: string;
  name: string;
  officialRank: number;
  organicRank: number;
  totalUsd: number;
  /** Attributed trades that matched no rule. */
  organicUsd: number;
  /** Trades that could not be attributed. Counted toward the rank, shown separately. */
  unverifiedUsd: number;
  /** Arbitrage, routing and possible sandwiches: real activity, not demand for the token. */
  mechanicalUsd: number;
  /** Suspected wash trading, coordinated fleets and padding. */
  manipulationUsd: number;
  /** (organic + unverified) / total, or null without trades. */
  notFlaggedShare: number | null;
  trades: { total: number; organic: number; mechanical: number; manipulation: number; unverified: number };
  lowCoverage: boolean;
}

function sum(rows: RankInput["rows"], buckets: Bucket[]) {
  return rows.reduce((a, r) => (buckets.includes(r.bucket) ? a + r.volumeUsd : a), 0);
}

function count(rows: RankInput["rows"], buckets: Bucket[]) {
  return rows.filter(r => buckets.includes(r.bucket)).length;
}

/**
 * Re-rank by USD volume that no rule flagged. Volume is only removed on evidence:
 * unattributed trades stay in the score and are disclosed as unverified.
 */
export function rankPools(pools: readonly RankInput[]): RankedPool[] {
  const scored = pools.map(p => {
    const totalUsd = p.rows.reduce((a, r) => a + r.volumeUsd, 0);
    const organicUsd = sum(p.rows, ["unflagged"]);
    const unverifiedUsd = sum(p.rows, ["unresolved"]);
    const notFlagged = organicUsd + unverifiedUsd;
    return {
      address: p.address, name: p.name, officialRank: p.officialRank, organicRank: 0,
      totalUsd, organicUsd, unverifiedUsd,
      mechanicalUsd: sum(p.rows, MECHANICAL),
      manipulationUsd: sum(p.rows, MANIPULATION),
      notFlaggedShare: totalUsd > 0 ? notFlagged / totalUsd : null,
      trades: {
        total: p.rows.length,
        organic: count(p.rows, ["unflagged"]),
        mechanical: count(p.rows, MECHANICAL),
        manipulation: count(p.rows, MANIPULATION),
        unverified: count(p.rows, ["unresolved"]),
      },
      lowCoverage: totalUsd > 0 && unverifiedUsd / totalUsd > 1 - LOW_COVERAGE,
    };
  });
  const score = (p: RankedPool) => p.organicUsd + p.unverifiedUsd;
  scored.sort((a, b) => score(b) - score(a) || a.officialRank - b.officialRank);
  return scored.map((p, i) => ({ ...p, organicRank: i + 1 }));
}
