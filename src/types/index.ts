import type { BlockchainCapability, BlockchainEvidenceRecord, BlockchainNetworkFamily } from "@/lib/blockchain/types";
export type Severity = "low" | "medium" | "high" | "critical" | "info";
export type EvidenceCategory = "market" | "liquidity" | "solana" | "holders" | "history" | "data" | "trades" | "transaction" | "counterparty" | "authorization";
export interface EvidenceItem {
  id: string; category: EvidenceCategory; title: string; detail: string; severity: Severity;
  source: string; endpoint?: string; observedAt: string; observedValue?: unknown;
  interpretation?: string; limitations?: string[]; referenceUrl?: string;
}
export interface PoolData {
  name: string; address: string | null; dex?: string | null; reserveUsd: number | null;
  baseTokenName?: string | null; baseTokenSymbol?: string | null; quoteTokenName?: string | null; quoteTokenSymbol?: string | null;
  volume24hUsd: number | null; priceChange24hPct: number | null;
  mintMatch?: "verified" | "mismatch" | "unknown";
  duplicateAddress?: boolean;
  reserveValidation?: "positive_provider_value" | "missing" | "invalid";
  reserveObservedAt?: string | null;
  reserveTimestampRaw?: string | number | null;
  reserveFreshness?: "fresh" | "stale" | "unknown";
  poolId?: string | null;
  baseTokenAddress?: string | null;
  quoteTokenAddress?: string | null;
  baseTokenMetadataSource?: string | null;
  quoteTokenMetadataSource?: string | null;
  rawReserveValue?: string | number | null;
  reserveSourceField?: string | null;
  reserveUnit?: "USD" | "unknown";
}
export interface OhlcvCandle { timestamp: number; open: number; high: number; low: number; close: number; volume: number; }
export interface HolderData {
  count: number | null;
  topHolderPercentages: number[];
  top10Percent: number | null;
  source: string;
  providerOwnerAddresses?: string[];
  providerOwnerCount?: number;
  providerOwners?: Array<{
    owner: string;
    balance: number;
    percentageOfSupply: number | null;
    tokenAccountCount: number | null;
  }>;
  historicalSnapshot?: {
    asOf: string;
    uniqueHolders: number;
    top10Percent: number | null;
    top20Percent?: number | null;
    denominator?: "reconstructed_net_positive_balances";
  } | null;
  sampleCapReached?: boolean;
  limitations?: string[];
  distributionSnapshotStatus?: "available" | "unavailable" | "unsupported";
  top10MetricType?: "provider_holder_rows" | "wallet_owner";
}
export interface TradeAnalysis {
  sampleSize: number; buyCount: number; sellCount: number; unknownSideCount: number; uniqueSenders: number;
  buySellRatio: number | null; buyVolumeUsd?: number | null; sellVolumeUsd?: number | null;
  buySellVolumeRatio?: number | null; buySellVolumeImbalancePct?: number | null; buyUsdCoverageCount?: number; sellUsdCoverageCount?: number; largestTradeUsd: number | null; medianTradeUsd: number | null;
  topSenderVolumeSharePct: number | null; topSenderTradeCount: number | null;
  repeatedTransactionCount: number; flaggedAnomalousCount: number; flaggedAnomalousVolumeUsd: number | null;
  sampledVolumeUsd: number | null; usdVolumeCoverageCount?: number; usdVolumeCoveragePct?: number; largeTradeCount?: number; largeTradeVolumeSharePct?: number | null; poolCount?: number; sampleWindow?: string; oldestTradeAt?: string | null;
  newestTradeAt?: string | null; maxRequestedPerEndpoint?: number; uniqueTransactions?: number;
  repeatedAddressPairCount?: number; timingClusterCount?: number; timingClusterDefinition?: string; sendersAcrossMultiplePools?: number;
  pagesFetched?: number; sampleCapReached?: boolean; paginationCursorExhausted?: boolean;
  coverageLabel?: string;
  identifiedWalletTopSharePct?: number | null;
  infrastructureSenderTopSharePct?: number | null;
  unknownSenderTopSharePct?: number | null;
  senderClassification?: {
    walletCandidates: number; knownPrograms: number; routerAggregators: number;
    knownPoolVaults: number; unknownAddresses: number; unclassified: number; classifiedSenderCount?: number;
    totalSenderCount?: number; senderCoveragePct?: number; classifiedUsdVolumeCoveragePct?: number; note: string;
  };
}
export interface HolderTrend { observations: number; firstCount: number | null; latestCount: number | null; changePct: number | null; points: Array<{ timestamp: number; count: number }>; }
export interface PoolComparison {
  poolCount: number; largestPoolSharePct: number | null; topThreePoolSharePct: number | null;
  poolVolumeTotalUsd: number | null; reportedReserveTotalUsd: number | null;
  rawPositiveReserveTotalUsd?: number | null; freshnessVerifiedReserveTotalUsd?: number | null;
  independentlyValidatedReserveTotalUsd?: number | null; rawPositiveReservePoolCount?: number;
  freshnessVerifiedPoolCount?: number; independentlyValidatedPoolCount?: number; rawReserveDiscrepancyPct?: number | null;
  freshnessVerifiedLargestPoolSharePct?: number | null; freshnessVerifiedTopThreePoolSharePct?: number | null;
  verifiedPoolCount?: number; identityVerifiedPoolCount?: number; reserveUsablePoolCount?: number; unverifiedPoolCount?: number; identityUnknownPoolCount?: number; mismatchedPoolCount?: number; duplicatePoolCount?: number;
  stalePoolCount?: number; unknownFreshnessPoolCount?: number;
  reserveDiscrepancyPct?: number | null;
  reconciliationStatus?: "reconciled" | "provider_totals_match_unverified" | "material_discrepancy" | "unverified_pool_identity" | "extreme_reserve_to_market_cap" | "stale_pool_data" | "insufficient_data";
  limitations?: string[];
}
export interface CategoryComparison { category: string; peerCount: number; median24hChangePct: number | null; token24hChangePct: number | null; relative24hPerformancePct: number | null; }
export interface MarketGraphNode { id: string; type: "address" | "pool" | "trade" | "market_snapshot"; label: string; activityCount: number; volumeUsd: number | null; observedAt?: string | null; priceUsd?: number | null; openUsd?: number | null; highUsd?: number | null; lowUsd?: number | null; liquidityUsd?: number | null; }
export interface MarketGraphEdge { from: string; to: string; type: "traded_in" | "repeated_address_pair" | "initiated" | "received_by" | "routed_through" | "near_market_observation"; count: number; volumeUsd: number | null; }
export interface MarketIntegrityGraph {
  senderAddressCount: number; poolCount: number; repeatedAddressPairs: number; sendersAcrossMultiplePools: number;
  timingClusterTotal: number; timingClusterDisplayCap: number;
  timingClusters: Array<{ bucket: string; tradeCount: number; senderAddressCount: number }>;
  nodes: MarketGraphNode[]; edges: MarketGraphEdge[]; signals: string[]; sampleOnly: true;
}
export interface MarketData {
  name: string | null; symbol: string | null; coingeckoId: string | null; priceUsd: number | null;
  marketCapUsd: number | null; fdvUsd: number | null; volume24hUsd: number | null; liquidityUsd: number | null;
  liquidityRawValue?: string | number | null; liquiditySourceField?: string | null;
  priceChange24hPct: number | null; topPools: PoolData[]; poolComparison: PoolComparison | null;
  ohlcv: OhlcvCandle[]; holderData: HolderData | null; holderTrend: HolderTrend | null;
  tradeAnalysis: TradeAnalysis | null; tradeRowsSample?: unknown[];
  tradeSampleMetadata?: { pagesFetched: number; perPage: number; pageCap: number; sampleCapReached: boolean; cursorExhausted: boolean };
  recentTradeCount: number | null; securityInfo: Record<string, unknown> | null;
  categoryComparison: CategoryComparison | null; successfulEndpoints: string[];
  unavailableEndpoints: Array<{ endpoint: string; reason: string }>;
}
export interface TokenExtension { name: string; control: boolean; description: string; configuration?: Record<string, string | number | boolean | null>; }
export interface HookProgramInspection {
  programId: string; accountExists: boolean; executable: boolean | null; ownerProgram: string | null;
  upgradeAuthority: string | null; upgradeAuthorityKnown: boolean; lastDeployedSlot: number | null;
  note: string; sourceVerification: "not_attempted" | "unavailable" | "verified_source_available" | "unverified";
  sourceUrl?: string | null; sourceAnalysis?: string | null;
}
export interface AuthorityEvent { signature: string; slot: number; blockTime: number | null; instruction: string; authorityType: string | null; currentAuthority: string | null; newAuthority: string | null; }
export interface LargestAccountData { account: string; amount: string; percentageOfSupply: number | null; owner?: string | null; }
export interface OwnerConcentrationData { uniqueOwners: number; top10OwnerPercent: number | null; top20OwnerPercent?: number | null; source?: string; owners: Array<{ owner: string; amount: string; percentageOfSupply: number | null; tokenAccountCount: number | null }>; coverage: "complete_for_returned_accounts" | "partial" | "unavailable"; note: string; }
export interface SolanaData {
  validAddress: boolean; exists: boolean | null; mintVerified: boolean; ownerProgram: string | null;
  tokenProgram: "SPL Token" | "Token-2022" | "Unknown" | null; decimals: number | null;
  supplyRaw: string | null; supplyUi: string | null; mintAuthority: string | null; freezeAuthority: string | null;
  token2022DataLength: number | null; extensions: TokenExtension[]; transferHook: HookProgramInspection | null;
  largestAccounts: LargestAccountData[]; top10AccountConcentrationPct: number | null;
  ownerConcentration: OwnerConcentrationData | null; authorityEvents: AuthorityEvent[];
  authorityHistoryCoverage: "sampled" | "unavailable" | "not_applicable";
  authorityHistoryStatus?: "events_found" | "no_events_in_sample" | "history_incomplete" | "unavailable";
  authoritySignaturesSampled?: number;
  authorityHistorySource?: "Helius Parsed Events" | "Solana RPC parsed transactions" | null;
  authorityHistoryIncomplete?: boolean;
  authorityHistoryNote?: string | null; error: string | null;
}
export interface TransactionIntent { direction: "buy" | "sell"; amountUsd: number; poolAddress?: string | null; }
export interface TransactionQuote {
  provider: string; status: "quoted" | "unavailable"; inputMint: string; outputMint: string;
  inputAmountRaw: string | null; outputAmountRaw: string | null; priceImpactPct: number | null;
  routeLabels: string[]; routePlanCount: number; contextSlot: number | null; error: string | null;
  assumptions: string[];
}
export interface TransactionIntelligence {
  intent: TransactionIntent; status: "quoted" | "quote_unavailable" | "insufficient_data";
  riskLevel: "low" | "moderate" | "high" | "unknown"; reasons: string[];
  reserveRatioPct: number | null; quote: TransactionQuote | null;
  selectedPoolMatched: false; selectedPoolNote: string;
  quoteSweep?: Array<{ notionalUsd: number; status: "quoted" | "unavailable"; priceImpactPct: number | null; outputAmountRaw: string | null; routeLabels: string[]; error: string | null }>;
}
export interface RiskScenario { id: string; title: string; assumption: string; observedBaseline: string; stressedCondition: string; implication: string; status: "quantified_proxy" | "qualitative_only"; }
export interface AssessmentPolicy {
  minMarketEvidence: number; minLiquidityToMarketCapRatio: number; maxVolumeToLiquidityRatio: number;
  maxTop10HolderPercent: number; maxSinglePoolSharePercent: number; maxTopSenderVolumeSharePercent: number;
  maxPriceChange24hPct: number; requireMintVerified: boolean; blockPermanentDelegate: boolean;
  blockTransferHook: boolean; blockPausable: boolean;
}
export const DEFAULT_POLICY: AssessmentPolicy = {
  minMarketEvidence: 2, minLiquidityToMarketCapRatio: 0.005, maxVolumeToLiquidityRatio: 20,
  maxTop10HolderPercent: 80, maxSinglePoolSharePercent: 90, maxTopSenderVolumeSharePercent: 60,
  maxPriceChange24hPct: 100, requireMintVerified: true, blockPermanentDelegate: false,
  blockTransferHook: false, blockPausable: false,
};
export interface ResearchStep { id: string; reason: string; priority: "required" | "conditional"; status: "planned" | "completed" | "partial" | "skipped" | "unavailable" | "failed"; detail?: string; }
export interface Assessment {
  id: string; mintAddress: string; network: "solana"; assessedAt: string; status: "complete" | "partial";
  recommendation: "PROCEED WITH CAUTION" | "REQUEST MORE EVIDENCE" | "HIGH RISK SIGNALS" | "INSUFFICIENT DATA";
  riskLevel: "low" | "moderate" | "elevated" | "high" | "unknown"; indicatorScore: number | null;
  confidence: "low" | "medium" | "high"; summary: string; limitations: string[]; market: MarketData | null;
  solana: SolanaData; evidence: EvidenceItem[]; policy: AssessmentPolicy; researchPlan: string[];
  agentTrace: ResearchStep[]; policyViolations: string[];
  riskScoreBreakdown?: Array<{ indicator: string; points: number; detail: string; source: string }>;
  dataQuality: {
    marketEvidenceCount: number; sourcesSucceeded: string[]; sourcesFailed: string[]; coverage: number;
    capabilities?: Record<string, { status: "completed" | "partial" | "unavailable" | "not_applicable"; detail: string }>;
  };
  marketGraph?: MarketIntegrityGraph | null; transactionIntelligence?: TransactionIntelligence | null;
  blockchainIntelligence?: { family: BlockchainNetworkFamily; nativeReferenceModel: string; capabilities: BlockchainCapability[]; evidence: BlockchainEvidenceRecord[] };
  riskScenarios?: RiskScenario[]; nextEvidenceNeeded?: string[]; passportVersion?: "2.0";
}
export interface AgentMandate {
  id: string; agentName: string; principal: string; maxTransactionUsd: number;
  permittedDirections: Array<"buy" | "sell">; permittedAssets: string[]; permittedNetworks: string[];
  permittedCounterparties?: string[]; maxDailyTransactionUsd?: number;
  expiresAt: string; revoked: boolean; createdAt: string;
  lastCheck?: MandateCheck | null;
  actions?: Array<{ id: string; action: string; at: string; allowed: boolean; reasons: string[]; amountUsd?: number; mint?: string; direction?: "buy" | "sell"; counterparty?: string | null }>;
}
export interface MandateCheck {
  allowed: boolean; reasons: string[]; checkedAt: string; mandateId: string;
  proposedAmountUsd?: number; proposedMint?: string; proposedDirection?: "buy" | "sell"; proposedCounterparty?: string | null; dailySpendUsd?: number | null;
}
export interface CounterpartyPassport {
  address: string; observedAt: string; accountExists: boolean | null; oldestObservedTransaction: string | null;
  sampledTransactions: number; failedTransactions: number; successRatePct: number | null;
  uniqueCounterparties: number; counterparties: string[]; transferInstructionCount: number;
  coinGeckoBalances: { status: "available" | "unavailable"; endpoint: string; tokenCount: number | null; data: unknown | null; reason?: string };
  coinGeckoActivity: {
    transfersStatus: "available" | "unavailable"; transferCount: number; deduplicatedTransferCount?: number; transferPagesFetched: number; transferSampleCapReached: boolean;
    tradesStatus: "available" | "unavailable"; tradeCount: number; deduplicatedTradeCount?: number; tradePagesFetched: number; tradeSampleCapReached: boolean;
    pnlStatus: "available" | "unavailable"; pnlData: unknown | null;
    behavior?: { transferRowsWithDirection: number; distinctTransferCounterparties: number; repeatedTransferCounterparties: number; largestCounterpartyTransferSharePct: number | null; buyTrades: number; sellTrades: number; unknownSideTrades: number; buyVolumeUsd: number | null; sellVolumeUsd: number | null; buySellVolumeRatio: number | null; buyUsdCoverageCount: number; sellUsdCoverageCount: number; repeatedTradeCounterparties: number; anomalousTradeCount: number; oldestObservedActivityAt: string | null; newestObservedActivityAt: string | null; combinedDistinctObservedCounterparties: number; sampleOnly: true };
    pnlMetrics?: Array<{ key: string; value: number; unit: "usd" | "percent" | "unknown" }>;
    endpointErrors: Array<{ endpoint: string; reason: string }>;
  };
  relationshipGraph?: { nodes: Array<{ id: string; type: "wallet" | "counterparty"; activityCount: number }>; edges: Array<{ from: string; to: string; type: "transfer" | "trade"; count: number }>; sampleOnly: true };
  limitations: string[];
}
export interface RecipientReadiness {
  wallet: string; mint: string; accountExists: boolean; tokenAccountCount: number;
  tokenAccounts: Array<{ address: string; amount: string; state: string }>;
  hasFrozenAccount: boolean; readiness: "ready_observed" | "attention" | "unknown";
  mintVerified?: boolean; tokenProgram?: "SPL Token" | "Token-2022" | "Unknown";
  nonTransferable?: boolean; transferHookConfigured?: boolean; transferFeeConfigured?: boolean;
  permanentDelegateConfigured?: boolean; defaultAccountState?: string | null;
  checks: string[]; limitations: string[];
}
export interface TransactionTruthRecord {
  id: string; signature: string; observedAt: string; agreementReference: string | null; assessmentId: string | null;
  expectedNetwork: "solana"; mint: string; expectedRecipient: string; expectedSource?: string | null; signers: string[];
  expectedMinimumAmount: string; actualRecipientAmount: string | null; actualSourceAmount?: string | null; sourceMatched?: boolean | null; recipientMatched: boolean | null;
  mintMatched: boolean | null; amountMatched: boolean | null; transactionSucceeded: boolean;
  confirmationStatus: string | null; outcome: "matched" | "deviation" | "failed" | "incomplete";
  agreementVerification?: { status: "not_provided" | "verified" | "invalid"; dealId: string | null; signer: string | null; signerObserved?: boolean | null; signatureBase58?: string | null; termsHash?: string | null; termsMatched: boolean; reason: string };
  failureCategory: string | null; evidence: Record<string, unknown>; blockchainEvidence?: BlockchainEvidenceRecord; note: string;
}
