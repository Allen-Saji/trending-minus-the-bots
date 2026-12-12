# Trending, minus the bots

Re-ranks Solana's trending DEX pools by organic activity. Volume from arbitrage and MEV bots, suspected wash trading, and maker padding is separated out, with transaction-level evidence for every label.

Work in progress. Implemented so far:

- Typed CoinGecko onchain API client: trending pools, pool data, trade history by time range, top traders, hourly OHLCV.
- Solana RPC client and transaction summary: fee payer, signers, programs invoked, per-owner token and SOL balance changes.
- Trader resolution: CoinGecko reports a signer (usually the fee payer) as the trade's sender. When a relayer pays the fee, the trade is reattributed to the signer whose token balance moved.
- Per-wallet trading features: two-sidedness in USD and tokens, timing and size regularity, sub-dollar trades.

## Setup

Requires Node.js 22+ and pnpm.

```bash
pnpm install
cp .env.example .env.local   # add your keys
pnpm test
```

| Variable | Purpose |
|---|---|
| `COINGECKO_API_KEY` | CoinGecko API key, Analyst plan or higher. Trade history by range and top traders need it. Without it the client falls back to the keyless GeckoTerminal API. |
| `HELIUS_API_KEY` or `SOLANA_RPC_URL` | Solana mainnet RPC. `SOLANA_RPC_URL` wins if both are set. Without either, the public RPC is used. |

Keys are read only on the server. Modules that hold them import `server-only`, so importing them from a client component fails the build.

## Scripts

| Command | What it does |
|---|---|
| `pnpm test` | Unit and property tests on recorded mainnet data |
| `pnpm typecheck` | Generate route types and run `tsc` |
| `pnpm lint` | ESLint |
| `pnpm fixtures:record` | Re-record API responses into `test/fixtures` (uses `.env.local`) |

## Data

Market and trade data: [CoinGecko API](https://www.coingecko.com/en/api). Transaction data: Solana RPC.
