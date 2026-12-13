# Trending, minus the bots

Re-ranks Solana's trending DEX pools by organic activity. Volume from arbitrage and MEV bots, suspected wash trading, and maker padding is separated out, with transaction-level evidence for every label.

Work in progress. Implemented so far:

- Typed CoinGecko onchain API client: trending pools, pool data, trade history by time range, top traders, hourly OHLCV.
- Solana RPC client and transaction summary: fee payer, signers, programs invoked, per-owner token and SOL balance changes.
- Trader resolution: CoinGecko reports a signer (usually the fee payer) as the trade's sender. When a relayer pays the fee, the trade is reattributed to the signer whose token balance moved.
- Per-wallet trading features: two-sidedness in USD and tokens, timing and size regularity, sub-dollar trades.

- Responsive landing page with illustrative trade patterns and a light/dark theme.
- Pool analysis with signer attribution, cyclic swaps, provisional wash trading and maker padding signals, and direct funding clusters.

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
| `pnpm dev` | Run the landing page locally |
| `pnpm --silent analyze:pool [pool-address]` | Print a JSON report on recent trades for a Solana pool. Defaults to the first trending pool. |
| `pnpm test` | Unit and property tests on recorded mainnet data |
| `pnpm typecheck` | Generate route types and run `tsc` |
| `pnpm lint` | ESLint |
| `pnpm fixtures:record` | Re-record API responses into `test/fixtures` (uses `.env.local`) |
| `pnpm --silent snapshot --pools 20 --minutes 60` | Analyze the current trending pools over one common window and write a ranked snapshot to `data/snapshots/`. Needs a Helius RPC URL. |
| `pnpm --silent snapshot --replay <window-id>` | Re-run the analysis on a cached window in `.cache/windows/` without API calls |

## Reading a pool report

Each run checks up to 120 unique transactions, inspects up to four candidate blocks and traces up to 20 candidate wallets. The sample favors small buys, repeated activity and large trades. It is unsuitable for extrapolating percentages to the entire pool. Each row includes a transaction signature, the reported sender, attribution source and one volume bucket.

- `arbitrage` requires a linked swap route with a positive wrapped SOL or USDC balance change and no net base tokens. The wrapped SOL check includes the signer's native SOL change. USDC gains exclude network fees.
- `possibleSandwich` requires three consecutive transactions in Solana block order. The same signer must reverse the exact base quantity at a gross quote gain around another trader getting a worse fill. Only the outer trades count. The rule skips slots with more than three observed pool trades.
- `suspectedWash` looks for repeated losing round trips with similar sizes and little change in position. The regular pattern requires at least five matched rounds and losses on at least 80% of them. An irregular sequence must contain at least ten exact buy-then-sell pairs with an estimated loss of at least 0.1% on every pair. USD spreads approximate losses and cannot establish intent.
- `makerPadding` looks for a burst of small buys by recently funded wallets with a common direct funder.
- `unflagged` means a signer was identified but the rules did not match. `unresolved` includes unsampled trades, ambiguous ownership and missing or failed transactions.

These signals are provisional. A shared fee payer alone does not establish common ownership. The coverage section reports the shares of trade count and USD volume attributed to signers or cycles. Both are fractions from 0 to 1, or null for an empty denominator. Funding traces stop at one page of 100 signatures and require a direct SOL transfer to an empty wallet. Check `fundingStatus` for capped histories, unavailable evidence, skipped wallets and errors.

## Data

Market and trade data: [CoinGecko API](https://www.coingecko.com/en/api). Transaction data: Solana RPC.
