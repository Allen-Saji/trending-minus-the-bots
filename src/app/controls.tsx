"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";

const links = [
  ["Trending", "/#trending"],
  ["How it works", "/#method"],
  ["Trade types", "/#signals"],
  ["FAQ", "/#faq"],
];

export function Navigation() {
  const [open, setOpen] = useState(false);
  return (
    <nav aria-label="Main" onKeyDown={event => {
      if (event.key === "Escape") setOpen(false);
    }}>
      <button className="menu" aria-expanded={open} aria-controls="links"
        aria-label="Toggle navigation" onClick={() => setOpen(!open)}>
        <span/><span/>
      </button>
      <div id="links" data-open={open}>
        {links.map(([label, href]) => (
          <Link key={href} href={href} onClick={() => setOpen(false)}>{label}</Link>
        ))}
      </div>
    </nav>
  );
}

export function Arrow({ direction = "right" }: { direction?: "right" | "up" | "diagonal" | "down" }) {
  return (
    <svg aria-hidden="true" className={direction} width="20" height="20" viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 12h17m-7-7 7 7-7 7"/>
    </svg>
  );
}

const patterns = [
  {
    name: "Arbitrage",
    hint: "Cross-pool loops",
    route: ["Start with SOL", "Buy in pool A", "Sell in pool B", "End with more SOL"],
    reason: "The wallet takes advantage of a price difference between pools. It finishes the swap with a profit and no extra tokens. The trade adds volume without lasting demand for the token.",
    result: "Separate as arbitrage",
    path: "M6 21a14 14 0 0 1 26-7l2 4m0-10v10H24M34 23A14 14 0 0 1 8 30l-2-4m0 10V26h10",
  },
  {
    name: "Wash trading",
    hint: "Repeated round trips",
    route: ["Buy a token", "Sell it back", "Lose fees", "Repeat on a timer"],
    reason: "A wallet repeatedly pays fees to return to the same position. Regular timing and nearly identical trade sizes raise suspicion. A trader can lose money this way too, so losses alone are weak evidence.",
    result: "Flag as suspected wash trading",
    path: "M3 13h24l-6-6m6 6-6 6M37 27H13l6 6m-6-6 6-6",
  },
  {
    name: "Coordinated wallets",
    hint: "One group, many names",
    route: ["100 wallets", "Same transaction shape", "Buy and sell one token", "Touch nothing else"],
    reason: "Each wallet looks like a separate trader. Together they send transactions built the same way, trade both directions and ignore every other token. That is how one operator with many wallets looks.",
    result: "Flag as coordinated wallets",
    path: "M8 8h8v8H8zm16 0h8v8h-8zM8 24h8v8H8zm16 0h8v8h-8zM16 12h8M16 28h8M12 16v8m16-8v8",
  },
  {
    name: "Maker padding",
    hint: "Inflated trader counts",
    route: ["Shared funder", "Fresh wallets", "Tiny buys", "No follow-up"],
    reason: "A burst of tiny buys from newly funded wallets can make a pool look popular. A common source of funds adds context, but a shared fee payer alone could just be a wallet app.",
    result: "Flag as possible maker padding",
    path: "M15 3h10v10H15zM3 27h10v10H3zm24 0h10v10H27zM20 13v7M8 27v-7h24v7",
  },
  {
    name: "Likely real",
    hint: "No pattern matched",
    route: ["Start with SOL", "Swap via a router", "Receive tokens", "Keep the position"],
    reason: "This wallet buys a token and keeps it. Even though the swap crosses several pools, it ends in a different asset. With no other strong flags, the trade counts as likely real.",
    result: "Count as likely real",
    path: "M3 22h9l6-16 6 28 5-12h8",
  },
];

export function SignalDemo() {
  const [selected, setSelected] = useState(0);
  const pattern = patterns[selected];
  return (
    <section id="signals" className="wrap block-section">
      <h2>Follow the trade<span>.</span></h2>
      <p>Pick a pattern to see how a report would label it. Each example is illustrative.</p>
      <div className="demo">
        <div className="choices" role="group" aria-label="Trading patterns">
          {patterns.map(({name, hint, path}, index) => (
            <button key={name} aria-pressed={index === selected} onClick={() => setSelected(index)}>
              <svg width="36" height="36" viewBox="0 0 40 40" stroke="currentColor"
                aria-hidden="true" fill="none" strokeWidth="2.2" strokeLinejoin="round"><path d={path}/></svg>
              <span>{name}<small>{hint}</small></span>
              <Arrow/>
            </button>
          ))}
        </div>
        <div className="example" aria-live="polite" aria-atomic="true">
          <ol key={pattern.name}>
            {pattern.route.map(step => <li key={step}>{step}</li>)}
          </ol>
          <h3>{pattern.result}</h3>
          <p>{pattern.reason}</p>
        </div>
      </div>
    </section>
  );
}

function observeTheme(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}

export function ThemeSwitch() {
  const active = useSyncExternalStore(
    observeTheme,
    () => document.documentElement.dataset.theme,
    () => undefined,
  );

  function choose(theme: "light" | "dark") {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("trending-theme", theme);
    } catch {
      // Private browsing can restrict persistence. The current page still switches.
    }
  }

  return (
    <div className="themes" role="group" aria-label="Color theme">
      <button type="button" aria-label="Light mode" aria-pressed={active === "light"} onClick={() => choose("light")}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <circle cx="12" cy="12" r="4" fill="currentColor"/>
          <path d="M12 1v3m0 16v3M1 12h3m16 0h3M4.2 4.2l2 2m11.6 11.6 2 2M4.2 19.8l2-2M17.8 6.2l2-2"/>
        </svg>
      </button>
      <button type="button" aria-label="Dark mode" aria-pressed={active === "dark"} onClick={() => choose("dark")}>
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M21.8 14A10 10 0 0 1 10 2.2 10 10 0 1 0 21.8 14Z"/>
        </svg>
      </button>
    </div>
  );
}
