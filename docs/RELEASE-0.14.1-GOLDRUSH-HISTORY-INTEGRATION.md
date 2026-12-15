# Jasnyx v0.14.1 — GoldRush EVM history integration

## What changed

The EVM `history` action in `POST /api/advanced-intelligence` now uses one GoldRush API key for the supported EVM networks. It no longer expects seven custom `*_HISTORY_API_URL` endpoints.

Set `GOLDRUSH_API_KEY` on the server only. The adapter sends it as `Authorization: Bearer ...` and calls GoldRush Transactions V3 over HTTPS. Chain mapping:

| Jasnyx network key | GoldRush chain |
| --- | --- |
| `eth` | `eth-mainnet` |
| `base` | `base-mainnet` |
| `bsc` | `bsc-mainnet` |
| `polygon_pos` | `matic-mainnet` |
| `arbitrum` | `arbitrum-mainnet` |
| `optimism` | `optimism-mainnet` |
| `avax` | `avalanche-mainnet` |

The first request uses the unpaged Transactions V3 endpoint to retrieve the newest page. The response returns `currentPage` and a numeric `nextCursor`; pass that cursor to retrieve the previous (older) page. Pages are zero-indexed and contain at most 100 records. The adapter requests `no-logs=true` to keep the response smaller and reduce provider credits.

## Example

```json
{ "action": "history", "network": "base", "address": "0x..." }
```

For the next older page, send the returned cursor:

```json
{ "action": "history", "network": "base", "address": "0x...", "cursor": "12" }
```

## Coverage and limitations

- This is a bounded provider-backed page reader, not a locally persisted lifetime index or continuous ingestion worker. Continue paging to retrieve older records.
- Provider chain coverage, retention and response availability govern completeness.
- The response contains transactions without decoded log events because `no-logs=true` is used.
- The endpoint requires a valid EVM address and a server-side `GOLDRUSH_API_KEY`. Do not expose the key through a `NEXT_PUBLIC_` variable or client code.
- The existing EVM JSON-RPC variables remain required for separate RPC-backed features such as contract bytecode and authorization inspection.
- GoldRush's advanced feature tiers differ by chain; this integration only uses the Transactions V3 history endpoint and does not imply equal feature coverage across chains.

No new npm dependency, database, Supabase migration, wallet action or trading capability is introduced. Bitquery holder research remains disabled by default.
