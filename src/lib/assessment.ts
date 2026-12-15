import type {
  Assessment, AssessmentPolicy, EvidenceItem, MarketData, MarketIntegrityGraph, ResearchStep, SolanaData, Severity,
} from "@/types";
import { DEFAULT_POLICY } from "@/types";
import { calculateIndicators } from "./intelligence/indicators";
import { evaluatePolicy } from "./intelligence/policy-engine";
import { findMarketEvidenceConflicts, validateEvidence } from "./evidence/validator";

const money = (value: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(value);
export function buildAssessment(
  mintAddress: string,
  market: MarketData,
  solana: SolanaData,
  policy: AssessmentPolicy = DEFAULT_POLICY,
  researchPlan: string[] = [],
  agentTrace: ResearchStep[] = [],
  marketGraph: MarketIntegrityGraph | null = null,
): Assessment {
  const now = new Date().toISOString();
  const evidence: EvidenceItem[] = [];
  const limitations: string[] = [];
  let points = 0;
  const riskScoreBreakdown: Array<{ indicator: string; points: number; detail: string; source: string }> = [];
  const addRiskPoints = (indicator: string, value: number, detail: string, source: string) => {
    if (value <= 0) return;
    points += value;
    riskScoreBreakdown.push({ indicator, points: value, detail, source });
  };
  const add = (
    category: EvidenceItem["category"], title: string, detail: string, severity: Severity,
    endpoint: string, value?: unknown, interpretation?: string, itemLimitations?: string[],
  ) => evidence.push({
    id: `${category}-${evidence.length + 1}`, category, title, detail, severity,
    source: endpoint.toLowerCase().includes("helius") ? "Helius Solana Data API"
      : endpoint.toLowerCase().includes("bitquery") ? "Bitquery GraphQL"
      : endpoint.startsWith("/onchain") ? "CoinGecko Onchain API"
      : endpoint.startsWith("/coins") ? "CoinGecko API"
      : endpoint.startsWith("derived:") ? "Derived from CoinGecko data"
      : endpoint.toLowerCase().includes("policy") ? "Jasnyx assessment policy"
      : endpoint.toLowerCase().includes("solana") || endpoint.toLowerCase().includes("token-2022") ? "Solana mainnet RPC"
      : "Jasnyx research engine",
    endpoint, observedAt: now, observedValue: value, interpretation, limitations: itemLimitations,
  });
  const ind = calculateIndicators(market);
  let quantitative = 0;
  const count = (condition: boolean) => { if (condition) quantitative += 1; };

  if (market.name || market.symbol) {
    count(true);
    add("market", "Asset identity resolved", `${market.name ?? "Unknown asset"} (${market.symbol ?? "unknown symbol"})${market.coingeckoId ? ` · CoinGecko ID ${market.coingeckoId}` : ""}.`,
      "info", market.successfulEndpoints[0] ?? "CoinGecko token lookup", { name: market.name, symbol: market.symbol, coingeckoId: market.coingeckoId });
  } else limitations.push("CoinGecko did not return a recognised asset identity.");

  if (market.priceUsd !== null) { count(true); add("market", "Current token price", `${money(market.priceUsd)} per token as reported by CoinGecko.`, "info", market.successfulEndpoints[0] ?? "CoinGecko token lookup", market.priceUsd); }
  if (market.marketCapUsd !== null) { count(true); add("market", "Reported market capitalisation", `${money(market.marketCapUsd)} reported market capitalisation.`, "info", market.successfulEndpoints[0] ?? "CoinGecko token lookup", market.marketCapUsd, "Provider-reported market cap may be absent or estimated for some assets."); }
  if (market.volume24hUsd !== null) { count(true); add("market", "24-hour trading volume", `${money(market.volume24hUsd)} reported 24-hour volume across indexed pools.`, "info", market.successfulEndpoints[0] ?? "CoinGecko token lookup", market.volume24hUsd); }
  if (market.liquidityUsd !== null) { count(true); add("liquidity", "Reported pool reserves", `${money(market.liquidityUsd)} aggregate reserves reported by CoinGecko. Reserves are not guaranteed executable exit liquidity.`, "info", market.successfulEndpoints.find((x) => x.endsWith("/pools")) ?? "CoinGecko token lookup", market.liquidityUsd, "Reserve values are not an order-book depth or slippage simulation."); }
  if (market.priceChange24hPct !== null) {
    count(true);
    const abs = Math.abs(market.priceChange24hPct);
    if (abs > policy.maxPriceChange24hPct) addRiskPoints("Extreme 24-hour price movement",12,`Absolute move ${abs.toFixed(2)}% exceeded the configured ${policy.maxPriceChange24hPct}% threshold.`,"CoinGecko market data + assessment policy");
    add("market", "24-hour price movement", `${market.priceChange24hPct >= 0 ? "+" : ""}${market.priceChange24hPct.toFixed(2)}%.`,
      abs > policy.maxPriceChange24hPct ? "medium" : "info", market.successfulEndpoints[0] ?? "CoinGecko token lookup",
      market.priceChange24hPct, "Large movement is a volatility signal, not proof of manipulation.");
  }
  if (market.fdvUsd !== null) { count(true); add("market", "Fully diluted valuation", `${money(market.fdvUsd)} reported FDV.`, "info", market.successfulEndpoints[0] ?? "CoinGecko token lookup", market.fdvUsd); }

  if (market.topPools.length) {
    count((market.poolComparison?.verifiedPoolCount ?? 0) > 0);
    const poolReserveReconciled = market.poolComparison?.reconciliationStatus === "reconciled";
    add("liquidity", "Indexed liquidity pool comparison", `${market.topPools.length} pool records returned. Largest pool share of raw positive identity-matched provider-reported reserve sum: ${market.poolComparison?.largestPoolSharePct?.toFixed(1) ?? "unavailable"}%; top-three share: ${market.poolComparison?.topThreePoolSharePct?.toFixed(1) ?? "unavailable"}%. ${poolReserveReconciled ? "Freshness-qualified reserve sources reconciled." : "Raw provider-value shares are provisional; freshness and independent reserve validation are separate."}`,
      poolReserveReconciled && (market.poolComparison?.largestPoolSharePct ?? 0) > policy.maxSinglePoolSharePercent ? "medium" : "info",
      market.successfulEndpoints.find((x) => x.endsWith("/pools")) ?? "CoinGecko embedded top pools",
      market.poolComparison, "Only returned provider records are included. Shares use raw positive identity-matched provider USD values; they do not establish freshness, on-chain token-account balances, USD conversion accuracy or executable depth.");
    if (poolReserveReconciled && market.poolComparison?.largestPoolSharePct !== null && market.poolComparison?.largestPoolSharePct !== undefined
      && market.poolComparison.largestPoolSharePct > policy.maxSinglePoolSharePercent) addRiskPoints("Single-pool concentration",12,`Largest freshness-verified pool share ${market.poolComparison.largestPoolSharePct.toFixed(1)}% exceeded ${policy.maxSinglePoolSharePercent}%.`,"Freshness-qualified CoinGecko pool sample");
  } else limitations.push("No indexed pool records were returned; venue concentration cannot be assessed.");

  if (ind.liquidityToMarketCap !== null) {
    if (ind.liquidityToMarketCap < policy.minLiquidityToMarketCapRatio) addRiskPoints("Low reserves relative to market cap",20,`Reported reserve/market-cap ratio ${(ind.liquidityToMarketCap*100).toFixed(3)}% was below ${(policy.minLiquidityToMarketCapRatio*100).toFixed(3)}%.`,"CoinGecko market and pool data");
    add("liquidity", "Liquidity relative to market capitalisation", `${(ind.liquidityToMarketCap * 100).toFixed(3)}% of reported market capitalisation.`,
      ind.liquidityToMarketCap < policy.minLiquidityToMarketCapRatio ? "medium" : "info", "derived: CoinGecko market + pool data",
      ind.liquidityToMarketCap, "Contextual ratio only; it is not a direct measure of slippage or exit depth.");
  }
  if (ind.volumeToLiquidity !== null) {
    if (ind.volumeToLiquidity > policy.maxVolumeToLiquidityRatio) addRiskPoints("High turnover relative to reported reserves",15,`24-hour volume/reserve ratio ${ind.volumeToLiquidity.toFixed(2)}× exceeded ${policy.maxVolumeToLiquidityRatio}×.`,"CoinGecko market and pool data");
    add("liquidity", "Volume-to-reserve turnover", `${ind.volumeToLiquidity.toFixed(2)}× reported reserves in 24 hours.`,
      ind.volumeToLiquidity > policy.maxVolumeToLiquidityRatio ? "medium" : "info", "derived: CoinGecko market + pool data",
      ind.volumeToLiquidity, "High turnover may merit investigation; it does not establish wash trading.");
  }
  if (ind.fdvToMarketCap !== null) {
    if (ind.fdvToMarketCap >= 5) addRiskPoints("FDV / market-cap gap",10,`FDV / market cap was ${ind.fdvToMarketCap.toFixed(2)}×.`,"CoinGecko market data");
    add("market", "FDV / market-cap ratio", `${ind.fdvToMarketCap.toFixed(2)}×.`,
      ind.fdvToMarketCap >= 5 ? "medium" : "info", "derived: CoinGecko market data", ind.fdvToMarketCap,
      "A large gap can indicate dilution exposure; actual vesting, unlock schedules and issuance are not established here.");
  }
  if (ind.historical) {
    count(ind.historical.observations >= 3);
    if ((ind.historical.dailyReturnVolatilityPct ?? 0) >= 15) addRiskPoints("Historical return volatility",10,`Daily return volatility was ${ind.historical.dailyReturnVolatilityPct!.toFixed(2)}%.`,"CoinGecko OHLCV sample");
    if ((ind.historical.latestVolumeVsMedian ?? 0) >= 4) addRiskPoints("Unusual latest volume",8,`Latest/median daily volume was ${ind.historical.latestVolumeVsMedian!.toFixed(2)}×.`,"CoinGecko OHLCV sample");
    add("history", "Historical OHLCV analysis",
      `${ind.historical.observations} daily observations (${ind.historical.returnObservations} returns); period move ${ind.historical.periodChangePct?.toFixed(2) ?? "—"}%; daily return volatility ${ind.historical.dailyReturnVolatilityPct === null ? `Insufficient observations (${ind.historical.returnObservations}; ${ind.historical.minimumReturnObservations} required)` : `${ind.historical.dailyReturnVolatilityPct.toFixed(2)}%`}; max drawdown ${ind.historical.maxDrawdownPct?.toFixed(2) ?? "—"}%; latest/median volume ${ind.historical.latestVolumeVsMedian?.toFixed(2) ?? "—"}×.` ,
      (ind.historical.dailyReturnVolatilityPct ?? 0) >= 15 || (ind.historical.latestVolumeVsMedian ?? 0) >= 4 ? "medium" : "info",
      market.successfulEndpoints.find((x) => x.includes("/ohlcv/")) ?? "CoinGecko Onchain OHLCV", ind.historical,
      "Volatility and volume outliers are descriptive signals. The sampled history is not a complete market manipulation test.");
  } else limitations.push("Historical OHLCV was unavailable or too short for return analysis.");

  if (market.holderData?.top10Percent !== null && market.holderData?.top10Percent !== undefined) {
    count(true);
    const pct = market.holderData.top10Percent;
    const metricLabel = market.holderData.top10MetricType === "wallet_owner" ? "wallet owners" : "provider-reported holder rows";
    if (pct > policy.maxTop10HolderPercent) addRiskPoints("Top-holder concentration",20,`Top-10 ${metricLabel} share ${pct.toFixed(2)}% exceeded ${policy.maxTop10HolderPercent}%.`,"Provider holder sample; metric type shown separately");
    add("holders", "Top-holder concentration", `Top 10 ${metricLabel} represent ${pct.toFixed(2)}% of reported supply.`,
      pct > policy.maxTop10HolderPercent ? "high" : "info",
      market.holderData.source || market.successfulEndpoints.find((x) => x.includes("/top_holders")) || "Provider holder data",
      { top10Percent: pct, metricType: market.holderData.top10MetricType ?? "provider_holder_rows", returnedRows: market.holderData.count },
      "Provider's holder sample. Check whether pools, program accounts, burn addresses and custodial wallets are included.");
  } else limitations.push("Top-holder concentration was unavailable; no concentration conclusion can be made.");

  if (market.holderTrend) {
    if (market.holderTrend.changePct !== null && market.holderTrend.changePct < -10) addRiskPoints("Declining holder-count trend",5,`Holder-count change was ${market.holderTrend.changePct.toFixed(2)}%.`,"CoinGecko historical holder observations");
    add("holders", "Historical holder-count trend",
      `${market.holderTrend.observations} observations; count changed from ${market.holderTrend.firstCount ?? "—"} to ${market.holderTrend.latestCount ?? "—"} (${market.holderTrend.changePct?.toFixed(2) ?? "—"}%).`,
      market.holderTrend.changePct !== null && market.holderTrend.changePct < -10 ? "medium" : "info",
      market.successfulEndpoints.find((x) => x.includes("/holders_chart")) ?? "CoinGecko holder chart",
      market.holderTrend, "Holder count growth or decline is not proof of organic demand or coordinated activity. This endpoint does not establish historical wallet-level ownership distribution.");
  }

  if (market.poolComparison?.limitations?.length) limitations.push(...market.poolComparison.limitations);
  if (market.poolComparison?.reconciliationStatus && market.poolComparison.reconciliationStatus !== "reconciled") {
    limitations.push(`Pool reserve reconciliation status: ${market.poolComparison.reconciliationStatus}. Pool-derived liquidity ratios and concentration should be treated as provisional.`);
  }
  if (market.holderData?.limitations?.length) limitations.push(...market.holderData.limitations);
  if (solana.authorityHistoryNote) limitations.push(solana.authorityHistoryNote);
  if (market.holderData?.sampleCapReached) limitations.push("Holder analysis reached a provider or owner-resolution cap. Do not treat the returned holder rows or concentration as a complete token-holder census.");
  if (market.holderData && !market.holderData.historicalSnapshot) {
    limitations.push("A dated historical wallet-owner distribution snapshot was not established. Holder-count trends are reported separately and must not be interpreted as evidence of which wallets accumulated or distributed.");
  }

  if (market.tradeAnalysis) {
    count(market.tradeAnalysis.sampleSize > 0);
    const trade = market.tradeAnalysis;
    if ((trade.identifiedWalletTopSharePct ?? 0) > policy.maxTopSenderVolumeSharePercent) addRiskPoints("Wallet-candidate sampled trading-volume concentration",15,`Largest wallet-candidate share of sampled USD trade volume was ${trade.identifiedWalletTopSharePct!.toFixed(1)}%, above ${policy.maxTopSenderVolumeSharePercent}%. This is not holdings concentration.`,"Bounded sampled trade feed");
    if (trade.flaggedAnomalousCount > 0) addRiskPoints("Provider-flagged anomalous trades",Math.min(10, trade.flaggedAnomalousCount * 2),`${trade.flaggedAnomalousCount} sampled trades were provider-flagged.`,"CoinGecko trade sample");
    add("trades", "Recent trade-pattern sample",
      `${trade.sampleSize} trades sampled across ${trade.poolCount ?? 1} pools; ${trade.buyCount} buys, ${trade.sellCount} sells, ${trade.uniqueSenders} identifiable senders; ${trade.flaggedAnomalousCount} provider-flagged anomalous trades; ${trade.largeTradeCount ?? 0} trades at least 5× the sample median; median trade ${trade.medianTradeUsd === null ? "—" : money(trade.medianTradeUsd)}; largest sender volume share ${trade.topSenderVolumeSharePct?.toFixed(1) ?? "—"}%.`,
      (trade.identifiedWalletTopSharePct ?? 0) > policy.maxTopSenderVolumeSharePercent || trade.flaggedAnomalousCount > 0 ? "medium" : "info",
      market.successfulEndpoints.find((x) => x.endsWith("/trades")) ?? "CoinGecko Onchain trades",
      trade, `Trade feed is a bounded recent sample across ${trade.poolCount ?? 1} observed pools. Overall largest sender share is ${trade.topSenderVolumeSharePct?.toFixed(1) ?? "unavailable"}%; largest wallet-candidate account share of total sampled USD volume is ${trade.identifiedWalletTopSharePct?.toFixed(1) ?? "unavailable"}%; executable-program/pool infrastructure share is ${trade.infrastructureSenderTopSharePct?.toFixed(1) ?? "unavailable"}%. ${trade.senderClassification?.note ?? "Sender classifications unavailable."}  Requested up to ${trade.maxRequestedPerEndpoint ?? 300} records per endpoint. ${trade.coverageLabel ?? "Not exhaustive."} Provider anomaly flags are not a fraud determination. Sender-address attribution may be incomplete; wallet-candidate accounts are not verified people or beneficial owners, and sample concentration is not proof of wash trading.`);
  } else limitations.push("No usable recent trade sample was returned; trade-pattern analysis is unavailable.");

  if (marketGraph) {
    const repeatedSignal = marketGraph.repeatedAddressPairs >= 3;
    const clusterSignal = marketGraph.timingClusters.length >= 3;
    if (repeatedSignal) addRiskPoints("Repeated address-pair observations",Math.min(10, marketGraph.repeatedAddressPairs * 2),`${marketGraph.repeatedAddressPairs} repeated address pairs in the bounded sample.`,"Derived sampled market-integrity graph");
    if (clusterSignal) addRiskPoints("Five-minute activity clusters",5,`${marketGraph.timingClusters.length} timing clusters in the bounded sample.`,"Derived sampled market-integrity graph");
    add("trades", "Sample-bounded market integrity graph",
      `${marketGraph.senderAddressCount} sender addresses and ${marketGraph.poolCount} pools represented; ${marketGraph.repeatedAddressPairs} repeated address pairs; ${marketGraph.sendersAcrossMultiplePools} senders across multiple pools; ${marketGraph.timingClusters.length} five-minute activity clusters.`,
      repeatedSignal || clusterSignal ? "medium" : "info", "derived: sampled sender-address/trade/pool graph", marketGraph,
      "Graph relationships are investigation indicators only. They do not prove common ownership, wash trading, manipulation or intent.",
      ["Graph coverage is limited to the bounded CoinGecko trade sample.", "Sender addresses are pseudonymous and do not identify beneficial owners."]);
  }

  if (market.categoryComparison) {
    const relative = market.categoryComparison.relative24hPerformancePct;
    if (relative !== null && Math.abs(relative) >= 20) addRiskPoints("Category-relative performance outlier",8,`Relative performance was ${relative.toFixed(2)} percentage points.`,"CoinGecko category benchmark");
    add("market", "Category-relative price performance",
      `${market.categoryComparison.token24hChangePct?.toFixed(2) ?? "—"}% token move versus ${market.categoryComparison.category} peer median ${market.categoryComparison.median24hChangePct?.toFixed(2) ?? "—"}%; relative difference ${relative?.toFixed(2) ?? "—"} percentage points.`,
      relative !== null && Math.abs(relative) >= 20 ? "medium" : "info",
      market.successfulEndpoints.find((x) => x.includes("/coins/markets")) ?? "CoinGecko category benchmark",
      market.categoryComparison, "Category membership and peer sample are provider-defined; this is contextual comparison, not a causal explanation.");
  }

  if (market.securityInfo) {
    add("data", "Provider token metadata", "CoinGecko token information was returned. Metadata and provider scores are contextual signals, not an independent security audit.",
      "info", market.successfulEndpoints.find((x) => x.endsWith("/info")) ?? "CoinGecko token info", market.securityInfo);
  }

  for (const conflict of findMarketEvidenceConflicts(market)) {
    add("data", conflict.title, conflict.detail, "medium", "CoinGecko token-level and pool-level responses", conflict.observedValue,
      "The agent flags material source discrepancies instead of silently reconciling them.");
  }

  if (solana.mintVerified) {
    if (solana.error) limitations.push(solana.error);
    const isWrappedSolNativeMint = mintAddress === "So11111111111111111111111111111111111111112";
    add("solana", "Token mint verified", `Account exists and decodes as ${solana.tokenProgram}. Supply ${isWrappedSolNativeMint && solana.supplyUi === "0" ? "0 (native wrapped-SOL mint account representation; not treated as an anomalous circulating-supply figure)" : solana.supplyUi}; decimals ${solana.decimals}.`,
      "info", "Solana mainnet getAccountInfo + unpackMint",
      { ownerProgram: solana.ownerProgram, decimals: solana.decimals, supplyRaw: solana.supplyRaw });
    if (mintAddress === "So11111111111111111111111111111111111111112") {
      add("solana", "Native wrapped-SOL mint supply interpretation",
        "This address is Solana's native wrapped-SOL mint. Its mint-account supply field may be zero or otherwise unsuitable as a proxy for circulating SOL because native SOL is wrapped into token accounts on demand and unwrapped back to native SOL. Do not interpret a zero mint supply as zero circulating SOL or as a token-supply anomaly.",
        "info", "Solana native wrapped-SOL mint convention", { mintAddress, supplyUi: solana.supplyUi },
        "This special-case explanation applies to the canonical wrapped-SOL mint only; it does not validate CoinGecko pool reserve values.");
    }
    if (solana.mintAuthority) add("solana", "Mint authority is active", `Mint authority ${solana.mintAuthority} can mint additional supply.`, "medium", "Solana mint account", solana.mintAuthority, "Control capability, not proof of malicious activity.");
    if (solana.freezeAuthority) add("solana", "Freeze authority is active", `Freeze authority ${solana.freezeAuthority} may freeze token accounts under token-program rules.`, "medium", "Solana mint account", solana.freezeAuthority, "Control capability, not proof of malicious activity.");
    for (const extension of solana.extensions) {
      add("solana", `Token-2022 extension: ${extension.name}`, extension.description, extension.control ? "medium" : "info",
        "Solana Token-2022 TLV extension", extension, "Extension presence describes capability, not how it has been used.");
    }
    if (solana.transferHook) add("solana", "Transfer-hook program account inspection",
      `Program ${solana.transferHook.programId}; account ${solana.transferHook.accountExists ? "found" : "not found"}; executable ${solana.transferHook.executable === null ? "unknown" : String(solana.transferHook.executable)}; upgrade authority ${solana.transferHook.upgradeAuthorityKnown ? (solana.transferHook.upgradeAuthority ?? "none") : "unknown"}; source verification ${solana.transferHook.sourceVerification}.`,
      "medium", "Solana transfer-hook program account", solana.transferHook,
      `${solana.transferHook.note} ${solana.transferHook.sourceVerification === "verified_source_available" ? (solana.transferHook.sourceAnalysis ?? "Verified source was supplied, but no full audit was performed.") : "No verified source code was retrieved or analysed; no safety conclusion is possible."}`);
    if (solana.largestAccounts.length) {
      add("holders", "Largest on-chain token accounts",
        solana.top10AccountConcentrationPct === null ? "Top-10 token-account concentration is unavailable in the returned Solana RPC sample." : `Top 10 token accounts represent ${solana.top10AccountConcentrationPct.toFixed(2)}% of supply in the RPC sample.`,
        "info", "Solana getTokenLargestAccounts", { accounts: solana.largestAccounts, top10AccountConcentrationPct: solana.top10AccountConcentrationPct },
        "Token-account concentration is distinct from unique wallet-owner concentration. Pool, exchange, custody and program accounts may appear.");
    } else limitations.push("Solana RPC did not provide largest token-account data.");
    if (solana.ownerConcentration) {
      const isBitquery = (solana.ownerConcentration.source ?? "").toLowerCase().includes("bitquery");
      const ownerDetail = isBitquery
        ? `${solana.ownerConcentration.uniqueOwners} provider-reported owner rows were returned by Bitquery realtime BalanceUpdates. These rows are not a Solana RPC largest-account sample. Top-10 wallet-owner concentration is ${solana.ownerConcentration.top10OwnerPercent === null ? "unavailable because current owner balances were not reliably reconstructed" : `${solana.ownerConcentration.top10OwnerPercent.toFixed(2)}%`}.`
        : `${solana.ownerConcentration.uniqueOwners} distinct owners were resolved from the Solana RPC largest-token-account sample. Top-10 wallet-owner concentration is ${solana.ownerConcentration.top10OwnerPercent === null ? "unavailable" : `${solana.ownerConcentration.top10OwnerPercent.toFixed(2)}%`}.`;
      add("holders", "Aggregated wallet-owner evidence", ownerDetail,
        solana.ownerConcentration.coverage === "complete_for_returned_accounts" ? "info" : "medium",
        solana.ownerConcentration.source ?? "Solana owner resolution", solana.ownerConcentration,
        `${solana.ownerConcentration.note} This is not the full holder population and does not prove real-world beneficial ownership.`);
    }
    if (solana.authorityHistoryCoverage === "sampled") add("history", "Recent authority-history sample",
      `${solana.authorityEvents.length} recognised authority-related events in ${solana.authoritySignaturesSampled ?? 0} sampled signatures. Status: ${solana.authorityHistoryStatus ?? "sampled"}.`,
      "info", solana.authorityHistorySource ?? "Solana parsed transaction history",
      { status: solana.authorityHistoryStatus, incomplete: solana.authorityHistoryIncomplete, signaturesSampled: solana.authoritySignaturesSampled, eventCount: solana.authorityEvents.length },
      solana.authorityHistoryNote ?? "The sampled result is not a complete historical authority timeline.");
    if (solana.authorityEvents.length) add("solana", "Recent mint authority-related instructions",
      `${solana.authorityEvents.length} parsed authority or mint-initialization instructions were identified in the sampled recent mint-address transactions.`,
      "info", "Solana parsed transaction history", solana.authorityEvents,
      "Only a bounded recent signature sample was inspected. This is not a complete historical authority timeline.");
    else if (solana.authorityHistoryCoverage === "unavailable") limitations.push("Recent authority history could not be sampled from the configured Solana RPC.");
    else limitations.push(solana.authorityHistoryNote ?? "No recognised authority-change event was found in the sampled recent transaction history; this does not establish that no historical change occurred.");
  } else {
    limitations.push(solana.error || "The supplied address was not verified as an SPL token mint.");
    add("solana", "Mint verification failed", solana.error || "Address is not a verified token mint.", "high",
      "Solana mainnet RPC", { exists: solana.exists, mintVerified: false });
  }

  for (const unavailable of market.unavailableEndpoints) {
    limitations.push(`Source endpoint unavailable (${unavailable.endpoint}): ${unavailable.reason}`);
    const sourceLabel = unavailable.endpoint.toLowerCase().includes("bitquery") ? "Bitquery source unavailable"
      : unavailable.endpoint.toLowerCase().includes("helius") ? "Helius source unavailable" : "CoinGecko source unavailable";
    add("data", sourceLabel, unavailable.reason, "medium", unavailable.endpoint,
      { endpoint: unavailable.endpoint, reason: unavailable.reason }, "No conclusion is drawn from an unavailable endpoint.");
  }

  const policyViolations = evaluatePolicy(market, solana, policy);
  for (const violation of policyViolations) {
    add("data", "Configured policy condition triggered", violation, "high", "Jasnyx assessment policy", violation,
      "A policy condition is not a factual finding of fraud or malicious intent.");
  }
  const required = policy.minMarketEvidence;
  const enough = quantitative >= required && (!policy.requireMintVerified || solana.mintVerified);
  if (!enough) limitations.push(`Insufficient quantitative evidence: ${quantitative} indicators available; policy requires ${required}, and mint verification ${policy.requireMintVerified ? "is required" : "is optional"}.`);
  if (!market.topPools.length) limitations.push("No indexed pool records were returned.");
  if (solana.tokenProgram === "Token-2022" && solana.extensions.length === 0) limitations.push("Token-2022 mint was verified but no extension types were decoded.");

  const policyContribution = policyViolations.length ? Math.min(45, policyViolations.length * 15) : 0;
  const policyFloor = policyViolations.length ? Math.max(policyContribution, 55 - points) : 0;
  if (policyViolations.length) riskScoreBreakdown.push({
    indicator: "Configured high-severity policy trigger",
    points: policyFloor,
    detail: `${policyViolations.length} configured policy condition(s) triggered. Policy-triggered assessments are surfaced as high severity even when the base indicator total is lower.`,
    source: "Jasnyx assessment policy",
  });
  const riskScore = Math.min(100, points + policyFloor);
  const indicatorScore = enough ? riskScore : null;
  const riskLevel: Assessment["riskLevel"] = !enough ? "unknown" : policyViolations.length ? "high" : riskScore >= 55 ? "high" : riskScore >= 35 ? "elevated" : riskScore >= 15 ? "moderate" : "low";
  const recommendation: Assessment["recommendation"] = !enough ? "INSUFFICIENT DATA"
    : riskScore >= 55 ? "HIGH RISK SIGNALS"
    : policyViolations.length || limitations.length || riskScore >= 20 ? "REQUEST MORE EVIDENCE"
    : "PROCEED WITH CAUTION";
  const summary = recommendation === "INSUFFICIENT DATA"
    ? "The agent could not establish enough quantitative market evidence and verified mint data to support a meaningful assessment. Missing data is not a positive signal."
    : recommendation === "HIGH RISK SIGNALS"
      ? "The investigation identified material indicators or configured policy conditions. Review the evidence and obtain independent verification before relying on this asset."
      : recommendation === "REQUEST MORE EVIDENCE"
        ? "The investigation found data gaps or elevated indicators that warrant follow-up before a transaction decision."
        : "The available evidence did not trigger the configured high-risk thresholds. This is not a safety certification or proof that the asset is safe.";
  const sourcesSucceeded = [
    ...(solana.mintVerified ? ["Solana RPC"] : []),
    ...(market.successfulEndpoints.length ? ["CoinGecko"] : []),
    ...(market.holderData?.source.includes("Bitquery") ? ["Bitquery"] : []),
    ...(solana.authorityHistorySource ? [solana.authorityHistorySource] : []),
  ];
  const sourcesFailed = [
    ...(!solana.mintVerified ? ["Solana RPC"] : solana.error ? ["Some Solana RPC checks"] : []),
    ...(market.unavailableEndpoints.some(x => x.endpoint.toLowerCase().includes("bitquery")) ? ["Bitquery holder-reconstruction endpoint"] : []),
    ...(market.unavailableEndpoints.some(x => !x.endpoint.toLowerCase().includes("bitquery") && !x.endpoint.toLowerCase().includes("helius")) ? ["Some CoinGecko endpoints"] : []),
    ...(market.unavailableEndpoints.some(x => x.endpoint.toLowerCase().includes("helius")) ? ["Some Helius endpoints"] : []),
    ...(solana.authorityHistoryCoverage === "unavailable" ? ["Authority-history sampling"] : []),
  ];
  const applicableSteps = agentTrace.filter(step => step.status !== "skipped");
  const completedSteps = applicableSteps.filter(step => step.status === "completed").length;
  const partialSteps = applicableSteps.filter(step => step.status === "partial").length;
  const coverage = applicableSteps.length ? Math.round((completedSteps + partialSteps * 0.5) / applicableSteps.length * 100) : 0;
  const capabilityMap = Object.fromEntries(agentTrace.filter(step => step.id).map(step => [step.id, {
    status: step.status === "completed" ? "completed" as const
      : step.status === "partial" || step.status === "planned" ? "partial" as const
      : step.status === "skipped" ? "not_applicable" as const : "unavailable" as const,
    detail: step.detail ?? step.reason,
  }]));
  const confidence: Assessment["confidence"] = !enough || coverage < 50 ? "low"
    : coverage >= 85 && market.unavailableEndpoints.length === 0 && solana.authorityHistoryCoverage !== "unavailable"
      && solana.ownerConcentration?.coverage === "complete_for_returned_accounts"
      && !solana.authorityHistoryNote && !solana.error ? "high" : "medium";

  return {
    id: crypto.randomUUID(), mintAddress, network: "solana", assessedAt: now,
    status: limitations.length ? "partial" : "complete", recommendation, riskLevel,
    indicatorScore, confidence, summary, limitations: [...new Set(limitations)],
    market, solana, evidence: validateEvidence(evidence), policy, researchPlan, agentTrace, policyViolations,
    riskScoreBreakdown: riskScoreBreakdown.map(item => ({ ...item, points: Math.round(item.points) })),
    dataQuality: { marketEvidenceCount: quantitative, sourcesSucceeded, sourcesFailed, coverage, capabilities: capabilityMap },
    nextEvidenceNeeded: [
      ...market.unavailableEndpoints.map(x => `${x.endpoint}: ${x.reason}`),
      ...(market.holderData && !market.holderData.historicalSnapshot ? ["A dated historical wallet-owner distribution snapshot is still needed."] : []),
      ...(solana.transferHook && solana.transferHook.sourceVerification !== "verified_source_available" ? ["Verified transfer-hook source and a bytecode/source equivalence check, followed by a real security audit."] : []),
      ...(!solana.ownerConcentration || solana.ownerConcentration.coverage !== "complete_for_returned_accounts" ? ["More complete owner resolution and a broader holder-account sample."] : []),
      "Pool-specific executable depth and transaction simulation for the exact route, not only reported reserves.",
      "Recipient-side exchange/provider credit and fiat redemption evidence where those outcomes are part of the agreement.",
    ],
  };
}
