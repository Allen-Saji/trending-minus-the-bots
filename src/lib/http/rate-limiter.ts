export type Sleep = (ms: number) => Promise<void>;

const defaultSleep: Sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Spaces calls evenly at a fixed interval. Each caller reserves the next free
 * slot synchronously, so concurrent callers queue in order without a mutex.
 */
export class RateLimiter {
  private nextSlot = 0;

  constructor(
    private readonly intervalMs: number,
    private readonly now: () => number = Date.now,
    private readonly sleep: Sleep = defaultSleep,
  ) {
    if (!(intervalMs >= 0)) throw new RangeError(`intervalMs must be >= 0, got ${intervalMs}`);
  }

  static perMinute(requests: number, now?: () => number, sleep?: Sleep): RateLimiter {
    if (!(requests > 0)) throw new RangeError(`requests per minute must be > 0, got ${requests}`);
    return new RateLimiter(60_000 / requests, now, sleep);
  }

  async acquire(): Promise<void> {
    const now = this.now();
    const slot = Math.max(now, this.nextSlot);
    this.nextSlot = slot + this.intervalMs;
    const wait = slot - now;
    if (wait > 0) await this.sleep(wait);
  }
}
