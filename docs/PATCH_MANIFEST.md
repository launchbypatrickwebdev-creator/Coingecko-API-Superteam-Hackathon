# v0.7.0 affected-files patch manifest

This ZIP contains only files changed or added relative to the supplied `jasnyx-market-integrity-agent zip (8).zip` baseline.

- `.env.example`
- `README.md`
- `docs/PATCH_MANIFEST.md`
- `docs/RELEASE-0.7.0-SOLANA-EVIDENCE-PROVIDERS.md` (new)
- `package.json`
- `package-lock.json`
- `src/app/wallet-intelligence.tsx`
- `src/lib/agent/orchestrator.ts`
- `src/lib/agent/research-planner.ts`
- `src/lib/assessment.ts`
- `src/lib/coingecko/holders.ts`
- `src/lib/providers/bitquery.ts` (new)
- `src/lib/providers/helius.ts` (new)
- `src/lib/solana/mint.ts`
- `src/lib/wallet-intelligence.ts`
- `src/types/index.ts`
- `src/types/wallet.ts`

No unchanged application files, build output, `node_modules`, `.env.local`, API keys, RPC credentials, integration secrets or private keys are included.

## Configuration added

- `HELIUS_API_KEY` — optional Helius Parsed Events transaction decoding/Scan fallback and DAS asset metadata/price enrichment.
- `BITQUERY_API_KEY` — optional Bitquery Solana holder reconstruction and dated historical snapshots.

## Important validation note

The uploaded source archive was inspected. Dependency installation could not complete in this environment, so full typecheck, lint, production build and live provider/RPC regression tests remain to be run after applying the patch.
