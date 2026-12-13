import type { PoolTrade } from "@/lib/coingecko/types";

/** Triage only. The classifier still requires decoded signer balances. */
function repeatedRounds(group: PoolTrade[]) {
  if (group.length < 10) return false;
  const sorted = [...group].sort((a, b) => a.timestamp - b.timestamp || a.slot - b.slot);
  let pairs = 0;
  for (let i = 1; i < sorted.length; i++) {
    const before = sorted[i - 1], after = sorted[i];
    if (before.kind === "buy" && after.kind === "sell" && before.toAmount > 0 &&
        Math.abs(before.toAmount - after.fromAmount) <= before.toAmount * 0.02) pairs++;
  }
  return pairs >= 5 && pairs * 2 >= group.length * 0.8;
}

/** Keep promising sequences intact. Reserve at least a quarter for high-volume signatures. */
export function sampleTransactions(trades: readonly PoolTrade[], limit: number): PoolTrade[] {
  const unique = [...new Map(trades.map(t => [t.txHash, t])).values()];
  if (unique.length <= limit) return unique;

  const bySender = new Map<string, PoolTrade[]>();
  for (const trade of unique) {
    const list = bySender.get(trade.txFrom) ?? [];
    list.push(trade);
    bySender.set(trade.txFrom, list);
  }
  const sample = new Set<PoolTrade>();
  const groups = [...bySender.values()].sort((a, b) => b.length - a.length);
  const budget = Math.floor(limit * 0.75);
  for (const group of groups) {
    if (sample.size + group.length > budget || !repeatedRounds(group)) continue;
    for (const t of group) sample.add(t);
  }

  // A long sequence of dust buys by one sender must not crowd out distinct wallets.
  const tinyLimit = Math.min(budget, sample.size + Math.floor(limit / 4));
  for (const t of unique) {
    if (sample.size >= tinyLimit) break;
    if (t.volumeUsd < 1 && t.kind === "buy" && bySender.get(t.txFrom)!.length === 1) sample.add(t);
  }
  for (const group of groups) {
    if (group.length < 5 || sample.has(group[0]) || sample.size + group.length > budget) continue;
    for (const t of group) sample.add(t);
  }
  for (const t of unique.sort((a,b) => b.volumeUsd - a.volumeUsd)) {
    if (sample.size >= limit) break;
    sample.add(t);
  }
  return [...sample];
}
