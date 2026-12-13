import { expect, it } from "vitest";
import { fundingClusters, washEvidence } from "./patterns";
import type { WalletTrade } from "./types";

function row(i: number): WalletTrade {
  const buy = i % 2 === 0;
  return {
    id: String(i), txHash: "tx" + i, wallet: "a", timestamp: i * 10000,
    side: buy ? "buy" : "sell", volumeUsd: buy ? 10 : 9.97,
    baseDelta: buy ? 5 : -5, isAnomalous: false,
  };
}
const trades = Array.from({ length: 12 }, (_, i) => row(i));
const receipt = { funder: "source", timestamp: 0, lamports: 10000, signature: "fund" };
const funding = new Map(["a","b","c","d"].map(wallet => [wallet, { ...receipt, signature: "fund-"+wallet }]));

it("requires repeated losing rounds with regular timing and size", () => {
  expect(washEvidence(trades)).toMatchObject({ rounds: 6, losses: 6 });
  expect(washEvidence(trades.slice(0,8))).toBeNull();
  expect(washEvidence(trades.map(t => ({...t, volumeUsd: t.side === "sell" ? 10.01 : 10})))).toBeNull();
  expect(washEvidence([...trades.slice(0,-1), {...row(11), timestamp: 900000}])).toBeNull();
  expect(washEvidence(trades.map(t => ({...t, baseDelta: t.side === "sell" ? -4 : 5})))).toBeNull();
});

it("catches an alternating split across funded wallets without treating shared funding alone as wash", () => {
  const split = trades.map(t => ({...t, wallet: t.side === "buy" ? "a" : "b"}));
  expect(fundingClusters(split, funding)[0].wash?.rounds).toBe(6);
  expect(fundingClusters(split.slice(0,4), funding)[0].wash).toBeNull();
  expect(fundingClusters(split, new Map())).toEqual([]);
});

it("requires a burst of independent tiny buys from fresh, single-use wallets", () => {
  const buys = ["a","b","c"].map((wallet,i) => ({...row(i*2), wallet, volumeUsd: 0.2}));
  expect(fundingClusters(buys, funding)[0].padding).toEqual(["a","b","c"]);
  expect(fundingClusters([...buys,row(7)], funding)[0].padding).toEqual([]);
  expect(fundingClusters(buys.map(t => ({...t, timestamp: t.timestamp+86400001})), funding)[0].padding).toEqual([]);
  expect(fundingClusters(buys.map(t => ({...t, timestamp: t.timestamp*2})), funding)[0].padding).toEqual([]);
  expect(fundingClusters(buys.map(t => ({...t, txHash: "same"})), funding)[0].padding).toEqual([]);
});

it("does not extend exact-reversal evidence to inventory, mixed outcomes or transaction reuse", () => {
  const run = Array.from({ length: 20 }, (_, i) => ({ ...row(i), timestamp: i * i * 1000 }));
  expect(washEvidence(run)?.rule).toBe("exact-reversals");
  expect(washEvidence(run.slice(0, 18))).toBeNull();
  expect(washEvidence([...run.slice(0,19), {...run[19], baseDelta: -4.99}])).toBeNull();
  expect(washEvidence([...run.slice(0,19), {...run[19], volumeUsd: 10.1}])).toBeNull();
  expect(washEvidence([...run.slice(0,19), {...run[19], txHash: run[0].txHash}])).toBeNull();
});

it("does not implicate an unrelated buy beside a regular sequence", () => {
  const extra = row(12);
  const hit = washEvidence([...trades, extra]);
  expect(hit?.matched).toHaveLength(12);
  expect(hit?.matched).not.toContain(extra.txHash);
});
