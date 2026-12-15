# Historical release note — v0.12.0 Wallet Graveyard

This note is retained for release history. The v0.13.0 release supersedes its setup instructions.

Wallet Graveyard is designed to work without a database. Investigation history is browser-local and can be cleared by the user. No Supabase project, migration, URL or service-role key is required.

The feature uses CoinGecko Onchain provider data for wallet PnL, trades, balances, transfers, token information, pools, holders, OHLCV and pool liquidity events. Provider coverage is bounded and is not a complete lifetime wallet index. See `docs/RELEASE-0.13.0-COMPLETION.md` for current caps, interpretation rules and outstanding boundaries.
