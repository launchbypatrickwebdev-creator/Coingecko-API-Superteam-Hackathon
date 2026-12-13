# Release 0.11.0 — Solana Meme & Launchpad Intelligence

## Scope

Adds a dedicated Solana Meme & Launchpad Radar workspace on top of the existing v0.10.0 multi-chain codebase. Existing Token Intelligence, Wallet Intelligence, Blockchain Intelligence, evidence model and Phase 2/3 adapters are retained.

## Added

- Server-side CoinGecko Onchain Pools Megafilter integration for Solana.
- Combined filters for PumpSwap, Raydium, Orca and Meteora current pool venues, plus age, reserve, 24-hour volume, transaction count and Jupiter-reported distinct trader thresholds.
- Pool-age upper bound (24 hours / 7 days / 30 days), minimum reserves, 24-hour volume, transaction count and sort order.
- Derived 24-hour turnover (volume divided by reported pool reserves).
- Pool detail panel with mint/pool identity, metadata availability, pool age and buy/sell counts. A batched Jupiter Tokens API v2 lookup adds provider verification, Organic Score, distinct traders, holder count, top-holder share and mint/freeze audit fields without overwriting CoinGecko values.
- Separate Jupiter `/recent` first-pool launch feed to discover newly pooled tokens.
- Browser-local pool observations retained for up to 90 days (subject to browser storage availability and a 5,000-record cap). Historical comparisons and graveyard candidates are shown only after repeated scans; a graveyard candidate requires at least two observations spanning 7 days, zero reported 24-hour transactions on the latest observation, and reported liquidity below $100.
- Exact-input, quote-only Jupiter sell quote for a supplied raw token amount to USDC. Keyless quotes use Jupiter Swap API v2 `/order`; configured-key quotes use the v1 `/quote` route with V2 instruction version.
- Four-point sampled exit-capacity estimates for 1%, 5% and 10% reported price-impact thresholds (requires `JUPITER_API_KEY`).
- API Trace disclosure for the CoinGecko discovery request and separate Jupiter enrichment status.
- Persistent Paper / Obsidian theme toggle.
- One-click handoff from a selected pool mint to the existing full Token Intelligence assessment, including existing mint/authority/Token-2022 and holder research.

## Important evidence boundaries

- CoinGecko Megafilter is a paginated indexed pool feed, not a complete Solana token census. The API plan must include Megafilter access (Analyst tier or above according to current CoinGecko documentation).
- DEX filter means the pool's current DEX venue. It does not prove original launchpad provenance. Jupiter `/recent` is ordered by first-pool creation, not by launchpad origin.
- CoinGecko pool transaction counts are not distinct trader counts. The 500+ trader filter uses Jupiter-reported `stats24h.numTraders`; if Jupiter enrichment is unavailable, unknown trader counts do not pass the filter.
- Active/inactive/uncertain labels are preliminary pool-level screening heuristics. Decline requires repeated historical observations; the browser-local snapshot comparison is not a complete market history. These labels are not proof of token abandonment, fraud or delisting.
- Jupiter verification and audit fields are provider-reported. A token missing from Jupiter search is marked not returned, not delisted. Jupiter verification is not a safety guarantee.
- Browser-local snapshots are local to the current browser/device and are not a shared server-side graveyard. They do not survive clearing browser storage.
- Jupiter quote endpoint is quote-only; no transaction is built, signed or submitted. User enters a human-readable token amount; the server converts it to raw base units using mint decimals. Quote results are indicative.
- Exit-capacity thresholds report the largest of four tested sizes under each threshold. This is not a continuous mathematical maximum and does not simulate future dumps.
- Top-holder dump scenarios remain available in the existing Token Intelligence risk scenarios as qualitative sensitivity analysis; this new workspace does not invent executable wallet-dump routes.

## Configuration

Optional:
- `JUPITER_API_KEY` — server-side Jupiter API key. Keep it out of client-side code. Enables the four-point price-impact sampling and v1 quote route; keyless single quotes use Jupiter v2 `/order`.
- `NEARBLOCKS_API_URL` — defaults to `https://api.nearblocks.io/v3`.
- `NEARBLOCKS_API_KEY` — NearBlocks v3 bearer key (recommended/plan dependent).
- `APTOS_INDEXER_URL` — defaults to `https://api.mainnet.aptoslabs.com/v1/graphql`.
- Existing `COINGECKO_API_KEY` must have access to `/onchain/pools/megafilter` (Analyst tier or above).
- Existing Solana RPC configuration is required for mint decimals and token-account metadata in quote endpoints.

## Phase 2/3 corrections included

- NEAR indexed history now targets NearBlocks v3 (`/v3/accounts/{account}/txns`) and supports its bearer API key. The previous v1/v2 path is stale: NearBlocks announced those legacy APIs would be switched off on 22 November 2026.
- Aptos wallet balances now prefer the Aptos Indexer's `current_fungible_asset_balances` unified table, covering modern Fungible Asset and legacy Coin standards. If the Indexer is unavailable, the adapter falls back to legacy CoinStore resources and explicitly reports that modern FA coverage is unavailable.
- A successful zero-row asset response is now represented as a completed zero-row observation, not as an unavailable balance endpoint.

## Existing Phase 2/3 scope

This release preserves the v0.10.0 adapters for Bitcoin, XRP Ledger, TRON, TON, Sui, Aptos, NEAR and configured Cosmos SDK chains. It does not claim complete historical indexing, universal USD valuation, cross-chain identity resolution, or full token/contract/authorization analysis for those networks. NEAR indexed history depends on NearBlocks v3 access; Cosmos chain selection remains configuration-dependent. Aptos balance indexing now includes modern Fungible Assets, but historical FA activity and contract analysis remain partial.

## Validation

The environment used to prepare this patch did not contain project `node_modules`; full `npm run typecheck`, `npm run lint`, `npm run build`, and live provider tests must be run in the user's project environment. Static syntax transpilation is the only validation performed before packaging.
