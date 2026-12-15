import type { ParsedTransaction } from "@/lib/solana/schemas";
import { APP_FEE_WALLETS, COMPANION_PROGRAMS, DEX_PROGRAMS, FOMO_GAS_SPONSOR, SWAP_PROGRAMS, type ToolKind } from "./tool-addresses";

export interface Tool {
  name: string;
  kind: ToolKind;
  /** The program behind a custom label, so it can be looked up. */
  program?: string;
}

/**
 * Which software sent a swap: a trading app, an aggregator, a direct pool call or
 * an unlabeled program. An app's fee payment is stronger evidence than the router,
 * because several apps send their orders through Jupiter.
 */
export function identifyTool(tx: ParsedTransaction): Tool {
  const { accountKeys, instructions } = tx.transaction.message;
  if (accountKeys[0].pubkey === FOMO_GAS_SPONSOR) return { name: "FOMO", kind: "app" };
  for (const [i, key] of accountKeys.entries()) {
    const app = APP_FEE_WALLETS[key.pubkey];
    if (app && !key.signer && (tx.meta?.postBalances[i] ?? 0) > (tx.meta?.preBalances[i] ?? 0)) return { name: app, kind: "app" };
  }
  const program = instructions.find(ix => !COMPANION_PROGRAMS.has(ix.programId))?.programId;
  if (!program) return { name: "Unknown", kind: "unknown" };
  if (SWAP_PROGRAMS[program]) return SWAP_PROGRAMS[program];
  if (DEX_PROGRAMS.has(program)) return { name: "Direct to pool", kind: "direct" };
  return { name: `Program ${program.slice(0, 4)}...${program.slice(-4)}`, kind: "custom", program };
}

/** The ordered top-level programs. Transactions built by one script share this layout. */
export function transactionLayout(tx: ParsedTransaction): string {
  return tx.transaction.message.instructions.map(ix => ix.programId).join(",");
}
