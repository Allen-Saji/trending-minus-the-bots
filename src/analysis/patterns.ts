import type { Funding } from "./funding";
import type { WalletTrade } from "./types";
import { computeWalletFeatures } from "./wallet-features";

const MIN_ROUNDS = 5;
const MIN_EXACT_ROUNDS = 10;
const BURST_MS = 60_000;
const FRESH_MS = 24 * 60 * 60_000;

/** Provisional rules. Flatness and shared counterparties alone are insufficient. */
export function washEvidence(trades: readonly WalletTrade[]) {
  if (trades.length < 2 * MIN_ROUNDS) return null;
  // A split fill may appear as several pool rows in a single transaction.
  // Do not pair or flag those rows as independent round trips.
  if (new Set(trades.map(t => t.txHash)).size !== trades.length) return null;
  // Evaluate all members as a single position when called on a funding cluster.
  const [f] = computeWalletFeatures(trades.map(t => ({ ...t, wallet: trades[0].wallet })));
  if (f.grossUsd <= 0 || f.netToGrossBase > 0.15 || f.netToGrossUsd > 0.15 ||
    f.intervalCv === null ||
    (f.dominantSizeShare ?? 0) < 0.8) return null;

  // Match alternating, approximately equal token quantities. A difference
  // between total buys and sells can simply reflect unsold inventory.
  const sorted = [...trades].sort((a, b) => a.timestamp - b.timestamp);
  // A long run can span quiet periods. Bypass the timing test only for
  // complete, exact buy-then-sell reversals with consistent price losses.
  const regular = f.intervalCv <= 0.25;
  let exactLosses = 0;
  let losses = 0;
  const matched = new Set<string>();
  let rounds = 0;
  let spreadUsd = 0;
  for (let i = 1; i < sorted.length; i += 2) {
    const a = sorted[i - 1], b = sorted[i];
    if (a.side === b.side || a.timestamp === b.timestamp) continue;
    const [buy, sell] = a.side === "buy" ? [a, b] : [b, a];
    if (buy.baseDelta <= 0 || sell.baseDelta >= 0 || buy.volumeUsd <= 0 || sell.volumeUsd <= 0) continue;
    if (Math.abs(buy.baseDelta + sell.baseDelta) > buy.baseDelta * 0.02) continue;
    const spread = sell.volumeUsd / -sell.baseDelta - buy.volumeUsd / buy.baseDelta;
    spreadUsd += spread * Math.min(buy.baseDelta, -sell.baseDelta);
    matched.add(a.txHash);
    matched.add(b.txHash);
    if (a.side === "buy" && buy.baseDelta === -sell.baseDelta &&
        sell.volumeUsd <= buy.volumeUsd * 0.999) exactLosses++;
    rounds++;
    if (spread < 0) losses++;
  }
  if (rounds < MIN_ROUNDS || rounds * 2 < trades.length * 0.8 || losses < rounds * 0.8 || spreadUsd >= 0) return null;
  const exact = exactLosses >= MIN_EXACT_ROUNDS && exactLosses * 2 === trades.length;
  if (!regular && !exact) return null;
  return { rule: exact ? "exact-reversals" : "regular-rounds", matched: [...matched], rounds, losses, spreadUsd, intervalCv: f.intervalCv, dominantSizeShare: f.dominantSizeShare };
}

export function fundingClusters(trades: readonly WalletTrade[], funding: ReadonlyMap<string, Funding>) {
  const groups = new Map<string, string[]>();
  const byWallet = new Map<string, WalletTrade[]>();
  for (const t of trades) {
    const list = byWallet.get(t.wallet) ?? [];
    list.push(t);
    byWallet.set(t.wallet, list);
  }
  for (const [wallet, receipt] of funding) {
    if (!byWallet.has(wallet)) continue;
    const wallets = groups.get(receipt.funder) ?? [];
    wallets.push(wallet);
    groups.set(receipt.funder, wallets);
  }
  return [...groups].filter(([, wallets]) => wallets.length >= 2).map(([funder, wallets]) => {
    const members = wallets.flatMap(w => byWallet.get(w)!);
    const tinyBuys = members.filter(t => {
      const age = t.timestamp - funding.get(t.wallet)!.timestamp;
      return age >= 0 && age <= FRESH_MS && byWallet.get(t.wallet)!.length === 1 &&
        t.side === "buy" && t.volumeUsd < 1 && t.baseDelta > 0;
    }).sort((a, b) => a.timestamp - b.timestamp);

    // Overlapping windows count each wallet once. Avoid chaining distant bursts.
    const padding = new Set<string>();
    for (let i = 2; i < tinyBuys.length; i++) {
      const triple = tinyBuys.slice(i - 2, i + 1);
      if (triple[2].timestamp - triple[0].timestamp <= BURST_MS &&
        new Set(triple.map(t => t.txHash)).size === 3) {
        for (const t of triple) padding.add(t.wallet);
      }
    }
    const times = wallets.map(w => funding.get(w)!.timestamp);
    const cofunded = Math.max(...times) - Math.min(...times) <= BURST_MS;
    return { funder, wallets, padding: [...padding], wash: cofunded ? washEvidence(members) : null };
  });
}
