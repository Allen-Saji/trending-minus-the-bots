import { BUCKETS, GROUP_OF } from "./format";
import type { Bucket, Group, PoolReport } from "./types";

/** One question the analysis asks, in the order the live view plays them. */
export interface Rule {
  bucket: Bucket;
  question: string;
  trades: number;
  usd: number;
  wallets: number;
  /** Share of volume this rule took, 0 to 1. */
  share: number;
  /** Share of volume that still looks real once this rule has run, 0 to 1. */
  left: number;
}

/** When each part of the live view starts, in milliseconds. Parts that still wait for data are Infinity. */
export interface Cues {
  pool: number;
  trades: number;
  open: number;
  rules: number[];
  split: number;
  verdict: number;
  end: number;
}

const QUESTIONS: Record<Exclude<Bucket, "unflagged">, string> = {
  routing: "Just passing through?",
  arbitrage: "Back where it started?",
  marketMaking: "A bot on both sides?",
  possibleSandwich: "Wrapped around a victim?",
  makerPadding: "A burst of tiny buys?",
  suspectedWash: "One wallet, in circles?",
  coordinatedFleet: "Many wallets, one hand?",
  unresolved: "Anyone we cannot name?",
};

const HIT_MS = 1_500;
const MISS_MS = 420;
/** Finds below 1% of volume pass quickly. */
const SMALL_MS = 640;

/** Rules that found nothing go first. The largest find goes last, so the number drops hardest at the end. */
export function rulesFor(report: Pick<PoolReport, "buckets" | "total" | "findings">): Rule[] {
  const found = BUCKETS.filter(bucket => bucket !== "unflagged" && (bucket !== "unresolved" || report.buckets.unresolved.trades > 0))
    .map(bucket => ({ bucket, ...report.buckets[bucket] }))
    .sort((a, b) => Number(a.trades > 0) - Number(b.trades > 0) || a.usd - b.usd);
  let left = report.total.usd;
  return found.map(({ bucket, trades, usd }) => {
    left -= usd;
    return {
      bucket, trades, usd, share: report.total.usd ? usd / report.total.usd : 0,
      wallets: report.findings.find(f => f.kind === bucket)?.walletCount ?? 0, question: QUESTIONS[bucket as keyof typeof QUESTIONS],
      left: report.total.usd ? Math.max(0, left / report.total.usd) : 0,
    };
  });
}

/** Hold each part long enough to read, and never start one before its data is here. */
export function cuesFor(arrived: { pool?: number; trades?: number; report?: number }, rules: readonly Rule[]): Cues {
  const pool = Math.max(arrived.pool ?? Infinity, 700);
  const trades = Math.max(arrived.trades ?? Infinity, pool + 1_500);
  const open = trades + 2_000;
  let at = Math.max((arrived.report ?? Infinity) + 600, open + 2_300);
  const starts = rules.map(rule => {
    const start = at;
    at += !rule.trades ? MISS_MS : rule.share < .01 ? SMALL_MS : HIT_MS;
    return start;
  });
  const split = at + 250;
  const verdict = split + 1_300;
  return { pool, trades, open, rules: starts, split, verdict, end: verdict + 2_600 };
}

export interface Disc {
  group: Group;
  share: number;
  x: number;
  y: number;
  r: number;
}

const MIN_RADIUS = 10;

/** One disc per group, area in line with its share of volume. Narrow screens put the largest on its own row. */
export function discsFor(shares: readonly { group: Group; share: number }[], box: { x: number; y: number; w: number; h: number }): Disc[] {
  const narrow = box.w < 620 && shares.length > 2;
  const largest = [...shares].sort((a, b) => b.share - a.share)[0];
  const rows = narrow ? [[largest], shares.filter(s => s !== largest)] : [shares];
  const label = narrow ? 92 : 150;
  const rowHeight = box.h / rows.length;
  const radius = (share: number, scale: number) => Math.max(MIN_RADIUS, scale * Math.sqrt(share));
  const width = (row: typeof shares, scale: number) => row.reduce((a, s) => a + Math.max(label, 2 * radius(s.share, scale) + 24), 0);

  let scale = box.h / 2;
  while (scale > MIN_RADIUS && rows.some(row => width(row, scale) > box.w || row.some(s => 2 * radius(s.share, scale) > rowHeight - 64))) scale *= 0.97;

  return rows.flatMap((row, i) => {
    let x = box.x + (box.w - width(row, scale)) / 2;
    return row.map(({ group, share }) => {
      const r = radius(share, scale);
      const cell = Math.max(label, 2 * r + 24);
      x += cell;
      return { group, share, r, x: x - cell / 2, y: box.y + rowHeight * i + (rowHeight - 64) / 2 };
    });
  });
}

export function sharesOf(report: Pick<PoolReport, "groups" | "total">): { group: Group; share: number }[] {
  return (Object.keys(report.groups) as Group[]).filter(g => report.groups[g].trades > 0)
    .map(group => ({ group, share: report.total.usd ? report.groups[group].usd / report.total.usd : 0 }));
}

export const groupAt = (bucket: number): Group => GROUP_OF[BUCKETS[bucket]];
