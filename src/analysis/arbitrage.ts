import type { ParsedTransaction } from "@/lib/solana/schemas";
import type { TransactionSummary } from "@/lib/solana/transaction";
import { tokenTransfers, type TokenTransfer } from "@/lib/solana/transfers";

const WSOL = "So11111111111111111111111111111111111111112";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

interface Swap {
  counterparty: string;
  input: string;
  output: string;
  spent: bigint;
  received: bigint;
}

export interface Cycle {
  wallet: string;
  route: Omit<Swap, "spent" | "received">[];
  quoteMint: string;
  quoteGain: number;
  nativeLamportsDelta: number;
}

// Net transfers per counterparty in first-seen order. One-way fees, refunds
// and flash loans in a single mint cannot form a swap.
function signerSwaps(legs: TokenTransfer[], wallet: string) {
  const flows = new Map<string, Map<string, bigint>>();
  for (const { from, to, mint, raw } of legs) {
    if (from !== wallet && to !== wallet) continue;
    const peer = from === wallet ? to : from;
    const net = flows.get(peer) ?? new Map<string, bigint>();
    net.set(mint, (net.get(mint) ?? 0n) + (from === wallet ? -raw : raw));
    flows.set(peer, net);
  }
  const swaps: Swap[] = [];
  for (const [counterparty, net] of flows) {
    const inputs = [...net].filter(([, amount]) => amount < 0n);
    const outputs = [...net].filter(([, amount]) => amount > 0n);
    if (inputs.length !== 1 || outputs.length !== 1) continue;
    const [[input, sent]] = inputs;
    const [[output, received]] = outputs;
    swaps.push({ counterparty, input, output, spent: -sent, received });
  }
  return swaps;
}

/**
 * Require a fully linked quote -> ... -> base -> ... -> quote path.
 * USDC gains are gross of SOL fees. Never convert SOL to USD without a price.
 */
export function findCycle(tx: ParsedTransaction, summary: TransactionSummary, base: string, quote: string): Cycle | null {
  if (!tx.meta || summary.failed || (quote !== WSOL && quote !== USDC) || base === quote) return null;
  for (const wallet of summary.signers) {
    const balances = summary.tokenDeltas.filter(d => d.owner === wallet);
    if (balances.some(d => d.mint === base || (d.mint !== quote && d.delta < 0))) continue;
    const quoteGain = balances.find(d => d.mint === quote)?.delta ?? 0;
    const nativeLamportsDelta = summary.solDeltas.get(wallet) ?? 0;
    if (quoteGain <= 0 || (quote === WSOL && Math.round(quoteGain * 1e9) + nativeLamportsDelta <= 0)) continue;

    const swaps = signerSwaps(tokenTransfers(tx), wallet);
    if (swaps.length < 2 || !swaps.some(s => s.output === base)) continue;
    const first = swaps[0], last = swaps[swaps.length - 1];
    if (first.input !== quote || last.output !== quote || last.received <= first.spent) continue;
    if (swaps.some((s, i) => i > 0 && (s.input !== swaps[i-1].output || s.spent !== swaps[i-1].received))) continue;
    const route = swaps.map(({ counterparty, input, output }) => ({ counterparty, input, output }));
    return { wallet, route, quoteMint: quote, quoteGain, nativeLamportsDelta };
  }
  return null;
}
