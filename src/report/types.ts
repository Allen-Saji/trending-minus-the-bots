import type { Bucket } from "@/analysis/analyze-pool";
import type { ToolKind } from "@/analysis/tool-addresses";

export type { Bucket };
export type Group = "real" | "manufactured" | "mechanical" | "sandwich" | "unresolved";

export interface Amount {
  usd: number;
  trades: number;
}

export interface PoolFacts {
  address: string;
  name: string;
  dex: string;
  createdAt: string | null;
  token: { address: string; name: string; symbol: string; imageUrl: string | null };
  priceUsd: number | null;
  priceChange24hPct: number | null;
  fdvUsd: number | null;
  reserveUsd: number | null;
  volume24hUsd: number | null;
}

export interface Finding {
  kind: Exclude<Bucket, "unflagged" | "unresolved">;
  title: string;
  detail: string;
  /** What was measured, one fact per line. */
  evidence: string[];
  amount: Amount;
  wallets: string[];
  walletCount: number;
  transactions: string[];
}

export interface WalletRow {
  wallet: string;
  bucket: Bucket;
  tool: string;
  buys: number;
  sells: number;
  usd: number;
  /** Bought minus sold, in USD. */
  netUsd: number;
}

export interface TradeRow {
  tx: string;
  at: number;
  side: "buy" | "sell";
  usd: number;
  wallet: string;
  bucket: Bucket;
  tool: string;
}

export interface TimelineSlot extends Record<Group, number> {
  from: number;
  trades: number;
  priceUsd: number | null;
}

/** One trade in the live view: position in the window (0 to 1), USD, 1 for a buy, wallet number, index into BUCKETS. */
export type TraceDot = [at: number, usd: number, buy: 0 | 1, wallet: number, bucket: number];

export interface PoolReport {
  pool: PoolFacts;
  /** Set when the visitor pasted a token and this is its busiest pool. */
  fromToken: boolean;
  window: { from: number; to: number };
  generatedAt: string;
  total: Amount & { wallets: number };
  groups: Record<Group, Amount>;
  buckets: Record<Bucket, Amount>;
  verdict: { tone: "real" | "mixed" | "bots" | "thin"; headline: string; summary: string };
  findings: Finding[];
  real: {
    buyUsd: number;
    sellUsd: number;
    wallets: number;
    medianTradeUsd: number | null;
    /** Share of likely real volume from the ten largest wallets. */
    topTenShare: number | null;
  };
  tools: { name: string; kind: ToolKind; usd: number; trades: number; wallets: number }[];
  timeline: TimelineSlot[];
  wallets: WalletRow[];
  trades: TradeRow[];
  trace: TraceDot[];
  coverage: { volumeShare: number | null; truncated: boolean; coveredSeconds: number; mispriced: Amount };
}

export type ReportEvent =
  | { type: "pool"; pool: PoolFacts; minutes: number }
  | { type: "trades"; total: number; usd: number; dots: [at: number, usd: number, buy: 0 | 1][] }
  | { type: "transactions"; opened: number; signatures: string[] }
  | { type: "classify" }
  | { type: "suspects"; kind: "circular" | "group"; wallets: number }
  | { type: "report"; report: PoolReport }
  | { type: "error"; message: string };
