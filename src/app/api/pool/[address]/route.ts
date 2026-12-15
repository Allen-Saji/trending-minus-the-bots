import { getReport, ReportError } from "@/report/service";
import type { ReportEvent } from "@/report/types";

export const maxDuration = 120;

/** Newline-delimited JSON: progress events while the chain is read, then one report or one error. */
export async function GET(_request: Request, { params }: RouteContext<"/api/pool/[address]">) {
  const { address } = await params;
  const encoder = new TextEncoder();
  let open = true;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: ReportEvent) => {
        if (open) controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };
      try {
        send({ type: "report", report: await getReport(address, send) });
      } catch (error) {
        // RPC errors can describe the endpoint. Log the type only, and keep the visitor's message generic.
        if (!(error instanceof ReportError)) console.error("Pool report failed", error instanceof Error ? error.name : "unknown error");
        send({ type: "error", message: error instanceof ReportError ? error.message : "Something went wrong while reading this pool. Please try again." });
      }
      if (open) controller.close();
    },
    cancel() {
      open = false;
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } });
}
