import { describe, expect, it } from "vitest";
import { HttpError, NetworkError, fetchJson } from "./fetch-json";

const noSleep = async () => {};

function scripted(responses: Array<() => Response>) {
  let calls = 0;
  const impl: typeof fetch = async () => responses[calls++]();
  return { impl, calls: () => calls };
}

describe("fetchJson", () => {
  it("retries rate-limited responses, then returns the JSON body", async () => {
    const f = scripted([
      () => new Response("slow down", { status: 429, headers: { "retry-after": "0" } }),
      () => new Response("unavailable", { status: 503 }),
      () => Response.json({ ok: true }),
    ]);
    await expect(fetchJson("https://example.test/x", { target: "test", fetchImpl: f.impl, sleep: noSleep })).resolves.toEqual({ ok: true });
    expect(f.calls()).toBe(3);
  });

  it("fails fast on client errors and reports only the safe target", async () => {
    const f = scripted([() => new Response("bad key", { status: 401 })]);
    const error = await fetchJson("https://example.test/x?api-key=secret", { target: "coingecko /pools", fetchImpl: f.impl, sleep: noSleep }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpError);
    expect((error as HttpError).status).toBe(401);
    expect((error as HttpError).message).toContain("coingecko /pools");
    expect((error as HttpError).message).not.toContain("secret");
    expect(f.calls()).toBe(1);
  });

  it("gives up after the retry budget", async () => {
    const f = scripted(Array.from({ length: 3 }, () => () => new Response("down", { status: 502 })));
    await expect(fetchJson("https://example.test/x", { target: "t", fetchImpl: f.impl, sleep: noSleep, maxRetries: 2 })).rejects.toThrow(HttpError);
    expect(f.calls()).toBe(3);
  });
});

describe("fetchJson network failures", () => {
  it("does not leak the URL or the original error when the connection fails", async () => {
    const impl: typeof fetch = async () => {
      throw new TypeError("fetch failed https://rpc.test/?api-key=secret", { cause: { code: "ECONNRESET", url: "https://rpc.test/?api-key=secret" } });
    };
    const error = await fetchJson("https://rpc.test/?api-key=secret", { target: "solana-rpc getTransaction", fetchImpl: impl, sleep: noSleep, maxRetries: 1 }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NetworkError);
    expect(String(error)).toBe("NetworkError: Network error calling solana-rpc getTransaction (ECONNRESET)");
    expect(JSON.stringify(error)).not.toContain("secret");
    expect((error as Error).cause).toBeUndefined();
  });

  it("retries when a connection stalls halfway through the body", async () => {
    let calls = 0;
    const impl: typeof fetch = async (_url, init) => {
      if (calls++) return Response.json({ ok: true });
      return new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("{"));
          init!.signal!.addEventListener("abort", () => controller.error(init!.signal!.reason));
        },
      }));
    };
    await expect(fetchJson("https://example.test/x", { target: "t", fetchImpl: impl, sleep: noSleep, timeoutMs: 20 })).resolves.toEqual({ ok: true });
    expect(calls).toBe(2);
  });
});
