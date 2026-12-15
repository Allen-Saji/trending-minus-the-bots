"use client";

import { useState } from "react";
import { count, GROUP_LABEL, GROUPS, price, usd } from "@/report/format";
import type { TimelineSlot } from "@/report/types";

const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** The next round number at or above the tallest column. */
function niceMax(value: number) {
  const unit = 10 ** Math.floor(Math.log10(value || 1));
  return unit * [1, 2, 2.5, 5, 10].find(step => step * unit >= value)!;
}

export function Timeline({ slots, seconds }: { slots: TimelineSlot[]; seconds: number }) {
  const [active, setActive] = useState<number | null>(null);
  const totals = slots.map(s => GROUPS.reduce((a, g) => a + s[g], 0));
  const max = niceMax(Math.max(...totals));
  const used = GROUPS.filter(g => slots.some(s => s[g] > 0));
  const slot = active === null ? null : slots[active];
  const width = (seconds * 1000) / slots.length;
  return (
    <figure className="timeline">
      <ul className="keys">{used.map(g => <li key={g} data-group={g}>{GROUP_LABEL[g]}</li>)}</ul>
      <div className="plot" onPointerLeave={() => setActive(null)}>
        <span className="gridline" style={{ bottom: "100%" }}><b>{usd(max)}</b></span>
        <span className="gridline" style={{ bottom: "50%" }}><b>{usd(max / 2)}</b></span>
        {slots.map((s, i) => (
          <button key={s.from} type="button" data-active={active === i}
            aria-label={`${clock(s.from)}: ${usd(totals[i])} in ${count(s.trades, "trade")}. ${used.map(g => `${GROUP_LABEL[g]} ${usd(s[g])}`).join(", ")}`}
            onPointerEnter={() => setActive(i)} onFocus={() => setActive(i)} onBlur={() => setActive(null)} onClick={() => setActive(i)}>
            {used.filter(g => s[g] > 0).map(g => <i key={g} data-group={g} style={{ height: `${(s[g] / max) * 100}%` }}/>)}
          </button>
        ))}
        {slot && active !== null && (
          <div className="tip" data-side={active > slots.length / 2 ? "left" : "right"} style={{ left: `${((active + 0.5) / slots.length) * 100}%` }}>
            <b>{clock(slot.from)} to {clock(slot.from + width)}</b>
            {used.map(g => <p key={g} data-group={g}><b>{usd(slot[g])}</b> {GROUP_LABEL[g]}</p>)}
            <small>{count(slot.trades, "trade")}{slot.priceUsd !== null && `, price ${price(slot.priceUsd)}`}</small>
          </div>
        )}
      </div>
      <div className="axis"><span>{clock(slots[0].from)}</span><span>{clock(slots[slots.length >> 1].from)}</span><span>{clock(slots.at(-1)!.from + width)}</span></div>
    </figure>
  );
}

export function PriceLine({ slots }: { slots: TimelineSlot[] }) {
  const points = slots.flatMap((s, i) => s.priceUsd === null ? [] : [{ i, value: s.priceUsd }]);
  if (points.length < 3) return null;
  const low = Math.min(...points.map(p => p.value)), high = Math.max(...points.map(p => p.value));
  const x = (i: number) => ((i + 0.5) / slots.length) * 1000;
  const y = (v: number) => high === low ? 40 : 74 - ((v - low) / (high - low)) * 68;
  const move = (points.at(-1)!.value / points[0].value - 1) * 100;
  return (
    <figure className="price">
      <figcaption>
        <b>Price in the same period</b>
        <span>{price(points[0].value)} to {price(points.at(-1)!.value)} ({move > 0 ? "+" : ""}{move.toFixed(1)}%)</span>
      </figcaption>
      <svg viewBox="0 0 1000 80" preserveAspectRatio="none" role="img" aria-label={`Price moved ${move.toFixed(1)}% over the window, between ${price(low)} and ${price(high)}`}>
        <polyline points={points.map(p => `${x(p.i)},${y(p.value)}`).join(" ")} vectorEffect="non-scaling-stroke"/>
      </svg>
      <p>Low {price(low)}, high {price(high)}</p>
    </figure>
  );
}
