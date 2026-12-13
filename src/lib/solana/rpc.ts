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

  private async call(method: string, params: unknown[]): Promise<unknown> {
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
    if (envelope.error) throw new RpcError(method, envelope.error.code, envelope.error.message);
    return envelope.result ?? null;
  }
}
