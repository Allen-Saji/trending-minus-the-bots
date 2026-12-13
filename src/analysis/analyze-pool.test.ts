import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { toTrade } from "@/lib/coingecko/mappers";
import { tradeResource } from "@/lib/coingecko/schemas";
import { parsedTransaction } from "@/lib/solana/schemas";
import { readFixture } from "../../test/support/fixtures";
import { analyzePool, splitVolume } from "./analyze-pool";
import { inspectFunding } from "./funding";
import { sampleTransactions } from "./sample";

function recorded(name: string) {
  const fixture = readFixture("pinned/" + name + ".json") as { baseToken: string; trade: unknown; transaction: unknown };
  return { base: fixture.baseToken, trade: toTrade(tradeResource.parse(fixture.trade)), tx: parsedTransaction.parse(fixture.transaction) };
}
const direct = recorded("two-pool-cycle");
const multi = recorded("three-pool-cycle");
const relay = recorded("relayed-fee-payer");
const rpc = () => ({
  getSignaturesForAddress: vi.fn(async () => []),
  getTransaction: vi.fn(async (hash: string) => [direct, multi, relay].find(f => f.trade.txHash === hash)?.tx ?? null),
});

describe("pool analysis on recorded Solana transactions", () => {
  it("matches profitable routes while keeping a relayed Jupiter purchase separate", async () => {
    const result = await analyzePool([direct.trade, multi.trade, relay.trade], direct.base, rpc());
    const [two, three, purchase] = result.rows;
    expect(two.cycle?.route).toHaveLength(2);
    expect(two.cycle?.quoteGain).toBeCloseTo(0.00008381, 10);
    expect(two.cycle?.nativeLamportsDelta).toBe(-40495);
    expect(three.cycle?.route).toHaveLength(3);
    expect(three.cycle?.route[1].output).toMatch(/^EPjF/);
    expect(result.volumeUsd.arbitrage).toBeCloseTo(direct.trade.volumeUsd + multi.trade.volumeUsd);
    expect(purchase).toMatchObject({ payer: relay.trade.txFrom, wallet: "DFMUSXqd7Y3zJ1J9XEzdPfsoRDndCox5v5S493F5qfi8", bucket: "unflagged" });
    expect(result.features.map(f => f.wallet)).toEqual([purchase.wallet]);
    expect(result.coverage.unresolvedTrades).toBe(0);
    expect(() => JSON.stringify(result)).not.toThrow();
  });

  it("leaves a flat position unresolved when the transfer legs are missing", async () => {
    for (const change of ["missing"]) {
      const tx = structuredClone(direct.tx);
      if (change === "missing") tx.meta!.innerInstructions = [];
      const reader = rpc();
      reader.getTransaction.mockResolvedValue(tx);
      const report = await analyzePool([direct.trade], direct.base, reader);
      expect(report.rows[0]).toMatchObject({ source: "reported", bucket: "unresolved" });
    }
  });

  it("labels a flat losing route through other pools as arbitrage", async () => {
    const tx = structuredClone(direct.tx);
    tx.meta!.postBalances[0] -= 100000;
    const reader = rpc();
    reader.getTransaction.mockResolvedValue(tx);
    const report = await analyzePool([direct.trade], direct.base, reader);
    expect(report.rows[0]).toMatchObject({ source: "pass-through", bucket: "arbitrage", confidence: "high" });
    expect(report.rows[0].passThrough).toMatchObject({ kind: "cycle" });
    expect(report.rows[0].passThrough!.quoteNet).toBeLessThan(0);
  });

  it("deduplicates repeated IDs and fetches a shared signature once", async () => {
    const reader = rpc();
    const report = await analyzePool([relay.trade, relay.trade, { ...relay.trade, id: "second" }], relay.base, reader);
    expect(reader.getTransaction).toHaveBeenCalledTimes(1);
    expect(report.rows).toHaveLength(2);
  });

  it("does not assign opposite swap legs to the signer based on a single net balance", async () => {
    const t = relay.trade;
    const reverse = { ...t, id: "reverse", fromToken: t.toToken, toToken: t.fromToken, kind: "sell" as const };
    const report = await analyzePool([t, reverse], relay.base, rpc());
    expect(report.coverage.unresolvedTrades).toBe(2);
    expect(report.features).toEqual([]);
  });

  it("preserves coverage gaps on null results, failures, mismatches and RPC errors", async () => {
    const reader = rpc();
    const failed = structuredClone(relay.tx);
    failed.meta!.err = { InstructionError: [0, "InvalidAccountData"] };
    reader.getTransaction.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(direct.tx).mockResolvedValueOnce(failed);
    for (const source of ["unavailable", "rpc-error", "unavailable", "failed"]) {
      const report = await analyzePool([relay.trade], relay.base, reader);
      expect(report.rows[0]).toMatchObject({ source, bucket: "unresolved", confidence: null });
      expect(report.volumeUsd.unresolved).toBe(relay.trade.volumeUsd);
      expect(report.features).toEqual([]);
    }
    const none = await analyzePool([relay.trade], relay.base, reader, { maxTransactions: 0 });
    expect(none.rows[0].source).toBe("unsampled");
    expect(reader.getTransaction).toHaveBeenCalledTimes(4);
  });

  it("reserves budget for small buys even in a high-volume pool", () => {
    const trades = Array.from({ length: 20 }, (_, i) => ({ ...relay.trade, txHash: String(i), txFrom: String(i), volumeUsd: i + 0.5 }));
    const picked = sampleTransactions(trades, 4);
    expect(picked).toHaveLength(4);
    expect(picked).toContain(trades[0]);
    expect(picked).toContain(trades[19]);
  });

  it("conserves all USD volume including unresolved rows", () => {
    fc.assert(fc.property(fc.array(fc.record({
      volumeUsd: fc.integer({ min: 0, max: 1_000_000 }),
      bucket: fc.constantFrom("arbitrage", "routing", "possibleSandwich", "suspectedWash", "makerPadding", "unflagged", "unresolved"),
    })), rows => {
      expect(Object.values(splitVolume(rows)).reduce((a,b) => a+b, 0)).toBe(rows.reduce((a,t) => a+t.volumeUsd, 0));
    }));
  });

  it("only accepts an unambiguous first funding transaction with complete history", async () => {
    const f = readFixture("pinned/first-funding.json") as { wallet: string; receipt: { signature: string }; transaction: unknown };
    const tx = parsedTransaction.parse(f.transaction);
    const signature = { signature: f.receipt.signature, slot: tx.slot, err: null };
    const reader = { getTransaction: vi.fn(async () => tx), getSignaturesForAddress: vi.fn(async () => [signature]) };
    expect(await inspectFunding(reader, f.wallet)).toEqual({ status: "direct", receipt: f.receipt });
    reader.getSignaturesForAddress.mockResolvedValue(Array(100).fill(signature));
    expect(await inspectFunding(reader, f.wallet)).toEqual({ status: "history-capped" });
    expect(reader.getTransaction).toHaveBeenCalledTimes(1);
  });
});

it("distinguishes volume coverage from trade count and reports empty denominators", async () => {
  const report = await analyzePool([direct.trade, {...relay.trade, volumeUsd: 1}], direct.base, rpc(), { maxTransactions: 1 });
  expect(report.coverage.tradeCoverage).toBe(0.5);
  expect(report.coverage.volumeCoverage).toBeCloseTo(direct.trade.volumeUsd / (direct.trade.volumeUsd + 1));
  const empty = await analyzePool([], direct.base, rpc());
  expect(empty.coverage).toMatchObject({ tradeCoverage: null, volumeCoverage: null });
});

it("keeps repeated round trips intact before filling the remaining budget by volume", () => {
  const repeated = Array.from({length: 10}, (_, i) => ({
    ...relay.trade, kind: i%2 ? "sell" as const : "buy" as const, fromAmount: 1, toAmount: 1,
    txHash: "repeat"+i, timestamp: i*1000, volumeUsd: 0.01,
  }));
  const large = Array.from({length: 16}, (_, i) => ({
    ...direct.trade, txFrom: "trader"+i, txHash: "big"+i, volumeUsd: 100+i,
  }));
  const picked = sampleTransactions([...large, ...repeated], 16);
  expect(picked).toHaveLength(16);
  expect(picked).toEqual(expect.arrayContaining([...repeated, large[15]]));
});
