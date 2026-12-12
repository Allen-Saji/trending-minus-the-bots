import Image from "next/image";
import { Arrow, Navigation, SignalDemo, ThemeSwitch } from "./controls";
import { Brand } from "./brand";
import lightHelmet from "./helmet-light.png";
import darkHelmet from "./helmet-dark.png";

const steps = [
  ["Start with trending pools", "CoinGecko lists the Solana pools getting attention. We look at the individual swaps behind each pool's volume."],
  ["Trace the wallets", "The wallet paying the network fee can be different from the trader. We check whose token balance actually changed on Solana."],
  ["Re-rank by demand", "The proposed ranking sets aside arbitrage and likely manipulation. Pools with more estimated organic volume move up the list."],
];

const questions = [
  ["Can I see live rankings yet?", "The rankings are still in development. Try the interactive demo to see how different swap patterns would affect the ranking."],
  ["What does organic mean here?", "Organic volume is the value of trades left after filtering out recognizable bot activity and likely manipulation. Some automation can slip through, and a real trader can trigger a flag."],
  ["Are all bots manipulating the market?", "No. Arbitrage bots can help bring prices into line across exchanges. We separate those swaps because they can generate a lot of volume without anyone building a position in the token."],
  ["Do I need to connect a wallet?", "No. The analysis uses public pool data and Solana transactions. You can explore the demo without signing anything."],
];

export default function Home() {
  return (
    <div id="overview">
      <header>
        <div className="wrap topbar">
          <Brand/>
          <Navigation/>
          <div className="tools">
            <ThemeSwitch/>
            <a className="button primary" href="#signals">Try demo <Arrow direction="diagonal"/></a>
          </div>
        </div>
      </header>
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
            <p>See how Solana pools would rank after filtering out arbitrage and suspected wash trades.</p>
            <div className="actions">
              <a className="button primary" href="#signals">Try the demo <Arrow/></a>
              <a className="button secondary" href="#method">How it works <Arrow direction="down"/></a>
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
        <section className="wrap block-section" id="method">
          <div className="tag">How it works</div>
          <h2>What&apos;s driving the volume<span>?</span></h2>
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
          <div><div className="tag">FAQ</div><h2>Questions<span>?</span></h2></div>
          <div>
            {questions.map(([q, a]) => (
              <details key={q}><summary>{q}</summary><p>{a}</p></details>
            ))}
          </div>
        </section>
      </main>
      <footer>
        <div className="wrap">
          <Brand/>
          <a href="https://www.coingecko.com/en/api">Data provided by CoinGecko</a>
          <a href="#overview">Back to top <Arrow direction="up"/></a>
        </div>
      </footer>
    </div>
  );
}
