import { BUCKETS } from "@/report/format";
import { discsFor, groupAt, type Cues, type Disc, type Rule } from "@/report/story";
import type { Group, TraceDot } from "@/report/types";

export type Dot = { at: number; usd: number; wallet: number; bucket: number; group: Group; rank: number; of: number; firstOfWallet: boolean };

const INK = "250,249,245";
const ORANGE = "255,119,63";
/** The dark theme colors as RGB. The stage is dark in both themes. */
const RGB: Record<Group, string> = {
  real: "61,139,234", manufactured: "226,70,40", mechanical: "208,164,34", sandwich: "160,110,232", unresolved: "133,132,126",
};
const TAU = Math.PI * 2;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const LINKED = new Set(["coordinatedFleet", "suspectedWash"].map(b => BUCKETS.indexOf(b as (typeof BUCKETS)[number])));
const UNFLAGGED = BUCKETS.indexOf("unflagged");

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const out = (v: number) => 1 - (1 - clamp(v)) ** 3;
const inOut = (v: number) => { const c = clamp(v); return c < .5 ? 4 * c ** 3 : 1 - (2 - 2 * c) ** 3 / 2; };
/** Repeatable noise, so a frame always draws the same way. */
const noise = (i: number, salt = 0) => { const v = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453; return v - Math.floor(v); };

/** Give every trade a seat in its group's disc, with each wallet's trades next to each other. */
export function seatDots(trace: readonly TraceDot[]): Dot[] {
  const dots = trace.map(([at, usd, , wallet, bucket]) => ({ at, usd, wallet, bucket, group: groupAt(bucket), rank: 0, of: 0, firstOfWallet: false }));
  for (const group of new Set(dots.map(d => d.group))) {
    const members = dots.filter(d => d.group === group).sort((a, b) => a.bucket - b.bucket || a.wallet - b.wallet || a.at - b.at);
    members.forEach((d, i) => {
      d.rank = i;
      d.of = members.length;
      d.firstOfWallet = members[i - 1]?.wallet !== d.wallet;
    });
  }
  return dots;
}

/** Trades as they arrive, before anyone knows who made them. */
export const looseDots = (dots: readonly [number, number, 0 | 1][]): Dot[] =>
  dots.map(([at, usd]) => ({ at, usd, wallet: 0, bucket: UNFLAGGED, group: "real", rank: 0, of: 0, firstOfWallet: false }));

export interface SceneState {
  now: number;
  cues: Cues;
  /** How far the reader has gone through the transactions, 0 to 1. */
  scan: number;
  dots: readonly Dot[];
  rules: readonly Rule[];
  shares: readonly { group: Group; share: number }[];
}

export interface Box { x: number; y: number; w: number; h: number }

/** The part of the stage the dots may use. The text sits above it and the ticker below. */
export function plotBox(w: number, h: number): Box {
  const side = w < 620 ? 18 : 56;
  const top = w < 620 ? 218 : 236;
  return { x: side, y: top, w: w - 2 * side, h: h - top - 74 };
}

function scale(dots: readonly Dot[], box: Box) {
  const top = Math.log10(Math.max(100, ...dots.map(d => d.usd)) * 1.3);
  const y = (usd: number) => box.y + box.h - clamp((Math.log10(Math.max(.1, usd)) + 1) / (top + 1)) * box.h;
  return { y, ticks: [1, 10, 100, 1_000, 10_000, 100_000].filter(v => Math.log10(v) < top) };
}

const size = (usd: number, w: number) => Math.min(w < 620 ? 7 : 11, 1.5 + Math.sqrt(Math.max(0, usd)) / (w < 620 ? 9 : 6.5));

function drawIdle(ctx: CanvasRenderingContext2D, w: number, h: number, { now, cues }: SceneState) {
  const leaving = out((now - cues.trades) / 700);
  if (leaving >= 1) return;
  const locked = out((now - cues.pool) / 650);
  const cx = w / 2;
  const cy = plotBox(w, h).y + plotBox(w, h).h / 2;
  for (let i = 0; i < 170; i++) {
    const angle = noise(i) * TAU + now / (9_000 + noise(i, 2) * 9_000);
    const reach = (.08 + noise(i, 1) * .6) * w * (1 - locked * .55) * (1 + leaving * 1.4);
    ctx.fillStyle = `rgba(${INK},${(.1 + noise(i, 3) * .34) * (1 - leaving)})`;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(angle) * reach, cy + Math.sin(angle) * reach * .42, 1 + noise(i, 4) * 1.7, 0, TAU);
    ctx.fill();
  }
  // Four corners close in on the pool once it is found.
  const half = (1 - locked) * 120 + 74 + Math.sin(now / 260) * 5 * (1 - locked);
  ctx.strokeStyle = `rgba(${ORANGE},${(1 - leaving) * (.4 + locked * .6)})`;
  ctx.lineWidth = 3;
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    ctx.beginPath();
    ctx.moveTo(cx + sx * half, cy + sy * (half - 24));
    ctx.lineTo(cx + sx * half, cy + sy * half);
    ctx.lineTo(cx + sx * (half - 24), cy + sy * half);
    ctx.stroke();
  }
}

function drawAxis(ctx: CanvasRenderingContext2D, box: Box, ticks: number[], y: (usd: number) => number, alpha: number, font: string) {
  if (alpha <= 0) return;
  ctx.font = `500 12px ${font}`;
  ctx.lineWidth = 1;
  for (const tick of ticks) {
    ctx.strokeStyle = `rgba(${INK},${.09 * alpha})`;
    ctx.beginPath();
    ctx.moveTo(box.x, y(tick));
    ctx.lineTo(box.x + box.w, y(tick));
    ctx.stroke();
    ctx.fillStyle = `rgba(${INK},${.5 * alpha})`;
    ctx.fillText(tick >= 1_000 ? `$${tick / 1_000}K` : `$${tick}`, box.x, y(tick) - 5);
  }
}

/** Draw one moment of the analysis. The same state always gives the same picture. */
export function drawScene(ctx: CanvasRenderingContext2D, w: number, h: number, state: SceneState, font = "monospace") {
  const { now, cues, dots, rules, scan } = state;
  ctx.clearRect(0, 0, w, h);
  drawIdle(ctx, w, h, state);
  if (now < cues.trades) return;

  const box = plotBox(w, h);
  const { y, ticks } = scale(dots, box);
  const splitting = now >= cues.split;
  drawAxis(ctx, box, ticks, y, out((now - cues.trades) / 600) * (1 - out((now - cues.split) / 400)), font);

  const discs = new Map<Group, Disc>(splitting ? discsFor(state.shares, box).map(d => [d.group, d]) : []);
  const ruleOf = new Map(rules.map((r, i) => [BUCKETS.indexOf(r.bucket), cues.rules[i]]));
  const beam = now >= cues.open ? scan : 0;
  const latest = rules.findLastIndex((r, i) => now >= cues.rules[i] && r.trades > 0);
  const focus = latest < 0 || splitting ? -1 : BUCKETS.indexOf(rules[latest].bucket);

  const placed = dots.map((d, i) => {
    const homeX = box.x + 34 + d.at * (box.w - 44);
    const homeY = y(d.usd);
    const enter = out((now - cues.trades - d.at * 1_100 - noise(i) * 260) / 620);
    let px = homeX;
    let py = homeY - (1 - enter) * (homeY + 40);
    let pr = size(d.usd, w);
    const disc = discs.get(d.group);
    if (disc) {
      const move = inOut((now - cues.split - noise(i, 5) * 380) / 900);
      const turn = d.group === "manufactured" ? now / 5_200 : now / 16_000;
      const angle = d.rank * GOLDEN + turn;
      const reach = disc.r * Math.sqrt((d.rank + .5) / d.of);
      // A slight arc on the way reads as sorting, not as a jump cut.
      const lift = Math.sin(move * Math.PI) * 46 * (noise(i, 6) - .5);
      px += (disc.x + Math.cos(angle) * reach - homeX) * move;
      py += (disc.y + Math.sin(angle) * reach - homeY) * move + lift;
      const seat = Math.min(pr, Math.max(1.3, disc.r / Math.sqrt(d.of) * .86));
      pr += (seat - pr) * move;
    }
    return { d, px, py, pr, enter };
  });

  // Join trades from the same source while their rule has the floor, then keep the thread into the disc.
  for (const bucket of LINKED) {
    const at = ruleOf.get(bucket);
    if (at === undefined || now < at) continue;
    const members = placed.filter(p => p.d.bucket === bucket);
    if (members.length < 2) continue;
    const fade = 1 - out((now - at - 500) / 900);
    const merge = inOut((now - cues.split - 300) / 900);
    const reach = Math.ceil(members.length * out((now - at) / 620));
    if (merge < 1) {
      ctx.strokeStyle = `rgba(${RGB.manufactured},${(.1 + fade * .5) * (1 - merge)})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      members.slice(0, reach).forEach((p, i) => { if (i) ctx.lineTo(p.px, p.py); else ctx.moveTo(p.px, p.py); });
      ctx.stroke();
    }
    const disc = discs.get("manufactured");
    if (disc && merge > 0 && BUCKETS[bucket] === "coordinatedFleet") {
      ctx.strokeStyle = `rgba(${RGB.manufactured},${.5 * merge})`;
      ctx.beginPath();
      for (const p of members) if (p.d.firstOfWallet) { ctx.moveTo(disc.x, disc.y); ctx.lineTo(p.px, p.py); }
      ctx.stroke();
    }
  }

  for (const { d, px, py, pr, enter } of placed) {
    if (enter <= 0) continue;
    const read = d.at <= beam;
    const at = d.bucket === UNFLAGGED ? cues.split : ruleOf.get(d.bucket) ?? Infinity;
    const named = now >= at + d.at * 260;
    const since = now - at - d.at * 260;
    const calm = named || focus < 0 ? 1 : .42;
    const rgb = named ? RGB[d.group] : INK;
    if (named && since < 620 && !splitting) {
      ctx.strokeStyle = `rgba(${rgb},${1 - since / 620})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(px, py, pr + out(since / 620) * 16, 0, TAU);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, TAU);
    if (named || read) {
      ctx.fillStyle = named && since < 160 ? `rgba(${INK},1)` : `rgba(${rgb},${(named ? .9 : .72) * enter * calm})`;
      ctx.fill();
    } else {
      ctx.strokeStyle = `rgba(${INK},${.72 * enter})`;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  }

  // The reading beam, with a short trail behind it.
  const beamAlpha = out((now - cues.open) / 300) * (1 - out((now - (cues.rules[0] ?? cues.split)) / 250));
  if (beamAlpha > 0) {
    const bx = box.x + 34 + beam * (box.w - 44);
    const trail = ctx.createLinearGradient(bx - 130, 0, bx, 0);
    trail.addColorStop(0, `rgba(${ORANGE},0)`);
    trail.addColorStop(1, `rgba(${ORANGE},${.26 * beamAlpha})`);
    ctx.fillStyle = trail;
    ctx.fillRect(Math.max(0, bx - 130), box.y - 14, Math.min(130, bx), box.h + 28);
    ctx.fillStyle = `rgba(${ORANGE},${beamAlpha})`;
    ctx.fillRect(bx - 1.5, box.y - 14, 3, box.h + 28);
  }

  // One soft wash of color when a rule takes a large share of the volume.
  if (latest >= 0 && !splitting) {
    const rule = rules[latest];
    const before = latest ? rules[latest - 1].left : 1;
    const since = (now - cues.rules[latest]) / 520;
    if (before - rule.left > .2 && since < 1) {
      ctx.fillStyle = `rgba(${RGB[groupAt(BUCKETS.indexOf(rule.bucket))]},${.2 * (1 - out(since))})`;
      ctx.fillRect(0, 0, w, h);
    }
  }
}
