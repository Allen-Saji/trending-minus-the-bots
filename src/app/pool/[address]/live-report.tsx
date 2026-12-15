"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { cuesFor, rulesFor, sharesOf } from "@/report/story";
import type { PoolReport, ReportEvent } from "@/report/types";
import { ReportView } from "./report-view";
import { looseDots, seatDots } from "./scene";
import { Stage } from "./stage";

type Of<T extends ReportEvent["type"]> = Extract<ReportEvent, { type: T }>;

/** What the server has sent so far, and when each part arrived. */
interface Run {
  arrived: { pool?: number; trades?: number; report?: number };
  pool?: Of<"pool">;
  trades?: Of<"trades">;
  transactions?: Of<"transactions">;
  suspects?: Of<"suspects">;
  report?: PoolReport;
}

const calmQuery = "(prefers-reduced-motion: reduce)";
const onCalmChange = (notify: () => void) => {
  const query = matchMedia(calmQuery);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
};

/** Parse newline-delimited events as they arrive. A chunk can end in the middle of a line. */
async function readEvents(response: Response, onEvent: (event: ReportEvent) => void) {
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "";
  for (;;) {
    const { done, value } = await reader.read();
    const lines = (pending + (value ?? "")).split("\n");
    pending = done ? "" : lines.pop()!;
    for (const line of lines) if (line) onEvent(JSON.parse(line) as ReportEvent);
    if (done) return;
  }
}

function record(run: Run, event: Exclude<ReportEvent, { type: "error" }>, at: number): Run {
  switch (event.type) {
    case "pool": return { ...run, pool: event, arrived: { ...run.arrived, pool: at } };
    case "trades": return { ...run, trades: event, arrived: { ...run.arrived, trades: at } };
    case "transactions": return { ...run, transactions: event };
    case "suspects": return { ...run, suspects: event };
    case "classify": return run;
    // A recent report comes back alone, without the steps before it.
    case "report": return { ...run, report: event.report, arrived: { pool: at, trades: at, ...run.arrived, report: at } };
  }
}

/** Play the run. The clock only decides when each part shows. All the parts come from the server. */
function Playback({ run, onEnd, children }: { run: Run; onEnd: () => void; children: React.ReactNode }) {
  const [clock, setClock] = useState({ now: 0, scan: 0 });
  const { arrived, report } = run;
  const rules = useMemo(() => report ? rulesFor(report) : [], [report]);
  const cues = useMemo(() => report ? cuesFor(arrived, rules) : { ...cuesFor(arrived, []), rules: [] }, [arrived, report, rules]);
  const dots = useMemo(() => report ? seatDots(report.trace) : looseDots(run.trades?.dots ?? []), [report, run.trades]);
  const total = report?.total ?? (run.trades && { trades: run.trades.total, usd: run.trades.usd });
  const target = report ? 1 : total?.trades ? Math.min(.94, (run.transactions?.opened ?? 0) / total.trades) : 0;
  const ended = useRef(false);
  const latest = useRef({ cues, target, onEnd });
  useEffect(() => { latest.current = { cues, target, onEnd }; });

  useEffect(() => {
    let frame = 0;
    let last = performance.now();
    const tick = (at: number) => {
      // A background tab stops the clock, so nobody misses the story.
      const step = Math.min(100, Math.max(0, at - last));
      last = at;
      setClock(({ now, scan }) => ({
        now: now + step,
        scan: now < latest.current.cues.open ? 0 : scan + (latest.current.target - scan) * (1 - Math.exp(-step / 380)),
      }));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (ended.current || clock.now < cues.end) return;
    ended.current = true;
    latest.current.onEnd();
  }, [clock.now, cues.end]);

  return (
    <Stage now={clock.now} scan={clock.scan} cues={cues} rules={rules}
      pool={report?.pool ?? run.pool?.pool ?? null}
      minutes={report ? (report.window.to - report.window.from) / 60 : run.pool?.minutes ?? 60}
      trades={total ? { total: total.trades, usd: total.usd, dots } : null}
      opened={run.transactions?.opened ?? 0}
      signatures={run.transactions?.signatures ?? report?.trades.slice(0, 12).map(t => t.tx) ?? []}
      suspects={run.suspects ?? null}
      shares={report ? sharesOf(report) : []}
      headline={report?.verdict.headline ?? ""}>
      {children}
    </Stage>
  );
}

const STEPS = ["Finding the pool on CoinGecko", "Reading its recent trades", "Opening each trade on Solana", "Sorting bots from real traders"];

export function LiveReport({ address }: { address: string }) {
  const [attempt, setAttempt] = useState(0);
  const [run, setRun] = useState<Run>({ arrived: {} });
  const [error, setError] = useState<string | null>(null);
  const [skipped, setSkipped] = useState(false);
  const [played, setPlayed] = useState(false);
  const calm = useSyncExternalStore(onCalmChange, () => matchMedia(calmQuery).matches, () => false);

  useEffect(() => {
    const controller = new AbortController();
    const started = performance.now();
    let finished = false;
    fetch(`/api/pool/${address}`, { signal: controller.signal })
      .then(response => {
        if (!response.ok || !response.body) throw new Error("Request failed");
        return readEvents(response, event => {
          if (controller.signal.aborted) return;
          finished ||= event.type === "report" || event.type === "error";
          if (event.type === "error") setError(event.message);
          else setRun(current => record(current, event, performance.now() - started));
        });
      })
      .then(() => {
        if (!finished && !controller.signal.aborted) setError("The connection closed before the report was ready. Please try again.");
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("We could not reach the server. Check your connection and try again.");
      });
    return () => controller.abort();
  }, [address, attempt]);

  const { report } = run;
  const step = report ? 3 : run.suspects || run.transactions ? 2 : run.trades ? 2 : run.pool ? 1 : 0;
  if (error) {
    return (
      <section className="status" role="alert">
        <h1>No report for this one<span>.</span></h1>
        <p>{error}</p>
        <button className="button primary" onClick={() => {
          setError(null);
          setRun({ arrived: {} });
          setAttempt(attempt + 1);
        }}>Try again</button>
      </section>
    );
  }
  if (report && (played || skipped || calm || report.total.trades === 0)) {
    return (
      <div className="arrive">
        <ReportView report={report} onReplay={calm || !report.total.trades ? undefined : () => {
          setRun({ report, arrived: { pool: 0, trades: 0, report: 0 } });
          setSkipped(false);
          setPlayed(false);
          window.scrollTo({ top: 0 });
        }}/>
      </div>
    );
  }
  return (
    <section className="live" aria-busy="true">
      <p className="sr-only" role="status">{STEPS[step]}</p>
      {calm || skipped ? (
        <div className="status">
          <h1>Reading the chain<span>.</span></h1>
          <p>{STEPS[step]}. Most pools take 5 to 20 seconds.</p>
        </div>
      ) : (
        <Playback key={report && run.arrived.report === 0 ? "replay" : "live"} run={run} onEnd={() => setPlayed(true)}>
          <button className="skip" onClick={() => setSkipped(true)}>Skip to the report</button>
        </Playback>
      )}
    </section>
  );
}
