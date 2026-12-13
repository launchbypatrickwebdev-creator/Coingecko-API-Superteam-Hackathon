# Jasnyx Market Integrity Agent

**An adaptive market-intelligence and transaction-risk investigation system for digital assets.**

The application combines CoinGecko market and on-chain data, Solana RPC verification, multi-chain public-wallet investigation, conditional evidence gathering, transaction quote intelligence and a transaction-assurance workspace. It is designed to investigate assets and proposed transactions, preserve evidence and compare expected transaction conditions with observable outcomes.

**It does not custody funds, sign or submit blockchain transactions, connect wallets, authorize transfers, execute trades or change Jasnyx deal state. The optional local helper signs a portable agreement-terms message only; it does not sign a transaction.**

## Version 0.7.0 — Solana evidence coverage and provider integrations

- Adds optional Helius Parsed Events transaction decoding for bounded wallet signatures, Scan fallback on RPC signature failure, and mint authority-history evidence.
- Adds optional Helius DAS metadata and price fallback for Solana holdings, while keeping metadata and price fields independent from CoinGecko.
- Adds optional Bitquery Solana holder reconstruction using V1 transfer history, owner resolution and a dated historical comparison; the realtime V2 fallback is explicitly limited to its approximately 12-hour window.
- Expands CoinGecko holder-chart parsing to recognise additional nested/series response shapes and report response-shape diagnostics when parsing yields no observations.
- Batches CoinGecko wallet token-price enrichment in groups of up to 30 addresses, checking up to 120 distinct token addresses per investigation.
- Classifies Solana mint and token-account addresses before producing a Wallet Passport, preventing mint-to-self holding graph edges.
- Treats all-null RPC parsed transaction details as unavailable, separates failed signatures from parsed transaction lookup, and adds Helius-derived transfers/counterparties and cautious swap-side classification when available.
- Weights critical transaction-history coverage and caps the overall wallet coverage score when no critical parsed-history source is available.
- Marks Solana mint inspection partial when current mint state is verified but optional largest-account or authority-history checks are missing.
- Adds provider configuration and evidence limitations to `.env.example` and this README.

## Version 0.6.2 — primary investigation selector

The dashboard now presents two equally visible primary investigation choices directly beneath the page heading: **Token Intelligence** (token mint input) and **Wallet Intelligence** (public wallet address and network input). Selecting either opens its own existing workspace and controls. The sidebar navigation remains available as a secondary way to switch.

## Version 0.6.1 — corrected Solana and EVM Wallet Intelligence

This release expands the starter into an evidence-led research and transaction-assurance application.

### Market intelligence
- CoinGecko token identity, market observations, indexed pool comparisons, OHLCV, token info, top holders and trade samples.
- Up to 300 trades per page and up to three cursor pages per token/pool endpoint, where the API returns a usable cursor.
- Conditional follow-up across up to five leading pools, with sender concentration, buy/sell counts, trade sizes, repeated transaction identifiers, repeated address pairs and five-minute activity clusters.
- A sample-bounded Market Integrity Graph connecting observable sender addresses, individual sampled trade events and pools, with nearest-time token OHLCV context and current pool reserve observations. It withholds pool-specific USD volume when a transaction spans multiple pools rather than assigning the full notional to each. The graph does not claim historical pool-specific liquidity series or causal relationships.
- Category-relative performance when the linked CoinGecko asset and market signal justify the follow-up.
- Historical holder-count observations, explicitly separated from historical wallet-level ownership snapshots.

### Multi-chain Wallet Intelligence
- A dedicated public-wallet investigation workspace alongside Token Intelligence. Users can investigate other people's public addresses without connecting a wallet or supplying private keys, seed phrases or signatures.
- Supported networks: Solana, Ethereum, Base, BNB Smart Chain, Polygon, Arbitrum One, Optimism and Avalanche C-Chain. Each network has an explicit network identifier and address validator; Solana uses RPC and the listed EVM networks use CoinGecko Wallet Lookup.
- EVM Wallet Intelligence uses CoinGecko wallet balances, PnL, cursor-paginated trades and transfers. Each endpoint reports success/failure independently.
- Solana Wallet Intelligence uses Solana RPC directly for native SOL balance, SPL Token and Token-2022 account holdings, recent signatures, parsed transactions and transaction-level transfer evidence. It does not call CoinGecko Wallet Lookup endpoints for Solana.
- Portfolio USD value, largest-holding and top-five concentration, token reserve context, realized/unrealized PnL where returned, and per-holding links into Token Intelligence.
- Trading behaviour: buy/sell counts and USD totals where side coverage is complete, unknown-side count, median/largest sampled trade, observed trade frequency, repeated trade-token and counterparty counts, and provider-flagged anomalous trades.
- Counterparty observations and a sample-bounded graph linking the investigated wallet to counterparties, held/traded assets, observed pools and transaction identifiers when those fields are supplied.
- Solana additionally checks account existence and a sample of recent signatures directly through Solana RPC, including failed-signature counts. EVM account existence and failed-transaction checks are not independently verified in this release.
- Risk indicators explain their underlying evidence. They do not infer identity, beneficial ownership, fraud, collusion or token safety from address relationships or sparse samples.

### Solana asset-control intelligence
- Canonical mint validation, SPL Token / Token-2022 program verification, supply, decimals, mint and freeze authorities.
- Supported Token-2022 extension decoding, including transfer fees, permanent delegate, default account state, non-transferable, pausable and transfer-hook configuration where supported by the installed SPL Token SDK.
- Transfer-hook program account, executable status, loader ownership, upgrade authority and last-deployed slot where available.
- Optional verified-source-provider adapter and bounded static keyword screening. Without a configured provider returning verified source, the hook source remains unverified. Static keyword screening is not a security audit.
- Largest token-account balances with owner-address resolution and aggregation by owner for the RPC-returned sample.
- Separate token-account concentration and resolved-owner concentration.

### Transaction intelligence
- User-specified buy/sell direction and USD notional.
- Indicative Jupiter route quote, price impact and route venue labels where a quote is available.
- Additional live Jupiter quote sweep at $100, $1,000 and $10,000 notionals for the selected direction, when the provider responds. These are independent route quotes, not a full AMM curve model or execution guarantee.
- Reserve-to-notional ratio as a clearly labelled proxy, never as executable depth.
- Selected pool address retained as context; the Jupiter quote is not forced through that individual pool.
- Transfer-control and sampled-market signals included in transaction-specific reasoning.
- Hypothetical 25%, 50% and 75% reserve haircuts, sampled-owner sell-pressure proxies, volume-collapse and transfer-restriction scenarios. Quote-sweep outputs are also attached to the scenario report. These are sensitivities, not predictions or full pool-curve simulations.

### Transaction assurance workspace
- **Risk Drift Monitor:** compare repeated assessments, including local snapshots of overlapping sampled wallet-owner balances. Optional 15-minute reassessment runs only while the browser tab is open and the user opts in.
- **Agent Mandate & Accountability:** create a browser-local mandate with principal, agent label, per-transaction and UTC-day spend limits, allowed direction, asset/network scope, optional counterparty allowlist, expiry and revocation. Record local policy checks and action metadata.
- **Counterparty Evidence Passport:** supplementary Solana-only view backed by Solana RPC. It shares the direct-RPC balance and parsed-transaction evidence with Wallet Intelligence; it does not call CoinGecko Wallet Lookup for Solana.
- **Recipient Readiness:** check recipient account existence, matching token accounts, frozen state and mint verification; inspect Token-2022 non-transferable, transfer-hook, transfer-fee, permanent-delegate and default-account-state controls.
- **Transaction Truth Engine:** compare expected mint, recipient, optional source debit and minimum amount with parsed on-chain token-balance deltas using raw integer units. Optionally verify a portable Ed25519-signed agreement, expiry, terms and agreement signer presence in the observed transaction; retain the signature and SHA-256 terms fingerprint as evidence. See [signed agreement format](docs/AGREEMENT_SIGNATURE.md).
- **Transaction Failure Observatory:** preserve user-submitted transaction observations in browser-local history.
- **Cross-Border Settlement Intelligence:** calculate an indicative destination-currency amount from user-supplied FX and fee inputs. It does not verify provider quotes, redemption, bank credit or payout availability.
- **Market Integrity Passport:** export the assessment, market graph, scenarios, counterparty/recipient evidence, signed-agreement verification, mandate log, drift history, diagnostics and local failure observations as structured JSON or a readable Markdown report.
- Read-only Jasnyx attachment contract, version 2.0.

## New work built during the Dec 1–15, 2026 hackathon window

This submission is based on an earlier Jasnyx Market Integrity Agent starter. The distinct new work for this hackathon is the integrated multi-chain wallet-intelligence, transaction-intelligence and transaction-assurance system: adaptive multi-pool surveillance, public-wallet investigation across Solana and supported EVM networks, wallet balances/trades/transfers/PnL, portfolio and trading-behaviour analysis, wallet-counterparty/asset/pool graph, sample-bounded sender-address/trade relationship graph, Jupiter transaction quote assessment, Solana owner aggregation, local owner-snapshot drift comparisons, CoinGecko wallet balances/transfers/trades/PnL research, agent mandate checks, recipient readiness, parsed transaction outcome verification, transaction-failure observations, cross-border settlement estimation and version 2.1 Market Integrity Passport exports. These are the new capabilities to demonstrate and describe in the submission.

## Submission assets

- Three-minute walkthrough: [`docs/DEMO_SCRIPT.md`](docs/DEMO_SCRIPT.md)
- Signed agreement format and local signing helper: [`docs/AGREEMENT_SIGNATURE.md`](docs/AGREEMENT_SIGNATURE.md)
- Live validation and release checklist: [`docs/VALIDATION_CHECKLIST.md`](docs/VALIDATION_CHECKLIST.md)
- Genuine screenshot capture guide: [`docs/SCREENSHOTS.md`](docs/SCREENSHOTS.md)

Capture 2–4 screenshots from the live app and add them under `docs/screenshots/` before submitting. This patch does not include fabricated screenshots.

## Requirements

- Node.js 20.9 or newer (Node.js 22 LTS recommended)
- npm
- CoinGecko API key with access to the endpoints used by the requested token/wallet
- Solana mainnet RPC access

## Setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Copy `.env.example` to `.env.local`.

3. Add the CoinGecko key to `COINGECKO_API_KEY`. Keep it server-side; never use a `NEXT_PUBLIC_` variable or commit `.env.local`.

4. Configure a dedicated `SOLANA_RPC_URL` for production. Public mainnet RPC endpoints may rate-limit or disable methods such as `getTokenLargestAccounts`.
5. Optionally add `HELIUS_API_KEY` for Parsed Events wallet history, authority-history parsing and DAS token metadata/price enrichment.
6. Optionally add `BITQUERY_API_KEY` for Solana holder reconstruction and dated holder snapshots. Historical V1 data and realtime V2 data have different coverage windows; the app reports the selected source and sample limits.
7. Start the app:

   ```bash
   npm run dev
   ```

8. Open `http://localhost:3000`.

Production checks:

```bash
npm run typecheck
npm run lint
npm run build
```

## Environment variables

| Variable | Purpose |
|---|---|
| `COINGECKO_API_KEY` | Server-side CoinGecko API key |
| `COINGECKO_API_BASE_URL` | CoinGecko API base URL |
| `SOLANA_RPC_URL` | Dedicated Solana mainnet RPC (recommended for production) |
| `HELIUS_API_KEY` | Optional Parsed Events transaction decoding/Scan fallback and DAS metadata/price enrichment |
| `BITQUERY_API_KEY` | Optional Solana holder and historical transfer-balance analytics |
| `JUPITER_QUOTE_API_URL` | Optional/replaceable Jupiter quote endpoint |
| `SOLANA_PROGRAM_SOURCE_API_URL` | Optional verified-source provider adapter; see below |
| `RESEARCH_RATE_LIMIT` | Per-process request limit |
| `RESEARCH_RATE_WINDOW_MS` | Per-process request window |
| `RESEARCH_CACHE_TTL_MS` | Research response cache lifetime |
| `JASNYX_INTEGRATION_SECRET` | Enables the read-only Jasnyx attachment endpoint |
| `NEXT_PUBLIC_APP_NAME` | Optional UI label |

### Solana evidence providers

The Solana investigation uses independent providers for different evidence classes:

- **Solana RPC** remains the source for current account state, native SOL balance, SPL/Token-2022 account balances and current mint fields. Use a dedicated RPC endpoint in production. A public RPC may disable or rate-limit largest-token-account methods.
- **Helius** is optional and requires an account plan with the relevant APIs enabled. When `HELIUS_API_KEY` is configured, Jasnyx uses Parsed Events transaction decoding for a bounded recent RPC-signature sample, with Scan fallback if RPC signature lookup fails, plus mint-address authority-history sampling. Helius Parsed Events is a paid-plan/open-beta service and availability can change. Helius DAS `getAsset` is used as a metadata and price fallback for holdings not enriched by CoinGecko. Parsed swap labels are provider-decoded; buy/sell classification is only assigned when the wallet-side transfer directions and quote-asset evidence support it. USD notional and PnL remain unavailable without a defensible valuation and cost-basis calculation.
- **Bitquery** is optional. When `BITQUERY_API_KEY` is configured, Jasnyx attempts the V1 Solana transfer-history reconstruction and resolves a bounded set of returned addresses to on-chain owners before aggregating. The current implementation caps transfer rows at 25,000 per query alias and owner resolution at 2,500 addresses; concentration is suppressed when those limits or unresolved owners make the result incomplete. A V2 realtime fallback covers only approximately the latest 12 hours and is not treated as a complete holder census for established tokens. Historical holder snapshots are reported only when both the provider query and owner-resolution checks support them.
- **CoinGecko** remains the market-data layer for asset identity, market prices, indexed pools, OHLCV, token-level trades and token-price enrichment. Holder-chart parsing accepts multiple response shapes and reports response-shape diagnostics when no series can be recognised.

Provider keys are server-side only. Missing or failed optional providers do not block the investigation; the corresponding evidence capability is marked unavailable or partial. Token metadata is kept separate from price availability. Token accounts are aggregated by on-chain owner only when that owner can be resolved; no beneficial-owner identity is inferred.

Wallet address classification runs before a Solana Wallet Passport is assembled. A token mint is redirected with an explanatory error toward Token Intelligence, and a token account is identified separately rather than treated as a wallet. Wallet coverage weights critical transaction-history parsing more heavily and cannot be labelled high when that critical capability is unavailable.

Realized/unrealized PnL is intentionally unavailable for Solana until Jasnyx has sufficient transaction history, trade classification, historical pricing and a defensible cost-basis method. Provider-decoded swaps do not, by themselves, supply a reliable USD notional or PnL calculation.

### Verified source provider adapter

If you have a verified Solana program-source provider, configure `SOLANA_PROGRAM_SOURCE_API_URL` to an endpoint that accepts `?programId=<base58>` and returns:

```json
{
  "verified": true,
  "sourceCode": "source code text",
  "sourceUrl": "https://provider.example/program/source"
}
```

The app hashes returned source and performs limited keyword screening for transfer rejection, allow/deny lists, pause/freeze logic, privileged controls, fees and amount/destination restrictions. This is a triage aid only. It does not prove deployed-bytecode equivalence, program semantics, absence of malicious behaviour or audit status. No source provider is assumed by default.

## How CoinGecko API is used

All CoinGecko calls are server-side. The API key is never sent to the browser.

### Token research endpoints
- `/onchain/networks/solana/tokens/{token_address}`
- `/onchain/networks/solana/tokens/{token_address}/pools`
- `/onchain/networks/solana/tokens/{token_address}/ohlcv/day`
- `/onchain/networks/solana/tokens/{token_address}/top_holders`
- `/onchain/networks/solana/tokens/{token_address}/info`
- `/onchain/networks/solana/tokens/{token_address}/trades`
- `/onchain/networks/solana/tokens/{token_address}/holders_chart`
- `/onchain/networks/solana/pools/{pool_address}/trades`
- `/coins/{id}` and `/coins/markets` for category benchmarking

### Wallet intelligence data sources

**Solana**
- `getBalance` for native SOL.
- `getParsedTokenAccountsByOwner` for SPL Token and Token-2022 holdings.
- `getSignaturesForAddress` for a maximum of 50 recent signatures.
- `getParsedTransactions` for up to 40 recent transaction records and parsed transfer/swap-like evidence.

Solana wallet quantities are returned even when CoinGecko is not configured. When the key and token indexing are available, CoinGecko's Onchain Simple Token Price endpoint enriches up to 30 holdings with USD price and reserve context. Provider-classified buys/sells and PnL remain unavailable for Solana in this release. Swap-like candidates are identified only by simultaneous positive and negative wallet token-balance deltas and are not asserted as verified trades.

**EVM**
- `/onchain/wallets/{address}/balances?networks={network}`
- `/onchain/networks/{network}/wallets/{address}/transfers`
- `/onchain/networks/{network}/wallets/{address}/trades`
- `/onchain/wallets/{address}/pnl?networks={network}`

The EVM wallet endpoints are called when an EVM public address is submitted in the dedicated Wallet Intelligence workspace. Transfers and trades request up to 100 records per page and follow a returned cursor for at most three pages; balances and PnL use bounded first-page requests. Supported UI networks are Ethereum (`eth`), Base (`base`), BNB Smart Chain (`bsc`), Polygon (`polygon_pos`), Arbitrum One (`arbitrum`), Optimism (`optimism`) and Avalanche C-Chain (`avax`). Availability depends on API plan, key permissions, indexed network and wallet coverage. Each endpoint reports success/failure independently; missing data is not interpreted as zero risk.

### Endpoint diagnostics

Use **Test CoinGecko endpoint access** in the assurance workspace. It runs the server-configured key against the current token and, if supplied, the wallet endpoint set. The result is specific to that key, token/wallet, plan and time. It does not guarantee that every token or every historical range is covered.

**CoinGecko attribution:** the interface attributes market data to CoinGecko. See [CoinGecko](https://www.coingecko.com/) and the [API documentation](https://docs.coingecko.com/).

## Trade-sample coverage and Market Integrity Graph

The agent requests up to 300 records per page and follows a returned cursor for at most three pages per endpoint. It examines the token trade feed and, when the market data warrants it, samples up to five leading pools. It records sample counts, pool count, observed time window, pages fetched and whether the configured page cap was reached. Buy/sell trade-count ratio is distinct from USD-volume ratio/imbalance; USD-side comparisons are withheld when relevant side-labelled rows lack USD values. Sender and large-trade volume shares require complete USD coverage across the sample.

This is **sample-based surveillance**, not exhaustive market-wide surveillance. Provider response shapes, cursor availability, rate limits, key plan and token indexing affect coverage. The aggregate analysis and graph use deduplicated observations; repeated transaction-ID observations across feeds are reported separately (a transaction may legitimately touch more than one pool, so this is not automatically a duplicate trade). Buy/sell count ratio is distinct from buy/sell USD-volume imbalance, and the latter is only shown when the recognised buy/sell rows have complete USD values. A timing cluster is defined as a five-minute bucket containing at least three sampled trades and at least two identified senders. Repeated wallet interactions, trade clusters and sender concentration are investigation signals, not proof of wash trading, common ownership or manipulation.

## Holder concentration and historical ownership

The CoinGecko holder chart is treated as a holder-count series. It does not establish which wallets accumulated or distributed tokens.

Solana's `getTokenLargestAccounts` returns token accounts, not unique wallet owners. The app resolves the owner for each returned account where possible and aggregates balances by owner. That aggregation covers only the largest-account sample returned by RPC, not every token holder. Owner addresses do not prove real-world beneficial ownership.

Repeated browser-local assessments can be compared to show how the same observed owner addresses' shares changed between the saved snapshots. This is a locally collected point-in-time comparison, not a provider-supplied historical ownership archive. If no earlier local snapshot exists, historical owner-level change remains unavailable.

## Pool reserves and execution quotes

CoinGecko-reported pool reserves are not executable trading depth. When the user supplies a direction and notional, the app requests a current Jupiter quote. The quote's reported price impact and route labels are shown separately from reported reserve data.

The app also requests independent $100, $1,000 and $10,000 quotes for the selected direction. Quotes are indicative, can change before execution, do not sign or submit a transaction, and may route across venues. A user-entered pool address is contextual and is not forced as the quote route. If the quote service is unavailable, the agent reports that limitation rather than inventing price impact. This is not a full AMM curve or order-book simulation.

## Transfer-hook interpretation

Solana transfer hooks execute custom program logic during token transfers and can cause a transfer to fail when required accounts or hook conditions are not satisfied. The app identifies the configured program and its available account/upgrade metadata. Without a verified source provider, source code is not retrieved or analysed and the hook is not labelled safe. Even verified source keyword screening is not a full code audit or runtime simulation.

## Agent design

The agent is deterministic and adaptive; it does not require an LLM to choose follow-up research. It:
1. Resolves token identity and retrieves market observations.
2. Independently verifies the Solana mint and supported controls.
3. Analyses token trades and conditionally expands into leading-pool trade samples.
4. Triggers holder-count and category research when observations justify them.
5. Builds a sample-bounded relationship graph and evidence register.
6. Runs transaction-specific quote research when a notional/direction is supplied.
7. Separates risk severity, evidence confidence and research coverage.
8. Produces an investigation trace and explicit data limitations.

Risk scores are heuristic indicators, not fraud probabilities or safety certifications. Missing evidence lowers coverage/confidence and is never treated as a positive finding.

## Transaction Truth Engine and recipient readiness

The Transaction Truth Engine accepts a transaction signature plus the expected mint, recipient and minimum received amount. It compares parsed pre/post token balances visible to the configured Solana RPC using raw integer token units. It can identify a parsed balance deviation or failed transaction. An optional signed agreement object can be verified with Ed25519, checked for expiry and exact terms, and its public key checked against the transaction's observed signers. See `docs/AGREEMENT_SIGNATURE.md` for the signed format and local signing helper.

This does not establish legal ownership, centralized-exchange deposit credit, fiat redemption, recipient ability to withdraw, or all transfer restrictions. Recipient readiness checks the wallet, matching token accounts, frozen state and mint verification, and inspects relevant Token-2022 controls including non-transferability, transfer hooks, transfer fees, permanent delegate and default account state. It does not simulate the hook or guarantee a successful transfer; exchange/provider deposit confirmation is not performed.

## Agent mandate and accountability

The mandate editor creates a browser-local record with an agent label, principal, per-transaction and UTC-day spending caps, permitted direction, mint/network scope, optional counterparty allowlist, expiry and revocation. The app records proposed action metadata and checks the local policy against the proposed transaction. Its daily budget counts locally recorded allowed checks, not chain-confirmed executed spend. This is not a cryptographic agent identity, enforceable wallet permission, signed mandate, remote authorization service or proof that a wallet owner approved a transaction. Action history is browser-local and can be modified or cleared by the browser user.

## Counterparty behaviour and relationship evidence

Counterparty research derives sample-bounded transfer/trade direction counts, repeated counterparties, largest observed transfer-counterparty share, buy/sell USD totals where all relevant sample rows have USD values, provider-flagged anomalous trade counts, available numeric PnL fields and a wallet-to-counterparty relationship graph. Missing USD values are not converted to zero-volume certainty. These observations do not establish beneficial ownership, identity, collusion, reputation or misconduct. See the endpoint sample caps and per-endpoint failures in the passport.

## Scenario simulator and quote sweep

The scenario engine applies transparent reserve haircuts and sampled-owner sell-pressure assumptions, and can include independent Jupiter quotes at $100, $1,000 and $10,000 notionals. These outputs are sensitivity cases and route observations. They are not a constant-product/AMM curve simulation, order-book model, forecast, guaranteed fill or complete pool-specific execution model. The graph includes individual sampled trade events and token-level OHLCV temporal context; historical pool-specific reserve changes are unavailable unless a provider supplies dated pool-reserve data.

## Cross-border settlement intelligence

The cross-border calculator accepts user-supplied asset price, FX rate, provider fee and fixed fee. It returns a mathematical estimate. Inputs are not independently verified quotes and no bank, exchange, issuer, remittance, redemption or payout provider is integrated in this release.

## Storage and Jasnyx boundary

Assessment history, mandates, counterparty passports and transaction truth observations are stored in the current browser's `localStorage`. They are not shared, tamper-proof, server-authenticated or suitable as the authoritative record for a Jasnyx deal, wallet authorization or settlement.

`POST /api/integrations/jasnyx` is a read-only attachment contract requiring `JASNYX_INTEGRATION_SECRET`. It returns the version 2.0 assessment attachment and does not:
- Update a Jasnyx deal or change its lifecycle state.
- Set a deal to funded, completed, settled or disputed.
- Authorize a wallet or agent.
- Move, hold or release funds.
- Trigger a blockchain transaction.

Jasnyx deal lifecycle, wallet-owner authorization and chain settlement remain separate authorities.

## Verification and release checklist

Run locally with your own API key and RPC:

```bash
npm run typecheck
npm run lint
npm run build
```

Then validate:
- Established, low-liquidity, authority-controlled and incomplete-coverage Solana tokens.
- Token and pool trade sampling, including cursor exhaustion/page-cap disclosure.
- SPL Token and Token-2022 mints, including transfer-hook examples.
- Owner aggregation and the explicit 20-largest-token-account sample limitation.
- Solana wallet raw balances and parsed transaction samples through RPC; EVM wallet balances, transfers, trades and PnL through CoinGecko against wallets/networks your key can access.
- Jupiter quotes for both buy and sell directions and quote-unavailable behaviour.
- Transaction Truth Engine against successful, failed, wrong-recipient, wrong-mint and insufficient-amount signatures.
- Recipient readiness for an existing token account, missing token account and frozen token account.
- Repeated assessments to confirm local drift and owner-snapshot comparison.
- Missing/denied CoinGecko endpoints to confirm coverage and confidence fall rather than improve.
- No API keys, RPC credentials or integration secrets are committed.

A ZIP integrity check, TypeScript check or production build does not replace live endpoint validation. Live CoinGecko key permissions, token coverage and RPC behaviour must be tested in the user's environment before the submission is called verified.




## Connected investigation workspaces

The application exposes four connected investigation areas:

1. **Token Intelligence** — assess a Solana token mint, market behaviour, pool evidence and asset controls.
2. **Wallet Intelligence** — inspect public wallet holdings, trades, transfers, PnL and observable counterparties across supported networks.
3. **Transaction Intelligence** — examine a proposed route/size and compare a Solana transaction outcome with declared agreement terms.
4. **Market Integrity Graph** — connect sampled wallets, trades, assets, pools and transaction identifiers where provider/on-chain records expose those relationships.

Wallet holdings can be handed off to the existing Solana Token Intelligence assessment. EVM wallet support is available for wallet data, but EVM token-mint assessment and direct EVM RPC transaction verification are not included in this release.

## Multi-chain Wallet Intelligence coverage

The Wallet Intelligence workspace is read-only and accepts a public address plus one supported network. CoinGecko balances and PnL are queried for that network; trades and transfers are queried from the corresponding network-specific endpoints. Each activity endpoint requests up to 100 rows per page and follows a returned cursor for at most three pages (up to 300 rows per endpoint). A cap reached is explicitly reported. The returned activity feed is a provider-indexed sample, not a complete lifetime transaction history.

Solana additionally uses the configured Solana RPC for an account-existence check and up to 50 recent signatures. The RPC failure rate is calculated only from that returned signature sample. EVM account existence and failed-transaction rates are not independently verified in this release; the app reports them as unavailable rather than inferring them from CoinGecko indexing.

Portfolio concentration is calculated only from the priced holdings returned by CoinGecko. Low token reserves are displayed as liquidity context, not as proof of fraud or inability to sell. Repeated counterparties, repeated token interactions, pools and transaction identifiers are represented only when the provider response contains the relevant address fields. Counterparty links do not establish identity or common ownership. Holdings can be opened in Token Intelligence for a separate asset assessment; wallet research does not silently classify every held token as safe or unsafe.

The multi-chain adapter is designed around CoinGecko network identifiers. Additional networks should be added only after verifying current endpoint coverage and address-format support. The EVM networks share address syntax, but their data coverage and endpoint permissions can still differ.


## Jasnyx Blockchain Intelligence (v0.10.0 foundation)

Jasnyx now uses a shared chain-evidence model across Token Intelligence, Wallet Intelligence, on-chain transaction verification and Market Integrity Graph summaries. It preserves native chain references (for example, Solana signature/slot and EVM transaction hash/block number), source type, verification level, raw evidence, observation time and limitations. The network/capability catalog is available at `GET /api/blockchain-intelligence`.

Phase 1 retains the existing Solana RPC, Helius and optional Bitquery work and adds direct EVM JSON-RPC account-state checks for Ethereum, Base, BNB Smart Chain, Polygon, Arbitrum, Optimism and Avalanche C-Chain. Configure the corresponding server-side `*_RPC_URL` variables in `.env.local` to enable them. A configured EVM RPC is checked against the expected chain ID. Standard JSON-RPC does not provide complete wallet history or token holdings. When configured, Jasnyx also performs a bounded recent Approval/ApprovalForAll log scan and checks current state for at most 20 recent unique records; it is not a lifetime authorization inventory.

Bitcoin, XRP Ledger, TRON and TON (Phase 2), followed by Sui, Aptos, NEAR and Cosmos ecosystem (Phase 3), are registered as planned adapters and are not advertised as active investigation networks in this release. Explorer links are references only; they are not treated as blockchain data sources.

Token-side metadata gaps may be enriched from Helius DAS `getAsset` responses when `HELIUS_API_KEY` is configured; the original mint addresses remain the identity anchors. Wallet authorization evidence currently includes observed Solana token-account delegates when returned by parsed RPC state. An observed delegate is not automatically malicious, and Jasnyx does not revoke permissions or block transactions. Complete authorization timelines, older-than-window approval reconstruction and broad indexed approval history remain future capabilities.

See `docs/RELEASE-0.9.0-BLOCKCHAIN-INTELLIGENCE.md` for implementation scope, configuration and limitations.
\n\n## Multi-chain Blockchain Intelligence (v0.10.0)\n\nPhase 2 and Phase 3 read-only wallet adapters are available for Bitcoin, XRP Ledger, TRON, TON, Sui, Aptos, NEAR and a specifically configured Cosmos SDK chain. See `docs/RELEASE-0.10.0-PHASE-2-3-BLOCKCHAIN-INTELLIGENCE.md` and `.env.example` for provider scope, configuration and limitations.\n
\n### Bitquery credit protection\n\nBitquery holder reconstruction is opt-in. Set `BITQUERY_HOLDER_RESEARCH_ENABLED=true` alongside `BITQUERY_API_KEY` only when you want to spend provider points on that investigation. The default is `false`; an exhausted-credit, rate-limit or authentication response is not followed by a second Bitquery dataset request.\n