import { expect, it } from "vitest";
import cases from "../../test/fixtures/pinned/round-trips.json";
import { washEvidence } from "./patterns";
import type { WalletTrade } from "./types";

// Mainnet signer balances checked against CoinGecko pool trades. These are
// observations of reversals, not verified labels for the traders' intentions.
const runs = cases.map(({ wallet, trades }) => trades.map((t): WalletTrade => ({
  ...t, id: t.txHash, wallet, isAnomalous: false, side: t.baseDelta > 0 ? "buy" : "sell",
})));

it("recognizes irregular ANSEM/SOL reversals and leaves other two-sided histories alone", () => {
  const [reversals, profitable, irregular, netInventory] = runs;
  const hit = washEvidence(reversals);
  expect(hit).toMatchObject({ rule: "exact-reversals", rounds: 12, losses: 12 });
  expect(hit?.spreadUsd).toBeLessThan(0);
  for (const control of [profitable, irregular, netInventory]) {
    expect(washEvidence(control)).toBeNull();
  }
});
