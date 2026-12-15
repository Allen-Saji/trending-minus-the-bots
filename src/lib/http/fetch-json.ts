import type { RateLimiter, Sleep } from "./rate-limiter";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    /** A label safe to log: never contains credentials. */
    readonly target: string,
    readonly bodySnippet: string,
  ) {
    super(`HTTP ${status} from ${target}: ${bodySnippet}`);
    this.name = "HttpError";
  }
}

/** A transport failure. Carries only the error code, not the original error, whose message or cause may include the URL. */
export class NetworkError extends Error {
  readonly code: string | undefined;

  constructor(readonly target: string, error: unknown) {
    const cause = (error as { cause?: { code?: unknown } } | null)?.cause;
    const code = typeof cause?.code === "string" ? cause.code : undefined;
    super(`Network error calling ${target}${code ? ` (${code})` : ""}`);
    this.name = "NetworkError";
    this.code = code;
  }
}

export interface FetchJsonOptions {
  init?: RequestInit;
  /** Credential-free description of the request, used in errors. */
  target: string;
  limiter?: RateLimiter;
  maxRetries?: number;
  /** Limit for one attempt, response body included. */
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  sleep?: Sleep;
}

const RETRYABLE = new Set([408, 425, 429, 500, 502, 503, 504]);
const defaultSleep: Sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function retryDelayMs(attempt: number, retryAfter: string | null): number {
  const seconds = retryAfter === null ? Number.NaN : Number(retryAfter);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 60_000);
  return Math.min(500 * 2 ** attempt, 15_000);
}

/** GET/POST returning parsed JSON, with rate limiting and retries on transient failures. */
export async function fetchJson(url: string, options: FetchJsonOptions): Promise<unknown> {
  const { init, target, limiter, maxRetries = 4, timeoutMs = 15_000, fetchImpl = fetch, sleep = defaultSleep } = options;

  for (let attempt = 0; ; attempt++) {
    await limiter?.acquire();
    let response: Response;
    let text: string | undefined;
    try {
      response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      if (response.ok) text = await response.text();
    } catch (error) {
      if (attempt >= maxRetries) throw new NetworkError(target, error);
      await sleep(retryDelayMs(attempt, null));
      continue;
    }

    if (text !== undefined) return JSON.parse(text);

    if (RETRYABLE.has(response.status) && attempt < maxRetries) {
      await response.body?.cancel();
      await sleep(retryDelayMs(attempt, response.headers.get("retry-after")));
      continue;
    }

    const body = await response.text();
    throw new HttpError(response.status, target, body.slice(0, 300));
  }
}
