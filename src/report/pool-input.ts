const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function isSolanaAddress(text: string): boolean {
  return BASE58.test(text);
}

/** DexScreener lowercases addresses in its links, which destroys a base58 address. It has to be looked up. */
export function isLowercased(text: string): boolean {
  return /^[0-9a-z]{32,44}$/.test(text) && !/[A-Z]/.test(text);
}

/**
 * Pull a Solana address out of whatever was pasted: a bare pool or token address,
 * or a link from GeckoTerminal, DexScreener, Birdeye, pump.fun or an explorer.
 */
export function parsePoolInput(text: string): { address: string } | { error: string } {
  const input = text.trim();
  if (!input) return { error: "Paste a pool address, a token address, or a link to one." };
  if (/0x[0-9a-f]{40}/i.test(input)) return { error: "That is an Ethereum-style address. This tool reads Solana pools." };
  // Query strings can carry unrelated addresses, such as a referrer's wallet.
  const path = input.split(/[?#]/)[0];
  const address = path.split(/[^0-9A-Za-z]+/).findLast(part => isSolanaAddress(part) || isLowercased(part));
  return address ? { address } : { error: "That does not look like a Solana address. It should be 32 to 44 letters and numbers." };
}
