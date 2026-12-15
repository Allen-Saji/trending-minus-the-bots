import { describe, expect, it } from "vitest";
import { parsedTransaction } from "@/lib/solana/schemas";
import { readFixture } from "../../test/support/fixtures";
import { APP_FEE_WALLETS, FOMO_GAS_SPONSOR } from "./tool-addresses";
import { identifyTool } from "./tooling";

const fixture = () => parsedTransaction.parse((readFixture("pinned/relayed-fee-payer.json") as { transaction: unknown }).transaction);
const JUPITER = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";

function only(programId: string) {
  const tx = fixture();
  tx.transaction.message.instructions = [{ programId: "ComputeBudget111111111111111111111111111111" }, { programId }];
  return tx;
}

describe("tool identification", () => {
  it("names routers, direct pool calls and unlabeled programs", () => {
    expect(identifyTool(only(JUPITER))).toMatchObject({ name: "Jupiter", kind: "aggregator" });
    expect(identifyTool(only("pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA"))).toMatchObject({ kind: "direct" });
    expect(identifyTool(only("9".repeat(44)))).toMatchObject({ kind: "custom", program: "9".repeat(44) });
  });

  it("prefers an app's fee payment over the router it used", () => {
    const tx = only(JUPITER);
    const [wallet, name] = Object.entries(APP_FEE_WALLETS)[0];
    tx.transaction.message.accountKeys.push({ pubkey: wallet, signer: false, writable: true });
    const i = tx.transaction.message.accountKeys.length - 1;
    tx.meta!.preBalances[i] = 5;
    tx.meta!.postBalances[i] = 5;
    expect(identifyTool(tx).name).toBe("Jupiter");
    tx.meta!.postBalances[i] = 6;
    expect(identifyTool(tx)).toEqual({ name, kind: "app" });
  });

  it("recognizes a sponsored network fee", () => {
    const tx = only(JUPITER);
    tx.transaction.message.accountKeys[0].pubkey = FOMO_GAS_SPONSOR;
    expect(identifyTool(tx).name).toBe("FOMO");
  });
});
