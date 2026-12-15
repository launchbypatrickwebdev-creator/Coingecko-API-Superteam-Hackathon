# Jasnyx Market Integrity Agent v0.13.0

## Scope

This is an affected-files release over the v0.12.0 source. It does not include or require a Supabase project, migration, database URL or service-role key. Wallet Graveyard works without a backend database; its investigation history is stored in the user's browser (up to 10 wallet snapshots per browser profile).

## Delivered

- Jasnyx brand lockup and standalone symbol assets in `public/`; the sidebar uses `/jasnyx-logo.png`.
- Package, lockfile and sidebar release labels updated to v0.13.0.
- Wallet Graveyard expanded from 12 to 20 token candidates.
- Wallet trade and transfer discovery requests up to three 100-row provider pages each, stopping on a short page. This improves coverage but is not lifetime indexing.
- Provider-reported PnL retains source, provider status and raw returned fields. A numeric zero remains a valid zero; missing values remain unavailable.
- Token lifecycle assessment adds `dead`, `deteriorating`, `inactive`, `recovering`, `healthy` and `insufficient_evidence` states, a confidence level, score where sufficient evidence exists, and explicit reasons. It is a preliminary rules-based interpretation, not proof of abandonment or safety.
- Liquidity-event actor fields are separated into transaction signer, liquidity provider, pool owner and event initiator. The exact provider field name, timestamp and transaction signature are retained when exposed. Developer matches are role-specific correlations, not identity proof.
- Browser-local investigation history supports reopening and comparing the latest observation with the previous observation for the same wallet.
- Tombstone JSON export now includes lifecycle and role-specific correlation evidence and explicitly remains an off-chain evidence record.
- Removed the prior Supabase persistence code path and corrected the old v0.12 release docs so they do not direct users to configure Supabase.

## Explicit coverage boundaries

- Wallet trades and transfers: up to 3 pages × 100 rows each per request. Provider pagination and indexing can still omit historical activity.
- Token autopsies: up to 20 tokens per wallet investigation.
- Pools: up to 3 returned pools per token.
- Top holders: up to 20 returned rows per token; not a complete holder census.
- OHLCV: 30 daily candles per token.
- Liquidity events: provider-returned first page per pool, capped to 30 rows. No claim of complete event history.
- Wallet PnL: provider-reported, not reconstructed from all transactions or tax lots.
- Browser history: local to one browser profile/device; not shared server-side and may be cleared by browser storage settings.
- Lifecycle scoring: uses the available candle, current liquidity, holder and wallet-balance observations. It does not infer a time-series liquidity change from unrelated pools.

## Not implemented in this release

These items remain explicitly unavailable or partial and must not be represented as completed capabilities:

- Metaplex Core NFT minting and wallet-approved transaction signing. JSON export is not an NFT. This patch does not collect private keys or seed phrases.
- Complete historical indexing across Solana or all registered chains.
- Universal contract/program security analysis across every network.
- Authorization monitoring across every Phase 2/3 network.
- Universal cross-chain identity resolution.
- Universal USD valuation for every asset and network.
- Full launchpad-origin identification (current pool venue is not necessarily the original launchpad).
- Exact continuous sell-capacity calculation; existing exit capacity remains sampled/provider-quoted estimation.
- Executable top-wallet dump simulation. No trade execution or wallet actions are performed.
- Distributed rate limiting. Existing request guard remains in-memory/process-local; use platform/shared infrastructure before relying on it as a global production abuse-control boundary.
- Shared server-side Graveyard history. Supabase is intentionally excluded; no substitute database is silently introduced.

## Validation

The patch was inspected and TypeScript syntax was checked. A fresh dependency installation did not complete in the build environment, so `npm run typecheck`, `npm run lint` and `npm run build` have not been verified for this v0.13.0 patch. Run all three in the project directory after overlaying the patch.
