import { z } from "zod";

/** CoinGecko sends decimals as strings. Parse them once, at the boundary. */
const decimal = z.union([z.string(), z.number()]).transform((value, ctx) => {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) {
    ctx.addIssue({ code: "custom", message: `not a finite number: ${String(value)}` });
    return z.NEVER;
  }
  return n;
});
const optionalDecimal = decimal.nullable().optional().transform((v) => v ?? null);

const resourceRef = z.object({ data: z.object({ id: z.string(), type: z.string() }) });

const txCounts = z.object({
  buys: z.number(),
  sells: z.number(),
  buyers: z.number().nullable(),
  sellers: z.number().nullable(),
  unique_traders: z.number().nullable().optional(),
});

export const poolResource = z.object({
  id: z.string(),
  type: z.literal("pool"),
  attributes: z.object({
    address: z.string(),
    name: z.string(),
    pool_created_at: z.string().nullable(),
    base_token_price_usd: optionalDecimal,
    fdv_usd: optionalDecimal,
    market_cap_usd: optionalDecimal,
    reserve_in_usd: optionalDecimal,
    volume_usd: z.object({ h1: optionalDecimal, h6: optionalDecimal, h24: optionalDecimal }),
    transactions: z.object({ h1: txCounts, h24: txCounts }),
    price_change_percentage: z.object({ h24: optionalDecimal }).optional(),
  }),
  relationships: z.object({
    base_token: resourceRef,
    quote_token: resourceRef,
    dex: resourceRef,
  }),
});

export const tokenResource = z.object({
  id: z.string(),
  type: z.literal("token"),
  attributes: z.object({
    address: z.string(),
    name: z.string(),
    symbol: z.string(),
    decimals: z.number().nullable().optional(),
    image_url: z.string().nullable().optional(),
    coingecko_coin_id: z.string().nullable().optional(),
  }),
});

export const poolListResponse = z.object({
  data: z.array(poolResource),
  included: z.array(z.union([tokenResource, z.object({ id: z.string(), type: z.string() })])).optional(),
});

export const tradeResource = z.object({
  id: z.string(),
  type: z.literal("trade"),
  attributes: z.object({
    block_number: z.number(),
    tx_hash: z.string(),
    tx_from_address: z.string(),
    from_token_amount: decimal,
    to_token_amount: decimal,
    price_from_in_usd: optionalDecimal,
    price_to_in_usd: optionalDecimal,
    block_timestamp: z.string(),
    kind: z.enum(["buy", "sell"]),
    volume_in_usd: decimal,
    from_token_address: z.string(),
    to_token_address: z.string(),
    // The keyless trades endpoint omits the flag; treat absence as unflagged.
    is_anomalous: z.boolean().optional().default(false),
  }),
});

export const tradeListResponse = z.object({
  data: z.array(tradeResource),
  meta: z.object({ next_cursor: z.string().nullable() }).optional(),
});

export const topTradersResponse = z.object({
  data: z.object({
    id: z.string(),
    attributes: z.object({
      traders: z.array(
        z.object({
          address: z.string(),
          name: z.string().nullable(),
          label: z.string().nullable(),
          type: z.string().nullable(),
          realized_pnl_usd: optionalDecimal,
          unrealized_pnl_usd: optionalDecimal,
          total_buy_count: z.number().nullable(),
          total_sell_count: z.number().nullable(),
          total_buy_usd: optionalDecimal,
          total_sell_usd: optionalDecimal,
          explorer_url: z.string().nullable().optional(),
        }),
      ),
    }),
  }),
});

export const ohlcvResponse = z.object({
  data: z.object({
    attributes: z.object({
      ohlcv_list: z.array(z.tuple([z.number(), decimal, decimal, decimal, decimal, decimal])),
    }),
  }),
});
