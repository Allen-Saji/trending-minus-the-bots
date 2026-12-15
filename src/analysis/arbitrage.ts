import type { ParsedTransaction } from "@/lib/solana/schemas";
import type { TransactionSummary } from "@/lib/solana/transaction";
import { tokenTransfers, type TokenTransfer } from "@/lib/solana/transfers";

export const WSOL = "So11111111111111111111111111111111111111112";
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

/** Room for decimal rounding only. */
const MIRROR_TOLERANCE = 1e-5;

/**
 * A program-owned account that swapped directly with the pool: it gained exactly what the
 * pool gave and paid what the pool received. Trading bots keep their funds this way, so no signer
 * ever holds the token. The match must be near exact: another pool on a break-even arbitrage route
 * comes within a percent, but the route's profit and fees keep it from being equal.
 */
export function findVaultTrader(
  summary: TransactionSummary, base: string, quote: string, baseDelta: number, quoteDelta: number,
): string | null {
  if (summary.failed || !baseDelta || !quoteDelta) return null;
  const same = (value: number, target: number) => Math.abs(value - target) <= Math.abs(target) * MIRROR_TOLERANCE;
  const owners = summary.tokenDeltas.filter(d => d.mint === base && !summary.signers.includes(d.owner) && same(d.delta, baseDelta));
  if (owners.length !== 1) return null;
  const changes = summary.tokenDeltas.filter(d => d.owner === owners[0].owner);
  const paid = changes.find(d => d.mint === quote);
  return changes.length === 2 && paid && same(paid.delta, quoteDelta) ? owners[0].owner : null;
}

/**
 * Wallets usually hold SOL natively, so a swap in a SOL-based pool leaves their wrapped balance unchanged.
 * Count native SOL as the token, and ignore changes too small to be the trade, such as fees and rent.
 */
export function withNativeSol(summary: TransactionSummary, tradeAmount: number): TransactionSummary {
  const rest = summary.tokenDeltas.filter(d => d.mint !== WSOL || !summary.signers.includes(d.owner));
  const native = summary.signers.flatMap(owner => {
    const wrapped = summary.tokenDeltas.find(d => d.owner === owner && d.mint === WSOL)?.delta ?? 0;
    const fee = owner === summary.feePayer ? summary.feeLamports : 0;
    const delta = wrapped + ((summary.solDeltas.get(owner) ?? 0) + fee) / 1e9;
    return Math.abs(delta) > tradeAmount * 0.05 ? [{ owner, mint: WSOL, delta }] : [];
  });
  return { ...summary, tokenDeltas: [...rest, ...native] };
}

/**
 * A relayed route where no signer holds any of the tokens. The base went to a next pool, which paid out a
 * third token to someone outside this pair. If that third token had come back to the quote side instead, the
 * account could be a smart wallet buying with it, so that case is left alone.
 */
export function findRelayedHop(summary: TransactionSummary, base: string, quote: string, baseDelta: number): string | null {
  if (summary.failed || !baseDelta) return null;
  const pairTokens = new Set([base, quote, WSOL]);
  const changes = (owner: string) => summary.tokenDeltas.filter(d => d.owner === owner);
  for (const next of summary.tokenDeltas) {
    if (next.mint !== base || summary.signers.includes(next.owner) || Math.abs(next.delta - baseDelta) > Math.abs(baseDelta) * 0.01) continue;
    const third = changes(next.owner).find(d => !pairTokens.has(d.mint) && Math.sign(d.delta) === -Math.sign(baseDelta));
    if (third && summary.tokenDeltas.some(d => d.mint === third.mint && d.owner !== next.owner &&
      Math.sign(d.delta) === -Math.sign(third.delta) && !changes(d.owner).some(c => c.mint === quote))) return summary.feePayer;
  }
  return null;
}
