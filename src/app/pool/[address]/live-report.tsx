"use client";

import { useEffect, useState } from "react";
import type { PoolReport, ReportEvent } from "@/report/types";
import { ReportView } from "./report-view";

const STEPS = [["pool", "Find the pool"], ["history", "Read its trades"], ["classify", "Sort every trade"]] as const;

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

export function LiveReport({ address }: { address: string }) {
  const [attempt, setAttempt] = useState(0);
  const [progress, setProgress] = useState<Extract<ReportEvent, { type: "progress" }> | null>(null);
  const [report, setReport] = useState<PoolReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let finished = false;
    fetch(`/api/pool/${address}`, { signal: controller.signal })
      .then(response => {
        if (!response.ok || !response.body) throw new Error("Request failed");
        return readEvents(response, event => {
          if (controller.signal.aborted) return;
          if (event.type === "progress") return setProgress(event);
          finished = true;
          if (event.type === "report") setReport(event.report);
          else setError(event.message);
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

  if (report) return <ReportView report={report}/>;
  if (error) {
    return (
      <section className="status" role="alert">
        <h1>No report for this one<span>.</span></h1>
        <p>{error}</p>
        <button className="button primary" onClick={() => {
          setError(null);
          setProgress(null);
          setAttempt(attempt + 1);
        }}>Try again</button>
      </section>
    );
  }
  const current = Math.max(0, STEPS.findIndex(([step]) => step === progress?.step));
  return (
    <section className="status" aria-busy="true">
      <h1>Reading the chain<span>.</span></h1>
      <p role="status">{progress?.message ?? "Starting"}. Most pools take 5 to 20 seconds.</p>
      <ol>
        {STEPS.map(([step, label], i) => (
          <li key={step} data-state={i < current ? "done" : i === current ? "active" : "next"}
            aria-current={i === current ? "step" : undefined}>{label}</li>
        ))}
      </ol>
    </section>
  );
}
