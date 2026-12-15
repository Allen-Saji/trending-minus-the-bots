# Trending, minus the bots

Paste a Solana pool and see who is trading it, how, and how much of the volume looks real.

**Live app: [trending-minus-the-bots.vercel.app](https://trending-minus-the-bots.vercel.app)** | **[Watch the 100-second video](https://youtu.be/-uniXIa-6fE)**

![The live analysis of JOB / SOL: each dot is a trade, and each rule takes its share of the volume](docs/analysis.gif)

## Why

Traders use volume to decide whether a token is alive. Bots make volume too, and a chart shows one total without saying who made it. Checking by hand means opening hundreds of transactions. This app is for a trader about to buy a token from a trending list, and for writers and researchers who quote DEX volume.

In one recorded hour on 15 December 2026, CoinGecko's 20 trending Solana pools traded $817K, and 25% of it came from arbitrage, market making and routing bots. In JOB / SOL, 95 wallets sending identically built transactions made 82% of an hour's volume.

## What it does

The app takes every trade CoinGecko reports for the pool in the last hour, opens the matching Solana transactions, and puts each trade in one category: likely real, wash trading, coordinated wallets, padding, arbitrage, market making, routing or possible sandwich. Every label links to its transaction. The landing page applies the same rules to CoinGecko's trending pools and re-ranks them by likely real volume.

Labels describe patterns in public data. They cannot show who runs a wallet or what they intended.

| Paste a pool | Read the report |
|---|---|
| ![Landing page with a search box for a pool, token or link](docs/home.jpg) | ![Report for JOB / SOL: 18% of the volume looks real](docs/report.jpg) |

## Setup

Requires Node.js 22+ and pnpm.

```bash
pnpm install
cp .env.example .env.local   # add your keys
pnpm dev                     # http://localhost:3000
```

| Variable | Purpose |
|---|---|
| `COINGECKO_API_KEY` | CoinGecko API key, Analyst plan or higher. Pool reports need trade history by time range. |
| `HELIUS_API_KEY` or `SOLANA_RPC_URL` | Helius mainnet RPC. Reports use Helius's `getTransactionsForAddress`, so other RPC providers will not work. `SOLANA_RPC_URL` wins if both are set. The free plan is enough. |

Keys are read only on the server. Modules that hold them import `server-only`, so importing one from a client component fails the build.

## What you can paste

- a pool address
- a token address, which opens the token's busiest pool
- a link from DexScreener, GeckoTerminal, Birdeye or an explorer. DexScreener lowercases addresses in its links, so those are looked up through its public API to restore the original.

## How a report is made

1. **Find the pool.** CoinGecko returns its token, price, liquidity and trade counts.
2. **Pick a window.** The default is 60 minutes. Very busy pools get less, aiming for about 2,500 trades. Pools with fewer than 50 trades in the last hour get 6 or 24 hours.
3. **Read both sides.** CoinGecko supplies the trades with USD values. Helius supplies the decoded transactions and their position in each block.
4. **Find the trader.** CoinGecko reports a signer, usually the fee payer. The app looks for the wallet whose token balance changed, including relayed trades, smart wallets and program-owned vaults.
5. **Apply the rules** below, then add up USD by category.

The server streams each step as it happens: the pool, its trades, the transactions read so far, and any wallets that need a closer look. The page plays those steps back, slowed down enough to follow. Visitors can skip it, and it is off for people who prefer reduced motion.

The server keeps a report for five minutes. Visitors who ask for the same address while it is being built share one run.

## The categories

| Category | Rule |
|---|---|
| Arbitrage | The trader bought and sold the token inside one transaction, through other pools, and ended with the same balance. |
| Routing | The pool was one hop in a swap between two other tokens. |
| Market making | A program-owned vault made at least 20 trades, at least 25% of them on each side, and ended within a third of flat. A wallet that meets the circular trading rule below also lands here if most of its recent token activity is in other tokens. |
| Suspected wash | One wallet made at least 20 trades, and at least two a minute over the window, with at least 25% on each side, and ended within 15% of flat. Wallets that mostly trade against the previous trader are excluded. Repeated equal round trips at a loss, and buying and selling back to the same pool in one transaction, also count. |
| Coordinated wallets | At least 10 wallets sent transactions with the same instruction layout, at least 60% of them both bought and sold, and together they made at least 25% of the pool's volume. The app then reads the recent history of eight of them. The label applies only if at least 80% trade nothing but this token. Transactions sent by known trading apps are excluded. |
| Padding | One wallet made at least 20 trades with 80% under $1, or a burst of sub-dollar buys came from new wallets with the same funder. |
| Possible sandwich | One wallet bought, someone else bought at a worse price, and the first wallet sold the same amount at a profit within 8 slots. |
| Likely real | A trader was found and no rule matched. |
| Unresolved | The trader could not be identified. |

Trades that CoinGecko marks as anomalous are left out of the totals, as they are in CoinGecko's own volume, and the report says how many there were.

The report also shows which app or router sent each trade. Trading apps are recognized by the wallets that collect their fees, and routers by their program.

### Known limits

- "Likely real" means no rule matched. A careful bot can still land there.
- Coordinated wallets that vary how they build transactions, or that also trade other tokens, are missed.
- An unusual group of real traders who share a router and only trade one token could be flagged. The eight-wallet check makes this unlikely.
- The thresholds come from published research and from recorded windows of trending pools. They have not been tested against labeled ground truth.

## How the CoinGecko API is used

| Endpoint | Use |
|---|---|
| `/onchain/networks/solana/pools/multi/{addresses}` | Pool facts and trade counts |
| `/onchain/networks/solana/tokens/{address}/pools` | Find a token's busiest pool |
| `/onchain/networks/solana/pools/{address}/trades/range` | Every trade in the window, with USD value and the anomaly flag |
| `/onchain/networks/solana/trending_pools` | The list that gets re-ranked |

## How Solana is used

Balance changes, token transfers, signers, fee payers, invoked programs and block positions all come from decoded mainnet transactions. `getTransactionsForAddress` reads a pool's history for the window, the recent history of wallets in a suspected group, and a flagged wallet's first transactions.

## Scripts

| Command | What it does |
|---|---|
| `pnpm dev` | Run the app locally |
| `pnpm test` | Unit and property tests, including recorded mainnet transactions |
| `pnpm typecheck` / `pnpm lint` | Static checks |
| `pnpm --silent snapshot --minutes 60 --publish` | Analyze the current trending pools and update the landing page's list in `src/data/trending.json`. Uses about 2,700 Helius credits. |
| `pnpm --silent snapshot --replay <window-id>` | Re-run the rules on a window cached in `.cache/windows/` |
| `pnpm --silent analyze:pool [pool-address]` | Print a JSON analysis of a pool's latest trades |
| `pnpm fixtures:record` | Re-record API responses into `test/fixtures` |

## Data

Market and trade data provided by [CoinGecko](https://www.coingecko.com/en/api). Transaction data from Solana through Helius.
