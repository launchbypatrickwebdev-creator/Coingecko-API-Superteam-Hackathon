# v0.10.0 affected-files patch manifest

This archive is an overlay patch against the supplied `jasnyx-market-integrity-agent` v0.9.0 project ZIP. It contains only the files changed or added for this release. Preserve all other project files unchanged.

## Changed or added files

- `.env.example`
- `README.md`
- `docs/PATCH_MANIFEST.md`
- `docs/RELEASE-0.10.0-PHASE-2-3-BLOCKCHAIN-INTELLIGENCE.md` (new)
- `package.json`
- `package-lock.json`
- `src/app/api/blockchain-intelligence/route.ts`
- `src/app/blockchain-intelligence.tsx` (new)
- `src/app/globals.css`
- `src/app/page.tsx`
- `src/lib/blockchain/adapters/additional.ts` (new)
- `src/lib/blockchain/adapters/evm.ts`
- `src/lib/blockchain/registry.ts`
- `src/lib/blockchain/types.ts`
- `src/lib/agent/orchestrator.ts`
- `src/lib/providers/bitquery.ts`

## Implementation

- Added read-only wallet-address adapters for all agreed Phase 2 and Phase 3 ecosystems:
  - Phase 2: Bitcoin, XRP Ledger, TRON and TON.
  - Phase 3: Sui, Aptos, NEAR and Cosmos SDK (requires a specifically configured chain REST endpoint).
- Added a dedicated Blockchain Intelligence workspace with network selection, account/asset/transaction evidence, capability statuses, limitations and JSON export.
- Added `POST /api/blockchain-intelligence` for bounded Phase 2/3 public-address investigations. Existing `GET` registry endpoint now describes implemented adapter and configuration status.
- Native data references preserve chain distinctions: Bitcoin transaction ID/height; XRPL transaction ID/ledger index; TON hash/logical time; Sui digest/checkpoint; Aptos hash/version; and EVM hash/block number.
- Balance conversion uses integer arithmetic for native units where decimals are known; unknown token decimals remain raw rather than guessed.
- Evidence provenance distinguishes RPC-observed records from indexed/provider-reported records.
- Explicitly marks unsupported areas as unavailable/partial: full historical indexing, comprehensive token/contract analysis, authorization monitoring on new networks, USD pricing, cross-chain identity resolution, and network-specific token standards not covered by the adapters.
- Public endpoints are defaults for most networks, but can be rate-limited; dedicated provider endpoints and credentials are configurable server-side.
- Cosmos requires a chain-specific `COSMOS_REST_URL`; the responding chain ID is displayed when node-info is available.
- NEAR account state uses native RPC; transaction history is only available when `NEARBLOCKS_API_URL` is configured.
- Corrected an EVM evidence issue: a zero-balance, zero-nonce, no-code address is now unknown rather than asserted not to exist.
- Corrected the EVM authorization log sample-cap flag to report the cap as reached at 100 returned records, not only when more than 100 are returned.
- Made Bitquery holder reconstruction opt-in (`BITQUERY_HOLDER_RESEARCH_ENABLED=true`) to protect point-limited accounts. HTTP 402/points exhaustion, 429 rate limiting and 401/403 access failures are classified and do not trigger an additional V2 dataset fallback query.

## Configuration

See `.env.example` for:
`BITCOIN_ESPLORA_API_URL`, `XRPL_RPC_URL`, `TRON_API_URL`, `TRONGRID_API_KEY`, `TON_API_URL`, `TON_API_KEY`, `SUI_RPC_URL`, `APTOS_REST_URL`, `NEAR_RPC_URL`, `NEARBLOCKS_API_URL`, `COSMOS_REST_URL`, and `BITQUERY_HOLDER_RESEARCH_ENABLED`.

All credentials and provider URLs remain server-side. Do not place them in `NEXT_PUBLIC_` variables or commit `.env.local`.

## Validation performed

- Transpiled all 56 TypeScript/TSX source files: zero syntax diagnostics.
- Strict TypeScript validation passed for the new additional-chain adapter, shared blockchain types/evidence, registry, EVM adapter, new UI component and API route using temporary dependency stubs for unavailable framework typings.
- Mocked provider-response smoke tests exercised all eight new adapters. All eight returned the expected normalized account/balance/transaction status; NEAR transaction history correctly remained unavailable without the optional indexer.
- Full `npm ci` timed out in this environment. Therefore full-project `npm run typecheck`, `npm run lint` and `npm run build` could not be completed. Live provider connectivity and real-world network regression tests were not possible without configured credentials/endpoints.
- No `.env.local`, API keys, RPC credentials, `node_modules`, build output or unchanged application files are included.
