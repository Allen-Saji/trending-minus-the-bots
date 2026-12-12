import { describe, expect, it } from "vitest";
import { readServerEnv } from "./env";

describe("readServerEnv", () => {
  it("prefers a full RPC URL and recognizes Helius", () => {
    const env = readServerEnv({ SOLANA_RPC_URL: "https://mainnet.helius-rpc.com/?api-key=abc", HELIUS_API_KEY: "other" });
    expect(env).toMatchObject({ solanaRpcUrl: "https://mainnet.helius-rpc.com/?api-key=abc", solanaRpcLabel: "helius" });
  });

  it("builds the Helius URL from a bare key", () => {
    expect(readServerEnv({ HELIUS_API_KEY: "abc" })).toMatchObject({ solanaRpcLabel: "helius", solanaRpcUrl: "https://mainnet.helius-rpc.com/?api-key=abc" });
  });

  it("falls back to public RPC and keyless CoinGecko when nothing is set", () => {
    expect(readServerEnv({ COINGECKO_API_KEY: "  " })).toMatchObject({ coingeckoApiKey: undefined, solanaRpcLabel: "public" });
  });
});
