import type { SolanaRpc } from "@/lib/solana/rpc";
import type { PoolTrade } from "@/lib/coingecko/types";

export interface Sandwich {
  slot: number;
  wallet: string;
  entry: string;
  middle: string;
  exit: string;
  quoteMint: string;
  grossQuoteGain: number;
}

/**
 * A conservative structural signal, not proof of intent. Only accept
 * consecutive block entries in a fully resolved three-swap pool slot.
 * The middle transaction is evidence, never part of the flagged volume.
 */
export async function inspectSandwiches(
  trades: readonly PoolTrade[],
  signers: ReadonlyMap<string, string>,
  rpc: Partial<Pick<SolanaRpc, "getBlockSignatures">>,
  limit: number,
  /** Known block positions (`transactionIndex`) by signature. Avoids a getBlock call when all three are present. */
  known?: ReadonlyMap<string, number>,
) {
  const slots = new Map<number, PoolTrade[]>();
  for (const t of trades) {
    const list = slots.get(t.slot) ?? [];
    list.push(t);
    slots.set(t.slot, list);
  }
  const matches: Sandwich[] = [];
  let candidates = 0, checked = 0, unavailable = 0;
  for (const [slot, rows] of slots) {
    if (rows.length !== 3 || new Set(rows.map(t => t.txHash)).size !== 3) continue;
    const wallets = rows.map(t => signers.get(t.txHash));
    if (wallets.includes(undefined) || new Set(wallets).size !== 2) continue;
    if (new Set(rows.map(t => t.kind)).size !== 2) continue;
    candidates++;
    let positions: ReadonlyMap<string, number>;
    if (known && rows.every(t => known.has(t.txHash))) {
      positions = known;
    } else {
      if (!rpc.getBlockSignatures || checked >= limit) continue;
      checked++;
      let signatures;
      try {
        signatures = await rpc.getBlockSignatures(slot);
      } catch {
        unavailable++;
        continue;
      }
      if (!signatures || rows.some(t => !signatures.includes(t.txHash))) {
        unavailable++;
        continue;
      }
      positions = new Map(signatures.map((s, i) => [s, i]));
    }
    const [first, middle, last] = rows.sort((a,b) => positions.get(a.txHash)! - positions.get(b.txHash)!);
    if (positions.get(last.txHash)! - positions.get(first.txHash)! !== 2) continue;
    const wallet = signers.get(first.txHash)!;
    if (wallet !== signers.get(last.txHash) || first.kind !== middle.kind || first.kind === last.kind) continue;
    if (first.fromToken !== middle.fromToken || first.toToken !== middle.toToken ||
        first.fromToken !== last.toToken || first.toToken !== last.fromToken) continue;
    const [buy, sell] = first.kind === "buy" ? [first, last] : [last, first];
    if (buy.toAmount <= 0 || buy.toAmount !== sell.fromAmount || sell.toAmount <= buy.fromAmount) continue;
    // The intervening trader must have received a worse rate in the same direction.
    if (middle.fromAmount <= 0 || middle.toAmount <= 0 ||
        middle.toAmount * first.fromAmount >= first.toAmount * middle.fromAmount) continue;
    matches.push({
      slot, wallet, entry: first.txHash, middle: middle.txHash, exit: last.txHash,
      quoteMint: buy.fromToken, grossQuoteGain: sell.toAmount - buy.fromAmount,
    });
  }
  return { matches, candidates, checked, unavailable };
}

const SPREAD_MAX_SLOTS = 8;
const SPREAD_SIZE_TOLERANCE = 0.1;

export interface SpreadSandwich {
  slot: number;
  slots: number;
  wallet: string;
  entries: string[];
  victims: string[];
  exits: string[];
  grossQuoteGain: number;
}

/**
 * Sandwiches whose legs land in different slots or are split over several swaps.
 * Within 8 slots one wallet buys, others buy at a worse price, and the wallet sells
 * the same amount (10% tolerance) for more than it paid. Leg matching follows the
 * instance rules in arXiv 2612.13805. The result is a pattern, not proof of intent:
 * a lucky three-second flip looks the same.
 */
export function findSpreadSandwiches(
  trades: readonly PoolTrade[],
  traders: ReadonlyMap<string, string>,
  positions: ReadonlyMap<string, number>,
  skipWallets: ReadonlySet<string> = new Set(),
): SpreadSandwich[] {
  const ordered = trades.filter(t => traders.has(t.txHash) && positions.has(t.txHash) && t.fromAmount > 0 && t.toAmount > 0)
    .sort((a, b) => a.slot - b.slot || positions.get(a.txHash)! - positions.get(b.txHash)!);
  const found: SpreadSandwich[] = [];
  const used = new Set<string>();
  for (const [i, first] of ordered.entries()) {
    const wallet = traders.get(first.txHash)!;
    if (first.kind !== "buy" || used.has(first.txHash) || skipWallets.has(wallet)) continue;
    const entries = [first], victims: PoolTrade[] = [], exits: PoolTrade[] = [];
    let bought = first.toAmount, paid = first.fromAmount, sold = 0, received = 0;
    for (const t of ordered.slice(i + 1)) {
      if (t.slot - first.slot > SPREAD_MAX_SLOTS) break;
      if (traders.get(t.txHash) !== wallet) {
        if (t.kind === "buy" && !exits.length) victims.push(t);
        continue;
      }
      if (t.kind === "buy") {
        if (victims.length) break;
        entries.push(t);
        bought += t.toAmount;
        paid += t.fromAmount;
        continue;
      }
      if (!victims.length) break;
      exits.push(t);
      sold += t.fromAmount;
      received += t.toAmount;
      if (sold > bought * (1 + SPREAD_SIZE_TOLERANCE)) break;
      if (sold < bought * (1 - SPREAD_SIZE_TOLERANCE)) continue;
      const worse = victims.filter(v => v.fromAmount / v.toAmount > paid / bought);
      if (received > paid && worse.length) {
        for (const leg of [...entries, ...exits]) used.add(leg.txHash);
        found.push({
          slot: first.slot, slots: t.slot - first.slot + 1, wallet,
          entries: entries.map(e => e.txHash), victims: worse.map(v => v.txHash), exits: exits.map(e => e.txHash),
          grossQuoteGain: received - paid,
        });
      }
      break;
    }
  }
  return found;
}
