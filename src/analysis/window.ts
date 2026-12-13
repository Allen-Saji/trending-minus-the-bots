import type { CoinGeckoClient } from "@/lib/coingecko/client";
import type { PoolTrade } from "@/lib/coingecko/types";
import type { IndexedTransaction, SolanaRpc } from "@/lib/solana/rpc";
import type { ParsedTransaction } from "@/lib/solana/schemas";

export interface ObservationWindow {
  /** Unix seconds, inclusive. */
  from: number;
  /** Unix seconds, exclusive. */
  to: number;
}

export interface WindowCaps {
  /** CoinGecko trade pages of 300 rows. */
  maxTradePages?: number;
  /** Helius history pages of 100 transactions, 10 credits each. */
  maxTransactionPages?: number;
}

export interface PoolWindow {
  /** The address whose history was read: the pool, or its base vault when the pool does not own the vault. */
  historyAddress: string;
  window: ObservationWindow;
  trades: PoolTrade[];
  tradesTruncated: boolean;
  transactions: Map<string, IndexedTransaction>;
  transactionsTruncated: boolean;
}

/** End a window this many seconds before now, so both sources have indexed it. */
export const INDEX_LAG_SECONDS = 90;

export function recentWindow(minutes: number, now = Date.now()): ObservationWindow {
  if (!Number.isFinite(minutes) || minutes <= 0) throw new RangeError("Window length must be positive");
  const to = Math.floor(now / 1000) - INDEX_LAG_SECONDS;
  return { from: to - Math.round(minutes * 60), to };
}

/**
 * The pool's base-token vault in a decoded trade: the non-signer token account
 * whose balance moved by the trade's base amount, opposite to the trader.
 */
export function findBaseVault(tx: ParsedTransaction, trade: PoolTrade, base: string): string | null {
  const keys = tx.transaction.message.accountKeys;
  const signers = new Set(keys.filter(k => k.signer).map(k => k.pubkey));
  const amount = trade.toToken === base ? trade.toAmount : trade.fromAmount;
  const expectedSign = trade.toToken === base ? -1 : 1;
  const change = new Map<number, { owner?: string; decimals: number; pre: bigint; post: bigint }>();
  for (const [side, list] of [["pre", tx.meta?.preTokenBalances], ["post", tx.meta?.postTokenBalances]] as const) {
    for (const b of list ?? []) {
      if (b.mint !== base) continue;
      const entry = change.get(b.accountIndex) ?? { owner: b.owner, decimals: b.uiTokenAmount.decimals, pre: 0n, post: 0n };
      entry[side] = BigInt(b.uiTokenAmount.amount);
      change.set(b.accountIndex, entry);
    }
  }
  const matches = [...change].filter(([, c]) => {
    if (!c.owner || signers.has(c.owner)) return false;
    const delta = Number(c.post - c.pre) / 10 ** c.decimals;
    return Math.sign(delta) === expectedSign && Math.abs(Math.abs(delta) - amount) <= amount * 0.01;
  });
  return matches.length === 1 ? keys[matches[0][0]]?.pubkey ?? null : null;
}

async function readHistory(
  rpc: Pick<SolanaRpc, "getTransactionsForAddress">, address: string, mint: string | undefined, window: ObservationWindow, maxPages: number,
) {
  const transactions = new Map<string, IndexedTransaction>();
  let token: string | undefined;
  for (let page = 0; ; page++) {
    if (page >= maxPages) return { transactions, truncated: true };
    const result = await rpc.getTransactionsForAddress(address, {
      fromTime: window.from, toTime: window.to, mint, paginationToken: token, limit: 100,
    });
    for (const tx of result.transactions) transactions.set(tx.transaction.signatures[0], tx);
    if (!result.paginationToken || result.transactions.length < 100) return { transactions, truncated: false };
    token = result.paginationToken;
  }
}

/**
 * Every CoinGecko trade row and every decoded pool transaction that moved the
 * base token in one window. Truncation is reported, never hidden.
 */
export async function fetchPoolWindow(
  cg: Pick<CoinGeckoClient, "tradesRange">,
  rpc: Pick<SolanaRpc, "getTransactionsForAddress"> & Partial<Pick<SolanaRpc, "getTransaction">>,
  pool: { address: string; baseTokenAddress: string },
  window: ObservationWindow,
  caps: WindowCaps = {},
): Promise<PoolWindow> {
  const { maxTradePages = 40, maxTransactionPages = 100 } = caps;
  const range = await cg.tradesRange(pool.address, {
    from: new Date(window.from * 1000),
    to: new Date(window.to * 1000),
    maxPages: maxTradePages,
  });
  // CoinGecko filters by second; keep exactly the window on both sides.
  const trades = range.trades.filter((t) => t.timestamp >= window.from * 1000 && t.timestamp < window.to * 1000);

  let historyAddress = pool.address;
  let history = await readHistory(rpc, pool.address, pool.baseTokenAddress, window, maxTransactionPages);
  // Pools such as Raydium AMM v4 keep their vaults under a shared authority. Read the vault instead.
  if (history.transactions.size === 0 && trades.length > 0 && rpc.getTransaction) {
    for (const trade of trades.slice(0, 3)) {
      const tx = await rpc.getTransaction(trade.txHash);
      const vault = tx && findBaseVault(tx, trade, pool.baseTokenAddress);
      if (!vault) continue;
      historyAddress = vault;
      // The token transfer filter matches owners, not token accounts. Every transaction that names the vault is wanted anyway.
      history = await readHistory(rpc, vault, undefined, window, maxTransactionPages);
      break;
    }
  }
  const { transactions, truncated: transactionsTruncated } = history;
  return { historyAddress, window, trades, tradesTruncated: range.truncated, transactions, transactionsTruncated };
}
