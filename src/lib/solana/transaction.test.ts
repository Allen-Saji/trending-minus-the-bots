import { describe, expect, it } from "vitest";
import { listFixtures, readFixture } from "../../../test/support/fixtures";
import { parsedTransaction } from "./schemas";
import { resolveTrader, summarizeTransaction } from "./transaction";

type RawTrade = { attributes: { tx_hash: string; tx_from_address: string; from_token_address: string; to_token_address: string; kind: string } };
type RawPool = { attributes: { address: string }; relationships: { base_token: { data: { id: string } } } };

const pools = (readFixture("coingecko/trending-pools.json") as { data: RawPool[] }).data;
const baseByPool = new Map(pools.map((p) => [p.attributes.address, p.relationships.base_token.data.id.replace(/^solana_/, "")]));

const tradeByTx = new Map<string, { trade: RawTrade; base: string }>();
for (const file of listFixtures("coingecko", "trades-").filter((f) => !f.includes("range"))) {
  const pool = file.replace(/^.*trades-|\.json$/g, "");
  for (const trade of (readFixture(file) as { data: RawTrade[] }).data) {
    tradeByTx.set(trade.attributes.tx_hash, { trade, base: baseByPool.get(pool)! });
  }
}

const cases = listFixtures("solana", "tx-").map((file) => {
  const summary = summarizeTransaction(parsedTransaction.parse(readFixture(file)));
  return { file, summary, ...tradeByTx.get(summary.signature)! };
});

// A relayed-fee swap kept outside the regenerated set: see the note in the fixture.
const relayed = readFixture("pinned/relayed-fee-payer.json") as { baseToken: string; trade: RawTrade; transaction: unknown };

describe("summarizeTransaction on recorded mainnet transactions", () => {
  it("has a trade record for every recorded transaction", () => {
    expect(cases.length).toBeGreaterThan(0);
    for (const c of cases) expect(c.trade, c.file).toBeDefined();
  });

  it("conserves the base token across owners in each swap", () => {
    for (const { summary, base, file } of cases) {
      const moved = summary.tokenDeltas.filter((d) => d.mint === base);
      expect(moved.length, file).toBeGreaterThan(0);
      const net = moved.reduce((sum, d) => sum + d.delta, 0);
      const gross = moved.reduce((sum, d) => sum + Math.abs(d.delta), 0);
      expect(Math.abs(net) / gross, file).toBeLessThan(1e-9);
    }
  });

  it("reports the fee payer as the first signer and CoinGecko's sender as a signer", () => {
    for (const { summary, trade, file } of cases) {
      expect(summary.signers[0], file).toBe(summary.feePayer);
      expect(summary.signers, file).toContain(trade.attributes.tx_from_address);
    }
  });
});

describe("resolveTrader", () => {
  it("moves the trade to the signer who held the tokens when a relayer paid the fee", () => {
    const summary = summarizeTransaction(parsedTransaction.parse(relayed.transaction));
    const resolved = resolveTrader(summary, relayed.baseToken, relayed.trade.attributes.tx_from_address);
    expect(relayed.trade.attributes.tx_from_address).toBe(summary.feePayer);
    expect(resolved).toEqual({
      trader: "DFMUSXqd7Y3zJ1J9XEzdPfsoRDndCox5v5S493F5qfi8",
      feePayer: "FHpcNSe6tb2n15bAdq4BkeYWGyZKFD7yLYrH92ng7wCT",
      source: "signer-balance",
    });
  });

  it("assigns every trade to a signer whose base balance moved in the trade's direction", () => {
    for (const { summary, base, trade, file } of cases) {
      const resolved = resolveTrader(summary, base, trade.attributes.tx_from_address);
      expect(summary.signers, file).toContain(resolved.trader);
      if (resolved.source !== "signer-balance") continue;
      const delta = summary.tokenDeltas.find((d) => d.owner === resolved.trader && d.mint === base)!.delta;
      // CoinGecko's kind is from the base token's view: a buy adds base tokens to the trader.
      expect(Math.sign(delta), file).toBe(trade.attributes.kind === "buy" ? 1 : -1);
    }
  });

  it("falls back to the reported sender when no signer holds the token", () => {
    const { summary, base } = cases[0];
    const withoutSignerBalances = {
      ...summary,
      tokenDeltas: summary.tokenDeltas.filter((d) => !summary.signers.includes(d.owner)),
    };
    expect(resolveTrader(withoutSignerBalances, base, "Reported111")).toMatchObject({ trader: "Reported111", source: "reported" });
  });
});
