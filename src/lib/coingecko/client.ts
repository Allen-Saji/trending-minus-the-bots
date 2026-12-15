import "server-only";
import type { z } from "zod";
import { fetchJson, HttpError } from "../http/fetch-json";
import { RateLimiter } from "../http/rate-limiter";
import { toCandles, toPools, toTopTraders, toTrade } from "./mappers";
import { ohlcvResponse, poolListResponse, topTradersResponse, tradeListResponse } from "./schemas";
import type { Candle, Pool, PoolTrade, TopTrader, TrendingPool } from "./types";

export const PRO_ONCHAIN_BASE_URL = "https://pro-api.coingecko.com/api/v3/onchain";
/** Keyless GeckoTerminal API: same onchain resources, 30 calls/min, no paid endpoints. */
export const KEYLESS_ONCHAIN_BASE_URL = "https://api.geckoterminal.com/api/v2";

const NETWORK = "solana";
const MAX_POOLS_PER_CALL = 50;
const POOLS_PER_TRENDING_PAGE = 20;

export interface CoinGeckoClientOptions {
  /** Analyst (or higher) key. Without it the client uses the keyless API. */
  apiKey?: string;
  baseUrl?: string;
  requestsPerMinute?: number;
  fetchImpl?: typeof fetch;
}

export interface TradesRangeOptions {
  from: Date;
  to: Date;
  includeAnomalous?: boolean;
  /** Stop after this many pages; the result reports whether it was cut short. */
  maxPages?: number;
}

export interface TradesRangeResult {
  trades: PoolTrade[];
  pages: number;
  truncated: boolean;
}

type Query = Record<string, string | number | boolean | undefined>;

export class CoinGeckoClient {
  private readonly apiKey: string | undefined;
  private readonly baseUrl: string;
  private readonly limiter: RateLimiter;
  private readonly fetchImpl: typeof fetch | undefined;

  constructor(options: CoinGeckoClientOptions = {}) {
    this.apiKey = options.apiKey || undefined;
    this.baseUrl = options.baseUrl ?? (this.apiKey ? PRO_ONCHAIN_BASE_URL : KEYLESS_ONCHAIN_BASE_URL);
    // Stay under the plan limit (Analyst: 500/min, keyless: 30/min) to leave room for retries.
    this.limiter = RateLimiter.perMinute(options.requestsPerMinute ?? (this.apiKey ? 400 : 25));
    this.fetchImpl = options.fetchImpl;
  }

  /** Official Solana trending pools, ranked in the order CoinGecko returns them. */
  async trendingPools(options: { pages?: number; duration?: "5m" | "1h" | "6h" | "24h" } = {}): Promise<TrendingPool[]> {
    const { pages = 1, duration = "24h" } = options;
    const ranked: TrendingPool[] = [];
    for (let page = 1; page <= pages; page++) {
      const response = await this.get(`/networks/${NETWORK}/trending_pools`, poolListResponse, {
        include: "base_token,quote_token,dex",
        page,
        duration,
      });
      const pools = toPools(response);
      pools.forEach((pool, i) => ranked.push({ ...pool, rank: (page - 1) * POOLS_PER_TRENDING_PAGE + i + 1 }));
      if (pools.length < POOLS_PER_TRENDING_PAGE) break;
    }
    return ranked;
  }

  async pools(addresses: readonly string[]): Promise<Pool[]> {
    const result: Pool[] = [];
    for (let i = 0; i < addresses.length; i += MAX_POOLS_PER_CALL) {
      const chunk = addresses.slice(i, i + MAX_POOLS_PER_CALL);
      const response = await this.get(`/networks/${NETWORK}/pools/multi/${chunk.join(",")}`, poolListResponse, {
        include: "base_token,quote_token,dex",
      });
      result.push(...toPools(response));
    }
    return result;
  }

  /** The pools that trade a token, busiest first. Empty when CoinGecko does not know the token. */
  async tokenPools(tokenAddress: string): Promise<Pool[]> {
    try {
      const response = await this.get(`/networks/${NETWORK}/tokens/${tokenAddress}/pools`, poolListResponse, {
        include: "base_token,quote_token,dex",
        sort: "h24_volume_usd_desc",
      });
      return toPools(response);
    } catch (error) {
      if (error instanceof HttpError && error.status === 404) return [];
      throw error;
    }
  }

  /** Most recent trades for a pool (up to 300, last 24h). Available without a key. */
  async recentTrades(poolAddress: string): Promise<PoolTrade[]> {
    const response = await this.get(`/networks/${NETWORK}/pools/${poolAddress}/trades`, tradeListResponse);
    return response.data.map(toTrade);
  }

  /** Every trade in a time window, following the cursor. Requires an Analyst key. */
  async tradesRange(poolAddress: string, options: TradesRangeOptions): Promise<TradesRangeResult> {
    const { from, to, includeAnomalous = true, maxPages = Number.POSITIVE_INFINITY } = options;
    if (to.getTime() <= from.getTime()) throw new RangeError("tradesRange: `to` must be after `from`");

    const trades: PoolTrade[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const response = await this.get(`/networks/${NETWORK}/pools/${poolAddress}/trades/range`, tradeListResponse, {
        from: Math.floor(from.getTime() / 1000),
        to: Math.floor(to.getTime() / 1000),
        include_anomalous: includeAnomalous,
        per_page: 300,
        cursor,
      });
      trades.push(...response.data.map(toTrade));
      cursor = response.meta?.next_cursor ?? undefined;
      pages++;
    } while (cursor && pages < maxPages);

    return { trades, pages, truncated: cursor !== undefined };
  }

  /** CoinGecko's top traders for a token (beta, max 50). Requires an Analyst key. */
  async topTraders(tokenAddress: string, traders = 50): Promise<TopTrader[]> {
    const response = await this.get(`/networks/${NETWORK}/tokens/${tokenAddress}/top_traders`, topTradersResponse, {
      traders,
      include_address_label: true,
    });
    return toTopTraders(response);
  }

  async hourlyCandles(poolAddress: string, limit = 48): Promise<Candle[]> {
    const response = await this.get(`/networks/${NETWORK}/pools/${poolAddress}/ohlcv/hour`, ohlcvResponse, {
      aggregate: 1,
      limit,
      currency: "usd",
    });
    return toCandles(response);
  }

  private async get<S extends z.ZodType>(path: string, schema: S, query: Query = {}): Promise<z.infer<S>> {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) params.set(key, String(value));
    }
    const search = params.size > 0 ? `?${params}` : "";
    const headers: Record<string, string> = { accept: "application/json" };
    if (this.apiKey) headers["x-cg-pro-api-key"] = this.apiKey;

    const json = await fetchJson(`${this.baseUrl}${path}${search}`, {
      init: { headers },
      target: `coingecko ${path}`,
      limiter: this.limiter,
      fetchImpl: this.fetchImpl,
    });
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      throw new Error(`Unexpected CoinGecko response for ${path}: ${parsed.error.message.slice(0, 500)}`);
    }
    return parsed.data;
  }
}
