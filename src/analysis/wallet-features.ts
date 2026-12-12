import { coefficientOfVariation, dominantBucketShare } from "./stats";
import type { WalletFeatures, WalletTrade } from "./types";

const TINY_TRADE_USD = 1;
/** Size bands are 0.05 wide in log10, so adjacent bands differ by about 12%. */
const SIZE_BAND_LOG10 = 0.05;

function sizeBand(volumeUsd: number): number {
  return volumeUsd <= 0 ? Number.NEGATIVE_INFINITY : Math.round(Math.log10(volumeUsd) / SIZE_BAND_LOG10);
}

function featuresFor(wallet: string, trades: WalletTrade[], totalUsd: number): WalletFeatures {
  const sorted = [...trades].sort((a, b) => a.timestamp - b.timestamp);
  let buyCount = 0;
  let buyUsd = 0;
  let sellUsd = 0;
  let baseNet = 0;
  let baseGross = 0;
  let tinyTradeCount = 0;
  let anomalousTradeCount = 0;

  for (const t of sorted) {
    if (t.side === "buy") {
      buyCount++;
      buyUsd += t.volumeUsd;
    } else {
      sellUsd += t.volumeUsd;
    }
    baseNet += t.baseDelta;
    baseGross += Math.abs(t.baseDelta);
    if (t.volumeUsd < TINY_TRADE_USD) tinyTradeCount++;
    if (t.isAnomalous) anomalousTradeCount++;
  }

  const intervals = sorted.slice(1).map((t, i) => t.timestamp - sorted[i].timestamp);
  const sizes = sorted.map((t) => t.volumeUsd);
  const grossUsd = buyUsd + sellUsd;

  return {
    wallet,
    tradeCount: sorted.length,
    buyCount,
    sellCount: sorted.length - buyCount,
    buyUsd,
    sellUsd,
    grossUsd,
    netUsd: buyUsd - sellUsd,
    netToGrossUsd: grossUsd > 0 ? Math.abs(buyUsd - sellUsd) / grossUsd : 0,
    baseNet,
    netToGrossBase: baseGross > 0 ? Math.abs(baseNet) / baseGross : 0,
    volumeShare: totalUsd > 0 ? grossUsd / totalUsd : 0,
    firstTradeAt: sorted[0].timestamp,
    lastTradeAt: sorted[sorted.length - 1].timestamp,
    intervalCv: coefficientOfVariation(intervals, 2),
    sizeCv: coefficientOfVariation(sizes, 2),
    dominantSizeShare: dominantBucketShare(sizes, sizeBand),
    tinyTradeCount,
    anomalousTradeCount,
  };
}

/** Per-wallet trading features for one pool and window, sorted by USD volume, largest first. */
export function computeWalletFeatures(trades: readonly WalletTrade[]): WalletFeatures[] {
  const byWallet = new Map<string, WalletTrade[]>();
  let totalUsd = 0;
  for (const t of trades) {
    totalUsd += t.volumeUsd;
    const list = byWallet.get(t.wallet);
    if (list) list.push(t);
    else byWallet.set(t.wallet, [t]);
  }
  return [...byWallet.entries()]
    .map(([wallet, list]) => featuresFor(wallet, list, totalUsd))
    .sort((a, b) => b.grossUsd - a.grossUsd || a.wallet.localeCompare(b.wallet));
}
