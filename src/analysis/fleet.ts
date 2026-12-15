import type { ParsedTransaction } from "@/lib/solana/schemas";
import type { SolanaRpc } from "@/lib/solana/rpc";
import type { WalletTrade } from "./types";

const MIN_WALLETS = 10;
const MIN_TWO_SIDED_SHARE = 0.6;
const MIN_POOL_SHARE = 0.25;
/** Wallets whose recent history is read before a group is labeled. */
const HISTORY_SAMPLE = 8;
const HISTORY_LIMIT = 50;
/** A sampled wallet needs this many token movements to say anything about its habits. */
const MIN_MOVEMENTS = 3;
const MAX_OTHER_TOKEN_SHARE = 0.1;
const MIN_SINGLE_TOKEN_SHARE = 0.8;

/** Currencies. Moving these says nothing about which tokens a wallet trades. */
const CURRENCIES = new Set([
  "So11111111111111111111111111111111111111112",
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
]);

export interface FleetTrade extends WalletTrade {
  layout: string;
}

export interface FleetCandidate {
  layout: string;
  wallets: string[];
  twoSidedWallets: number;
  volumeUsd: number;
  volumeShare: number;
  matched: string[];
}

export interface Fleet extends FleetCandidate {
  /** Wallets whose own history was read, and how many of those trade only this token. */
  sampled: number;
  singleToken: number;
}

/**
 * Groups of wallets that send identically built transactions, most of which both
 * buy and sell in one window. Ordinary pools measured so far peak at 27% two-sided
 * wallets in their largest group. This is only a candidate: many unrelated people share a router.
 */
export function fleetCandidates(trades: readonly FleetTrade[], poolUsd: number): FleetCandidate[] {
  const groups = new Map<string, FleetTrade[]>();
  for (const t of trades) {
    const list = groups.get(t.layout);
    if (list) list.push(t);
    else groups.set(t.layout, [t]);
  }
  const found: FleetCandidate[] = [];
  for (const [layout, list] of groups) {
    const sides = new Map<string, Set<string>>();
    for (const t of list) sides.set(t.wallet, (sides.get(t.wallet) ?? new Set()).add(t.side));
    const twoSidedWallets = [...sides.values()].filter(s => s.size === 2).length;
    const volumeUsd = list.reduce((a, t) => a + t.volumeUsd, 0);
    if (sides.size < MIN_WALLETS || twoSidedWallets < sides.size * MIN_TWO_SIDED_SHARE || volumeUsd < poolUsd * MIN_POOL_SHARE) continue;
    found.push({
      layout, wallets: [...sides.keys()], twoSidedWallets, volumeUsd,
      volumeShare: volumeUsd / poolUsd, matched: [...new Set(list.map(t => t.txHash))],
    });
  }
  return found;
}

/** Of the transactions where this wallet's token holdings changed, the share that touched any other token. */
export function otherTokenShare(wallet: string, base: string, history: readonly ParsedTransaction[]): number | null {
  let movements = 0;
  let others = 0;
  for (const tx of history) {
    const net = new Map<string, bigint>();
    for (const [sign, list] of [[-1n, tx.meta?.preTokenBalances], [1n, tx.meta?.postTokenBalances]] as const) {
      for (const b of list ?? []) {
        if (b.owner !== wallet || CURRENCIES.has(b.mint)) continue;
        net.set(b.mint, (net.get(b.mint) ?? 0n) + sign * BigInt(b.uiTokenAmount.amount));
      }
    }
    const moved = [...net].filter(([, change]) => change !== 0n).map(([mint]) => mint);
    if (!moved.length) continue;
    movements++;
    if (moved.some(mint => mint !== base)) others++;
  }
  return movements >= MIN_MOVEMENTS ? others / movements : null;
}

/**
 * Wallets that mostly trade other tokens. A bot that churns this pool but works across many tokens
 * fits market making; the churn bots behind fake volume seen so far touched a single token.
 */
export async function multiTokenWallets(
  rpc: Pick<SolanaRpc, "getRecentTransactions">, wallets: readonly string[], base: string, before?: number,
): Promise<string[]> {
  const shares = await Promise.all(wallets.map(wallet => readOtherTokenShare(rpc, wallet, base, before)));
  return wallets.filter((_, i) => (shares[i] ?? 0) > 0.5);
}

/** Null when the history cannot be read or is too thin to judge. */
async function readOtherTokenShare(rpc: Pick<SolanaRpc, "getRecentTransactions">, wallet: string, base: string, before?: number) {
  try {
    return otherTokenShare(wallet, base, await rpc.getRecentTransactions(wallet, { before, limit: HISTORY_LIMIT }));
  } catch {
    return null;
  }
}

/**
 * Keep a candidate only when its wallets do nothing but trade this token.
 * That separates a purpose-built group from active traders who share a router.
 * Without readable histories the group stays unlabeled.
 */
export async function confirmFleets(
  rpc: Pick<SolanaRpc, "getRecentTransactions">, candidates: readonly FleetCandidate[], base: string, before?: number,
): Promise<Fleet[]> {
  const fleets: Fleet[] = [];
  for (const candidate of candidates) {
    // Spread the sample over the group instead of taking its first wallets.
    const step = Math.max(1, candidate.wallets.length / HISTORY_SAMPLE);
    const sample = Array.from({ length: Math.min(HISTORY_SAMPLE, candidate.wallets.length) }, (_, i) => candidate.wallets[Math.floor(i * step)]);
    const shares = await Promise.all(sample.map(wallet => readOtherTokenShare(rpc, wallet, base, before)));
    const known = shares.filter(s => s !== null);
    const singleToken = known.filter(s => s <= MAX_OTHER_TOKEN_SHARE).length;
    if (known.length >= HISTORY_SAMPLE / 2 && singleToken >= known.length * MIN_SINGLE_TOKEN_SHARE) {
      fleets.push({ ...candidate, sampled: known.length, singleToken });
    }
  }
  return fleets;
}
