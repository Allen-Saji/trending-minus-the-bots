import { z } from "zod";
import type { SolanaRpc } from "@/lib/solana/rpc";
import { instructions } from "@/lib/solana/transfers";

export interface Funding {
  funder: string;
  timestamp: number;
  signature: string;
  lamports: number;
}

const payment = z.object({
  type: z.literal("transfer"),
  info: z.object({ source: z.string(), destination: z.string(), lamports: z.number().positive() }),
});

type FundingReader = Pick<SolanaRpc, "getTransaction" | "getSignaturesForAddress">;
type ParsedTx = NonNullable<Awaited<ReturnType<SolanaRpc["getTransaction"]>>>;

export type FundingResult =
  | { status: "direct"; receipt: Funding }
  | { status: "history-capped" | "missing" | "ambiguous" | "rpc-error" };

/** One bounded history page. A full page does not establish a wallet's age. */
export async function inspectFunding(rpc: FundingReader, wallet: string): Promise<FundingResult> {
  const limit = 100;
  const page = await rpc.getSignaturesForAddress(wallet, { limit });
  if (page.length >= limit) return { status: "history-capped" };
  const first = page.filter(s => s.err === null).at(-1);
  if (!first) return { status: "missing" };
  const tx = await rpc.getTransaction(first.signature);
  if (!tx?.meta || tx.meta.err !== null || tx.blockTime === null ||
      tx.transaction.signatures[0] !== first.signature || tx.slot !== first.slot) return { status: "missing" };
  return receiptFrom(tx, wallet);
}

/** The wallet's first transaction must be a single direct SOL payment into an empty account, signed by the sender. */
function receiptFrom(tx: ParsedTx, wallet: string): FundingResult {
  if (!tx.meta || tx.meta.err !== null || tx.blockTime === null) return { status: "missing" };
  const keys = tx.transaction.message.accountKeys;
  const index = keys.findIndex(k => k.pubkey === wallet);
  if (tx.meta.preBalances[index] !== 0 || !(tx.meta.postBalances[index] > 0)) return { status: "ambiguous" };
  const receipts = [];
  for (const ix of instructions(tx)) {
    if (ix.programId !== "11111111111111111111111111111111") continue;
    const result = payment.safeParse(ix.parsed);
    if (result.success && result.data.info.destination === wallet) receipts.push(result.data.info);
  }
  if (receipts.length !== 1) return { status: "ambiguous" };
  const { source, lamports } = receipts[0];
  if (source === wallet || !keys.some(k => k.pubkey === source && k.signer)) return { status: "ambiguous" };
  const signature = tx.transaction.signatures[0];
  return { status: "direct", receipt: { funder: source, signature, timestamp: tx.blockTime * 1000, lamports } };
}

/** Helius full history, oldest first: no page cap. 10 credits per wallet. */
export async function inspectFirstFunding(
  rpc: Pick<SolanaRpc, "getFirstTransactions">, wallet: string,
): Promise<FundingResult> {
  const [first] = await rpc.getFirstTransactions(wallet, 1);
  return first ? receiptFrom(first, wallet) : { status: "missing" };
}
