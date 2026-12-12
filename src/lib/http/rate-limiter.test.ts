import { describe, expect, it } from "vitest";
import { RateLimiter } from "./rate-limiter";

function fakeClock() {
  let now = 1_000;
  const waits: number[] = [];
  return {
    now: () => now,
    sleep: async (ms: number) => {
      waits.push(ms);
      now += ms;
    },
    advance: (ms: number) => {
      now += ms;
    },
    waits,
  };
}

describe("RateLimiter", () => {
  it("spaces back-to-back calls by the interval", async () => {
    const clock = fakeClock();
    const limiter = RateLimiter.perMinute(600, clock.now, clock.sleep);
    await limiter.acquire();
    await limiter.acquire();
    await limiter.acquire();
    expect(clock.waits).toEqual([100, 100]);
  });

  it("does not wait when calls are already spaced out", async () => {
    const clock = fakeClock();
    const limiter = new RateLimiter(100, clock.now, clock.sleep);
    await limiter.acquire();
    clock.advance(250);
    await limiter.acquire();
    expect(clock.waits).toEqual([]);
  });

  it("queues concurrent callers in order", async () => {
    // All three reserve a slot at the same instant, before any of them sleeps.
    const waits: number[] = [];
    const limiter = new RateLimiter(50, () => 1_000, async (ms) => {
      waits.push(ms);
    });
    await Promise.all([limiter.acquire(), limiter.acquire(), limiter.acquire()]);
    expect(waits).toEqual([50, 100]);
  });

  it("rejects a non-positive rate", () => {
    expect(() => RateLimiter.perMinute(0)).toThrow(RangeError);
  });
});
