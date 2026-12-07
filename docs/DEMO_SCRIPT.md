# Jasnyx Market Integrity Agent — 3-minute demo

Use a real Solana mint, a real recipient wallet and a real transaction signature from a test or public transaction. Do not use invented endpoint results or another person's private wallet data. Keep API keys out of the recording.

## 0:00–0:20 — The problem and the product

**Say:** “Most token dashboards assess an asset at one point in time. Jasnyx investigates the asset and the proposed transaction, records the evidence and can compare what was agreed with what the chain actually shows. It researches; it does not sign or move funds.”

Show the asset mint input and optional buy/sell notional.

## 0:20–0:55 — Adaptive market investigation

1. Enter a real Solana mint.
2. Enter a transaction direction and a realistic USD notional.
3. Run the assessment.
4. Show the agent trace: token identity, pool/market observations, Solana mint verification, conditional holder follow-up and multi-pool trade research.
5. Show the exact trade sample size, observed time window, page cap and endpoint coverage.

**Say:** “This is bounded surveillance. We report the sample and do not claim to have inspected every trade.”

## 0:55–1:25 — Transaction intelligence and market integrity graph

1. Show the Jupiter quote result, price impact and route labels if available.
2. Point out that reported reserves are separate from the route quote.
3. Show sampled trade-event nodes, repeated address pairs, multi-pool activity, five-minute timing clusters and nearest-time OHLCV context.
4. Show the $100 / $1,000 / $10,000 Jupiter quote sweep when available; explain that it is not a full AMM curve simulation.
5. Explain that these are investigation signals, not proof of manipulation or common ownership.

## 1:25–1:50 — Solana controls and holder ownership

1. Show SPL Token / Token-2022 verification, authorities and supported extensions.
2. Show largest token accounts and aggregated owners.
3. Explain that owner aggregation covers only the returned largest-account sample.
4. If a transfer hook is present, show the program account and source-verification status.

**Say:** “We do not label a transfer hook safe. Source retrieval requires a configured verified-source provider, and static screening is not an audit.”

## 1:50–2:20 — Transaction assurance

1. Create a local agent mandate with per-transaction and daily caps, optional counterparty allowlist and expiry.
2. Evaluate the proposed transaction against the mandate.
3. Run recipient readiness for a test recipient.
4. If available, submit a real transaction signature and compare mint, recipient, optional source debit and minimum amount using raw-unit parsed pre/post token balances.
5. Optionally verify an Ed25519-signed agreement object and show whether its signer appears among the transaction signers. Do not expose private keys.

**Say:** “A signer address is observable, but it is not a verified human or agent identity. The local mandate check is not an on-chain authorization.”

## 2:20–2:45 — Multi-chain Wallet Intelligence

1. Open Wallet Intelligence and enter a public Solana wallet address without connecting a wallet.
2. Show portfolio value, concentration, trade/transfer samples, PnL and the endpoint-by-endpoint coverage report.
3. Show the wallet → counterparty → asset/pool/transaction graph and investigate one connected address.
4. Run a separate Token Intelligence assessment for a held Solana token and show how its evidence is linked back to the wallet report.
5. Briefly show the network selector for Ethereum, Base, BNB Smart Chain, Polygon, Arbitrum, Optimism and Avalanche. Explain that EVM wallet evidence is CoinGecko-indexed; direct EVM RPC verification is not included yet.

## 2:45–3:00 — Passport and close

**Say:** “Jasnyx connects token and wallet intelligence to transaction intent, authorization evidence, execution and delivery evidence. The passport is reusable research evidence, not a safety guarantee. Deal lifecycle and wallet-owner authorization remain with Jasnyx and the user.”

## Recording checklist

- Use a real token and live API results.
- Keep `.env.local`, API keys, integration secrets and private keys off-screen.
- Do not show a private wallet without permission.
- Do not call a token safe, fraudulent or manipulated based on these heuristics.
- If a quote or endpoint is unavailable, show the limitation instead of substituting fabricated output.
