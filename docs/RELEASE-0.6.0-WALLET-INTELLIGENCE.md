
# Jasnyx Market Integrity Agent 0.6.0 — Wallet Intelligence

## Scope

This cumulative patch can be applied directly to the v0.5.0 project folder. It includes the prior v0.5.1 TypeScript/ESLint/Next.js corrective files as well as the new dedicated Wallet Intelligence workspace alongside the existing Token Intelligence assessment. It supports read-only investigation of public wallet addresses on:

- Solana (`solana`)
- Ethereum (`eth`)
- Base (`base`)
- BNB Smart Chain (`bsc`)
- Polygon (`polygon_pos`)
- Arbitrum One (`arbitrum`)
- Optimism (`optimism`)
- Avalanche C-Chain (`avax`)

## Implemented

- Dedicated wallet investigation UI, network selector, local browser history and JSON passport export.
- Existing Market Integrity Passport JSON/Markdown exports now include locally saved multi-chain wallet investigations; JSON export schema is 2.1.
- CoinGecko wallet balances, trades, transfers and PnL endpoints, each with independent availability/error reporting.
- Cursor pagination up to three pages of 100 rows per trades/transfers endpoint.
- Portfolio USD value, top-one/top-five concentration, reported reserve context, holdings list and token-assessment handoff.
- Buy/sell counts and USD totals when coverage is complete, median/largest sampled trade, observed trade frequency, repeated token/counterparty counts and provider anomalous-trade flags.
- Counterparty relationships and a bounded graph of wallet, counterparty, asset, pool and transaction nodes where the provider returns those identifiers.
- Solana-only direct RPC account-existence and recent-signature sample checks (50 signatures maximum), including failed signature count.
- Evidence-based risk indicators with explicit sample and attribution limitations.

## Deliberate limitations

- The EVM implementation currently uses CoinGecko's indexed wallet endpoints. It does not independently query EVM RPC for account existence, native transaction history or failed-transaction rate.
- Solana signature history is bounded to 50 recent signatures and does not represent lifetime history.
- Wallet activity feeds are provider-indexed samples. Up to 300 rows per endpoint are requested; pagination caps are surfaced.
- Portfolio concentration covers only priced holdings returned by the provider.
- Low reported reserves are liquidity context, not proof of inability to sell or transfer.
- Wallet links and counterparties are on-chain address relationships, not real-world identity or common ownership.
- The app never requests private keys, seed phrases, wallet connection or transaction signatures.

## Files changed

- `package.json`, `package-lock.json`
- `eslint.config.mjs`, `next.config.ts`
- `docs/RELEASE-0.5.1-FIXES.md`
- `src/app/api/transaction/verify/route.ts`
- `src/lib/intelligence/transaction-engine.ts`
- `src/lib/solana/token2022.ts`
- `src/lib/solana/mint.ts`
- `src/app/api/recipient/readiness/route.ts`
- `README.md`
- `docs/DEMO_SCRIPT.md`
- `docs/SCREENSHOTS.md`
- `docs/VALIDATION_CHECKLIST.md`
- `src/app/page.tsx`
- `src/app/wallet-intelligence.tsx` (new)
- `src/app/globals.css`
- `src/app/layout.tsx`
- `src/app/api/wallet-intelligence/route.ts` (new)
- `src/lib/wallet-intelligence.ts` (new)
- `src/lib/wallet-networks.ts` (new)
- `src/lib/agent/orchestrator.ts`
- `src/app/trust-workspace.tsx`
- `src/types/wallet.ts` (new)

## Validation status

The source patch is prepared against the uploaded 0.5.1 project. The ZIP can be integrity-checked here, but a complete install, TypeScript check, lint, production build and live CoinGecko/Solana endpoint test still need to be run in the user's Windows environment with their own API key and RPC configuration.
