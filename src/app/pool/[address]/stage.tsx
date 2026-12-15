"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { BUCKET_LABEL, count, dexName, duration, GROUP_LABEL, GROUP_OF, percent, usd } from "@/report/format";
import { discsFor, type Cues, type Rule } from "@/report/story";
import type { Group, PoolFacts } from "@/report/types";
import { drawScene, plotBox, type Dot } from "./scene";

export interface StageProps {
  now: number;
  cues: Cues;
  scan: number;
  pool: PoolFacts | null;
  minutes: number;
  trades: { total: number; usd: number; dots: readonly Dot[] } | null;
  opened: number;
  signatures: readonly string[];
  suspects: { kind: "circular" | "group"; wallets: number } | null;
  rules: readonly Rule[];
  shares: readonly { group: Group; share: number }[];
  headline: string;
  children?: React.ReactNode;
}

const ease = (v: number) => 1 - (1 - Math.min(1, Math.max(0, v))) ** 3;
const finds = ({ bucket, trades, wallets, usd: value }: Rule) =>
  [bucket === "coordinatedFleet" && count(wallets, "wallet"), count(trades, "trade"), usd(value)].filter(Boolean).join(", ");

/** What the stage says at this moment. Every number comes from the run itself. */
function lines(p: StageProps): { title: string; detail: string; group?: Group } {
  const { now, cues, pool, trades, rules } = p;
  if (now >= cues.verdict) return { title: p.headline, detail: "Opening the full report" };
  if (now >= cues.split) return { title: "Take the bots out", detail: "Every trade moves to the group it belongs to." };
  const i = cues.rules.findLastIndex(at => now >= at);
  if (i >= 0) {
    const rule = rules[i];
    if (!rule.trades) return { title: rule.question, detail: "None here" };
    return { title: rule.question, detail: `${BUCKET_LABEL[rule.bucket]}: ${finds(rule)}`, group: GROUP_OF[rule.bucket] };
  }
  if (now >= cues.open && trades) {
    if (p.suspects) {
      return p.suspects.kind === "group"
        ? { title: "These wallets move alike", detail: `Pulling the past trades of wallets in a group of ${p.suspects.wallets}.` }
        : { title: "Someone is going in circles", detail: `Pulling the past trades of ${count(p.suspects.wallets, "wallet")}.` };
    }
    const titles = ["Who is behind them?", "Who signed each one?", "Who paid the fees?", "Which app sent it?"];
    return {
      title: titles[Math.floor((now - cues.open) / 2_600) % titles.length],
      detail: p.opened ? `${count(p.opened, "transaction")} opened on Solana` : "Opening each one on Solana",
    };
  }
  if (now >= cues.trades && trades) {
    const shown = ease((now - cues.trades) / 1_500);
    return {
      title: `${Math.round(trades.total * shown).toLocaleString("en-US")} trades`,
      detail: `${usd(trades.usd * shown)} in ${duration(p.minutes * 60)}. Every dot is one trade. Higher is bigger.`,
    };
  }
  if (now >= cues.pool && pool) {
    const change = pool.priceChange24hPct;
    const facts = [
      pool.volume24hUsd !== null && `${usd(pool.volume24hUsd)} traded in 24 hours. How much of it is real?`,
      `Collecting every trade from the last ${duration(p.minutes * 60)}`,
      pool.reserveUsd !== null && `${usd(pool.reserveUsd)} sits in this ${dexName(pool.dex)} pool`,
      change !== null && `Price ${change < 0 ? "down" : "up"} ${Math.abs(change).toFixed(1)}% in 24 hours`,
    ].filter(fact => fact !== false);
    return { title: pool.name, detail: facts[Math.floor((now - cues.pool) / 2_000) % facts.length] };
  }
  return { title: "Finding the pool", detail: "Asking CoinGecko what trades here" };
}

/** The share that still looks real, sliding down as each rule takes its part. */
function leftAt({ now, cues, rules }: StageProps): number {
  const i = cues.rules.findLastIndex(at => now >= at);
  if (i < 0) return 1;
  const from = i ? rules[i - 1].left : 1;
  return from + (rules[i].left - from) * ease((now - cues.rules[i] - 120) / 620);
}

/** One moment of the analysis. It holds no clock, so the site and the demo video play the same thing. */
export function Stage(props: StageProps) {
  const { now, cues, rules, signatures } = props;
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useLayoutEffect(() => {
    const el = frame.current!;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    // On a short screen the search box pushes the stage below the fold.
    if (el.getBoundingClientRect().bottom > window.innerHeight) el.scrollIntoView({ block: "end", behavior: "smooth" });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const el = canvas.current!;
    const ctx = el.getContext("2d");
    if (!ctx || !size.w) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const [w, h] = [Math.round(size.w * ratio), Math.round(size.h * ratio)];
    if (el.width !== w) el.width = w;
    if (el.height !== h) el.height = h;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    drawScene(ctx, size.w, size.h, { ...props, dots: props.trades?.dots ?? [] }, getComputedStyle(el).fontFamily);
  });

  const { title, detail, group } = lines(props);
  const counting = now >= (cues.rules[0] ?? Infinity) - 300;
  const left = leftAt(props);
  const hits = rules.filter((r, i) => r.trades > 0 && now >= cues.rules[i] + 250);
  const discs = now >= cues.split + 700 && size.w ? discsFor(props.shares, plotBox(size.w, size.h)) : [];
  return (
    <div className="stage" ref={frame} data-ending={now >= cues.end - 350}>
      <canvas ref={canvas} aria-hidden="true"/>
      {now >= cues.pool && now < cues.trades + 500 && props.pool?.token.imageUrl?.startsWith("https://") && (
        // A plain img: the address comes from CoinGecko and the size is fixed in CSS.
        // eslint-disable-next-line @next/next/no-img-element
        <img className="target" src={props.pool.token.imageUrl} alt="" data-leaving={now >= cues.trades}
          style={size.h ? { top: plotBox(size.w, size.h).y + plotBox(size.w, size.h).h / 2 } : undefined}/>
      )}
      <div className="say" data-verdict={now >= cues.verdict}>
        <h1 key={title.replace(/[\d,]+/, "")}>{title}</h1>
        <p data-group={group} data-found={group !== undefined}>{detail}</p>
      </div>
      {counting && (
        <p className="left" aria-hidden="true"><b>{percent(left, 1)}</b> still looks real</p>
      )}
      {discs.map(d => (
        <p key={d.group} className="disc" data-group={d.group} aria-hidden="true" style={{ left: d.x, top: d.y + d.r + 12 }}>
          <b>{percent(d.share, 1)}</b>{GROUP_LABEL[d.group]}
        </p>
      ))}
      <div className="ticker" aria-hidden="true">
        {hits.length > 0
          ? hits.slice(-4).map(r => <span key={r.bucket} data-group={GROUP_OF[r.bucket]}>minus {usd(r.usd)} {BUCKET_LABEL[r.bucket].toLowerCase()}</span>)
          : now >= cues.open && now < cues.split && signatures.length > 0 && <code>{signatures[Math.floor(now / 110) % signatures.length]}</code>}
      </div>
      {props.children}
    </div>
  );
}
