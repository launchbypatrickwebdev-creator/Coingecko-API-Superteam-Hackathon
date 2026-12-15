# Patch manifest — v0.14.1

## Affected files

- `.env.example` — replace generic per-network history URL placeholders with one server-side `GOLDRUSH_API_KEY`.
- `src/lib/advanced-intelligence.ts` — add GoldRush chain mapping, bearer-authenticated Transactions V3 requests, newest-page initialization and numeric older-page cursors.
- `package.json`, `package-lock.json` — release version metadata only; no dependency changes.
- `docs/RELEASE-0.14.1-GOLDRUSH-HISTORY-INTEGRATION.md` — integration behavior and limitations.

The included v0.14.0 advanced-intelligence and follow-up export/block-time fixes are preserved in the supplied affected-files patch.
