
import { PublicKey, SystemProgram } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, unpackMint, unpackAccount } from "@solana/spl-token";
import { cgGet } from "./coingecko/client";
import { getSolanaConnection } from "./solana/connection";
import { getHeliusAssetMetadata, heliusConfigured, parseTransactionSignatures, scanParsedWalletHistory } from "./providers/helius";
import type {
  WalletActivityItem, WalletCounterparty, WalletEndpointCheck, WalletGraph,
  WalletHolding, WalletInvestigation, WalletRiskIndicator,
} from "@/types/wallet";

import { WALLET_NETWORKS } from "./wallet-networks";
import { inspectEvmAccount } from "./blockchain/adapters/evm";
import { createBlockchainEvidence } from "./blockchain/evidence";

const PAGE_SIZE = 100;
const PAGE_CAP = 3;
const TX_SAMPLE = 50;

function attrs(row: any): any { return row?.attributes ?? row ?? {}; }
function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
function asText(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return asString(value);
}
function asNumber(...values: unknown[]): number | null {
  for (const value of values) {
    if (value === null || value === undefined || value === "") continue;
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}
function timestamp(row: any): string | null {
  const a = attrs(row);
  const raw = a.block_timestamp ?? a.timestamp ?? a.block_time ?? a.created_at ?? a.time;
  if (raw === null || raw === undefined) return null;
  const n = typeof raw === "number" ? (raw < 10_000_000_000 ? raw * 1000 : raw) : Date.parse(String(raw));
  return Number.isFinite(n) ? new Date(n).toISOString() : null;
}
function firstArray(...values: any[]): any[] | null {
  return values.find(Array.isArray) ?? null;
}
function payloadRows(payload: any): any[] {
  const data = payload?.data;
  const a = attrs(data);
  const rows = firstArray(
    Array.isArray(data) ? data : null,
    a?.tokens, a?.balances, a?.items, a?.token_balances, a?.holdings,
    payload?.included,
  );
  return rows ?? [];
}
function rawAmountToDecimal(raw: unknown, decimalsValue: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  try {
    const value = BigInt(String(raw));
    const decimals = Math.max(0, Math.min(30, Number(decimalsValue) || 0));
    const scale = 10n ** BigInt(decimals);
    const whole = value / scale;
    const remainder = value % scale;
    const fraction = decimals ? remainder.toString().padStart(decimals, "0").replace(/0+$/, "") : "";
    return `${whole.toString()}${fraction ? `.${fraction}` : ""}`;
  } catch { return null; }
}
function normaliseHolding(row: any, network: string): WalletHolding {
  const a = attrs(row);
  const token = a.token ?? a.currency ?? a.asset ?? a;
  const address = asString(a.address ?? a.token_address ?? a.contract_address ?? token?.address) ?? "";
  const balance = asText(a.balance ?? a.token_balance ?? a.amount ?? a.quantity)
    ?? rawAmountToDecimal(a.balance_raw, a.decimals ?? token?.decimals);
  return {
    network: asString(a.network ?? a.chain ?? token?.network) ?? network,
    address,
    name: asString(a.name ?? token?.name),
    symbol: asString(a.symbol ?? token?.symbol)?.toUpperCase() ?? null,
    tokenType: asString(a.token_type ?? a.type ?? token?.type),
    balance,
    priceUsd: asNumber(a.price_usd, a.usd_price, token?.price_usd),
    valueUsd: asNumber(a.value_usd, a.usd_value, a.total_value_usd),
    reserveUsd: asNumber(a.total_reserve_in_usd, a.reserve_in_usd, a.liquidity_usd, token?.total_reserve_in_usd),
    sharePct: null,
  };
}
function dedupeRows(rows: any[], kind: "transfer" | "trade"): any[] {
  const seen = new Set<string>();
  const out: any[] = [];
  for (const row of rows) {
    const a = attrs(row);
    const id = a.id ?? row?.id;
    const tx = a.tx_hash ?? a.transaction_hash ?? a.signature ?? a.txHash;
    const index = a.log_index ?? a.event_index ?? a.instruction_index ?? a.transfer_index ?? a.event_index;
    const asset = a.token_address ?? a.address ?? a.from_token_address ?? "";
    const key = id !== undefined && id !== null
      ? `id:${id}`
      : tx && index !== undefined && index !== null
        ? `${kind}:${tx}:${index}:${asset}`
        : tx ? `${kind}:${tx}:${asset}:${a.kind ?? a.direction ?? ""}` : null;
    if (key && seen.has(String(key))) continue;
    if (key) seen.add(String(key));
    out.push(row);
  }
  return out;
}
async function walletSample(endpoint: string, params: Record<string, string>) {
  const rows: any[] = [];
  let cursor: string | null = null;
  let pagesFetched = 0;
  for (let page = 0; page < PAGE_CAP; page++) {
    const payload = await cgGet(endpoint, {
      ...params, per_page: String(PAGE_SIZE), ...(cursor ? { cursor } : {}),
    });
    rows.push(...(Array.isArray(payload?.data) ? payload.data : []));
    pagesFetched++;
    const next = payload?.meta?.next_cursor ?? payload?.meta?.nextCursor ?? null;
    if (typeof next !== "string" || !next || next === cursor) {
      cursor = null;
      break;
    }
    cursor = next;
  }
  return { rows, pagesFetched, sampleCapReached: Boolean(cursor) && pagesFetched === PAGE_CAP };
}

async function walletBalanceSample(address: string, network: string) {
  const rows: any[] = [];
  let raw: any = null;
  let totalHoldings: number | null = null;
  let totalValueUsd: number | null = null;
  let pagesFetched = 0;
  for (let page = 1; page <= PAGE_CAP; page++) {
    const payload = await cgGet(`/onchain/wallets/${encodeURIComponent(address)}/balances`, {
      networks: network, per_page: String(PAGE_SIZE), page: String(page), sort: "value_usd_desc",
    });
    if (!raw) {
      raw = payload;
      const root = attrs(payload?.data ?? payload);
      totalHoldings = asNumber(root?.total_holdings, root?.total_tokens, root?.count);
      totalValueUsd = asNumber(root?.total_value_usd, root?.portfolio_value_usd);
    }
    rows.push(...payloadRows(payload));
    pagesFetched++;
    if (rows.length >= (totalHoldings ?? 0) || payloadRows(payload).length < PAGE_SIZE) break;
  }
  const uniqueRows = new Map<string, any>();
  for (const row of rows) {
    const a = attrs(row);
    const key = `${a.network ?? network}:${a.address ?? a.token_address ?? a.contract_address ?? a.symbol ?? uniqueRows.size}`;
    if (!uniqueRows.has(key)) uniqueRows.set(key, row);
  }
  const retained = [...uniqueRows.values()];
  return {
    rows: retained,
    raw, totalHoldings, totalValueUsd, pagesFetched,
    sampleCapReached: pagesFetched === PAGE_CAP && (totalHoldings === null ? rows.length >= PAGE_SIZE * PAGE_CAP : retained.length < totalHoldings),
  };
}

function validAddress(address: string, family: "solana" | "evm"): boolean {
  if (family === "evm") return /^0x[a-fA-F0-9]{40}$/.test(address);
  try { return new PublicKey(address).toBase58() === address; } catch { return false; }
}
function extractCounterparty(a: any, wallet: string): string | null {
  const from = asString(a.from_address ?? a.from ?? a.sender ?? a.tx_from_address ?? a.tx_from);
  const to = asString(a.to_address ?? a.to ?? a.recipient ?? a.receiver ?? a.tx_to_address ?? a.tx_to);
  if (from?.toLowerCase() === wallet.toLowerCase()) return to;
  if (to?.toLowerCase() === wallet.toLowerCase()) return from;
  return null;
}
function extractPnl(raw: any, responseStatus: "provider_response" | "unavailable" = "provider_response") {
  const root = attrs(raw?.data ?? raw);
  const realizedRaw = root?.total_realized_pnl_usd ?? root?.realized_pnl_usd ?? root?.realised_pnl_usd ?? null;
  const unrealizedRaw = root?.total_unrealized_pnl_usd ?? root?.unrealized_pnl_usd ?? root?.unrealised_pnl_usd ?? null;
  const realised = asNumber(realizedRaw);
  const unrealised = asNumber(unrealizedRaw);
  return {
    realizedUsd: realised, unrealizedUsd: unrealised, realizedRaw, unrealizedRaw,
    source: "CoinGecko wallet PnL" as const, responseStatus,
    dataStatus: responseStatus === "unavailable" ? "request_failed" as const
      : realised !== null || unrealised !== null ? "usable_values_returned" as const
      : "response_missing_required_fields" as const,
    raw: raw?.data ?? raw ?? null,
  };
}
function createActivity(row: any, kind: WalletActivityItem["kind"], wallet: string, fallbackId: string): WalletActivityItem {
  const a = attrs(row);
  const side = String(a.kind ?? a.trade_type ?? a.side ?? "").toLowerCase();
  const direction = String(a.direction ?? a.transfer_type ?? "").toLowerCase();
  let resolvedKind: WalletActivityItem["kind"] = kind;
  if (kind === "buy" || kind === "sell") {
    resolvedKind = side.includes("buy") ? "buy" : side.includes("sell") ? "sell" : "unknown";
  } else {
    const from = asString(a.from_address ?? a.from ?? a.sender ?? a.tx_from_address);
    const to = asString(a.to_address ?? a.to ?? a.recipient ?? a.tx_to_address);
    if (direction.includes("in") || to?.toLowerCase() === wallet.toLowerCase()) resolvedKind = "transfer_in";
    else if (direction.includes("out") || from?.toLowerCase() === wallet.toLowerCase()) resolvedKind = "transfer_out";
    else resolvedKind = "unknown";
  }
  return {
    id: String(a.id ?? a.tx_hash ?? a.signature ?? fallbackId),
    kind: resolvedKind,
    timestamp: timestamp(row),
    token: asString(a.token_address ?? a.address ?? a.from_token_address ?? a.to_token_address),
    symbol: asString(a.symbol ?? a.token_symbol ?? a.from_token_symbol ?? a.to_token_symbol)?.toUpperCase() ?? null,
    amount: asString(a.amount ?? a.token_amount ?? a.from_amount ?? a.to_amount),
    volumeUsd: asNumber(a.volume_in_usd, a.amount_in_usd, a.usd_value, a.value_usd),
    counterparty: extractCounterparty(a, wallet),
    transactionHash: asString(a.tx_hash ?? a.transaction_hash ?? a.signature),
    poolAddress: asString(a.pool_address ?? a.pool?.address ?? a.pool?.id),
    anomalous: a.is_anomalous === true,
  };
}
function makeRiskIndicators(input: {
  holdings: WalletHolding[]; topHoldingSharePct: number | null; topFiveSharePct: number | null;
  failedTransactions: number | null; sampledTransactions: number; anomalousTradeCount: number;
  repeatedTradeCounterparties: number; transferCap: boolean; tradeCap: boolean;
}): WalletRiskIndicator[] {
  const out: WalletRiskIndicator[] = [];
  if (input.failedTransactions !== null && input.failedTransactions > 0) {
    out.push({
      id: "failed-transactions", level: input.failedTransactions >= 5 ? "moderate" : "low",
      title: "Failed transactions in Solana sample",
      finding: `${input.failedTransactions} of ${input.sampledTransactions} sampled signatures failed.`,
      evidence: [`Sampled ${input.sampledTransactions} recent signatures directly from Solana RPC.`],
    });
  }
  if (input.topHoldingSharePct !== null && input.topHoldingSharePct >= 80) {
    out.push({
      id: "portfolio-concentration", level: input.topHoldingSharePct >= 95 ? "high" : "moderate",
      title: "Portfolio concentration",
      finding: `The largest returned holding represents ${input.topHoldingSharePct.toFixed(1)}% of the priced portfolio sample.`,
      evidence: ["Calculated from CoinGecko-returned USD holding values; only the returned holdings are included."],
    });
  } else if (input.topFiveSharePct !== null && input.topFiveSharePct >= 95) {
    out.push({
      id: "portfolio-concentration-top-five", level: "moderate",
      title: "Top-five holding concentration",
      finding: `The five largest returned holdings represent ${input.topFiveSharePct.toFixed(1)}% of the priced portfolio sample.`,
      evidence: ["Calculated from CoinGecko-returned USD holding values."],
    });
  }
  const lowReserve = input.holdings.filter(x => x.reserveUsd !== null && x.reserveUsd < 50_000);
  if (lowReserve.length) {
    out.push({
      id: "low-reserve-exposure", level: "low", title: "Holdings with low reported token reserves",
      finding: `${lowReserve.length} returned holding(s) have reported token reserves below $50,000.`,
      evidence: lowReserve.slice(0, 5).map(x => `${x.symbol ?? x.address}: reported reserves $${x.reserveUsd!.toLocaleString("en-US")}.`),
    });
  }
  if (input.anomalousTradeCount > 0) {
    out.push({
      id: "provider-anomalous-trades", level: "moderate", title: "Provider-flagged anomalous trades",
      finding: `${input.anomalousTradeCount} sampled trade(s) were marked anomalous by the provider.`,
      evidence: ["This preserves the provider flag; it is not an independent finding of misconduct."],
    });
  }
  if (input.repeatedTradeCounterparties > 0) {
    out.push({
      id: "repeated-trade-counterparties", level: "info", title: "Repeated trading relationships observed",
      finding: `${input.repeatedTradeCounterparties} counterparty address(es) appeared in more than one sampled trade.`,
      evidence: ["Repeated interaction is an observable relationship, not evidence of common ownership or collusion."],
    });
  }
  if (input.transferCap || input.tradeCap) {
    out.push({
      id: "sample-cap", level: "info", title: "Activity sample reached its pagination cap",
      finding: "At least one activity feed may contain additional records beyond the retrieved sample.",
      evidence: ["The analysis is not exhaustive; repeat with a different time window or provider coverage if required."],
    });
  }
  if (!out.length) out.push({
    id: "no-material-indicator", level: "info", title: "No material indicator surfaced in the returned sample",
    finding: "This is not a clean-wallet certification. The available sample and endpoint coverage limit the conclusion.",
    evidence: ["No configured concentration, low-reserve, provider anomaly or failed-transaction threshold was crossed."],
  });
  return out;
}
function buildGraph(wallet: string, transfers: WalletActivityItem[], trades: WalletActivityItem[], holdings: WalletHolding[]): { counterparties: WalletCounterparty[]; graph: WalletGraph } {
  const map = new Map<string, { transferCount: number; tradeCount: number; lastSeen: string | null; tokens: Set<string>; pools: Set<string> }>();
  const add = (item: WalletActivityItem, type: "transfer" | "trade") => {
    const address = item.counterparty;
    if (!address || address.toLowerCase() === wallet.toLowerCase()) return;
    const old = map.get(address) ?? { transferCount: 0, tradeCount: 0, lastSeen: null, tokens: new Set<string>(), pools: new Set<string>() };
    old[type === "transfer" ? "transferCount" : "tradeCount"]++;
    if (item.timestamp && (!old.lastSeen || Date.parse(item.timestamp) > Date.parse(old.lastSeen))) old.lastSeen = item.timestamp;
    if (item.token) old.tokens.add(item.token);
    if (item.poolAddress) old.pools.add(item.poolAddress);
    map.set(address, old);
  };
  transfers.forEach(x => add(x, "transfer"));
  trades.forEach(x => add(x, "trade"));
  const counterparties: WalletCounterparty[] = [...map.entries()]
    .map(([address, x]) => ({
      address, transferCount: x.transferCount, tradeCount: x.tradeCount,
      totalObservations: x.transferCount + x.tradeCount, lastSeen: x.lastSeen,
      sharedTokenAddresses: [...x.tokens], sharedPoolAddresses: [...x.pools],
    }))
    .sort((a, b) => b.totalObservations - a.totalObservations)
    .slice(0, 100);
  const nodes: WalletGraph["nodes"] = [
    { id: wallet, type: "wallet", activityCount: transfers.length + trades.length },
    ...counterparties.slice(0, 50).map(x => ({ id: x.address, type: "counterparty" as const, activityCount: x.totalObservations })),
  ];
  const edges: WalletGraph["edges"] = [];
  for (const item of counterparties.slice(0, 50)) {
    if (item.transferCount) edges.push({ from: wallet, to: item.address, type: "transfer", count: item.transferCount });
    if (item.tradeCount) edges.push({ from: wallet, to: item.address, type: "trade", count: item.tradeCount });
  }
  const assetCounts = new Map<string, number>();
  for (const trade of trades) if (trade.token) assetCounts.set(trade.token, (assetCounts.get(trade.token) ?? 0) + 1);
  const holdingAddresses = new Set(holdings.filter(x => x.address).map(x => x.address));
  const assetAddresses = [...new Set([...holdingAddresses, ...assetCounts.keys()])].slice(0, 60);
  for (const asset of assetAddresses) {
    nodes.push({ id: asset, type: "asset", activityCount: assetCounts.get(asset) ?? 0 });
    if (holdingAddresses.has(asset)) edges.push({ from: wallet, to: asset, type: "holds", count: 1 });
  }
  const poolCounts = new Map<string, number>();
  for (const trade of trades) if (trade.poolAddress) poolCounts.set(trade.poolAddress, (poolCounts.get(trade.poolAddress) ?? 0) + 1);
  for (const [pool, count] of [...poolCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30)) {
    nodes.push({ id: pool, type: "pool", activityCount: count });
    edges.push({ from: wallet, to: pool, type: "traded_in", count });
  }
  // A counterparty-to-asset/pool edge is included only when those identifiers coexist in a returned trade row.
  for (const item of counterparties.slice(0, 50)) {
    for (const token of item.sharedTokenAddresses) edges.push({ from: item.address, to: token, type: "trade", count: item.tradeCount || 1 });
    for (const pool of item.sharedPoolAddresses) edges.push({ from: item.address, to: pool, type: "traded_in", count: item.tradeCount || 1 });
  }
  for (const trade of trades.filter(x => x.transactionHash).slice(0, 50)) {
    const tx = trade.transactionHash!;
    nodes.push({ id: tx, type: "transaction", activityCount: 1 });
    edges.push({ from: wallet, to: tx, type: "observed_transaction", count: 1 });
    if (trade.token) edges.push({ from: tx, to: trade.token, type: "trade", count: 1 });
    if (trade.poolAddress) edges.push({ from: tx, to: trade.poolAddress, type: "traded_in", count: 1 });
  }
  return { counterparties, graph: { nodes, edges: edges.slice(0, 200), sampleOnly: true } };
}
async function investigateWalletFromCoinGecko(addressInput: string, networkId: string): Promise<WalletInvestigation> {
  const network = WALLET_NETWORKS.find(x => x.id === networkId);
  if (!network) throw new Error("Select one of the supported wallet networks.");
  const address = addressInput.trim();
  if (!validAddress(address, network.family)) {
    throw new Error(network.family === "evm"
      ? `Enter a valid ${network.label} address (0x followed by 40 hexadecimal characters).`
      : "Enter a canonical Solana public address.");
  }

  const balancePath = `/onchain/wallets/${encodeURIComponent(address)}/balances`;
  const pnlPath = `/onchain/wallets/${encodeURIComponent(address)}/pnl`;
  const tradesPath = `/onchain/networks/${network.id}/wallets/${encodeURIComponent(address)}/trades`;
  const transfersPath = `/onchain/networks/${network.id}/wallets/${encodeURIComponent(address)}/transfers`;

  const [balancesResult, pnlResult, tradesResult, transfersResult] = await Promise.allSettled([
    walletBalanceSample(address, network.id),
    cgGet(pnlPath, { networks: network.id, per_page: "100" }),
    walletSample(tradesPath, { include_anomalous: "true" }),
    walletSample(transfersPath, {}),
  ]);

  let exists: boolean | null = null;
  let rpcStatus: WalletInvestigation["account"]["rpcStatus"] = "not_applicable";
  let sampledTransactions = 0;
  let rpcSignatures: string[] = [];
  let failedTransactions: number | null = null;
  let rpcOldest: string | null = null;
  let rpcNewest: string | null = null;
  let evmRpcEvidence: Awaited<ReturnType<typeof inspectEvmAccount>> | null = null;
  if (network.family === "evm") {
    evmRpcEvidence = await inspectEvmAccount(address, network.id);
    rpcStatus = evmRpcEvidence.rpcStatus === "checked" ? "checked" : "unavailable";
    exists = evmRpcEvidence.accountStateObserved;
  }
  if (network.family === "solana") {
    rpcStatus = "checked";
    try {
      const connection = getSolanaConnection();
      const key = new PublicKey(address);
      const [accountInfo, signatures] = await Promise.all([
        connection.getAccountInfo(key, "confirmed"),
        connection.getSignaturesForAddress(key, { limit: TX_SAMPLE }, "confirmed"),
      ]);
      exists = Boolean(accountInfo);
      sampledTransactions = signatures.length;
      rpcSignatures = signatures.map(x => x.signature);
      failedTransactions = signatures.filter(x => Boolean(x.err)).length;
      const times = signatures.map(x => x.blockTime).filter((x): x is number => typeof x === "number").sort((a, b) => a - b);
      if (times.length) {
        rpcOldest = new Date(times[0] * 1000).toISOString();
        rpcNewest = new Date(times[times.length - 1] * 1000).toISOString();
      }
    } catch {
      rpcStatus = "unavailable";
      exists = null;
    }
  }

  const balanceAvailable = balancesResult.status === "fulfilled";
  const balancePayload = balanceAvailable ? balancesResult.value : null;
  const rawHoldings = balancePayload?.rows ?? [];
  const balanceAttributes = attrs(balancePayload?.raw?.data ?? balancePayload?.raw);
  const holdings = rawHoldings.map(row => normaliseHolding(row, network.id));
  const priced = holdings.filter(x => x.valueUsd !== null && x.valueUsd >= 0);
  const calculatedValueUsd = priced.length ? priced.reduce((sum, x) => sum + (x.valueUsd ?? 0), 0) : null;
  const totalValueUsd = balancePayload?.totalValueUsd ?? asNumber(balanceAttributes?.total_value_usd, balanceAttributes?.portfolio_value_usd, balanceAttributes?.total_usd_value) ?? calculatedValueUsd;
  const providerHoldingsCount = balancePayload?.totalHoldings ?? asNumber(balanceAttributes?.total_holdings, balanceAttributes?.token_count, balanceAttributes?.total_tokens, balanceAttributes?.count);
  const holdingsCount = rawHoldings.length || providerHoldingsCount !== null ? (rawHoldings.length || providerHoldingsCount) : null;
  const rankedHoldings = [...holdings].sort((a, b) => (b.valueUsd ?? -1) - (a.valueUsd ?? -1));
  if (totalValueUsd !== null && totalValueUsd > 0) {
    for (const holding of rankedHoldings) holding.sharePct = holding.valueUsd === null ? null : holding.valueUsd / totalValueUsd * 100;
  }
  const topHoldingSharePct = rankedHoldings[0]?.sharePct ?? null;
  const topFiveValue = rankedHoldings.slice(0, 5).reduce((sum, x) => sum + (x.valueUsd ?? 0), 0);
  const topFiveSharePct = totalValueUsd && totalValueUsd > 0 ? topFiveValue / totalValueUsd * 100 : null;

  const tradesAvailable = tradesResult.status === "fulfilled";
  const transfersAvailable = transfersResult.status === "fulfilled";
  const tradeSample = tradesAvailable ? tradesResult.value : { rows: [], pagesFetched: 0, sampleCapReached: false };
  const transferSample = transfersAvailable ? transfersResult.value : { rows: [], pagesFetched: 0, sampleCapReached: false };
  const tradeRows = dedupeRows(tradeSample.rows, "trade");
  const transferRows = dedupeRows(transferSample.rows, "transfer");
  const trades = tradeRows.map((row, i) => createActivity(row, "buy", address, `trade-${i}`));
  const transfers = transferRows.map((row, i) => createActivity(row, "transfer_in", address, `transfer-${i}`));
  const feed = [...trades, ...transfers].sort((a, b) => Date.parse(b.timestamp ?? "") - Date.parse(a.timestamp ?? "")).slice(0, 200);

  let buyCount = 0, sellCount = 0, unknownTradeSideCount = 0;
  let buyUsd = 0, sellUsd = 0, buyUsdCoverageCount = 0, sellUsdCoverageCount = 0, anomalousTradeCount = 0;
  const tradeCounterpartyCounts = new Map<string, number>();
  for (const row of tradeRows) {
    const a = attrs(row);
    const side = String(a.kind ?? a.trade_type ?? a.side ?? "").toLowerCase();
    const usd = asNumber(a.volume_in_usd, a.amount_in_usd, a.usd_value, a.value_usd);
    if (side.includes("buy")) { buyCount++; if (usd !== null) { buyUsd += usd; buyUsdCoverageCount++; } }
    else if (side.includes("sell")) { sellCount++; if (usd !== null) { sellUsd += usd; sellUsdCoverageCount++; } }
    else unknownTradeSideCount++;
    if (a.is_anomalous === true) anomalousTradeCount++;
    const cp = extractCounterparty(a, address);
    if (cp) tradeCounterpartyCounts.set(cp, (tradeCounterpartyCounts.get(cp) ?? 0) + 1);
  }
  const repeatedTradeCounterparties = [...tradeCounterpartyCounts.values()].filter(x => x > 1).length;
  const tradeUsdValues = tradeRows.map(row => asNumber(attrs(row).volume_in_usd, attrs(row).amount_in_usd, attrs(row).usd_value, attrs(row).value_usd)).filter((x): x is number => x !== null).sort((a,b)=>a-b);
  const tradeTimes = tradeRows.map(timestamp).filter((x): x is string => Boolean(x)).map(x => Date.parse(x)).sort((a,b)=>a-b);
  const observedTradeDays = tradeTimes.length ? Math.max(1, (tradeTimes[tradeTimes.length-1] - tradeTimes[0]) / 86_400_000) : 0;
  const tradedTokenCounts = new Map<string, number>();
  for (const row of tradeRows) {
    const a = attrs(row);
    const token = asString(a.token_address ?? a.address ?? a.from_token_address ?? a.to_token_address);
    if (token) tradedTokenCounts.set(token, (tradedTokenCounts.get(token) ?? 0) + 1);
  }
  const repeatedTradeTokens = [...tradedTokenCounts.values()].filter(x => x > 1).length;
  const tradeNotionalMedianUsd = tradeUsdValues.length
    ? (tradeUsdValues.length % 2 ? tradeUsdValues[Math.floor(tradeUsdValues.length/2)] : (tradeUsdValues[tradeUsdValues.length/2-1]+tradeUsdValues[tradeUsdValues.length/2])/2)
    : null;
  const largestTradeUsd = tradeUsdValues.length ? tradeUsdValues[tradeUsdValues.length-1] : null;
  const tradesPerObservedDay = tradeTimes.length ? tradeRows.length / observedTradeDays : null;
  const { counterparties, graph } = buildGraph(address, transfers, trades, holdings);
  const transferCounterpartyCounts = new Map<string, number>();
  for (const transfer of transfers) if (transfer.counterparty) transferCounterpartyCounts.set(transfer.counterparty, (transferCounterpartyCounts.get(transfer.counterparty) ?? 0) + 1);
  const transferTotal = [...transferCounterpartyCounts.values()].reduce((sum, value) => sum + value, 0);
  const largestTransferCounterparty = Math.max(0, ...transferCounterpartyCounts.values());
  const repeatedTransferCounterparties = [...transferCounterpartyCounts.values()].filter(value => value > 1).length;
  const pnlAvailable = pnlResult.status === "fulfilled";
  const pnl = extractPnl(pnlAvailable ? pnlResult.value : null, pnlAvailable ? "provider_response" : "unavailable");

  const uniqueObservedTransactionIds = new Set([...rpcSignatures, ...feed.map(x => x.transactionHash).filter((x): x is string => Boolean(x))]);
  const uniqueObservedTransactions = uniqueObservedTransactionIds.size ? uniqueObservedTransactionIds.size : null;
  const activityTimes = feed.map(x => x.timestamp).filter((x): x is string => Boolean(x)).sort((a, b) => Date.parse(a) - Date.parse(b));
  const oldestObservedActivityAt = [activityTimes[0] ?? null, rpcOldest].filter(Boolean).sort((a, b) => Date.parse(a!) - Date.parse(b!))[0] ?? null;
  const newestObservedActivityAt = [activityTimes.at(-1) ?? null, rpcNewest].filter(Boolean).sort((a, b) => Date.parse(b!) - Date.parse(a!))[0] ?? null;

  const endpointChecks: WalletEndpointCheck[] = [
    { endpoint: "CoinGecko wallet balances", status: balancePayload ? "available" : "unavailable", dataStatus: !balancePayload ? "request_failed" : rawHoldings.length ? "records_returned" : "request_succeeded_no_records", rows: rawHoldings.length, ...(balancePayload ? { pagesFetched: balancePayload.pagesFetched, sampleCapReached: balancePayload.sampleCapReached } : { reason: balancesResult.status === "rejected" ? errorMessage(balancesResult.reason) : "Wallet balance response was empty." }) },
    { endpoint: "CoinGecko wallet trades", status: tradesAvailable ? "available" : "unavailable", dataStatus: !tradesAvailable ? "request_failed" : tradeRows.length ? "records_returned" : "request_succeeded_no_records", rows: tradeRows.length, pagesFetched: tradeSample.pagesFetched, sampleCapReached: tradeSample.sampleCapReached, ...(!tradesAvailable ? { reason: errorMessage((tradesResult as PromiseRejectedResult).reason) } : {}) },
    { endpoint: "CoinGecko wallet transfers", status: transfersAvailable ? "available" : "unavailable", dataStatus: !transfersAvailable ? "request_failed" : transferRows.length ? "records_returned" : "request_succeeded_no_records", rows: transferRows.length, pagesFetched: transferSample.pagesFetched, sampleCapReached: transferSample.sampleCapReached, ...(!transfersAvailable ? { reason: errorMessage((transfersResult as PromiseRejectedResult).reason) } : {}) },
    { endpoint: "CoinGecko wallet PnL", status: pnlAvailable ? "available" : "unavailable", dataStatus: pnl.dataStatus === "usable_values_returned" ? "records_returned" : pnl.dataStatus === "response_missing_required_fields" ? "required_fields_missing" : "request_failed", rows: pnlAvailable ? (pnl.realizedUsd !== null || pnl.unrealizedUsd !== null ? 1 : 0) : undefined, ...(!pnlAvailable ? { reason: errorMessage((pnlResult as PromiseRejectedResult).reason) } : {}) },
  ];
  if (network.family === "solana") endpointChecks.push({
    endpoint: "Solana RPC account and signature history", status: rpcStatus === "unavailable" ? "unavailable" : "available",
    rows: sampledTransactions, ... (rpcStatus === "unavailable" ? { reason: "Solana RPC request failed." } : {}),
  });

  const limitations: string[] = [
    "This is a public-address, read-only investigation. No wallet connection, private key, seed phrase or signature is requested.",
    `CoinGecko activity is sampled at up to ${PAGE_SIZE} rows per page and ${PAGE_CAP} pages per endpoint. A reached cap means additional records may exist.`,
    "Wallet balances are a point-in-time provider snapshot. USD values and reserve fields depend on provider pricing and indexed coverage.",
    "Counterparty links are observed address interactions only; they do not prove identity, common ownership, beneficial control, collusion or misconduct.",
    "Low reported token reserves are a liquidity-context indicator, not proof that a holding cannot be sold or transferred.",
    "A missing endpoint or unindexed wallet is unknown evidence, not evidence of zero activity or low risk.",
  ];
  if (network.family === "evm") limitations.push(evmRpcEvidence?.rpcStatus === "checked" ? "EVM native account state was independently queried through the configured chain RPC. CoinGecko remains the source for indexed holdings/trades/transfers/PnL; address-wide history, token balances and approval monitoring still require dedicated indexers." : `Direct EVM RPC verification is ${evmRpcEvidence?.rpcStatus ?? "unavailable"}; ${evmRpcEvidence?.reason ?? "configure the network RPC URL to enable direct account-state checks."} CoinGecko indexed evidence remains separate.`);
  if (network.family === "solana" && rpcStatus === "unavailable") limitations.push("Solana RPC account and signature-history verification failed; provider wallet data may still be available.");
  if (!balanceAvailable) limitations.push("Portfolio value and concentration could not be calculated because the CoinGecko balances endpoint was unavailable.");
  if (!pnlAvailable) limitations.push("Realized and unrealized PnL are unavailable for this wallet/network/key combination.");
  else if (pnl.realizedUsd === null && pnl.unrealizedUsd === null) limitations.push("The PnL endpoint responded, but it did not return usable realized or unrealized USD values; these are displayed as unavailable, not zero.");
  if (!tradesAvailable) limitations.push("Trade behaviour cannot be fully assessed because the wallet trades endpoint request failed.");
  else if (tradeRows.length === 0) limitations.push("The wallet trades request succeeded but returned no usable trade rows in the provider-indexed sample; this is not proof of zero lifetime trading activity.");
  if (!transfersAvailable) limitations.push("Transfer relationships cannot be fully assessed because the wallet transfers endpoint request failed.");
  else if (transferRows.length === 0) limitations.push("The wallet transfers request succeeded but returned no usable transfer rows in the provider-indexed sample; this is not proof of zero lifetime transfers.");
  if (tradeSample.sampleCapReached || transferSample.sampleCapReached || Boolean(balancePayload?.sampleCapReached)) limitations.push("At least one wallet endpoint reached its three-page cap; the returned holdings/activity sample is not exhaustive.");

  const successfulEndpoints = endpointChecks.filter(x => x.status === "available").length;
  const totalEndpoints = endpointChecks.length;
  const score = totalEndpoints ? Math.round(successfulEndpoints / totalEndpoints * 100) : 0;
  const riskIndicators = makeRiskIndicators({
    holdings, topHoldingSharePct, topFiveSharePct, failedTransactions, sampledTransactions,
    anomalousTradeCount, repeatedTradeCounterparties,
    transferCap: transferSample.sampleCapReached, tradeCap: tradeSample.sampleCapReached,
  });
  for (const approval of evmRpcEvidence?.authorizations.filter(item => item.unlimited && item.currentState === "active") ?? []) {
    riskIndicators.push({
      id: `unlimited-allowance-${approval.tokenContract}-${approval.spender}`, level: "moderate",
      title: "Observed active unlimited token allowance",
      finding: `An active maximum uint256 allowance is currently reported by ${approval.tokenContract} for spender ${approval.spender}. This is an authorization exposure indicator, not proof of malicious activity.`,
      evidence: [`Approval event ${approval.transactionHash} at block ${approval.blockNumber}; current allowance queried with eth_call at the pinned investigation block.`],
    });
  }
  const blockchainCapabilities = network.family === "evm"
    ? (evmRpcEvidence?.capabilities ?? [])
    : [
      { id: "account_state", label: "Account state", status: rpcStatus === "checked" ? "completed" as const : "unavailable" as const, source: "Solana RPC", detail: rpcStatus === "checked" ? "Account state queried directly from Solana RPC." : "Solana RPC account query unavailable." },
      { id: "signature_history", label: "Signature history", status: rpcStatus === "checked" ? "partial" as const : "unavailable" as const, source: "Solana RPC", detail: `${sampledTransactions} recent signatures sampled; RPC pagination is bounded and not a complete historical index.` },
      { id: "parsed_transactions", label: "Parsed transactions", status: heliusConfigured() ? "partial" as const : "unavailable" as const, source: heliusConfigured() ? "Helius" : null, detail: heliusConfigured() ? "Helius parsed transaction enrichment is configured; returned coverage remains sample-bounded." : "Helius API key is not configured." },
      { id: "token_balances", label: "SPL and Token-2022 balances", status: rpcStatus === "checked" ? "partial" as const : "unavailable" as const, source: "Solana RPC", detail: "Token-account enumeration is bounded by the existing wallet investigation implementation." },
      { id: "authorization_monitoring", label: "Wallet authorization monitoring", status: "unavailable" as const, source: null, detail: "Program/delegate permission changes are not yet reconstructed as a complete wallet authorization timeline." },
    ];
  const blockchainEvidence = network.family === "evm"
    ? (evmRpcEvidence?.rpcStatus === "checked" ? [
      createBlockchainEvidence({ id: `${network.id}:${address}:account-state`, network: network.id, family: "evm", subject: address, subjectType: "wallet", evidenceType: "account_state", source: evmRpcEvidence.source, sourceKind: "rpc", nativeReference: { blockNumber: evmRpcEvidence.blockNumber ?? undefined }, verification: "rpc_observed", status: "completed", raw: evmRpcEvidence.raw, limitations: ["This record verifies account state at one pinned block only; it does not provide address-wide transaction history or token balances."] }),
      ...evmRpcEvidence.authorizations.map(approval => createBlockchainEvidence({ id: `${network.id}:${approval.transactionHash}:${approval.tokenContract}:${approval.spender}`, network: network.id, family: "evm", subject: address, subjectType: "wallet", evidenceType: approval.kind, source: "EVM JSON-RPC eth_getLogs + eth_call", sourceKind: "rpc", nativeReference: { transactionHash: approval.transactionHash, blockNumber: approval.blockNumber }, verification: "rpc_observed", status: "partial", raw: approval, limitations: ["Approval evidence is limited to the configured recent block window and bounded returned log sample.", "An observed approval or unlimited allowance is not proof that the spender is malicious.", "Jasnyx does not revoke approvals or prevent transactions."] })),
    ] : [])
    : (rpcStatus === "checked" ? [createBlockchainEvidence({ id: `solana:${address}:account-state`, network: "solana", family: "solana", subject: address, subjectType: "wallet", evidenceType: "account_state_and_recent_signatures", source: "Solana RPC", sourceKind: "rpc", nativeReference: {}, verification: "rpc_observed", status: "partial", raw: { accountExists: exists, sampledSignatures: rpcSignatures, failedTransactions, oldestObservedAt: rpcOldest, newestObservedAt: rpcNewest }, limitations: ["Recent signatures are sample-bounded; this is not a complete chain scan or historical index."] })] : []);

  return {
    schemaVersion: "1.0", address, network, observedAt: new Date().toISOString(),
    account: {
      exists, rpcStatus, sampledTransactions, uniqueObservedTransactions, failedTransactions,
      successRatePct: failedTransactions === null || !sampledTransactions ? null : (sampledTransactions - failedTransactions) / sampledTransactions * 100,
      oldestObservedActivityAt, newestObservedActivityAt, transactionSampleCap: TX_SAMPLE,
      ...(evmRpcEvidence ? { evmRpc: { status: evmRpcEvidence.rpcStatus, chainId: evmRpcEvidence.chainId, blockNumber: evmRpcEvidence.blockNumber, nativeBalanceWei: evmRpcEvidence.nativeBalanceWei, transactionCount: evmRpcEvidence.transactionCount, contractCodePresent: evmRpcEvidence.contractCodePresent, accountStateObserved: evmRpcEvidence.accountStateObserved, source: evmRpcEvidence.source, observedAt: evmRpcEvidence.observedAt, authorizations: evmRpcEvidence.authorizations, authorizationScan: evmRpcEvidence.authorizationScan, ...(evmRpcEvidence.reason ? { reason: evmRpcEvidence.reason } : {}) } } : {}),
    },
    portfolio: {
      status: balanceAvailable ? "available" : "unavailable",
      holdingsCount: balanceAvailable ? holdingsCount : null,
      pricedHoldingsCount: priced.length,
      sampleCapReached: Boolean(balancePayload?.sampleCapReached),
      totalValueUsd, topHoldingSharePct, topFiveSharePct,
      lowReserveHoldingsCount: holdings.filter(x => x.reserveUsd !== null && x.reserveUsd < 50_000).length,
      holdings: rankedHoldings,
      ...(!balanceAvailable ? { reason: errorMessage((balancesResult as PromiseRejectedResult).reason) } : {}),
    },
    activity: {
      transfersStatus: transfersAvailable ? "available" : "unavailable",
      tradesStatus: tradesAvailable ? "available" : "unavailable",
      pnlStatus: pnlAvailable ? "available" : "unavailable",
      transferCount: transferRows.length, tradeCount: tradeRows.length,
      transferPagesFetched: transferSample.pagesFetched, tradePagesFetched: tradeSample.pagesFetched,
      transferSampleCapReached: transferSample.sampleCapReached, tradeSampleCapReached: tradeSample.sampleCapReached,
      buyCount, sellCount, unknownTradeSideCount,
      buyVolumeUsd: buyUsdCoverageCount === buyCount ? buyUsd : null,
      sellVolumeUsd: sellUsdCoverageCount === sellCount ? sellUsd : null,
      buyUsdCoverageCount, sellUsdCoverageCount, repeatedTransferCounterparties,
      largestCounterpartyTransferSharePct: transferTotal ? largestTransferCounterparty / transferTotal * 100 : null,
      repeatedTradeCounterparties, repeatedTradeTokens,
      topTradedTokens: [...tradedTokenCounts.entries()].map(([address, tradeCount]) => ({ address, tradeCount })).sort((a,b)=>b.tradeCount-a.tradeCount).slice(0,20),
      tradeNotionalMedianUsd, largestTradeUsd, tradesPerObservedDay, anomalousTradeCount,
      oldestObservedActivityAt, newestObservedActivityAt, pnl, feed,
    },
    counterparties, relationshipGraph: graph, riskIndicators, endpointChecks,
    coverage: {
      score, label: score >= 80 ? "high" : score >= 50 ? "moderate" : "low",
      successfulEndpoints, totalEndpoints,
      notes: endpointChecks.filter(x => x.status === "unavailable").map(x => `${x.endpoint}: ${x.reason ?? "Unavailable"}`),
    },
    limitations,
    blockchainIntelligence: {
      family: network.family === "evm" ? "evm" : "solana",
      nativeReferenceModel: network.family === "evm" ? "transaction hash + block number" : "signature + slot",
      capabilities: blockchainCapabilities,
      evidence: blockchainEvidence,
    },
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Request failed.";
}


/**
 * Solana wallet investigations use Solana RPC for balances and transaction
 * evidence. CoinGecko Wallet Lookup is not assumed to index Solana wallets.
 * Market prices/PnL remain unavailable unless a dedicated supported source is
 * configured; raw on-chain quantities are still returned.
 */
async function investigateSolanaWallet(address: string, network: (typeof WALLET_NETWORKS)[number]): Promise<WalletInvestigation> {
  const connection = getSolanaConnection();
  const owner = new PublicKey(address);
  const limitations: string[] = [
    "Solana native and SPL/Token-2022 balances are read directly from Solana RPC; no CoinGecko wallet endpoint is assumed to support this network.",
    "USD prices, portfolio valuation, reserve/liquidity context and realized/unrealized PnL are not inferred from raw token quantities. They remain unavailable without a supported pricing/PnL source.",
    `Transaction history is a bounded sample of at most ${TX_SAMPLE} recent signatures; up to ${Math.min(TX_SAMPLE, 40)} parsed transactions are inspected. This is not lifetime history.`,
    "Counterparty attribution is included only when a parsed transfer instruction and account-owner resolution support it. Token-account addresses are not mislabeled as wallet owners.",
    "Swap candidates are inferred from simultaneous positive and negative wallet token-balance deltas in a transaction. They are not a provider-verified trade feed and have no inferred USD notional.",
    "Solana DEX pool attribution is not inferred from arbitrary instruction accounts. A DEX-specific decoder is required before pool-level relationships can be asserted.",
    "Observed address relationships do not prove real-world identity, common ownership, beneficial control, collusion or misconduct.",
  ];

  let accountInfo: any = null;
  let signatures: any[] = [];
  let nativeLamports = 0;
  let tokenAccounts: any[] = [];
  const rpcErrors: string[] = [];
  const [accountResult, signaturesResult, nativeBalanceResult, legacyResult, token2022Result] = await Promise.allSettled([
    connection.getAccountInfo(owner, "confirmed"),
    connection.getSignaturesForAddress(owner, { limit: TX_SAMPLE }, "confirmed"),
    connection.getBalance(owner, "confirmed"),
    connection.getParsedTokenAccountsByOwner(owner, { programId: TOKEN_PROGRAM_ID }, "confirmed"),
    connection.getParsedTokenAccountsByOwner(owner, { programId: TOKEN_2022_PROGRAM_ID }, "confirmed"),
  ]);
  if (accountResult.status === "fulfilled") accountInfo = accountResult.value;
  else rpcErrors.push("Account lookup: " + errorMessage(accountResult.reason));
  if (accountInfo) {
    const accountOwnerProgram = accountInfo.owner?.toBase58?.();
    if (accountOwnerProgram === TOKEN_PROGRAM_ID.toBase58() || accountOwnerProgram === TOKEN_2022_PROGRAM_ID.toBase58()) {
      try {
        const programId = accountInfo.owner;
        try {
          const tokenAccount = unpackAccount(owner, accountInfo, programId);
          throw new Error(`ADDRESS_IS_TOKEN_ACCOUNT:${tokenAccount.owner.toBase58()}`);
        } catch (error) {
          if (error instanceof Error && error.message === "ADDRESS_IS_TOKEN_ACCOUNT") throw error;
        }
        try {
          unpackMint(owner, accountInfo, programId);
          throw new Error("ADDRESS_IS_TOKEN_MINT");
        } catch (error) {
          if (error instanceof Error && error.message === "ADDRESS_IS_TOKEN_MINT") throw error;
        }
      } catch (error) {
        if (error instanceof Error && error.message === "ADDRESS_IS_TOKEN_MINT") {
          throw new Error("This Solana address is a token mint, not a wallet. Open Token Intelligence and investigate this mint address instead.");
        }
        if (error instanceof Error && error.message.startsWith("ADDRESS_IS_TOKEN_ACCOUNT:")) {
          const tokenOwner = error.message.split(":")[1] || "unresolved";
          throw new Error(`This Solana address is a token account, not a wallet. Its on-chain owner/authority is ${tokenOwner}. Investigate that owner address in Wallet Intelligence; it may be a wallet or a program-controlled authority.`);
        }
      }
    }
  }
  if (signaturesResult.status === "fulfilled") signatures = signaturesResult.value;
  else rpcErrors.push("Signature history: " + errorMessage(signaturesResult.reason));
  if (nativeBalanceResult.status === "fulfilled") nativeLamports = nativeBalanceResult.value;
  else rpcErrors.push("Native SOL balance: " + errorMessage(nativeBalanceResult.reason));
  if (legacyResult.status === "fulfilled") tokenAccounts.push(...legacyResult.value.value);
  else rpcErrors.push("SPL token accounts: " + errorMessage(legacyResult.reason));
  if (token2022Result.status === "fulfilled") tokenAccounts.push(...token2022Result.value.value);
  else rpcErrors.push("Token-2022 accounts: " + errorMessage(token2022Result.reason));
  const rpcError = rpcErrors.length ? rpcErrors.join(" | ") : null;
  if (rpcError) limitations.push("One or more Solana RPC sources failed; successful account, token or transaction sources are still reported independently.");

  const holdings: WalletHolding[] = [];
  const solBalance = nativeLamports / 1_000_000_000;
  if (solBalance > 0) {
    holdings.push({
      network: "solana", address: "So11111111111111111111111111111111111111112",
      name: "Solana", symbol: "SOL", tokenType: "native",
      balance: String(solBalance), priceUsd: null, valueUsd: null, reserveUsd: null, sharePct: null,
    });
  }
  const aggregatedTokens = new Map<string, { raw: bigint; decimals: number; tokenType: string }>();
  for (const entry of tokenAccounts) {
    const parsed = (entry.account.data as any)?.parsed;
    const info = parsed?.info;
    const tokenAmount = info?.tokenAmount;
    if (!info?.mint || tokenAmount?.amount === undefined) continue;
    let raw: bigint;
    try { raw = BigInt(String(tokenAmount.amount)); } catch { continue; }
    if (raw <= 0n) continue;
    const decimals = Math.max(0, Math.min(30, Number(tokenAmount.decimals) || 0));
    const old = aggregatedTokens.get(String(info.mint));
    aggregatedTokens.set(String(info.mint), {
      raw: (old?.raw ?? 0n) + raw,
      decimals,
      tokenType: entry.account.owner?.toBase58?.() === TOKEN_2022_PROGRAM_ID.toBase58() ? "token-2022" : old?.tokenType ?? "spl-token",
    });
  }
  for (const [mint, token] of aggregatedTokens) {
    const scale = 10n ** BigInt(token.decimals);
    const whole = token.raw / scale;
    const remainder = token.raw % scale;
    const fraction = token.decimals ? remainder.toString().padStart(token.decimals, "0").replace(/0+$/, "") : "";
    const amount = `${whole.toString()}${fraction ? `.${fraction}` : ""}`;
    holdings.push({
      network: "solana", address: mint,
      name: null, symbol: null, tokenType: token.tokenType,
      balance: amount, priceUsd: null, valueUsd: null, reserveUsd: null, sharePct: null,
    });
  }
  const allPriceAddresses = [...new Set(holdings.map(x => x.address).filter(Boolean))];
  const priceAddresses = allPriceAddresses.slice(0, 120);
  let priceEndpointStatus: "available" | "unavailable" = "unavailable";
  let priceEndpointReason: string | undefined;
  let pricedHoldingCount = 0;
  let priceBatchesSucceeded = 0;
  const priceBatchErrors: string[] = [];
  for (let i = 0; i < priceAddresses.length; i += 30) {
    const batch = priceAddresses.slice(i, i + 30);
    try {
      const pricePayload: any = await cgGet(
        `/onchain/simple/networks/solana/token_price/${batch.map(encodeURIComponent).join(",")}`,
        { include_total_reserve_in_usd: "true", include_24hr_vol: "true", include_24hr_price_change: "true" },
      );
      priceBatchesSucceeded++;
      const attributes = attrs(pricePayload?.data ?? pricePayload);
      const prices = attributes?.token_prices ?? {};
      const reserves = attributes?.total_reserve_in_usd ?? {};
      for (const holding of holdings) {
        if (!batch.includes(holding.address)) continue;
        const key = holding.address.toLowerCase();
        const price = asNumber(prices[key], prices[holding.address]);
        const reserve = asNumber(reserves[key], reserves[holding.address]);
        if (price !== null && holding.priceUsd === null) {
          holding.priceUsd = price;
          holding.valueUsd = holding.balance !== null ? Number(holding.balance) * price : null;
        }
        if (reserve !== null) holding.reserveUsd = reserve;
      }
    } catch (error) {
      priceBatchErrors.push(errorMessage(error));
    }
  }
  pricedHoldingCount = holdings.filter((holding) => holding.priceUsd !== null).length;
  priceEndpointStatus = priceBatchesSucceeded ? "available" : "unavailable";
  if (priceBatchErrors.length) priceEndpointReason = priceBatchErrors.join("; ");
  if (priceAddresses.length) {
    if (priceBatchesSucceeded) limitations.push(`CoinGecko token-price enrichment checked ${priceAddresses.length} distinct token addresses in batches of up to 30; ${priceBatchErrors.length} batch(es) failed.`);
    else limitations.push(`CoinGecko token-price enrichment was unavailable: ${priceEndpointReason ?? "No successful price response."}. Raw balances remain available without USD valuation.`);
  } else {
    priceEndpointReason = "No non-empty token holdings were returned for price enrichment.";
  }
  if (allPriceAddresses.length > priceAddresses.length) limitations.push(`CoinGecko token-price enrichment was capped at ${priceAddresses.length} of ${allPriceAddresses.length} distinct token addresses; ${allPriceAddresses.length - priceAddresses.length} were not checked by CoinGecko.`);
  let heliusMetadataCount = 0;
  let heliusPriceCount = 0;
  if (heliusConfigured()) {
    try {
      const metadata = await getHeliusAssetMetadata(holdings.filter((x) => x.tokenType !== "native").map((x) => x.address));
      for (const holding of holdings) {
        const row = metadata.get(holding.address);
        if (!row) continue;
        if (row.name && !holding.name) { holding.name = row.name; heliusMetadataCount++; }
        if (row.symbol && (!holding.symbol || holding.symbol.toLowerCase().includes("unknown"))) { holding.symbol = row.symbol; heliusMetadataCount++; }
        if (holding.priceUsd === null && row.priceUsd !== null) {
          holding.priceUsd = row.priceUsd;
          holding.valueUsd = holding.balance !== null ? Number(holding.balance) * row.priceUsd : null;
          if (holding.valueUsd !== null && Number.isFinite(holding.valueUsd)) heliusPriceCount++;
        }
      }
    } catch (error) {
      limitations.push(`Helius DAS token metadata enrichment was unavailable: ${errorMessage(error)}.`);
    }
  }
  if (heliusMetadataCount) limitations.push(`Helius DAS supplied metadata fields for ${heliusMetadataCount} holding field(s); metadata is not treated as proof of price or liquidity.`);
  if (heliusPriceCount) limitations.push(`Helius DAS supplied price enrichment for ${heliusPriceCount} holding(s) not priced by CoinGecko; provider price timestamps and coverage may differ.`);

  const pricedHoldingsValueUsd = holdings.reduce((sum, item) => sum + (item.valueUsd ?? 0), 0);
  const hasAnyPricedHolding = holdings.some(item => item.valueUsd !== null);
  const portfolioValueUsd = hasAnyPricedHolding ? pricedHoldingsValueUsd : null;
  const rankedHoldings = holdings.sort((a, b) => (b.valueUsd ?? -1) - (a.valueUsd ?? -1));
  const pricedRows = rankedHoldings.filter(x => x.valueUsd !== null && x.valueUsd > 0);
  const pricedTotal = pricedRows.reduce((sum, x) => sum + (x.valueUsd ?? 0), 0);
  for (const holding of rankedHoldings) holding.sharePct = holding.valueUsd !== null && pricedTotal > 0 ? holding.valueUsd / pricedTotal * 100 : null;
  const topHoldingSharePct = pricedRows[0]?.sharePct ?? null;
  const topFiveSharePct = pricedTotal > 0 ? pricedRows.slice(0, 5).reduce((sum, x) => sum + (x.valueUsd ?? 0), 0) / pricedTotal * 100 : null;
  const failedTransactions = signatures.length ? signatures.filter(x => Boolean(x.err)).length : signatures.length === 0 ? 0 : null;
  const signatureTimes = signatures.map(x => x.blockTime).filter((x: unknown): x is number => typeof x === "number").sort((a: number,b: number)=>a-b);
  const rpcOldest = signatureTimes.length ? new Date(signatureTimes[0] * 1000).toISOString() : null;
  const rpcNewest = signatureTimes.length ? new Date(signatureTimes[signatureTimes.length-1] * 1000).toISOString() : null;
  let parsedTransactions: any[] | null = signaturesResult.status === "rejected"
    ? null
    : signatures.length
      ? await connection.getParsedTransactions(signatures.slice(0, 40).map(x => x.signature), { commitment: "confirmed", maxSupportedTransactionVersion: 0 }).catch(() => null)
      : [];
  if (parsedTransactions && signatures.length && parsedTransactions.every((row) => row === null)) {
    parsedTransactions = null;
  }
  if (parsedTransactions === null) limitations.push("Solana RPC returned signatures but parsed transaction details were unavailable or every returned transaction detail was null.");

  let heliusParsedRows: any[] | null = null;
  let heliusScanPage: Awaited<ReturnType<typeof scanParsedWalletHistory>> | null = null;
  let heliusError: string | null = null;
  let heliusParsePartial = false;
  if (heliusConfigured()) {
    try {
      if (signatures.length) {
        const requestedSignatures = signatures.slice(0, 40).map((row) => row.signature);
        const parsed = await parseTransactionSignatures(requestedSignatures);
        const usable = parsed.filter((row) => row && typeof row === "object");
        if (!usable.length) throw new Error("Helius returned no parsed transaction records for the sampled signatures.");
        heliusParsedRows = usable;
        heliusParsePartial = usable.length < requestedSignatures.length;
        limitations.push(`Helius Parsed Events decoded ${usable.length} of ${requestedSignatures.length} sampled Solana signatures. ${heliusParsePartial ? "Some signature details were not returned." : ""} ${signatures.length > requestedSignatures.length ? "The RPC signature sample contained more rows than were sent to Helius." : "This is a bounded recent sample, not lifetime history."}`);
      } else if (signaturesResult.status === "rejected") {
        heliusScanPage = await scanParsedWalletHistory(address, 50);
        heliusParsedRows = (heliusScanPage.data ?? []).filter((row) => row && typeof row === "object");
        limitations.push(`RPC signature lookup failed; Helius Parsed Events Scan returned ${heliusParsedRows.length} parsed transactions after scanning ${heliusScanPage.scan?.scannedTransactions ?? "an unspecified number"} records. ${heliusScanPage.scan?.stoppedOn === "budget" ? "The provider scan budget was reached; older activity may remain." : "This is a bounded recent sample, not lifetime history."}`);
      }
    } catch (error) {
      heliusError = errorMessage(error);
      limitations.push(`Helius Parsed Events was configured but unavailable: ${heliusError}.`);
    }
  }

  const feed: WalletActivityItem[] = [];
  const transferCounterparties = new Map<string, { count: number; lastSeen: string | null }>();
  const candidateTokenAccounts = new Set<string>();
  const parsedTransfers: Array<{ source: string | null; destination: string | null; directFrom: string | null; directTo: string | null; blockTime: string | null }> = [];
  let transferInstructionCount = 0;
  let swapCandidateCount = 0;
  let parsedCount = 0;
  const parsedRows = parsedTransactions ?? [];
  for (let i = 0; i < parsedRows.length; i++) {
    const tx: any = parsedRows[i];
    if (!tx) continue;
    parsedCount++;
    const signature = signatures[i]?.signature ?? null;
    const blockTime = tx.blockTime ? new Date(tx.blockTime * 1000).toISOString() : null;
    const pre = new Map<string, number>();
    const post = new Map<string, number>();
    for (const item of tx.meta?.preTokenBalances ?? []) if (item.owner === address) pre.set(item.mint, Number(item.uiTokenAmount?.uiAmountString ?? item.uiTokenAmount?.uiAmount ?? 0));
    for (const item of tx.meta?.postTokenBalances ?? []) if (item.owner === address) post.set(item.mint, Number(item.uiTokenAmount?.uiAmountString ?? item.uiTokenAmount?.uiAmount ?? 0));
    const mints = new Set([...pre.keys(), ...post.keys()]);
    const deltas = [...mints].map(mint => ({ mint, delta: (post.get(mint) ?? 0) - (pre.get(mint) ?? 0) })).filter(x => Number.isFinite(x.delta) && Math.abs(x.delta) > 0);
    const hasIn = deltas.some(x => x.delta > 0);
    const hasOut = deltas.some(x => x.delta < 0);
    if (hasIn && hasOut) swapCandidateCount++;
    const primary = deltas.sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta))[0];
    let nativeInLamports = 0;
    let nativeOutLamports = 0;
    const instructions: any[] = [
      ...(tx.transaction?.message?.instructions ?? []),
      ...(tx.meta?.innerInstructions ?? []).flatMap((group: any) => group.instructions ?? []),
    ];
    for (const instruction of instructions) {
      const info = instruction?.parsed?.info;
      const type = String(instruction?.parsed?.type ?? "").toLowerCase();
      if (!info || !type.includes("transfer")) continue;
      transferInstructionCount++;
      if (instruction.program === "system" && Number.isFinite(Number(info.lamports))) {
        if (info.source === address) nativeOutLamports += Number(info.lamports);
        if (info.destination === address) nativeInLamports += Number(info.lamports);
      }
      const source = typeof info.source === "string" ? info.source : null;
      const destination = typeof info.destination === "string" ? info.destination : null;
      if (source) candidateTokenAccounts.add(source);
      if (destination) candidateTokenAccounts.add(destination);
      parsedTransfers.push({
        source, destination, blockTime,
        directFrom: typeof info.from === "string" ? info.from : instruction.program === "system" && typeof info.source === "string" ? info.source : null,
        directTo: typeof info.to === "string" ? info.to : instruction.program === "system" && typeof info.destination === "string" ? info.destination : null,
      });
    }
    const nativeDirection: WalletActivityItem["kind"] = nativeInLamports > 0 && nativeOutLamports === 0
      ? "transfer_in" : nativeOutLamports > 0 && nativeInLamports === 0 ? "transfer_out" : "unknown";
    const kind: WalletActivityItem["kind"] = hasIn && !hasOut ? "transfer_in"
      : hasOut && !hasIn ? "transfer_out"
      : primary ? "unknown" : nativeDirection;
    const nativeAmount = Math.max(nativeInLamports, nativeOutLamports) / 1_000_000_000;
    feed.push({
      id: signature ?? `solana-rpc-${i}`, kind, timestamp: blockTime,
      token: primary?.mint ?? (nativeAmount > 0 ? "So11111111111111111111111111111111111111112" : null),
      symbol: nativeAmount > 0 && !primary ? "SOL" : null,
      amount: primary ? String(Math.abs(primary.delta)) : nativeAmount > 0 ? String(nativeAmount) : null,
      volumeUsd: null, counterparty: null, transactionHash: signature,
      poolAddress: null, anomalous: false,
    });
  }

  // Resolve the owner of transfer token accounts only for a bounded set. This
  // avoids presenting token-account addresses as human/operator counterparties.
  const accountCandidates = [...candidateTokenAccounts].slice(0, 40);
  const resolvedAccounts = await Promise.all(accountCandidates.map(async tokenAccount => {
    try {
      const result = await connection.getParsedAccountInfo(new PublicKey(tokenAccount), "confirmed");
      const parsedOwner = (result.value?.data as any)?.parsed?.info?.owner;
      if (typeof parsedOwner === "string") return [tokenAccount, parsedOwner] as const;
      if (result.value?.owner?.equals?.(SystemProgram.programId)) return [tokenAccount, tokenAccount] as const;
      return null;
    } catch { return null; }
  }));
  const accountOwner = new Map(resolvedAccounts.filter((x): x is readonly [string,string] => Boolean(x)));
  // Add counterparties only when both sides resolve to wallet/system owners.
  for (const transfer of parsedTransfers) {
    const sourceOwner = transfer.source ? accountOwner.get(transfer.source) : null;
    const destinationOwner = transfer.destination ? accountOwner.get(transfer.destination) : null;
    const other = sourceOwner === address ? destinationOwner
      : destinationOwner === address ? sourceOwner : null;
    if (!other || other === address) continue;
    const prior = transferCounterparties.get(other) || { count: 0, lastSeen: transfer.blockTime };
    prior.count++;
    prior.lastSeen = transfer.blockTime || prior.lastSeen;
    transferCounterparties.set(other, prior);
  }

  let heliusParsedCount = 0;
  let heliusSwapCount = 0;
  let heliusBuyCount = 0;
  let heliusSellCount = 0;
  let heliusTransferCount = 0;
  if (heliusParsedRows?.length) {
    const heliusCounterparties = new Map<string, { count: number; lastSeen: string | null }>();
    for (const tx of heliusParsedRows) {
      if (!tx || typeof tx !== "object") continue;
      heliusParsedCount++;
      const signature = asString(tx.signature);
      const timeRaw = tx.timestamp ?? tx.blockTime ?? tx.block_time;
      const time = typeof timeRaw === "number"
        ? new Date((timeRaw < 10_000_000_000 ? timeRaw * 1000 : timeRaw)).toISOString()
        : timestamp({ timestamp: timeRaw });
      const tokenTransfers = Array.isArray(tx.tokenTransfers) ? tx.tokenTransfers : Array.isArray(tx.token_transfers) ? tx.token_transfers : [];
      const nativeTransfers = Array.isArray(tx.nativeTransfers) ? tx.nativeTransfers : Array.isArray(tx.native_transfers) ? tx.native_transfers : [];
      const txTransfers = [...tokenTransfers, ...nativeTransfers];
      let primaryToken: string | null = null;
      let primarySymbol: string | null = null;
      let primaryAmount: string | null = null;
      let direction: WalletActivityItem["kind"] = "unknown";
      for (const transfer of txTransfers) {
        const from = asString(transfer?.fromUserAccount ?? transfer?.from_user_account ?? transfer?.from);
        const to = asString(transfer?.toUserAccount ?? transfer?.to_user_account ?? transfer?.to);
        const mint = asString(transfer?.mint ?? transfer?.tokenMint);
        const amount = asText(transfer?.tokenAmount ?? transfer?.amount);
        const isIn = to === address;
        const isOut = from === address;
        if (isIn || isOut) {
          heliusTransferCount++;
          if (isIn && !isOut) direction = "transfer_in";
          if (isOut && !isIn) direction = "transfer_out";
          if (!primaryToken && mint) { primaryToken = mint; primaryAmount = amount; }
          const other = isIn ? from : to;
          if (other && other !== address) {
            const old = heliusCounterparties.get(other) || { count: 0, lastSeen: time };
            old.count++;
            old.lastSeen = time || old.lastSeen;
            heliusCounterparties.set(other, old);
          }
        }
      }
      const summaryType = String(tx?.summary?.type ?? tx?.type ?? "").toLowerCase();
      const parsedData = tx?.summary?.parsedData ?? tx?.parsedData ?? {};
      const isSwap = summaryType.includes("swap") || Boolean(parsedData?.input_mint && parsedData?.output_mint);
      if (isSwap) {
        heliusSwapCount++;
        const quoteMints = new Set([
          "So11111111111111111111111111111111111111112",
          "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
          "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
        ]);
        const inputMint = asString(parsedData?.input_mint);
        const outputMint = asString(parsedData?.output_mint);
        if (outputMint) primaryToken = outputMint;
        const walletSentInput = tokenTransfers.some((transfer: any) =>
          (transfer?.fromUserAccount ?? transfer?.from_user_account) === address
          && (!inputMint || transfer?.mint === inputMint));
        const walletReceivedOutput = tokenTransfers.some((transfer: any) =>
          (transfer?.toUserAccount ?? transfer?.to_user_account) === address
          && (!outputMint || transfer?.mint === outputMint));
        if (walletSentInput && walletReceivedOutput && inputMint && quoteMints.has(inputMint)) { direction = "buy"; heliusBuyCount++; }
        else if (walletSentInput && walletReceivedOutput && outputMint && quoteMints.has(outputMint)) { direction = "sell"; heliusSellCount++; }
        else direction = "unknown";
      }
      if (signature) {
        const duplicateIndex = feed.findIndex((item) => item.transactionHash === signature);
        if (duplicateIndex >= 0) feed.splice(duplicateIndex, 1);
      }
      feed.push({
        id: signature ?? `helius-${heliusParsedCount}`,
        kind: direction, timestamp: time, token: primaryToken,
        symbol: primarySymbol, amount: primaryAmount, volumeUsd: null,
        counterparty: null, transactionHash: signature, poolAddress: null, anomalous: false,
      });
    }
    transferCounterparties.clear();
    for (const [counterparty, item] of heliusCounterparties) {
      const old = transferCounterparties.get(counterparty) || { count: 0, lastSeen: item.lastSeen };
      old.count += item.count;
      old.lastSeen = item.lastSeen || old.lastSeen;
      transferCounterparties.set(counterparty, old);
    }
  }

  const counterparties: WalletCounterparty[] = [...transferCounterparties.entries()].map(([counterparty, item]) => ({
    address: counterparty, transferCount: item.count, tradeCount: 0,
    totalObservations: item.count, lastSeen: item.lastSeen,
    sharedTokenAddresses: [], sharedPoolAddresses: [],
  })).sort((a,b)=>b.totalObservations-a.totalObservations).slice(0,100);

  const nodes: WalletGraph["nodes"] = [
    { id: address, type: "wallet", activityCount: Math.max(signatures.length, heliusParsedCount) },
    ...rankedHoldings.filter((x) => x.address !== address).slice(0,60).map(x => ({ id: x.address, type: "asset" as const, activityCount: 1 })),
    ...counterparties.slice(0,50).map(x => ({ id: x.address, type: "counterparty" as const, activityCount: x.totalObservations })),
    ...feed.filter(x => x.transactionHash).slice(0,50).map(x => ({ id: x.transactionHash!, type: "transaction" as const, activityCount: 1 })),
  ];
  const edges: WalletGraph["edges"] = [
    ...rankedHoldings.filter((x) => x.address !== address).slice(0,60).map(x => ({ from: address, to: x.address, type: "holds" as const, count: 1 })),
    ...counterparties.slice(0,50).map(x => ({ from: address, to: x.address, type: "transfer" as const, count: x.transferCount })),
    ...feed.filter(x => x.transactionHash).slice(0,50).map(x => ({ from: address, to: x.transactionHash!, type: "observed_transaction" as const, count: 1 })),
    ...feed.filter(x => x.transactionHash && x.token).slice(0,50).map(x => ({ from: x.transactionHash!, to: x.token!, type: "trade" as const, count: 1 })),
  ];
  const failedCount = signatures.filter(x => Boolean(x.err)).length;
  const riskIndicators: WalletRiskIndicator[] = [];
  if (topHoldingSharePct !== null && topHoldingSharePct >= 80) riskIndicators.push({
    id: "portfolio-concentration", level: topHoldingSharePct >= 95 ? "high" : "moderate",
    title: "Concentration in the priced holding sample",
    finding: `The largest priced holding represents ${topHoldingSharePct.toFixed(1)}% of the priced holdings sample.`,
    evidence: ["Calculated only from holdings with a CoinGecko token price; unpriced holdings are excluded."],
  });
  else if (topFiveSharePct !== null && topFiveSharePct >= 95) riskIndicators.push({
    id: "portfolio-top-five-concentration", level: "moderate",
    title: "Top-five concentration in priced holdings",
    finding: `The five largest priced holdings represent ${topFiveSharePct.toFixed(1)}% of the priced holdings sample.`,
    evidence: ["Calculated only from holdings with a CoinGecko token price; unpriced holdings are excluded."],
  });
  const lowReserveHoldings = holdings.filter(x => x.reserveUsd !== null && x.reserveUsd < 50_000);
  if (lowReserveHoldings.length) riskIndicators.push({
    id: "low-reserve-holdings", level: "low",
    title: "Holdings with low reported token reserves",
    finding: `${lowReserveHoldings.length} priced holding(s) have reported total reserves below $50,000.`,
    evidence: lowReserveHoldings.slice(0, 5).map(x => `${x.symbol ?? x.address}: reported total reserves $${x.reserveUsd!.toLocaleString("en-US")}.`),
  });
  if (failedCount > 0) riskIndicators.push({
    id: "failed-transactions", level: failedCount >= 5 ? "moderate" : "low",
    title: "Failed transactions in Solana sample",
    finding: `${failedCount} of ${signatures.length} recent signatures failed.`,
    evidence: [`Solana RPC returned ${signatures.length} signatures; ${parsedCount} parsed transaction records were inspected.`],
  });
  if (swapCandidateCount > 0) riskIndicators.push({
    id: "swap-candidates", level: "info", title: "Swap-like token balance changes observed",
    finding: `${swapCandidateCount} sampled transactions changed at least one wallet token balance in both directions.`,
    evidence: ["This is an RPC-derived swap candidate heuristic, not a verified trade classification or manipulation signal."],
  });
  if (!riskIndicators.length) riskIndicators.push({
    id: "no-material-indicator", level: "info", title: "No configured risk indicator surfaced",
    finding: "No configured failure or swap-candidate indicator surfaced in the inspected sample. This is not a clean-wallet certification.",
    evidence: ["Only the bounded recent signature and parsed transaction sample was inspected."],
  });
  const accountExists = Boolean(accountInfo) || signatures.length > 0 || nativeLamports > 0 || tokenAccounts.length > 0;
  const endpointChecks: WalletEndpointCheck[] = [
    { endpoint: "Solana RPC account lookup", status: accountResult.status === "fulfilled" ? "available" : "unavailable", rows: accountInfo ? 1 : 0, ...(accountResult.status === "rejected" ? { reason: errorMessage(accountResult.reason) } : {}) },
    { endpoint: "Solana RPC native SOL balance", status: nativeBalanceResult.status === "fulfilled" ? "available" : "unavailable", rows: 1, ...(nativeBalanceResult.status === "rejected" ? { reason: errorMessage(nativeBalanceResult.reason) } : {}) },
    { endpoint: "Solana RPC SPL token accounts", status: legacyResult.status === "fulfilled" ? "available" : "unavailable", rows: legacyResult.status === "fulfilled" ? legacyResult.value.value.length : 0, ...(legacyResult.status === "rejected" ? { reason: errorMessage(legacyResult.reason) } : {}) },
    { endpoint: "Solana RPC Token-2022 accounts", status: token2022Result.status === "fulfilled" ? "available" : "unavailable", rows: token2022Result.status === "fulfilled" ? token2022Result.value.value.length : 0, ...(token2022Result.status === "rejected" ? { reason: errorMessage(token2022Result.reason) } : {}) },
    { endpoint: "Solana RPC signatures and parsed transactions", status: signaturesResult.status === "fulfilled" && parsedTransactions !== null ? "available" : "unavailable", rows: parsedCount, critical: true, ...((signaturesResult.status === "rejected" || parsedTransactions === null) ? { reason: signaturesResult.status === "rejected" ? errorMessage(signaturesResult.reason) : "RPC parsed transaction lookup failed." } : {}) },
    ...(heliusConfigured() && (signatures.length > 0 || signaturesResult.status === "rejected") ? [{
      endpoint: "Helius Parsed Events transaction decoding",
      status: heliusParsedRows?.length || heliusScanPage ? "available" as const : "unavailable" as const,
      rows: heliusParsedCount, critical: true,
      sampleCapReached: Boolean(heliusParsePartial || signatures.length > 40 || heliusScanPage?.paginationToken
        || heliusScanPage?.scan?.stoppedOn === "budget" || heliusScanPage?.scan?.stoppedOn === "limit"),
      ...(!heliusParsedRows?.length && !heliusScanPage ? { reason: heliusError || "No parsed transaction records were returned." } : {}),
    }] : []),
    { endpoint: "CoinGecko Solana token-price enrichment", status: priceEndpointStatus, rows: pricedHoldingCount, sampleCapReached: allPriceAddresses.length > priceAddresses.length, ...(priceEndpointReason ? { reason: priceEndpointReason } : {}) },
    ...(heliusConfigured() ? [{ endpoint: "Helius DAS metadata and price enrichment", status: heliusMetadataCount || heliusPriceCount ? "available" as const : "unavailable" as const, rows: heliusMetadataCount + heliusPriceCount, ...(!(heliusMetadataCount || heliusPriceCount) ? { reason: "No additional Helius metadata or price fields were returned." } : {}) }] : []),
  ];
  const totalEndpoints = endpointChecks.length;
  const successfulEndpoints = endpointChecks.filter(x => x.status === "available").length;
  const weightedTotal = endpointChecks.reduce((sum, item) => sum + (item.critical ? 2 : 1), 0);
  const weightedSuccess = endpointChecks.reduce((sum, item) => sum + (item.status === "available" ? (item.critical ? 2 : 1) : 0), 0);
  const criticalHistoryAvailable = Boolean(heliusParsedRows?.length) || heliusScanPage !== null || parsedCount > 0
    || (signaturesResult.status === "fulfilled" && signatures.length === 0);
  const rpcParsedSamplePartial = signatures.length > 0 && parsedCount < Math.min(signatures.length, 40);
  const heliusScanPartial = Boolean(heliusScanPage?.paginationToken
    || heliusScanPage?.scan?.stoppedOn === "budget" || heliusScanPage?.scan?.stoppedOn === "limit");
  const criticalHistoryPartial = rpcParsedSamplePartial || heliusParsePartial || heliusScanPartial || signatures.length > 40;
  const weightedScore = weightedTotal ? Math.round(weightedSuccess / weightedTotal * 100) : 0;
  const coverageScore = !criticalHistoryAvailable ? Math.min(65, weightedScore)
    : criticalHistoryPartial ? Math.min(75, weightedScore) : weightedScore;
  const delegatedAuthorizationEvidence = tokenAccounts.flatMap((entry: any) => {
    const info = entry?.account?.data?.parsed?.info;
    if (!info?.delegate) return [];
    const tokenAccount = entry?.pubkey?.toBase58?.() ?? null;
    return [createBlockchainEvidence({
      id: `solana:${tokenAccount ?? info.mint}:delegate`, network: "solana", family: "solana",
      subject: address, subjectType: "wallet", evidenceType: "token_account_delegate",
      source: "Solana RPC parsed token-account state", sourceKind: "rpc",
      nativeReference: {}, verification: "rpc_observed", status: "completed",
      raw: { tokenAccount, mint: info.mint ?? null, delegate: info.delegate, delegatedAmount: info.delegatedAmount?.amount ?? null, delegatedDecimals: info.delegatedAmount?.decimals ?? null },
      limitations: ["An observed delegate is an authorization fact, not proof of malicious activity.", "This is current token-account state, not a complete historical authorization-change timeline.", "Jasnyx does not revoke the delegate or prevent the delegate from moving funds."],
    })];
  });
  if (delegatedAuthorizationEvidence.length) riskIndicators.push({
    id: "delegated-token-account-permissions", level: "info",
    title: "Delegated token-account permission observed",
    finding: `${delegatedAuthorizationEvidence.length} current token-account delegate permission(s) were returned by Solana RPC. This is an authorization observation, not a maliciousness verdict.`,
    evidence: delegatedAuthorizationEvidence.slice(0, 10).map(item => JSON.stringify(item.raw)),
  });
  return {
    schemaVersion: "1.0", address, network, observedAt: new Date().toISOString(),
    account: {
      exists: accountResult.status === "rejected" ? null : accountExists, rpcStatus: accountResult.status === "rejected" ? "unavailable" : "checked",
      sampledTransactions: signatures.length,
      uniqueObservedTransactions: signatures.length || null,
      failedTransactions: signatures.length ? failedCount : null,
      successRatePct: signatures.length ? (signatures.length - failedCount) / signatures.length * 100 : null,
      oldestObservedActivityAt: rpcOldest, newestObservedActivityAt: rpcNewest,
      transactionSampleCap: TX_SAMPLE,
    },
    portfolio: {
      status: nativeBalanceResult.status === "fulfilled" || legacyResult.status === "fulfilled" || token2022Result.status === "fulfilled" ? "available" : "unavailable",
      holdingsCount: nativeBalanceResult.status === "fulfilled" || legacyResult.status === "fulfilled" || token2022Result.status === "fulfilled" ? holdings.length : null,
      pricedHoldingsCount: holdings.filter((holding) => holding.valueUsd !== null).length,
      sampleCapReached: false,
      totalValueUsd: portfolioValueUsd,
      topHoldingSharePct, topFiveSharePct,
      lowReserveHoldingsCount: holdings.filter(x => x.reserveUsd !== null && x.reserveUsd < 50_000).length,
      holdings: rankedHoldings,
      ...(!(nativeBalanceResult.status === "fulfilled" || legacyResult.status === "fulfilled" || token2022Result.status === "fulfilled") ? { reason: rpcError ?? "Solana balance endpoints unavailable." } : {}),
    },
    activity: {
      transfersStatus: parsedTransactions === null && !heliusParsedRows?.length && !heliusScanPage ? "unavailable" : "available",
      tradesStatus: heliusParsedRows?.length || heliusScanPage ? "available" : "unavailable", pnlStatus: "unavailable",
      transferCount: heliusParsedRows?.length ? heliusTransferCount : transferInstructionCount,
      tradeCount: heliusParsedRows?.length ? heliusSwapCount : swapCandidateCount,
      transferPagesFetched: 0, tradePagesFetched: 0,
      transferSampleCapReached: heliusParsedRows?.length
        ? Boolean(signatures.length > 40 || heliusScanPage?.paginationToken
          || heliusScanPage?.scan?.stoppedOn === "budget" || heliusScanPage?.scan?.stoppedOn === "limit")
        : signatures.length > 40 || signatures.length >= TX_SAMPLE,
      tradeSampleCapReached: heliusParsedRows?.length
        ? Boolean(signatures.length > 40 || heliusScanPage?.paginationToken
          || heliusScanPage?.scan?.stoppedOn === "budget" || heliusScanPage?.scan?.stoppedOn === "limit")
        : signatures.length > 40 || signatures.length >= TX_SAMPLE,
      buyCount: heliusBuyCount, sellCount: heliusSellCount,
      unknownTradeSideCount: heliusParsedRows?.length
        ? Math.max(0, heliusSwapCount - heliusBuyCount - heliusSellCount)
        : swapCandidateCount,
      buyVolumeUsd: null, sellVolumeUsd: null, buyUsdCoverageCount: 0, sellUsdCoverageCount: 0,
      repeatedTransferCounterparties: counterparties.filter(x => x.transferCount > 1).length,
      largestCounterpartyTransferSharePct: null, repeatedTradeCounterparties: 0,
      repeatedTradeTokens: 0, topTradedTokens: [],
      tradeNotionalMedianUsd: null, largestTradeUsd: null, tradesPerObservedDay: null,
      anomalousTradeCount: 0, oldestObservedActivityAt: rpcOldest, newestObservedActivityAt: rpcNewest,
      pnl: { realizedUsd: null, unrealizedUsd: null, realizedRaw: null, unrealizedRaw: null, source: "CoinGecko wallet PnL", responseStatus: "unavailable", dataStatus: "request_failed", raw: null }, feed,
    },
    counterparties, relationshipGraph: { nodes, edges: edges.slice(0,200), sampleOnly: true },
    riskIndicators, endpointChecks,
    blockchainIntelligence: {
      family: "solana",
      nativeReferenceModel: "signature + slot",
      capabilities: [
        { id: "account_state", label: "Account state", status: accountResult.status === "fulfilled" ? "completed" : "unavailable", source: "Solana RPC", detail: accountResult.status === "fulfilled" ? "Account state queried directly." : "Account lookup failed." },
        { id: "signature_history", label: "Signature history", status: signaturesResult.status === "fulfilled" ? "partial" : "unavailable", source: "Solana RPC", detail: `${signatures.length} recent signatures returned; sample bounded to ${TX_SAMPLE}.` },
        { id: "parsed_transactions", label: "Parsed transactions", status: parsedCount > 0 || heliusParsedRows?.length || heliusScanPage ? "partial" : "unavailable", source: heliusConfigured() ? "Solana RPC / Helius" : "Solana RPC", detail: `${parsedCount} RPC parsed transactions; ${heliusParsedCount} Helius parsed rows.` },
        { id: "token_balances", label: "SPL and Token-2022 balances", status: legacyResult.status === "fulfilled" || token2022Result.status === "fulfilled" ? "partial" : "unavailable", source: "Solana RPC", detail: "Wallet token-account balances are sampled from the two Solana token programs." },
        { id: "authorization_monitoring", label: "Wallet authorization monitoring", status: "partial", source: "Solana RPC parsed token-account state", detail: `${delegatedAuthorizationEvidence.length} current delegated token-account permission(s) observed; historical changes and program-level permissions are not reconstructed.` },
      ],
      evidence: [
        createBlockchainEvidence({ id: `solana:${address}:account-state`, network: "solana", family: "solana", subject: address, subjectType: "wallet", evidenceType: "account_state", source: "Solana RPC", sourceKind: "rpc", nativeReference: {}, verification: "rpc_observed", status: accountResult.status === "fulfilled" ? "completed" : "unavailable", raw: { accountExists, nativeLamports: nativeLamports.toString() }, limitations: ["Account existence is an observation at the time of the RPC query."] }),
        ...signatures.slice(0, TX_SAMPLE).map(signature => createBlockchainEvidence({ id: `solana:${signature.signature}`, network: "solana", family: "solana", subject: address, subjectType: "wallet", evidenceType: "transaction_signature", source: "Solana RPC getSignaturesForAddress", sourceKind: "rpc", nativeReference: { signature: signature.signature, slot: signature.slot }, verification: "rpc_observed", status: "completed", raw: { err: signature.err, blockTime: signature.blockTime, confirmationStatus: signature.confirmationStatus }, limitations: ["Signature is an address-associated observation; complete transaction interpretation requires transaction parsing."] })),
        ...delegatedAuthorizationEvidence,
      ],
    },
    coverage: {
      score: coverageScore,
      label: coverageScore >= 80 && criticalHistoryAvailable ? "high" : coverageScore >= 50 ? "moderate" : "low",
      successfulEndpoints, totalEndpoints,
      notes: [
        ...endpointChecks.filter(x => x.status === "unavailable").map(x => `${x.endpoint}: ${x.reason ?? "Unavailable"}`),
        ...(!criticalHistoryAvailable ? ["Critical transaction-history parsing is unavailable; overall coverage is capped at 65% regardless of other successful endpoints."] : []),
        ...(criticalHistoryPartial ? ["Critical transaction-history parsing is partial or sample-capped; overall coverage is capped at 75%."] : []),
      ],
    },
    limitations,
  };
}

export async function investigateWallet(addressInput: string, networkId: string): Promise<WalletInvestigation> {
  const network = WALLET_NETWORKS.find(x => x.id === networkId);
  if (!network) throw new Error("Select one of the supported wallet networks.");
  const address = addressInput.trim();
  if (!validAddress(address, network.family)) {
    throw new Error(network.family === "evm"
      ? `Enter a valid ${network.label} address (0x followed by 40 hexadecimal characters).`
      : "Enter a canonical Solana public address.");
  }
  if (network.family === "solana") return investigateSolanaWallet(address, network);
  return investigateWalletFromCoinGecko(address, networkId);
}
