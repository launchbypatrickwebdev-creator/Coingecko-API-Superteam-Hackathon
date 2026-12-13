# Patch manifest — v0.12.0

Affected files only. Overlay onto the v0.11.0 project.

- `package.json` — version 0.12.0.
- `package-lock.json` — root package version 0.12.0.
- `.env.example` — Supabase server-side persistence variables.
- `src/app/api/solana-wallet-graveyard/route.ts` — new CoinGecko wallet PnL/trades/balances/transfers and token autopsy API, including pool liquidity events and optional Supabase persistence.
- `src/app/solana-wallet-graveyard.tsx` — new Wallet Graveyard and Token Autopsy UI, report export, and Token Intelligence handoff.
- `src/app/wallet-intelligence.tsx` — embeds the new Solana graveyard panel in the existing Wallet Intelligence workspace.
- `supabase/migrations/202612130001_graveyard_investigations.sql` — optional shared server-side investigation history table.
- `docs/RELEASE-0.12.0-WALLET-GRAVEYARD-TOKEN-AUTOPSY.md` — release scope, setup, data coverage and evidence limitations.
- `docs/PATCH_MANIFEST-0.12.0.md` — this manifest.
