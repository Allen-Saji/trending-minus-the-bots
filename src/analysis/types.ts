/** One trade, attributed to a wallet, from the perspective of the pool's base token. */
export interface WalletTrade {
  id: string;
  txHash: string;
  timestamp: number;
  wallet: string;
  side: "buy" | "sell";
  volumeUsd: number;
  /** Base tokens received (positive) or sent (negative). */
  baseDelta: number;
  isAnomalous: boolean;
}

export interface WalletFeatures {
  wallet: string;
  tradeCount: number;
  buyCount: number;
  sellCount: number;
  buyUsd: number;
  sellUsd: number;
  grossUsd: number;
  /** buyUsd - sellUsd. */
  netUsd: number;
  /** |net| / gross in USD: near 0 means two-sided and flat. */
  netToGrossUsd: number;
  /** Net base tokens bought (+) or sold (-). */
  baseNet: number;
  /** |base net| / base gross: flatness measured in tokens, immune to price moves. */
  netToGrossBase: number;
  /** This wallet's share of the window's USD volume. */
  volumeShare: number;
  firstTradeAt: number;
  lastTradeAt: number;
  /** Variation in time between trades; null under 3 trades. */
  intervalCv: number | null;
  /** Variation in USD trade size; null under 2 trades. */
  sizeCv: number | null;
  /** Share of trades in the single most common size band (about 12% wide). */
  dominantSizeShare: number | null;
  /** Trades under $1. */
  tinyTradeCount: number;
  anomalousTradeCount: number;
}
