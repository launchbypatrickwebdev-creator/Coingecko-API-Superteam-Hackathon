# Jasnyx Market Integrity Agent — v0.9.0 Blockchain Intelligence foundation

## Final research corrections

- Market Integrity Graph retains the 20-record five-minute cluster display cap and now reports the full number of clusters identified in the bounded combined trade sample separately.
- The graph explicitly distinguishes displayed cluster records from the total identified in the sample. This is not a claim of complete chain-wide surveillance.
- Daily-return volatility is withheld until at least three returns (four valid daily closes) are available. Period price movement remains available with two or more valid closes.
- Wallet PnL preserves the raw provider-returned realized and unrealized values, including numeric zero. Reports label the figures provider-reported and distinguish a received provider response from an unavailable endpoint.

## Shared Blockchain Intelligence foundation

- Added a common evidence record model that preserves chain-native references, provider/source type, verification level, observation time, raw response and limitations. The model is now attached to Token Intelligence assessments, Wallet Passport investigations and on-chain transaction verification records; market-graph and indicative quote summaries are retained as evidence records.
- Added a network registry for Solana, the seven existing EVM networks, Bitcoin, XRP Ledger, TRON, TON, Sui, Aptos, NEAR and the Cosmos ecosystem.
- Added `GET /api/blockchain-intelligence` to expose the network roadmap and live configuration/capability state. A listed roadmap network is not represented as an active adapter.
- Wallet Passport now emits a shared Blockchain Intelligence section with capability-level status and preserved evidence records.
- Existing Solana wallet investigation contributes RPC account/signature evidence and observes current delegated token-account permissions where parsed RPC state exposes them. Token research also uses optional Helius DAS `getAsset` metadata to fill missing token names/symbols for the investigated mint and sampled pool-side mints, without overwriting existing provider metadata. A delegate is not labelled malicious; the evidence explicitly says Jasnyx does not revoke permissions or block fund movement.
- Added direct EVM JSON-RPC account-state checks for Ethereum, Base, BNB Smart Chain, Polygon, Arbitrum, Optimism and Avalanche C-Chain. Each configured endpoint is checked against the expected chain ID before account data is accepted.
- EVM RPC checks cover latest block, native balance, transaction count and contract bytecode. They also scan a configurable recent block window for ERC-20 `Approval` and ERC-721/1155 `ApprovalForAll` / token approval events, then query current allowance/approval state for at most 20 recent unique records. The scan is bounded (default 2,000 blocks; configurable 100–5,000), retains at most 100 event records, and is not a lifetime approval inventory. It does not claim to provide complete address history, token balances or failed-transaction rates.
- EVM RPC evidence is reported separately from CoinGecko endpoint availability so a missing optional RPC URL does not distort the accepted CoinGecko provider endpoint denominator.
- Explorer URLs remain human navigation references, not evidence sources.

## Network status

### Phase 1 — deepen existing networks

- Solana: existing RPC/Helius/optional Bitquery pipeline retained; signature and current delegate evidence are represented in the shared model. Historical indexing and complete authorization timelines remain sample/provider dependent.
- EVM: direct account-state verification is available when the corresponding `*_RPC_URL` is configured. Indexed historical activity, token balance reconstruction and approval monitoring remain separate capabilities and are not inferred from ordinary JSON-RPC.

### Phase 2 — planned adapters

Bitcoin, XRP Ledger, TRON and TON are registered as planned. They are not exposed as supported wallet-investigation networks until their chain-specific adapters and capability checks are implemented and tested.

### Phase 3 — planned adapters

Sui, Aptos, NEAR and Cosmos ecosystem are registered as planned. They are not exposed as supported wallet-investigation networks until their chain-specific adapters and capability checks are implemented and tested.

## Configuration

Optional server-side EVM RPC URLs:

- `ETHEREUM_RPC_URL`
- `BASE_RPC_URL`
- `BSC_RPC_URL`
- `POLYGON_RPC_URL`
- `ARBITRUM_RPC_URL`
- `OPTIMISM_RPC_URL`
- `AVALANCHE_CCHAIN_RPC_URL`
- `EVM_AUTHORIZATION_SCAN_BLOCKS` (optional; default 2,000; clamped to 100–5,000)

Use a trusted dedicated RPC provider for production. Never expose these values through `NEXT_PUBLIC_*` variables.

## Important limitations

- This release does not crawl an entire blockchain. It performs bounded subject-scoped queries and uses indexers where available.
- A standard EVM JSON-RPC endpoint cannot supply complete wallet history by itself. The included Approval-event scan is bounded and subject-scoped; complete address history and lifetime approval reconstruction require an indexer or a separately designed historical log strategy.
- Current Solana token-account delegate state is not a historical authorization timeline and is not a maliciousness verdict. EVM approval monitoring is a bounded recent-window scan; observed approvals and unlimited allowances are exposure indicators, not proof of maliciousness.
- Bitcoin/XRPL/TRON/TON and Sui/Aptos/NEAR/Cosmos are roadmap entries only; no active adapter is claimed for them in this release.
- Token Intelligence remains Solana-mint focused. This release does not claim full EVM token-contract intelligence.
- No protective mechanism is deployed by these research changes. Jasnyx does not stop transactions, revoke approvals or secure a compromised wallet.

## Validation

Run after applying the patch in the project environment:

```powershell
npm ci
npm run typecheck
npm run lint
npm run build
```

Then configure each desired EVM RPC URL and verify the returned `chainId` and `blockNumber` through `/api/wallet-intelligence`. Verify the network catalog through `/api/blockchain-intelligence`.
