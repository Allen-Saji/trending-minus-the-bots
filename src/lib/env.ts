import "server-only";
import { z } from "zod";
import { PUBLIC_MAINNET_RPC } from "./solana/rpc";

const emptyAsUndefined = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== "" ? v.trim() : undefined));

const envSchema = z.object({
  COINGECKO_API_KEY: emptyAsUndefined,
  HELIUS_API_KEY: emptyAsUndefined,
  SOLANA_RPC_URL: emptyAsUndefined.pipe(z.url().optional()),
});

export interface ServerEnv {
  coingeckoApiKey: string | undefined;
  /** May contain an API key: pass it to SolanaRpc, never log it. */
  solanaRpcUrl: string;
  solanaRpcLabel: "custom" | "helius" | "public";
}

/** Reads server-side configuration. Keys stay on the server; nothing here is NEXT_PUBLIC. */
export function readServerEnv(source: Record<string, string | undefined> = process.env): ServerEnv {
  const env = envSchema.parse(source);
  if (env.SOLANA_RPC_URL) {
    const label = new URL(env.SOLANA_RPC_URL).hostname.endsWith("helius-rpc.com") ? "helius" : "custom";
    return { coingeckoApiKey: env.COINGECKO_API_KEY, solanaRpcUrl: env.SOLANA_RPC_URL, solanaRpcLabel: label };
  }
  if (env.HELIUS_API_KEY) {
    return {
      coingeckoApiKey: env.COINGECKO_API_KEY,
      solanaRpcUrl: `https://mainnet.helius-rpc.com/?api-key=${encodeURIComponent(env.HELIUS_API_KEY)}`,
      solanaRpcLabel: "helius",
    };
  }
  return { coingeckoApiKey: env.COINGECKO_API_KEY, solanaRpcUrl: PUBLIC_MAINNET_RPC, solanaRpcLabel: "public" };
}
