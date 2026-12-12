export interface TokenInfo {
  address: string;
  name: string;
  symbol: string;
  imageUrl: string | null;
  coingeckoId: string | null;
}

export interface TxCounts {
  buys: number;
  sells: number;
  buyers: number | null;
  sellers: number | null;
}

export interface Pool {
  address: string;
  name: string;
  dex: string;
  createdAt: string | null;
  baseTokenAddress: string;
  quoteTokenAddress: string;
  baseToken: TokenInfo | null;
  quoteToken: TokenInfo | null;
  priceUsd: number | null;
  fdvUsd: number | null;
  marketCapUsd: number | null;
  reserveUsd: number | null;
  volumeUsd: { h1: number | null; h6: number | null; h24: number | null };
  transactions: { h1: TxCounts; h24: TxCounts };
  priceChange24hPct: number | null;
}

/** A pool in the official trending list, with its 1-based rank. */
export interface TrendingPool extends Pool {
  rank: number;
}

export interface PoolTrade {
  id: string;
  txHash: string;
  slot: number;
  timestamp: number;
  /** The address CoinGecko reports as sender: a signer, usually the fee payer. */
  txFrom: string;
  kind: "buy" | "sell";
  volumeUsd: number;
  fromToken: string;
  toToken: string;
  fromAmount: number;
  toAmount: number;
  isAnomalous: boolean;
}

export interface TopTrader {
  address: string;
  label: string | null;
  type: string | null;
  realizedPnlUsd: number | null;
  unrealizedPnlUsd: number | null;
  buyCount: number | null;
  sellCount: number | null;
  buyUsd: number | null;
  sellUsd: number | null;
}

export interface Candle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volumeUsd: number;
}
