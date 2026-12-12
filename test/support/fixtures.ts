import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const ROOT = path.join(__dirname, "..", "fixtures");

export function readFixture(relative: string): unknown {
  return JSON.parse(readFileSync(path.join(ROOT, relative), "utf8"));
}

export function listFixtures(dir: string, prefix: string): string[] {
  return readdirSync(path.join(ROOT, dir))
    .filter((f) => f.startsWith(prefix) && f.endsWith(".json"))
    .map((f) => path.join(dir, f));
}

/** A fetch that answers each request with the next queued JSON body. */
export function queuedFetch(bodies: unknown[]) {
  const urls: string[] = [];
  const headers: Headers[] = [];
  const impl: typeof fetch = async (input, init) => {
    urls.push(String(input));
    headers.push(new Headers(init?.headers));
    const body = bodies.shift();
    if (body === undefined) throw new Error(`unexpected request: ${String(input)}`);
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  };
  return { impl, urls, headers };
}
