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
