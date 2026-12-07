# v0.5.1 build and lint corrections

This maintenance release addresses the Windows verification output reported for v0.5.0.

## TypeScript corrections

- Token-balance aggregation now explicitly reduces to `bigint`, preserving exact raw token arithmetic for recipient and source balance deltas.
- Jupiter quote-sweep route labels are explicitly normalized to `string[]`.
- Token-2022 metadata decoding now calls the installed SPL Token API with its required `Connection` and mint `PublicKey`. The extension reader is asynchronous, and both mint inspection and recipient-readiness callers await it.

## ESLint corrections

- Replaced the legacy `FlatCompat` bridge that produced a circular React-plugin configuration error under ESLint 9.
- Uses the Next.js flat-compatible plugin rules directly and the TypeScript parser for TS/TSX files.

## Next.js workspace-root correction

- Explicitly scopes Turbopack and output file tracing to this app's working directory to avoid accidentally selecting a parent workspace lockfile when the app is nested under another directory.

## Verification status

These are source-level corrections corresponding to the errors reported by the project owner. The project still requires `npm ci`, `npm run typecheck`, `npm run lint`, and `npm run build` in the target Windows environment. Live CoinGecko, Solana RPC and Jupiter endpoint checks remain separate runtime checks. No successful build or live API result is claimed by this patch itself.
