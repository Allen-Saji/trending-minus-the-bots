import type { z } from "zod";
import type { ohlcvResponse, poolListResponse, topTradersResponse, tradeResource } from "./schemas";
import type { Candle, Pool, PoolTrade, TokenInfo, TopTrader } from "./types";

type PoolList = z.infer<typeof poolListResponse>;

/** JSON:API ids are `<network>_<address>`; addresses never contain `_`. */
export function addressFromId(id: string): string {
  const separator = id.indexOf("_");
  return separator === -1 ? id : id.slice(separator + 1);
}

export function toPools(response: PoolList): Pool[] {
  const tokens = new Map<string, TokenInfo>();
  for (const resource of response.included ?? []) {
    if (resource.type !== "token" || !("attributes" in resource)) continue;
    const a = resource.attributes;
    tokens.set(resource.id, {
      address: a.address,
      name: a.name,
      symbol: a.symbol,
      imageUrl: a.image_url ?? null,
      coingeckoId: a.coingecko_coin_id ?? null,
    });
  }

  return response.data.map(({ attributes: a, relationships: r }) => ({
    address: a.address,
    name: a.name,
    dex: r.dex.data.id,
    createdAt: a.pool_created_at,
    baseTokenAddress: addressFromId(r.base_token.data.id),
    quoteTokenAddress: addressFromId(r.quote_token.data.id),
    baseToken: tokens.get(r.base_token.data.id) ?? null,
    quoteToken: tokens.get(r.quote_token.data.id) ?? null,
    priceUsd: a.base_token_price_usd,
    fdvUsd: a.fdv_usd,
    marketCapUsd: a.market_cap_usd,
    reserveUsd: a.reserve_in_usd,
    volumeUsd: a.volume_usd,
    transactions: {
      h1: { buys: a.transactions.h1.buys, sells: a.transactions.h1.sells, buyers: a.transactions.h1.buyers, sellers: a.transactions.h1.sellers },
      h24: { buys: a.transactions.h24.buys, sells: a.transactions.h24.sells, buyers: a.transactions.h24.buyers, sellers: a.transactions.h24.sellers },
    },
    priceChange24hPct: a.price_change_percentage?.h24 ?? null,
  }));
}

export function toTrade({ id, attributes: a }: z.infer<typeof tradeResource>): PoolTrade {
  return {
    id,
    txHash: a.tx_hash,
    slot: a.block_number,
    timestamp: Date.parse(a.block_timestamp),
    txFrom: a.tx_from_address,
    kind: a.kind,
    volumeUsd: a.volume_in_usd,
    fromToken: a.from_token_address,
    toToken: a.to_token_address,
    fromAmount: a.from_token_amount,
    toAmount: a.to_token_amount,
    isAnomalous: a.is_anomalous,
  };
}

export function toTopTraders(response: z.infer<typeof topTradersResponse>): TopTrader[] {
  return response.data.attributes.traders.map((t) => ({
    address: t.address,
    label: t.label,
    type: t.type,
    realizedPnlUsd: t.realized_pnl_usd,
    unrealizedPnlUsd: t.unrealized_pnl_usd,
    buyCount: t.total_buy_count,
    sellCount: t.total_sell_count,
    buyUsd: t.total_buy_usd,
    sellUsd: t.total_sell_usd,
  }));
}

export function toCandles(response: z.infer<typeof ohlcvResponse>): Candle[] {
  return response.data.attributes.ohlcv_list
    .map(([timestamp, open, high, low, close, volumeUsd]) => ({ timestamp, open, high, low, close, volumeUsd }))
    .sort((a, b) => a.timestamp - b.timestamp);
}
