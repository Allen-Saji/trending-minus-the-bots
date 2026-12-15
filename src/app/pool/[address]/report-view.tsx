"use client";

import Image from "next/image";
import { useState } from "react";
import {
  BUCKET_LABEL, count, duration, GROUP_HINT, GROUP_LABEL, GROUP_OF, GROUPS, percent, price, short, usd, dexName,
} from "@/report/format";
import type { Bucket, PoolReport } from "@/report/types";
import { PriceLine, Timeline } from "./timeline";

const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const solscan = (kind: "tx" | "account" | "token", id: string) => `https://solscan.io/${kind}/${id}`;

function age(createdAt: string | null, now: string) {
  if (!createdAt) return null;
  const hours = (Date.parse(now) - Date.parse(createdAt)) / 3_600_000;
  if (hours < 1) return "under an hour old";
  if (hours < 48) return `${count(Math.round(hours), "hour")} old`;
  return `${count(Math.round(hours / 24), "day")} old`;
}

function Out({ href, children }: { href: string; children: React.ReactNode }) {
  return <a className="out" href={href} target="_blank" rel="noreferrer">{children}</a>;
}

function Kind({ bucket }: { bucket: Bucket }) {
  return <span className="kind" data-group={GROUP_OF[bucket]}>{BUCKET_LABEL[bucket]}</span>;
}

function Facts({ report: { pool, generatedAt, fromToken } }: { report: PoolReport }) {
  const change = pool.priceChange24hPct;
  const facts = [
    ["Price", pool.priceUsd === null ? "Unknown" : price(pool.priceUsd)],
    ["24h change", change === null ? "Unknown" : `${change > 0 ? "+" : ""}${change.toFixed(1)}%`],
    ["24h volume", pool.volume24hUsd === null ? "Unknown" : usd(pool.volume24hUsd)],
    ["Liquidity", pool.reserveUsd === null ? "Unknown" : usd(pool.reserveUsd)],
    ["Fully diluted value", pool.fdvUsd === null ? "Unknown" : usd(pool.fdvUsd)],
  ];
  return (
    <section className="identity">
      <div>
        {pool.token.imageUrl?.startsWith("https://") && <Image src={pool.token.imageUrl} alt="" width={64} height={64} unoptimized/>}
        <div>
          <h1>{pool.name}</h1>
          <p>
            {[pool.token.name, dexName(pool.dex), age(pool.createdAt, generatedAt)].filter(Boolean).join(", ")}
            {fromToken && ". You pasted a token, so this is its busiest pool."}
          </p>
          <p className="links">
            <Out href={solscan("account", pool.address)}>Pool {short(pool.address)}</Out>
            <Out href={solscan("token", pool.token.address)}>Token {short(pool.token.address)}</Out>
            <Out href={`https://www.geckoterminal.com/solana/pools/${pool.address}`}>GeckoTerminal</Out>
          </p>
        </div>
      </div>
      <dl>{facts.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
    </section>
  );
}

function Verdict({ report, onReplay }: { report: PoolReport; onReplay?: () => void }) {
  const { groups, total, verdict } = report;
  const present = GROUPS.filter(g => groups[g].usd > 0);
  return (
    <section className="verdict">
      <h2>{verdict.headline}</h2>
      <p>{verdict.summary}</p>
      {total.usd > 0 && (
        <>
          <div className="mix" role="img" aria-label={present.map(g => `${GROUP_LABEL[g]}: ${percent(groups[g].usd, total.usd)}`).join(", ")}>
            {present.map(g => (
              <div key={g} data-group={g} style={{ flexGrow: groups[g].usd / total.usd }}
                title={`${GROUP_LABEL[g]}: ${usd(groups[g].usd)}, ${percent(groups[g].usd, total.usd)}`}>
                {groups[g].usd / total.usd > 0.08 && percent(groups[g].usd, total.usd)}
              </div>
            ))}
          </div>
          <ul className="legend">
            {GROUPS.map(g => (
              <li key={g} data-group={g} data-empty={groups[g].trades === 0}>
                <b>{GROUP_LABEL[g]}</b>
                <span>{groups[g].trades ? `${usd(groups[g].usd)} in ${count(groups[g].trades, "trade")}` : "None"}</span>
                <small>{GROUP_HINT[g]}</small>
              </li>
            ))}
          </ul>
        </>
      )}
      {onReplay && <button className="more" onClick={onReplay}>Watch the analysis again</button>}
    </section>
  );
}

function Findings({ report }: { report: PoolReport }) {
  if (!report.findings.length) return null;
  return (
    <section>
      <h2>What we found<span>.</span></h2>
      <div className="findings">
        {report.findings.map(f => (
          <article key={f.kind} data-group={GROUP_OF[f.kind]}>
            <header>
              <Kind bucket={f.kind}/>
              <span>{usd(f.amount.usd)}, {percent(f.amount.usd, report.total.usd)} of volume</span>
            </header>
            <h3>{f.title}</h3>
            <p>{f.detail}</p>
            {f.evidence.length > 0 && <ul>{f.evidence.map(e => <li key={e}>{e}</li>)}</ul>}
            <p className="links">
              {f.wallets.slice(0, 3).map(w => <Out key={w} href={solscan("account", w)}>Wallet {short(w)}</Out>)}
              {f.transactions.slice(0, 2).map((tx, i) => <Out key={tx} href={solscan("tx", tx)}>Example trade {i + 1}</Out>)}
            </p>
          </article>
        ))}
      </div>
    </section>
  );
}

function RealTrading({ report }: { report: PoolReport }) {
  const { real, groups, buckets } = report;
  if (!buckets.unflagged.trades) return null;
  const max = Math.max(...report.tools.map(t => t.usd), 1);
  const lean = real.buyUsd >= real.sellUsd ? "buying" : "selling";
  return (
    <section className="split">
      <div>
        <h2>The likely real part<span>.</span></h2>
        <p>
          {count(real.wallets, "wallet")} made {count(buckets.unflagged.trades, "trade")} that matched no bot pattern. They
          leaned toward {lean}.
        </p>
        <dl>
          <div><dt>Bought</dt><dd>{usd(real.buyUsd)}</dd></div>
          <div><dt>Sold</dt><dd>{usd(real.sellUsd)}</dd></div>
          <div><dt>Typical trade</dt><dd>{real.medianTradeUsd === null ? "None" : usd(real.medianTradeUsd)}</dd></div>
          <div><dt>From the ten biggest wallets</dt><dd>{real.topTenShare === null ? "None" : percent(real.topTenShare * groups.real.usd, groups.real.usd)}</dd></div>
        </dl>
      </div>
      <div>
        <h2>Where trades came from<span>.</span></h2>
        <p>The app or router behind every trade, bots included.</p>
        <ul className="bars">
          {report.tools.slice(0, 8).map(t => (
            <li key={t.name} title={`${t.name}: ${count(t.trades, "trade")} from ${count(t.wallets, "wallet")}`}>
              <span>{t.name}</span>
              <i style={{ width: `${(t.usd / max) * 100}%` }}/>
              <b>{usd(t.usd)}</b>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Wallets({ report }: { report: PoolReport }) {
  const [all, setAll] = useState(false);
  if (!report.wallets.length) return null;
  const rows = all ? report.wallets : report.wallets.slice(0, 10);
  return (
    <section>
      <h2>Biggest wallets<span>.</span></h2>
      <div className="sheet" tabIndex={0} role="region" aria-label="Biggest wallets">
        <table>
          <thead><tr><th>Wallet</th><th>Mostly</th><th>Sent through</th><th>Buys</th><th>Sells</th><th>Volume</th><th>Net bought</th></tr></thead>
          <tbody>
            {rows.map(w => (
              <tr key={w.wallet}>
                <td><Out href={solscan("account", w.wallet)}>{short(w.wallet)}</Out></td>
                <td><Kind bucket={w.bucket}/></td>
                <td>{w.tool}</td>
                <td>{w.buys.toLocaleString("en-US")}</td>
                <td>{w.sells.toLocaleString("en-US")}</td>
                <td>{usd(w.usd)}</td>
                <td>{w.netUsd < 0 ? "-" : ""}{usd(Math.abs(w.netUsd))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {report.wallets.length > 10 && <button className="more" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${report.wallets.length}`}</button>}
    </section>
  );
}

function Trades({ report }: { report: PoolReport }) {
  const [filter, setFilter] = useState<Bucket | null>(null);
  const [limit, setLimit] = useState(15);
  if (!report.trades.length) return null;
  const buckets = (Object.keys(BUCKET_LABEL) as Bucket[]).filter(b => report.buckets[b].trades > 0);
  const rows = report.trades.filter(t => !filter || t.bucket === filter);
  return (
    <section>
      <h2>Trade by trade<span>.</span></h2>
      <p>The latest trades of each kind. Open any of them on Solscan to check our label.</p>
      <div className="filters" role="group" aria-label="Filter by kind of trade">
        {[null, ...buckets].map(b => (
          <button key={b ?? "all"} aria-pressed={filter === b} onClick={() => {
            setFilter(b);
            setLimit(15);
          }}>{b ? <><Kind bucket={b}/> {report.buckets[b].trades.toLocaleString("en-US")}</> : "All kinds"}</button>
        ))}
      </div>
      <div className="sheet" tabIndex={0} role="region" aria-label="Trades">
        <table>
          <thead><tr><th>Time</th><th>Side</th><th>Value</th><th>Kind</th><th>Wallet</th><th>Sent through</th><th>Transaction</th></tr></thead>
          <tbody>
            {rows.slice(0, limit).map((t, i) => (
              <tr key={`${t.tx}-${i}`}>
                <td>{time(t.at)}</td>
                <td>{t.side === "buy" ? "Buy" : "Sell"}</td>
                <td>{usd(t.usd)}</td>
                <td><Kind bucket={t.bucket}/></td>
                <td><Out href={solscan("account", t.wallet)}>{short(t.wallet)}</Out></td>
                <td>{t.tool}</td>
                <td><Out href={solscan("tx", t.tx)}>{t.tx.slice(0, 6)}</Out></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > limit && <button className="more" onClick={() => setLimit(limit + 30)}>Show more</button>}
    </section>
  );
}

export function ReportView({ report, onReplay }: { report: PoolReport; onReplay?: () => void }) {
  const { window, coverage, total } = report;
  return (
    <>
      <Facts report={report}/>
      <Verdict report={report} onReplay={onReplay}/>
      <Findings report={report}/>
      {total.trades > 0 && (
        <section>
          <h2>Minute by minute<span>.</span></h2>
          <p>Volume over the last {duration(window.to - window.from)}, split by kind of trade.</p>
          <Timeline slots={report.timeline} seconds={window.to - window.from}/>
          <PriceLine slots={report.timeline}/>
        </section>
      )}
      <RealTrading report={report}/>
      <Wallets report={report}/>
      <Trades report={report}/>
      <section className="notes">
        <h2>Read this with care<span>.</span></h2>
        <ul>
          <li>Labels describe patterns in public transactions. They do not show who runs a wallet or why.</li>
          <li>&quot;Likely real&quot; means no rule matched. A careful bot can still end up there.</li>
          <li>
            This covers {new Date(window.from * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })} to {new Date(window.to * 1000).toLocaleTimeString([], { timeStyle: "short" })} your
            time. Another hour can look different.
          </li>
          {coverage.truncated && <li>The pool was too busy to read in full. This report covers {duration(Math.max(60, coverage.coveredSeconds))} of trading, spread over the window.</li>}
          {coverage.mispriced.trades > 0 && (
            <li>We left out {count(coverage.mispriced.trades, "trade")} worth {usd(coverage.mispriced.usd)} on paper, because CoinGecko marks their prices as unreliable.</li>
          )}
        </ul>
      </section>
    </>
  );
}
