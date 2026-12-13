# Jasnyx Market Integrity Agent v0.12.0

## Release scope

This release extends the existing v0.11.0 project without replacing Token Intelligence, Wallet Intelligence, Blockchain Intelligence, Meme & Launchpad Radar, or the existing Phase 2/3 chain adapters.

## Wallet Graveyard and Token Autopsy

- Adds a Solana Wallet Graveyard panel inside Wallet Intelligence. It accepts a public Solana address; it never requests a wallet connection, private key, seed phrase, or signature.
- Queries CoinGecko Onchain wallet PnL, wallet trades, wallet balances, and wallet transfers for Solana.
- Aggregates returned Solana token mints and expands up to 12 token autopsies per request.
- Each autopsy requests token info, token pools, top holders, daily OHLCV, and liquidity-removal events for up to three returned pools.
- Displays provider-reported realized/unrealized PnL, token balance value, developer/creator address when returned, top-holder observations, candles, pool liquidity and returned liquidity-removal events.
- Compares the provider-returned developer/creator address against address-like actor fields returned in liquidity event records. A match is explicitly a correlation, not proof of shared ownership or misconduct.
- Allows export of an off-chain JSON evidence tombstone and handoff to the existing full Token Intelligence workspace.

## Server-side persistence

- Adds optional Supabase PostgREST persistence for each user-requested graveyard investigation.
- Apply `supabase/migrations/202612130001_graveyard_investigations.sql` in the target Supabase project.
- Configure `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` only in server-side environment settings. Never expose the service-role key to the browser.
- Without those settings, the feature remains functional but reports server persistence as not configured. Browser-local wallet history is not represented as shared history.

## Data coverage and integrity

- CoinGecko wallet PnL, trades, balances and transfers are provider-indexed. The returned data is not guaranteed to represent every lifetime transaction or every token ever held by the wallet.
- The current request expands at most 12 token candidates, three pools per token, 20 top-holder rows, and 30 daily candles per token. The wallet trade/transfer calls currently request the first provider page only.
- Missing provider rows are unknown/unreturned, not proof that no activity occurred.
- PnL is provider-reported; this release does not independently reconstruct every tax lot or every swap from all Solana instructions.
- Liquidity-event results are bounded to the provider response page. Provider event actor fields may be absent. Developer/creator metadata may be absent or unverified.
- An address match is an observable relationship only. It does not prove common beneficial ownership, identity, coordination, fraud or intent.
- The exported tombstone is an off-chain JSON evidence record. It is not a minted Metaplex Core NFT. Actual NFT minting requires a separate user-approved wallet-signing and on-chain transaction flow; this release does not request signatures or submit transactions.

## Phase 2/3 chain coverage

The existing read-only Bitcoin, XRP Ledger, TRON, TON, Sui, Aptos, NEAR and configured Cosmos SDK adapters remain present. The EVM adapter family also remains present. This release does not add universal historical indexing, full contract/program security analysis, complete authorization timelines, universal cross-chain identity resolution, or guaranteed USD prices for every asset on every network. These cannot be truthfully inferred from bounded RPC/indexer samples or from shared address strings. Each adapter must continue to report its own source, sample cap, provider coverage and unsupported fields.

## Configuration

Required for the new wallet investigation: `COINGECKO_API_KEY` with access to wallet PnL, trades, balances, transfers, token top-holders and pool liquidity-events endpoints (Analyst plan or higher according to CoinGecko endpoint access notices).

Optional shared persistence:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

Existing `HELIUS_API_KEY`, `JUPITER_API_KEY`, `NEARBLOCKS_API_KEY`, RPC URLs and other provider settings remain unchanged.

## Validation

Run in the project environment:

```powershell
npm ci
npm run typecheck
npm run lint
npm run build
```

Then test `/api/solana-wallet-graveyard` with a public Solana address and inspect the per-provider status fields. Live endpoint access depends on the CoinGecko API plan and the provider's current network/indexing coverage.
