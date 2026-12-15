import type { Bucket, Group } from "./types";

export const GROUP_OF: Record<Bucket, Group> = {
  unflagged: "real",
  suspectedWash: "manufactured",
  coordinatedFleet: "manufactured",
  makerPadding: "manufactured",
  arbitrage: "mechanical",
  marketMaking: "mechanical",
  routing: "mechanical",
  possibleSandwich: "sandwich",
  unresolved: "unresolved",
};

export const BUCKETS = Object.keys(GROUP_OF) as Bucket[];

/** Fixed display order. Colors follow the group, never its size. */
export const GROUPS: readonly Group[] = ["real", "manufactured", "mechanical", "sandwich", "unresolved"];

export const GROUP_LABEL: Record<Group, string> = {
  real: "Likely real",
  manufactured: "Manufactured",
  mechanical: "Mechanical bots",
  sandwich: "Possible sandwich",
  unresolved: "Unresolved",
};

export const GROUP_HINT: Record<Group, string> = {
  real: "A wallet bought or sold and no rule matched",
  manufactured: "Volume or trade counts made by repetition",
  mechanical: "Arbitrage, market making and swaps passing through",
  sandwich: "A buy and a sell wrapped around someone else's trade",
  unresolved: "We could not tell who traded",
};

export const BUCKET_LABEL: Record<Bucket, string> = {
  unflagged: "Likely real",
  suspectedWash: "Suspected wash",
  coordinatedFleet: "Coordinated wallets",
  makerPadding: "Padding",
  arbitrage: "Arbitrage",
  marketMaking: "Market making",
  routing: "Routing",
  possibleSandwich: "Possible sandwich",
  unresolved: "Unresolved",
};

export function usd(value: number): string {
  const size = Math.abs(value);
  if (size > 0 && size < 0.01) return "<$0.01";
  if (size < 100) return `$${value.toFixed(2)}`;
  if (size < 10_000) return `$${Math.round(value).toLocaleString("en-US")}`;
  return `$${new Intl.NumberFormat("en-US", { notation: "compact", maximumSignificantDigits: 3 }).format(value)}`;
}

/** Token prices need significant digits, not cents. */
export function price(value: number): string {
  return `$${value.toLocaleString("en-US", value >= 1 ? { maximumFractionDigits: 2 } : { maximumSignificantDigits: 4, maximumFractionDigits: 12 })}`;
}

export function percent(part: number, whole: number): string {
  if (!whole || !part) return "0%";
  const value = (part / whole) * 100;
  if (value < 1) return "<1%";
  // Never round an incomplete share up to 100%.
  return `${value > 99 && value < 100 ? 99 : Math.round(value)}%`;
}

export function count(value: number, one: string, many = `${one}s`): string {
  return `${value.toLocaleString("en-US")} ${value === 1 ? one : many}`;
}

export function duration(seconds: number): string {
  if (seconds >= 2 * 3600) return `${Math.round(seconds / 3600)} hours`;
  return seconds === 3600 ? "60 minutes" : count(Math.round(seconds / 60), "minute");
}

export const short = (address: string) => `${address.slice(0, 4)}...${address.slice(-4)}`;

const DEX_NAMES: Record<string, string> = {
  pumpswap: "PumpSwap", "pump-fun": "pump.fun", raydium: "Raydium", "raydium-clmm": "Raydium CLMM", "raydium-launchlab": "Raydium LaunchLab",
  orca: "Orca", meteora: "Meteora DLMM", "meteora-damm-v2": "Meteora DAMM v2", "meteora-dbc": "Meteora DBC",
};

export const dexName = (id: string) => DEX_NAMES[id] ?? id.replaceAll("-", " ");
