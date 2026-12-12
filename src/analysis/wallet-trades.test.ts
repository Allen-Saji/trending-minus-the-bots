import { describe, expect, it } from "vitest";
import { listFixtures, readFixture } from "../../test/support/fixtures";
import { tradeListResponse } from "@/lib/coingecko/schemas";
import { toTrade } from "@/lib/coingecko/mappers";
import { computeWalletFeatures } from "./wallet-features";
import { toWalletTrades } from "./wallet-trades";

const file = listFixtures("coingecko", "trades-").find((f) => !f.includes("range"))!;
const trades = tradeListResponse.parse(readFixture(file)).data.map(toTrade);
const pools = (readFixture("coingecko/trending-pools.json") as { data: Array<{ attributes: { address: string }; relationships: { base_token: { data: { id: string } } } }> }).data;
const pool = file.replace(/^.*trades-|\.json$/g, "");
const base = pools.find((p) => p.attributes.address === pool)!.relationships.base_token.data.id.replace(/^solana_/, "");

describe("toWalletTrades on recorded trades", () => {
  const walletTrades = toWalletTrades(trades, base);

  it("agrees with CoinGecko's buy/sell label on every trade", () => {
    for (const [i, t] of walletTrades.entries()) expect(t.side).toBe(trades[i].kind);
  });

  it("signs the base amount by direction", () => {
    for (const t of walletTrades) expect(Math.sign(t.baseDelta)).toBe(t.side === "buy" ? 1 : -1);
  });

  it("reattributes a trade to the resolved trader", () => {
    const target = trades[0];
    const [first] = toWalletTrades([target], base, new Map([[target.txHash, "ResolvedWallet"]]));
    expect(first.wallet).toBe("ResolvedWallet");
  });

  it("produces wallet features whose volume matches the recorded window", () => {
    const features = computeWalletFeatures(walletTrades);
    const total = trades.reduce((s, t) => s + t.volumeUsd, 0);
    expect(features.reduce((s, f) => s + f.grossUsd, 0)).toBeCloseTo(total, 6);
    expect(features[0].grossUsd).toBeGreaterThanOrEqual(features[features.length - 1].grossUsd);
  });
});
