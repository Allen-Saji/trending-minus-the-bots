import { z } from "zod";
import type { ParsedTransaction } from "./schemas";

export function instructions(tx: ParsedTransaction) {
  const groups = new Map(tx.meta?.innerInstructions?.map(g => [g.index, g.instructions]));
  return tx.transaction.message.instructions.flatMap((ix, index) => [ix, ...(groups.get(index) ?? [])]);
}

const transfer = z.object({
  type: z.enum(["transfer", "transferChecked"]),
  info: z.object({
    source: z.string(), destination: z.string(),
    amount: z.string().optional(),
    tokenAmount: z.object({ amount: z.string() }).optional(),
  }),
});

export interface TokenTransfer {
  /** Owners of the source and destination token accounts. */
  from: string;
  to: string;
  /** The token accounts themselves. Distinguishes pools that share one authority. */
  fromAccount: string;
  toAccount: string;
  mint: string;
  raw: bigint;
}

/** Only use legs with known owners on both sides. A closed temporary account may be missing. */
export function tokenTransfers(tx: ParsedTransaction): TokenTransfer[] {
  const keys = tx.transaction.message.accountKeys;
  const accounts = new Map<string, { owner: string; mint: string }>();
  for (const b of [...tx.meta?.preTokenBalances ?? [], ...tx.meta?.postTokenBalances ?? []]) {
    const address = keys[b.accountIndex]?.pubkey;
    if (address && b.owner) accounts.set(address, { owner: b.owner, mint: b.mint });
  }
  const transfers: TokenTransfer[] = [];
  for (const ix of instructions(tx)) {
    if (ix.program !== "spl-token" && ix.program !== "spl-token-2022") continue;
    const parsed = transfer.safeParse(ix.parsed);
    if (!parsed.success) continue;
    const { source, destination, amount, tokenAmount } = parsed.data.info;
    const raw = tokenAmount?.amount ?? amount;
    const from = accounts.get(source);
    const to = accounts.get(destination);
    if (!from || !to || from.owner === to.owner || from.mint !== to.mint || !raw || !/^\d+$/.test(raw)) continue;
    if (BigInt(raw) > 0n) {
      transfers.push({ from: from.owner, to: to.owner, fromAccount: source, toAccount: destination, mint: from.mint, raw: BigInt(raw) });
    }
  }
  return transfers;
}
