# Release validation checklist

Do not mark the submission release as verified until the application is tested locally with the actual CoinGecko key and Solana RPC configuration.

## 1. Installation and build

- [ ] `npm ci`
- [ ] `npm run typecheck`
- [ ] `npm run lint`
- [ ] `npm run build`
- [ ] `npm start` and open the production app
- [ ] Confirm there are no browser console errors or failed internal API routes

## 2. Representative token set

Test at least:
- [ ] Established/high-liquidity SPL token
- [ ] Low-liquidity or newly indexed token
- [ ] Token with active mint or freeze authority
- [ ] Token-2022 mint with one or more supported extensions
- [ ] Token-2022 mint with a transfer hook, if a representative example is available
- [ ] Token with incomplete CoinGecko coverage
- [ ] Invalid mint and non-mint Solana account

For each, check that:
- [ ] Mint identity is independently verified through Solana RPC
- [ ] Missing CoinGecko data is recorded as unavailable, never converted into a favourable zero
- [ ] Risk, evidence confidence and research coverage are shown separately
- [ ] The report lists source timestamps, endpoint successes/failures and next evidence needed
- [ ] Holder-count changes are not described as historical wallet-level ownership changes
- [ ] Token-account concentration and owner concentration are displayed separately

## 3. Trade sample and graph

- [ ] Token trade endpoint returns rows or an explicit failure reason
- [ ] Cursor pagination follows the provider cursor, up to the configured three-page cap
- [ ] Up to five leading pools are sampled when the agent trigger is met
- [ ] The report shows sample size, page count, observed time window, pools and cap status
- [ ] Repeated transaction identifiers are deduplicated across token and pool feeds before both aggregate analysis and graph construction
- [ ] Buy/sell USD imbalance is only shown when side-labelled USD coverage is complete; count ratio is labelled separately
- [ ] Sender and large-trade USD shares are withheld when the sample has incomplete USD-value coverage; coverage count/percentage is displayed
- [ ] Timing clusters use the documented five-minute / at-least-three-trades / at-least-two-senders definition
- [ ] Graph includes sampled trade events and token-level OHLCV context without claiming historical pool-specific liquidity
- [ ] Graph findings are labelled sample-based and not proof of wash trading or manipulation

## 4. Multi-chain Wallet Intelligence and endpoint coverage

- [ ] Run the dedicated Wallet Intelligence workspace with a public Solana address
- [ ] Test Ethereum, Base, BNB Smart Chain, Polygon, Arbitrum One, Optimism and Avalanche C-Chain addresses
- [ ] Confirm Solana canonical-address validation and direct RPC account/signature checks
- [ ] Confirm EVM address validation and that direct EVM RPC account/failed-transaction checks are reported as unavailable, not inferred
- [ ] For Solana, confirm native SOL, SPL and Token-2022 balances are read from RPC without CoinGecko wallet endpoints
- [ ] For EVM, test CoinGecko wallet balances, transfers, trades and PnL using a public/test wallet on each supported network
- [ ] Confirm Solana USD valuation, provider-classified buys/sells and PnL remain unavailable rather than fabricated
- [ ] Confirm every endpoint reports success or its actual failure reason independently
- [ ] Verify that a denied or unsupported endpoint lowers the displayed endpoint-coverage score
- [ ] Confirm wallet activity sample limits, cursor pagination and page caps are visible
- [ ] Verify portfolio USD value and concentration use only returned priced holdings
- [ ] Verify failed transaction rate is shown only for the Solana RPC signature sample
- [ ] Confirm trade counts, USD side coverage, median/largest trade, trade frequency and repeated token/counterparty counts
- [ ] Confirm graph includes wallet/counterparty/asset/pool/transaction nodes only when returned identifiers support them
- [ ] Investigate a connected counterparty and confirm the relationship is not described as identity or common ownership
- [ ] Run Token Intelligence for a held Solana asset and confirm the handoff pre-fills the mint
- [ ] Confirm EVM holdings are not sent to the Solana-only Token Intelligence endpoint
- [ ] Confirm wallet JSON export includes related Solana token assessments when run

## 5. Transaction intelligence and recipient readiness

- [ ] Test buy quote
- [ ] Test sell quote
- [ ] Test unavailable/denied quote response
- [ ] Confirm quote route is not represented as a signed or submitted transaction
- [ ] Confirm selected pool context is not described as a forced Jupiter route
- [ ] Test recipient with an existing token account
- [ ] Test recipient without a token account for the mint
- [ ] Test a frozen token account if a safe example is available
- [ ] Test Token-2022 NonTransferable, transfer-hook, transfer-fee, permanent-delegate and frozen default-account-state controls where representative mints are available

## 6. Transaction Truth Engine and failure observations

- [ ] Successful transaction with expected mint, recipient and minimum amount
- [ ] Wrong recipient
- [ ] Wrong/absent expected source wallet debit
- [ ] Wrong mint
- [ ] Received amount below the agreed minimum
- [ ] Failed transaction
- [ ] Transaction not found / RPC parsing unavailable
- [ ] Confirm signer addresses, raw-unit parsed balance deltas, confirmation status and failure classification are shown accurately
- [ ] Verify signed agreement signature, expiry, term mismatch, wrong signer and signer-not-observed cases

## 7. Agent mandate, drift and passport

- [ ] Mandate allows an in-scope proposed transaction
- [ ] Mandate rejects an over-limit amount
- [ ] Mandate rejects daily cumulative spend breaches and non-allowlisted counterparties
- [ ] Mandate rejects a disallowed direction
- [ ] Mandate rejects an expired or revoked mandate
- [ ] Repeated assessments compare liquidity, volume, authorities and overlapping wallet-owner snapshots
- [ ] Owner absent from the current largest-account sample is not treated as a zero balance or proof of sale
- [ ] Optional 15-minute monitor runs only while opted in and the tab is open
- [ ] Export JSON passport and readable Markdown report
- [ ] Confirm localStorage records are described as local, mutable and non-authoritative

## 8. Security and submission freeze

- [ ] No API keys, RPC credentials or integration secrets are committed
- [ ] `.env.example` contains placeholders only
- [ ] Rate limits and request-size limits are reviewed
- [ ] Jasnyx integration is read-only and does not mutate deal state or authorize funds
- [ ] Add 2–4 genuine screenshots to `docs/screenshots/`
- [ ] Record the demo using `docs/DEMO_SCRIPT.md`
- [ ] Confirm README setup and attribution instructions
- [ ] Review the final public GitHub diff and tag only the tested commit
