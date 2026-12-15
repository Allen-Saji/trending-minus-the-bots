import Image from "next/image";
import Link from "next/link";
import { SiteFooter, SiteHeader } from "./chrome";
import { SignalDemo } from "./controls";
import lightHelmet from "./helmet-light.png";
import darkHelmet from "./helmet-dark.png";
import { PoolSearch } from "./pool-search";
import { Trending } from "./trending";

/** Pools that showed clearly different trading patterns when the rules were tested. */
const examples = [
  ["JOB / SOL", "HAUVBmNthCFmG9SRXMvZ1GAXNpU955hkPdSAsC2cx4C8"],
  ["BEAT / SOL", "12y22NrWKkEM7evms59xr8VFcBoLu1aqspmtv77DQXv2"],
  ["ACT / SOL", "B4PHSkL6CeZbxVqm1aUPQuVpc5ERFcaZj7u9dhtphmVX"],
];

const steps = [
  ["Find the pool", "Paste a pool, a token or a link. CoinGecko gives us the pool's details and every trade in the last hour. Quiet pools get a longer window, very busy ones a shorter one."],
  ["Open each transaction", "We read the matching Solana transactions and check whose token balance changed. That shows who traded, even when another wallet paid the fee."],
  ["Sort every trade", "Arbitrage, pass-through swaps, circular trading, coordinated wallets, padding and possible sandwiches each have their own rule. What is left counts as likely real."],
];

const questions = [
  ["What can I paste?", "A Solana pool address, a token address, or a link from DexScreener, GeckoTerminal, Birdeye or an explorer. If you paste a token, you get the report for its busiest pool."],
  ["What does likely real mean?", "A wallet bought or sold the token and no bot rule matched. Some automation can slip through, and a real trader can trigger a flag. Every label links to the transaction so you can check it."],
  ["Are all bots manipulating the market?", "No. Arbitrage bots help keep prices in line between pools. We separate those swaps because they add volume without anyone wanting to hold the token."],
  ["Are you accusing anyone of wash trading?", "No. A report describes patterns in public transactions. It cannot show who controls a wallet or what they intended."],
  ["Do I need to connect a wallet?", "No. Everything comes from public pool data and Solana transactions."],
];

export default function Home() {
  return (
    <div id="overview">
      <SiteHeader/>
      <main>
        <section className="wrap hero">
          <div className="copy">
            <div className="eyebrow">
              <svg width="18" height="16" viewBox="0 0 24 20" fill="currentColor" aria-hidden="true">
                <path d="M4 0h20l-4 4H0zM0 8h20l4 4H4zm4 8h20l-4 4H0z"/>
              </svg>
              Solana DEX analytics
            </div>
            <h1>Trending,<br/>minus the <span>bots.</span></h1>
            <p>Paste any Solana pool. See who is trading it, how, and how much of the volume looks real.</p>
            <PoolSearch/>
            <div className="examples">
              Try one:
              {examples.map(([name, address]) => <Link key={address} href={`/pool/${address}`} prefetch={false}>{name}</Link>)}
            </div>
          </div>
          <div className="art" aria-hidden="true">
            {[lightHelmet, darkHelmet].map(art => (
              <Image key={art.src} src={art} alt="" loading="eager"
                sizes="(max-width: 760px) 95vw, (max-width: 1450px) 48vw, 690px"/>
            ))}
          </div>
        </section>
        <aside aria-label="Data sources">
          <div className="wrap sources">
            <span>Powered by</span>
            <a href="https://www.coingecko.com/en/api"><Image src="/coingecko.png" alt="" width={32} height={32} unoptimized/>CoinGecko</a>
            <a href="https://solana.com/"><Image src="/solana.svg" alt="Solana" width={198} height={80}/></a>
            <a href="https://www.helius.dev/"><Image src="/helius.svg" alt="" width={32} height={32}/>Helius</a>
          </div>
        </aside>
        <Trending/>
        <section className="wrap block-section" id="method">
          <h2>How a report is made<span>.</span></h2>
          <div className="steps">
            {steps.map(([name, body], i) => (
              <article key={name}>
                <span className="number">0{i+1}</span>
                <h3>{name}</h3><p>{body}</p>
              </article>
            ))}
          </div>
        </section>
        <SignalDemo/>
        <section className="wrap block-section" id="faq">
          <div><h2>Questions<span>?</span></h2></div>
          <div>
            {questions.map(([q, a]) => (
              <details key={q}><summary>{q}</summary><p>{a}</p></details>
            ))}
          </div>
        </section>
      </main>
      <SiteFooter/>
    </div>
  );
}
