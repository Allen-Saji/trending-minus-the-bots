import type { ParsedTransaction } from "./schemas";

export interface TokenDelta {
  /** Wallet or program account that owns the token account. */
  owner: string;
  mint: string;
  /** Change in whole tokens (decimals applied). */
  delta: number;
}

export interface TransactionSummary {
  signature: string;
  slot: number;
  blockTime: number | null;
  failed: boolean;
  feeLamports: number;
  feePayer: string;
  signers: string[];
  /** Every program invoked, top-level and inner, in first-seen order. */
  programIds: string[];
  /** Lamport change per account, excluding unchanged accounts. */
  solDeltas: Map<string, number>;
  /** Token change per (owner, mint), excluding zero changes. */
  tokenDeltas: TokenDelta[];
}

function toWholeTokens(raw: bigint, decimals: number): number {
  return Number(raw) / 10 ** decimals;
}

export function summarizeTransaction(tx: ParsedTransaction): TransactionSummary {
  const { accountKeys, instructions } = tx.transaction.message;
  const meta = tx.meta;

  const programIds = new Set<string>(instructions.map((ix) => ix.programId));
  for (const inner of meta?.innerInstructions ?? []) {
    for (const ix of inner.instructions) programIds.add(ix.programId);
  }

  const solDeltas = new Map<string, number>();
  if (meta) {
    accountKeys.forEach((key, i) => {
      const delta = (meta.postBalances[i] ?? 0) - (meta.preBalances[i] ?? 0);
      if (delta !== 0) solDeltas.set(key.pubkey, (solDeltas.get(key.pubkey) ?? 0) + delta);
    });
  }

  // Match pre and post balances by account index. An account missing on one side
  // was opened or closed in this transaction, so its balance there is zero.
  const byIndex = new Map<number, { owner: string; mint: string; decimals: number; pre: bigint; post: bigint }>();
  const record = (b: NonNullable<NonNullable<ParsedTransaction["meta"]>["preTokenBalances"]>[number], side: "pre" | "post") => {
    const entry = byIndex.get(b.accountIndex) ?? {
      owner: b.owner ?? accountKeys[b.accountIndex]?.pubkey ?? `account#${b.accountIndex}`,
      mint: b.mint,
      decimals: b.uiTokenAmount.decimals,
      pre: 0n,
      post: 0n,
    };
    entry[side] = BigInt(b.uiTokenAmount.amount);
    byIndex.set(b.accountIndex, entry);
  };
  for (const b of meta?.preTokenBalances ?? []) record(b, "pre");
  for (const b of meta?.postTokenBalances ?? []) record(b, "post");

  const deltas = new Map<string, { owner: string; mint: string; decimals: number; raw: bigint }>();
  for (const { owner, mint, decimals, pre, post } of byIndex.values()) {
    const key = `${owner}:${mint}`;
    const entry = deltas.get(key) ?? { owner, mint, decimals, raw: 0n };
    entry.raw += post - pre;
    deltas.set(key, entry);
  }

  return {
    signature: tx.transaction.signatures[0],
    slot: tx.slot,
    blockTime: tx.blockTime,
    failed: meta?.err != null,
    feeLamports: meta?.fee ?? 0,
    feePayer: accountKeys[0].pubkey,
    signers: accountKeys.filter((k) => k.signer).map((k) => k.pubkey),
    programIds: [...programIds],
    solDeltas,
    tokenDeltas: [...deltas.values()]
      .filter((d) => d.raw !== 0n)
      .map((d) => ({ owner: d.owner, mint: d.mint, delta: toWholeTokens(d.raw, d.decimals) })),
  };
}

export type TraderSource = "signer-balance" | "reported";

export interface ResolvedTrader {
  trader: string;
  feePayer: string;
  source: TraderSource;
}

/**
 * Finds the wallet that actually traded `mint` in this transaction.
 *
 * CoinGecko reports a signer, usually the fee payer. When a relayer pays fees for
 * another signer, the trader is the signer whose balance of `mint` changed. When no
 * signer holds the tokens directly (a program-owned vault), the reported signer is
 * the best available answer and is marked as such.
 */
export function resolveTrader(summary: TransactionSummary, mint: string, reportedFrom: string): ResolvedTrader {
  const signers = new Set(summary.signers);
  let best: { owner: string; size: number } | undefined;
  for (const d of summary.tokenDeltas) {
    if (d.mint !== mint || !signers.has(d.owner)) continue;
    const size = Math.abs(d.delta);
    if (!best || size > best.size) best = { owner: d.owner, size };
  }
  return best
    ? { trader: best.owner, feePayer: summary.feePayer, source: "signer-balance" }
    : { trader: reportedFrom, feePayer: summary.feePayer, source: "reported" };
}
