# Jasnyx v0.14.0 — Advanced intelligence foundation

This patch adds bounded, provider-backed analysis endpoints. It does **not** claim universal chain coverage.

## New API

`POST /api/advanced-intelligence` accepts JSON with an `action`:

- `history`: bounded newest-first Solana signature page; EVM address history through the GoldRush Transactions V3 adapter added in v0.14.1, using the server-side `GOLDRUSH_API_KEY`.
- `security`: EVM contract bytecode/account surface inspection and Solana account/program surface inspection. This is not a vulnerability audit.
- `authorizations`: Solana token-account delegate/close-authority inspection and the existing bounded EVM approval scanner. Other networks return an explicit unavailable status.
- `identity-evidence`: creates an unverified evidence graph from submitted wallet/address associations. It does not prove ownership.
- `verify-solana-wallet-control`: verifies a time-bounded Ed25519 signature over the canonical Jasnyx wallet-link message. It proves control of that Solana key at signing time, not a real-world identity or cross-chain common ownership.
- `valuation`: CoinGecko USD spot lookup for supported token platform mappings (`assetType: "token"`) or mapped native coin IDs (`assetType: "native"`). Missing prices remain null/unavailable.
- `launch-origin`: checks a bounded Solana signature sample against operator-configured program IDs. It does not establish complete launchpad provenance.
- `holder-dump-simulation`: read-only single-pool constant-product scenario model. Caller must supply holder balances and reserves; no wallet action or trade occurs.

## Distributed rate limiting

The existing API request guard now supports Upstash Redis REST with atomic `INCR` + expiry via Lua.

Set:
- `UPSTASH_REDIS_REST_URL`
- `UPSTASH_REDIS_REST_TOKEN`

For production enforcement, set `RATE_LIMIT_REQUIRE_SHARED=true`. Without Redis credentials, the application uses the process-local fallback unless shared storage is required. Process-local mode is not a global abuse-control boundary.

## EVM historical address provider (updated in v0.14.1)

The original per-network generic history URL adapter is superseded by the dedicated GoldRush Transactions V3 integration. Configure one server-side `GOLDRUSH_API_KEY`; see `RELEASE-0.14.1-GOLDRUSH-HISTORY-INTEGRATION.md` for chain mapping and pagination.

## Solana launchpad program registry

`JASNYX_LAUNCHPAD_PROGRAM_IDS` accepts comma-separated `programId[:label]` entries. Only operator-curated entries are labeled. A matching program interaction is not proof that it was the original launchpad.

## Sell capacity

The existing Solana exit-capacity endpoint retains its four-point quote samples and adds adaptive binary-search quote estimates at 1%, 5% and 10% impact thresholds. These are bounded live quote estimates, not exact continuous maxima or execution guarantees.

## Coverage and limitations

Historical indexing remains bounded and non-persistent. Universal contract auditing, full authorization monitoring on all Phase 2/3 chains, verified cross-chain identity, universal USD valuation, complete launchpad provenance, multi-pool exact execution simulation and executable trading are not implemented by this patch.

No Supabase migration or dependency is added. Bitquery holder research remains opt-in and disabled by default.


## Request examples

### Bounded Solana history
```json
{ "action": "history", "network": "solana", "address": "<public-address>", "limit": 250, "cursor": "<optional-previous-signature>" }
```

### Contract/program surface
```json
{ "action": "security", "network": "eth", "address": "0x..." }
```

### Authorization observations
```json
{ "action": "authorizations", "network": "near", "address": "account.near" }
```

### Token valuation
```json
{ "action": "valuation", "network": "solana", "address": "<mint-address>", "assetType": "token" }
```

### Native coin valuation
```json
{ "action": "valuation", "network": "solana", "address": "SOL", "assetType": "native" }
```

### Solana signed wallet-control proof
The signed UTF-8 message must be exactly `JASNYX-WALLET-LINK|<address>|<nonce>|<issuedAt>`, with a URL-safe nonce of 16–128 characters and an issuedAt timestamp within five minutes.
```json
{ "action": "verify-solana-wallet-control", "address": "<public-address>", "signature": "<base58-signature>", "nonce": "<random-url-safe-nonce>", "issuedAt": "<ISO-8601-time>" }
```

### Holder dump scenario
```json
{
  "action": "holder-dump-simulation",
  "tokenReserve": 10000000,
  "quoteReserve": 250000,
  "feeBps": 30,
  "circulatingSupply": 100000000,
  "holders": [
    { "address": "holder-1", "balance": 1200000 },
    { "address": "holder-2", "balance": 800000 }
  ]
}
```

All requests are JSON `POST` requests to `/api/advanced-intelligence`. Use public addresses only. The endpoint never signs or executes transactions.
