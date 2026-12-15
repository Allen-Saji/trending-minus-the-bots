import Link from "next/link";
import ranking from "@/data/trending.json";
import { duration, GROUP_LABEL, GROUPS, percent, usd } from "@/report/format";
import { Arrow } from "./controls";

const taken = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });

function Move({ from, to }: { from: number; to: number }) {
  if (from === to) return <span className="move">Same</span>;
  return <span className="move" data-up={to < from}>{to < from ? "Up" : "Down"} {Math.abs(from - to)}</span>;
}

/** CoinGecko's trending Solana pools, ordered by likely real volume in the last snapshot. */
export function Trending() {
  const { window, pools } = ranking;
  return (
    <section className="wrap block-section" id="trending">
      <h2>Trending, re-ranked<span>.</span></h2>
      <p>
        CoinGecko&apos;s trending Solana pools, ordered by likely real volume. Snapshot of {duration(window.to - window.from)} ending{" "}
        {taken.format(window.to * 1000)} UTC. Open a pool for a live report.
      </p>
      <ul className="keys">{GROUPS.map(g => <li key={g} data-group={g}>{GROUP_LABEL[g]}</li>)}</ul>
      <ol className="ranking">
        {pools.map(p => (
          <li key={p.address}>
            <Link href={`/pool/${p.address}`} prefetch={false}>
              <b className="rank">{p.organicRank}</b>
              <span className="name">{p.name}<small>CoinGecko #{p.officialRank}</small></span>
              <Move from={p.officialRank} to={p.organicRank}/>
              <span className="share" role="img" aria-label={GROUPS.filter(g => p.usd[g] > 0).map(g => `${GROUP_LABEL[g]} ${percent(p.usd[g], p.totalUsd)}`).join(", ")}>
                {GROUPS.filter(g => p.usd[g] > 0).map(g => <i key={g} data-group={g} style={{ flexGrow: p.usd[g] / p.totalUsd }}/>)}
              </span>
              <span className="amount">{usd(p.usd.real)}<small>of {usd(p.totalUsd)} looks real</small></span>
              <Arrow/>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
