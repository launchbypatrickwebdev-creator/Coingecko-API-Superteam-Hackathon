# Jasnyx Market Integrity Agent — v0.8.1

## Purpose
Coordinated evidence-integrity corrections based on the Wrapped SOL and ORCA assessment review.

## Corrections
- CoinGecko pool parsing now retains pool IDs, both token-side addresses, raw reserve values, source reserve field, unit label, and reserve timestamp when supplied.
- Pool identity is considered verified only when both token-side addresses are present and one matches the investigated mint. Duplicate pool addresses are excluded from reserve aggregation.
- Pool identity matching is explicitly distinguished from validation of provider-reported reserve quantities. Reserve sums are labelled as provider-reported USD values, not independently validated or executable liquidity.
- Sender account classification now covers up to 2,000 unique sender addresses rather than stopping at 100. Reports expose sender-count and USD-volume classification coverage.
- Wallet-candidate and infrastructure concentration percentages are withheld unless at least 80% of sender addresses and sampled USD volume are classified and the relevant class has observed volume. A missing percentage is not represented as zero.
- Holder evidence distinguishes Solana RPC largest-token-account owner resolution from Bitquery realtime BalanceUpdates owner rows. Unavailable owner concentration is not rendered as a percentage.
- Liquidity stress scenarios explain when raw provider reserves exist but a validated baseline is withheld because reserve sources have not reconciled.
- Capability coverage preserves completed, partial, unavailable, and skipped states, shows status counts, and calls out critical holder, authority, pool, and graph gaps.
- The canonical wrapped-SOL mint receives an explicit native wrapped-SOL supply interpretation note; zero mint-account supply is not treated as zero circulating SOL.

## Important limitations
- CoinGecko-reported USD reserves are still provider data. This release does not independently prove on-chain pool token balances, reserve USD conversion, or executable depth.
- Missing provider reserve timestamps remain unknown freshness; they are not assumed fresh.
- Wallet candidates are system-owned, non-executable accounts only. They are not verified people or beneficial owners.
- Classification is bounded at 2,000 unique sender addresses. If coverage is insufficient, concentration values remain unavailable.
- Bitquery realtime BalanceUpdates rows are not a full holder census and do not establish current aggregate owner balances unless reconstruction is independently supported.
- The assessment remains research evidence, not a safety certification or investment recommendation.
- Pool freshness is derived only from the reserve-specific `reserve_updated_at` field. A generic pool `updated_at` timestamp is not treated as proof that reserves were refreshed.
- Duplicate pool-address groups are excluded in full from reserve aggregation; records without both token-side addresses remain identity-unknown, while explicit token-side mismatches are counted separately.
