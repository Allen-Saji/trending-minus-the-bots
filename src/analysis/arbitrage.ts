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

export interface PassThrough {
  wallet: string;
  /**
   * same-pool: bought from and sold back into one pool vault within one transaction.
   * cycle: routed through other pools and ended in the starting asset, at a gain or a loss.
   * routing: an intermediate hop in a trade between two other tokens.
   */
  kind: "same-pool" | "cycle" | "routing";
  /** Owners of the token accounts the base token came from and went to. */
  from: string[];
  to: string[];
  /** Net change in the quote token, with native SOL folded in for wrapped SOL. Includes network fees. */
  quoteNet: number;
}

function signerQuoteNet(summary: TransactionSummary, wallet: string, quote: string) {
  const quoteDelta = summary.tokenDeltas.find(d => d.owner === wallet && d.mint === quote)?.delta ?? 0;
  return quote === WSOL ? quoteDelta + (summary.solDeltas.get(wallet) ?? 0) / 1e9 : quoteDelta;
}

/**
 * A signer received and sent the base token in one transaction and ended with
 * no net change. The caller already knows from the trade row that the
 * transaction traded this pool.
 */
export function findPassThrough(tx: ParsedTransaction, summary: TransactionSummary, base: string, quote: string): PassThrough | null {
  if (!tx.meta || summary.failed) return null;
  const legs = tokenTransfers(tx).filter(l => l.mint === base);
  for (const wallet of summary.signers) {
    if (summary.tokenDeltas.some(d => d.owner === wallet && d.mint === base)) continue;
    const incoming = legs.filter(l => l.to === wallet);
    const outgoing = legs.filter(l => l.from === wallet);
    if (!incoming.length || !outgoing.length) continue;
    const vaults = new Set([...incoming.map(l => l.fromAccount), ...outgoing.map(l => l.toAccount)]);
    const others = summary.tokenDeltas.filter(d => d.owner === wallet && d.mint !== base && d.mint !== quote && d.mint !== WSOL);
    const kind = vaults.size === 1 ? "same-pool" : others.length === 0 ? "cycle" : "routing";
    return {
      wallet, kind,
      from: [...new Set(incoming.map(l => l.from))], to: [...new Set(outgoing.map(l => l.to))],
      quoteNet: signerQuoteNet(summary, wallet, quote),
    };
  }
  return null;
}

/**
 * No signer holds the base token before or after. Two shapes remain:
 * holder: one non-signing account received (or sent) the whole amount and no other token,
 *   for example a smart wallet controlled by the signer. A directional trade.
 * hop: the base moved only between other pools while a signer swapped two other tokens.
 */
export function findIndirect(
  summary: TransactionSummary, base: string, quote: string, baseAmount: number, direction: "buy" | "sell",
): { kind: "holder"; wallet: string } | { kind: "hop"; wallet: string } | null {
  if (summary.failed || baseAmount <= 0) return null;
  if (summary.tokenDeltas.some(d => d.mint === base && summary.signers.includes(d.owner))) return null;
  const sign = direction === "buy" ? 1 : -1;
  const holders = summary.tokenDeltas.filter(d => {
    if (d.mint !== base || summary.signers.includes(d.owner) || d.delta * sign < baseAmount * 0.99) return false;
    // A pool trades one token for another, so it always shows a second change. A holder shows only the base token.
    return !summary.tokenDeltas.some(o => o.owner === d.owner && o.mint !== base);
  });
  if (holders.length === 1) return { kind: "holder", wallet: holders[0].owner };
  for (const wallet of summary.signers) {
    const others = summary.tokenDeltas.filter(d => d.owner === wallet && d.mint !== base && d.mint !== quote && d.mint !== WSOL);
    const gained = others.some(d => d.delta > 0);
    const spent = others.some(d => d.delta < 0);
    const quoteNet = signerQuoteNet(summary, wallet, quote);
    // Swapped one other token for another, or quote for another token (or back), with the base only in transit.
    if ((gained && (spent || quoteNet < 0)) || (spent && quoteNet > 0)) return { kind: "hop", wallet };
  }
  return null;
}
