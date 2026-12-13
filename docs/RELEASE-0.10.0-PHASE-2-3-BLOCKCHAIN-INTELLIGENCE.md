# v0.10.0 — Phase 2 / Phase 3 Blockchain Intelligence

## Scope

This release extends the v0.9.0 shared evidence engine with read-only wallet-address investigations for the agreed Phase 2 and Phase 3 networks. It does not replace the Solana/EVM paths or claim comprehensive chain-wide indexing.

### Implemented adapters

| Phase | Network | Source / current scope |
|---|---|---|
| 2 | Bitcoin | Esplora-compatible address balance, confirmed/mempool aggregate and recent transaction sample |
| 2 | XRP Ledger | Validated account state and `account_tx` sample through JSON-RPC |
| 2 | TRON | Account/TRX and returned TRC-20 balance rows plus recent account transactions through TronGrid |
| 2 | TON | Account information and recent transactions through TON Center |
| 3 | Sui | All returned coin balances and recent FromOrTo transaction blocks through Sui JSON-RPC |
| 3 | Aptos | Account state, legacy `CoinStore` resources and account transaction sample through Aptos REST |
| 3 | NEAR | Account state through NEAR JSON-RPC; optional transaction history through configured NEARBlocks indexer |
| 3 | Cosmos ecosystem | Account sequence, bank balances and sender transaction sample through a specifically configured Cosmos SDK REST endpoint |

## User interface and API

- Added a dedicated Blockchain Intelligence workspace in the application.
- Added `POST /api/blockchain-intelligence` for read-only address investigations on the eight networks above.
- Existing `GET /api/blockchain-intelligence` now reports implemented adapter status and configuration requirements.
- JSON evidence export preserves raw provider responses and chain-native references.

## Evidence and safety boundaries

- Maximum 25 recent transaction rows are retained per investigation.
- Public endpoints can rate-limit, change availability or impose service terms. Production deployments should configure dedicated endpoints.
- Esplora, TronGrid, TON Center, Aptos REST, NEARBlocks and Cosmos REST observations are marked provider-reported/indexed where appropriate; JSON-RPC observations are marked RPC-observed.
- Bitcoin UTXO amounts, XRP drops, TRX sun, TON nano, SUI mist, APT octas, NEAR yoctoNEAR and Cosmos base denominations are preserved with native decimal treatment only where the adapter knows the denomination.
- Sui transaction checkpoints, Aptos versions and TON logical times are preserved as native fields rather than mislabeled as EVM block numbers.
- Cosmos requires `COSMOS_REST_URL`; the app does not assume one universal Cosmos network. The responding chain identifier is displayed when node-info is available.
- NEAR standard RPC does not provide complete address-wide transaction history. Configure `NEARBLOCKS_API_URL` for that separate indexer capability.
- Aptos resource parsing covers legacy `CoinStore` resources; it is not a complete reconstruction of modern Fungible Asset objects.
- Authorization monitoring, smart-contract/program risk analysis, complete historical indexing, token metadata normalization, cross-chain identity resolution and USD pricing are not claimed for these adapters.
- Explorer links are for human verification, not the primary data source.
- No adapter signs transactions, requests private keys, revokes approvals or prevents asset movement.

## Additional correction found during review

EVM account-state inspection previously represented a zero-balance, zero-nonce, no-code result as `accountStateObserved: false`, which could be read as proof that the address did not exist. EVM JSON-RPC cannot reliably make that claim for an empty externally owned account. Such a result is now `null` (unknown) rather than false.

## Configuration

See `.env.example` for endpoint variables:
`BITCOIN_ESPLORA_API_URL`, `XRPL_RPC_URL`, `TRON_API_URL`, `TRONGRID_API_KEY`, `TON_API_URL`, `TON_API_KEY`, `SUI_RPC_URL`, `APTOS_REST_URL`, `NEAR_RPC_URL`, `NEARBLOCKS_API_URL`, `COSMOS_REST_URL`, plus `BITQUERY_HOLDER_RESEARCH_ENABLED` for explicit Bitquery opt-in.

## Validation status

No live API credentials or provider endpoints were supplied in the ZIP. The code has been statically reviewed and source-level validation is pending the project's dependency installation and runtime provider tests. Do not treat adapter registration as live connectivity certification.
