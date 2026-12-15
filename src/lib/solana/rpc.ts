import "server-only";
import { z } from "zod";
import { fetchJson } from "../http/fetch-json";
import { RateLimiter } from "../http/rate-limiter";
import { parsedTransaction, signatureInfo, type ParsedTransaction, type SignatureInfo } from "./schemas";

export const PUBLIC_MAINNET_RPC = "https://api.mainnet-beta.solana.com";

export class RpcError extends Error {
  constructor(
    readonly method: string,
    readonly code: number,
    message: string,
  ) {
    super(`Solana RPC ${method} failed (${code}): ${message}`);
    this.name = "RpcError";
  }
}

/** Helius credits per call. Every other standard method costs 1. */
const HISTORY_PAGE_CREDITS = 10;

const historyPage = z.object({
  data: z.array(z.unknown()),
  paginationToken: z.string().nullable().optional(),
});

export interface PoolHistoryOptions {
  /** Unix seconds, inclusive. */
  fromTime: number;
  /** Unix seconds, exclusive. */
  toTime: number;
  paginationToken?: string;
  limit?: number;
  /** Keep only transactions that move this mint for `address` or its token accounts. Drops pool reads by bots. */
  mint?: string;
}

const indexedTransaction = parsedTransaction.extend({ transactionIndex: z.number() });
export type IndexedTransaction = z.infer<typeof indexedTransaction>;

export interface RpcUsage {
  calls: Record<string, number>;
  /** Estimated from Helius list prices. The dashboard is authoritative. */
  credits: number;
}

const rpcEnvelope = z.object({
  result: z.unknown().optional(),
  error: z.object({ code: z.number(), message: z.string() }).optional(),
});

export interface SolanaRpcOptions {
  /** May embed an API key (Helius); it is never included in logs or errors. */
  url: string;
  requestsPerSecond?: number;
  fetchImpl?: typeof fetch;
}

export class SolanaRpc {
  private readonly url: string;
  private readonly limiter: RateLimiter;
  private readonly fetchImpl: typeof fetch | undefined;
  private nextId = 1;
  // One shared object, so wrappers built with Object.create still count into it.
  private readonly meter: RpcUsage = { calls: {}, credits: 0 };

  constructor(options: SolanaRpcOptions) {
    this.url = options.url;
    this.limiter = RateLimiter.perMinute((options.requestsPerSecond ?? 8) * 60);
    this.fetchImpl = options.fetchImpl;
  }

  /** Returns null when the node does not have the transaction. */
  async getTransaction(signature: string): Promise<ParsedTransaction | null> {
    const result = await this.call("getTransaction", [
      signature,
      // Version 1 is the newest transaction format; nodes reject older max versions for it.
      { encoding: "jsonParsed", maxSupportedTransactionVersion: 1, commitment: "confirmed" },
    ]);
    return result === null ? null : parsedTransaction.parse(result);
  }

  /** Fetch block order only, without the full transaction bodies. */
  async getBlockSignatures(slot: number): Promise<string[] | null> {
    const result = await this.call("getBlock", [
      slot,
      { commitment: "confirmed", transactionDetails: "signatures", rewards: false, maxSupportedTransactionVersion: 1 },
    ]);
    return result === null ? null : z.object({ signatures: z.array(z.string()) }).parse(result).signatures;
  }

  /**
   * Helius-only: successful transactions that reference `address` in a time
   * window, oldest first, with each transaction's position in its block.
   * One page of up to 100 costs 10 credits, against 1 credit per getTransaction.
   */
  async getTransactionsForAddress(address: string, options: PoolHistoryOptions) {
    const limit = options.limit ?? 100;
    const result = await this.call("getTransactionsForAddress", [
      address,
      {
        transactionDetails: "full",
        encoding: "jsonParsed",
        maxSupportedTransactionVersion: 1,
        // The token transfer filter requires finalized; windows end well behind the tip.
        commitment: "finalized",
        sortOrder: "asc",
        limit,
        paginationToken: options.paginationToken,
        filters: {
          blockTime: { gte: options.fromTime, lt: options.toTime },
          status: "succeeded",
          ...(options.mint ? { tokenAccounts: "balanceChanged", tokenTransfer: { mint: options.mint } } : {}),
        },
      },
    ], (r) => HISTORY_PAGE_CREDITS * Math.max(1, Math.ceil(historyPage.parse(r).data.length / 100)));
    const page = historyPage.parse(result);
    return { transactions: page.data.map((raw) => indexedTransaction.parse(raw)), paginationToken: page.paginationToken ?? null };
  }

  /** The oldest transactions of an address, without the signature page cap. 10 credits. */
  async getFirstTransactions(address: string, limit = 5): Promise<IndexedTransaction[]> {
    const result = await this.call("getTransactionsForAddress", [
      address,
      {
        transactionDetails: "full",
        encoding: "jsonParsed",
        maxSupportedTransactionVersion: 1,
        commitment: "confirmed",
        sortOrder: "asc",
        limit,
        filters: { status: "succeeded" },
      },
    ], () => HISTORY_PAGE_CREDITS);
    return historyPage.parse(result).data.map((raw) => indexedTransaction.parse(raw));
  }

  /** The newest successful transactions of an address before a point in time (unix seconds). 10 credits. */
  async getRecentTransactions(address: string, options: { before?: number; limit?: number } = {}): Promise<IndexedTransaction[]> {
    const result = await this.call("getTransactionsForAddress", [
      address,
      {
        transactionDetails: "full",
        encoding: "jsonParsed",
        maxSupportedTransactionVersion: 1,
        commitment: "finalized",
        sortOrder: "desc",
        limit: options.limit ?? 50,
        filters: { status: "succeeded", ...(options.before ? { blockTime: { lt: options.before } } : {}) },
      },
    ], () => HISTORY_PAGE_CREDITS);
    return historyPage.parse(result).data.map((raw) => indexedTransaction.parse(raw));
  }

  usage(): RpcUsage {
    return { calls: { ...this.meter.calls }, credits: this.meter.credits };
  }

  /** Newest first. Pass `before` to page backwards. */
  async getSignaturesForAddress(
    address: string,
    options: { before?: string; limit?: number } = {},
  ): Promise<SignatureInfo[]> {
    const result = await this.call("getSignaturesForAddress", [
      address,
      { limit: options.limit ?? 1000, before: options.before, commitment: "confirmed" },
    ]);
    return z.array(signatureInfo).parse(result);
  }

  private async call(method: string, params: unknown[], cost: (result: unknown) => number = () => 1): Promise<unknown> {
    const json = await fetchJson(this.url, {
      init: {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: this.nextId++, method, params }),
      },
      target: `solana-rpc ${method}`,
      limiter: this.limiter,
      fetchImpl: this.fetchImpl,
    });
    const envelope = rpcEnvelope.parse(json);
    this.meter.calls[method] = (this.meter.calls[method] ?? 0) + 1;
    // Helius does not bill failed responses.
    if (envelope.error) throw new RpcError(method, envelope.error.code, envelope.error.message);
    this.meter.credits += cost(envelope.result);
    return envelope.result ?? null;
  }
}
