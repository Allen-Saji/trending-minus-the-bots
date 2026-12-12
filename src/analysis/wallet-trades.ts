import type { PoolTrade } from "@/lib/coingecko/types";
import type { WalletTrade } from "./types";

/**
 * Converts pool trades to wallet trades for one base token.
 *
 * `traderByTx` overrides CoinGecko's reported sender with the wallet resolved from
 * the decoded transaction, for trades where the two differ.
 */
export function toWalletTrades(
  trades: readonly PoolTrade[],
  baseToken: string,
  traderByTx: ReadonlyMap<string, string> = new Map(),
): WalletTrade[] {
  return trades.map((t) => {
    const baseDelta = t.toToken === baseToken ? t.toAmount : t.fromToken === baseToken ? -t.fromAmount : 0;
    const side = baseDelta > 0 ? "buy" : baseDelta < 0 ? "sell" : t.kind;
    return {
      id: t.id,
      txHash: t.txHash,
      timestamp: t.timestamp,
      wallet: traderByTx.get(t.txHash) ?? t.txFrom,
      side,
      volumeUsd: t.volumeUsd,
      baseDelta,
      isAnomalous: t.isAnomalous,
    };
  });
}
