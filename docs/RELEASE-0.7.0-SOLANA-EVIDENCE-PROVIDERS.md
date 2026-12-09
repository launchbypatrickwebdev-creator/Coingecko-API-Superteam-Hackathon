# Release 0.7.0 — Solana evidence coverage and provider integrations

## Scope

This patch groups the Solana evidence improvements into one release while preserving the existing Token Intelligence, Wallet Intelligence, Transaction Intelligence and Market Integrity Graph workspaces.

## Provider configuration

- `SOLANA_RPC_URL`: configure a dedicated mainnet RPC endpoint for production account and mint inspection.
- `HELIUS_API_KEY`: optional Parsed Events transaction decoding/Scan fallback and DAS metadata/price fallback. Parsed Events Scan requires a plan with the feature enabled; it is documented as paid-plan/open beta.
- `BITQUERY_API_KEY`: optional V1 historical holder reconstruction, owner aggregation and dated snapshots, with V2 realtime fallback when V1 is unavailable.

All keys are server-side. The app continues to run without Helius or Bitquery keys and reports the missing capabilities as unavailable or partial.

## Behaviour changes

1. **Wallet address classification:** Solana token mints and token accounts are detected before the app constructs a wallet passport. Mint addresses are directed to Token Intelligence; token accounts are not silently treated as wallet owners.
2. **Transaction parsing:** an RPC response containing only null parsed transaction details is now unavailable, even if signatures were returned. Helius Parsed Events decodes the bounded RPC signature sample into transaction summaries and transfers; the address Scan endpoint is used as a fallback when RPC signature lookup fails.
3. **Counterparties:** Helius user-account transfer fields are used when present. RPC-derived counterparties are included only after both sides resolve to owner/system-wallet addresses. Address relationships remain observations, not identity or common-ownership claims.
4. **Metadata and pricing:** CoinGecko price requests are batched in groups of up to 30, up to 120 token addresses. Helius DAS can supply missing metadata and fallback prices. A known symbol does not imply a known price.
5. **Holder analysis:** Bitquery V1 transfer history is used to reconstruct balances, resolve a bounded set of addresses to on-chain owners and compare current and 30-day snapshots when completeness checks pass. V2 realtime data is not presented as a full census for older tokens. Concentration is suppressed when provider or owner-resolution caps are reached.
6. **Holder trend parsing:** CoinGecko holder-chart responses are parsed across several common array/object shapes; unrecognised response structures are surfaced in diagnostics rather than silently treated as a broken endpoint.
7. **Mint status:** current mint verification is separated from optional largest-account and authority-history checks. The research step is `partial` when current state is verified but optional evidence is missing.
8. **Coverage:** critical transaction-history parsing is weighted more heavily. If no parsed-history source is available, the wallet coverage score is capped and cannot be labelled high.

## Explicit limitations retained

- Solana realized/unrealized PnL is not fabricated. It remains unavailable until history, trade classification, historical pricing and cost-basis support are defensible.
- USD trade notional is not inferred from token amounts without a reliable valuation.
- Helius Parsed Events parsing is limited to up to 40 recent RPC signatures per wallet request. The Scan fallback is bounded by its scan budget and result limit; neither is described as exhaustive lifetime history.
- Bitquery V1 query results are subject to a 25,000-row cap per transfer alias and owner resolution is bounded to 2,500 addresses. Incomplete results do not support a full holder concentration conclusion.
- Bitquery V2 realtime balance updates cover approximately the latest 12 hours and are not a complete holder census for established tokens.
- Historical concentration uses reconstructed net-positive holder balances; it is not proof of beneficial ownership.
- Current mint/freeze authority fields remain current-state observations. Historical changes require parsed instruction evidence.
- Token-account balances are aggregated by on-chain owner only when ownership resolution succeeds.

## Validation status

The patch was inspected against the uploaded `jasnyx-market-integrity-agent zip (8).zip`. A dependency installation attempt could not complete in this environment, and the extracted project has no installed `node_modules`; therefore a full TypeScript check, lint, production build, provider integration test and live Solana regression test have **not** been completed here. Run the validation commands below after applying the patch in the project directory.

```powershell
npm ci
npm run typecheck
npm run lint
npm run build
npm start
```

Then test:
- A normal Solana wallet address with `HELIUS_API_KEY` configured and with it absent.
- A known SPL mint address submitted to Wallet Intelligence (must be rejected as a mint).
- A token-account address submitted to Wallet Intelligence (must be identified as a token account).
- A normal wallet with 50 recent signatures where RPC parsed transactions return null (Helius path should be visible when configured).
- Wrapped SOL and ORCA Token Intelligence with `BITQUERY_API_KEY` configured; confirm the returned source, row caps, owner-resolution notes and historical snapshot dates.
- A token for which CoinGecko's holder-chart response is empty or differently shaped.
- A wallet with more than 30 token mints to verify batched CoinGecko pricing and the 120-address cap.
