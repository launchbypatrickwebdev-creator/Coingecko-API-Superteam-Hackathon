# Jasnyx Market Integrity Agent 0.6.1 — Wallet Intelligence corrections

## Baseline
Built only from the user-supplied `jasnyx-market-integrity-agent zip (5).zip` (version 0.6.0). This patch is intended to be applied over that exact project.

## Corrections
- Solana Wallet Intelligence no longer calls CoinGecko Wallet Lookup endpoints.
- Solana native SOL balances are retrieved through `getBalance`.
- SPL Token and Token-2022 holdings are retrieved independently through `getParsedTokenAccountsByOwner`.
- Recent Solana signatures are sampled directly through RPC, with parsed transaction inspection bounded to 40 records.
- Parsed transfer instructions are counted; counterparty addresses are included only when the transfer's other-side owner can be resolved from parsed account data or a direct system transfer.
- Simultaneous positive and negative token-balance deltas are labeled as swap-like candidates, not verified buys/sells.
- CoinGecko Onchain Simple Token Price enriches up to 30 Solana holdings with USD prices and reported reserve context when the key and token indexing permit it. Unpriced holdings remain unpriced; a missing key does not block raw RPC balances.
- Solana provider-classified buys/sells, USD trade notionals and PnL remain unavailable in this patch rather than being fabricated.
- EVM wallet investigations continue to use CoinGecko's wallet balances, trades, transfers and PnL endpoints; balance rows are paginated up to three 100-row pages and raw balance units are normalized using token decimals.
- UI labels distinguish Solana RPC observations from CoinGecko EVM wallet data.
- Endpoint checks report account, native-balance, SPL, Token-2022 and parsed-transaction availability independently.
- Version and sidebar footer updated to 0.6.1.

## Limitations
- Solana transaction sampling is limited to 50 recent signatures and at most 40 parsed transactions; it is not lifetime history.
- Solana RPC providers may limit parsed transaction support, historical availability or rate.
- Solana USD valuation depends on the CoinGecko token-price endpoint and token indexing; PnL is not included.
- Solana swap-like classification is heuristic; it is not a full DEX program decoder or verified trade feed.
- EVM account existence and failed transaction rate are not independently verified by EVM RPC in this release.
- All investigations are read-only. No private keys, seed phrases, wallet connections, signing or transaction submission are requested.

## Files changed
- `package.json`
- `package-lock.json`
- `README.md`
- `docs/VALIDATION_CHECKLIST.md`
- `docs/RELEASE-0.6.1-WALLET-INTELLIGENCE-CORRECTIONS.md`
- `src/app/page.tsx`
- `src/app/trust-workspace.tsx`
- `src/app/wallet-intelligence.tsx`
- `src/app/api/counterparty/route.ts`
- `src/app/api/diagnostics/coingecko/route.ts`
- `src/lib/wallet-intelligence.ts`

## Validation
- All 46 TypeScript/TSX source files passed TypeScript transpilation syntax checks.
- Package and lockfile versions both read 0.6.1.
- Full dependency installation, project-wide TypeScript typecheck, ESLint, production build and live RPC/CoinGecko tests were not completed in this environment and must be run in the user's Windows environment.
