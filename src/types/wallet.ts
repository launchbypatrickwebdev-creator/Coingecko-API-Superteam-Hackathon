import type { BlockchainCapability, BlockchainEvidenceRecord, BlockchainNetworkFamily } from "@/lib/blockchain/types";

export type WalletNetworkFamily = "solana" | "evm";
export interface WalletNetwork {
  id: string;
  label: string;
  family: WalletNetworkFamily;
  explorer: string;
}
export interface WalletHolding {
  network: string;
  address: string;
  name: string | null;
  symbol: string | null;
  tokenType: string | null;
  balance: string | null;
  priceUsd: number | null;
  valueUsd: number | null;
  reserveUsd: number | null;
  sharePct: number | null;
}
export interface WalletActivityItem {
  id: string;
  kind: "buy" | "sell" | "transfer_in" | "transfer_out" | "unknown";
  timestamp: string | null;
  token: string | null;
  symbol: string | null;
  amount: string | null;
  volumeUsd: number | null;
  counterparty: string | null;
  transactionHash: string | null;
  poolAddress: string | null;
  anomalous: boolean;
}
export interface WalletCounterparty {
  address: string;
  transferCount: number;
  tradeCount: number;
  totalObservations: number;
  lastSeen: string | null;
  sharedTokenAddresses: string[];
  sharedPoolAddresses: string[];
}
export interface WalletGraph {
  nodes: Array<{ id: string; type: "wallet" | "counterparty" | "asset" | "pool" | "transaction"; activityCount: number }>;
  edges: Array<{ from: string; to: string; type: "transfer" | "trade" | "holds" | "traded_in" | "observed_transaction"; count: number }>;
  sampleOnly: true;
}
export interface WalletEndpointCheck {
  endpoint: string;
  status: "available" | "unavailable";
  dataStatus?: "records_returned" | "request_succeeded_no_records" | "required_fields_missing" | "request_failed";
  rows?: number;
  pagesFetched?: number;
  sampleCapReached?: boolean;
  critical?: boolean;
  reason?: string;
}
export interface WalletRiskIndicator {
  id: string;
  level: "info" | "low" | "moderate" | "high";
  title: string;
  finding: string;
  evidence: string[];
}
export interface WalletInvestigation {
  schemaVersion: "1.0";
  address: string;
  network: WalletNetwork;
  observedAt: string;
  account: {
    exists: boolean | null;
    rpcStatus: "checked" | "not_applicable" | "unavailable";
    sampledTransactions: number;
    uniqueObservedTransactions: number | null;
    failedTransactions: number | null;
    successRatePct: number | null;
    oldestObservedActivityAt: string | null;
    newestObservedActivityAt: string | null;
    transactionSampleCap: number;
    evmRpc?: { status: "checked" | "unavailable" | "not_configured"; chainId: string | null; blockNumber: string | null; nativeBalanceWei: string | null; transactionCount: number | null; contractCodePresent: boolean | null; accountStateObserved: boolean | null; source: string; observedAt: string; reason?: string; authorizations: Array<{ kind: "erc20_allowance" | "erc721_token_approval" | "erc721_operator_approval"; tokenContract: string; spender: string; eventValueRaw: string | null; currentValueRaw: string | null; currentState: "active" | "revoked_or_zero" | "unknown"; unlimited: boolean; transactionHash: string; blockNumber: string; logIndex: string | null; observedAt: string }>; authorizationScan: { status: "partial" | "unavailable"; fromBlock: string | null; toBlock: string | null; returnedLogs: number; sampleCapReached: boolean; currentStateSampleCapReached: boolean; reason: string | null } };
  };
  portfolio: {
    status: "available" | "unavailable";
    holdingsCount: number | null;
    pricedHoldingsCount: number;
    sampleCapReached: boolean;
    totalValueUsd: number | null;
    topHoldingSharePct: number | null;
    topFiveSharePct: number | null;
    lowReserveHoldingsCount: number;
    holdings: WalletHolding[];
    reason?: string;
  };
  activity: {
    transfersStatus: "available" | "unavailable";
    tradesStatus: "available" | "unavailable";
    pnlStatus: "available" | "unavailable";
    transferCount: number;
    tradeCount: number;
    transferPagesFetched: number;
    tradePagesFetched: number;
    transferSampleCapReached: boolean;
    tradeSampleCapReached: boolean;
    buyCount: number;
    sellCount: number;
    unknownTradeSideCount: number;
    buyVolumeUsd: number | null;
    sellVolumeUsd: number | null;
    buyUsdCoverageCount: number;
    sellUsdCoverageCount: number;
    repeatedTransferCounterparties: number;
    largestCounterpartyTransferSharePct: number | null;
    repeatedTradeCounterparties: number;
    repeatedTradeTokens: number;
    topTradedTokens: Array<{ address: string; tradeCount: number }>;
    tradeNotionalMedianUsd: number | null;
    largestTradeUsd: number | null;
    tradesPerObservedDay: number | null;
    anomalousTradeCount: number;
    oldestObservedActivityAt: string | null;
    newestObservedActivityAt: string | null;
    pnl: { realizedUsd: number | null; unrealizedUsd: number | null; realizedRaw: unknown; unrealizedRaw: unknown; source: "CoinGecko wallet PnL"; responseStatus: "provider_response" | "unavailable"; dataStatus: "usable_values_returned" | "response_missing_required_fields" | "request_failed"; raw: unknown | null };
    feed: WalletActivityItem[];
  };
  counterparties: WalletCounterparty[];
  relationshipGraph: WalletGraph;
  riskIndicators: WalletRiskIndicator[];
  endpointChecks: WalletEndpointCheck[];
  coverage: { score: number; label: "high" | "moderate" | "low"; successfulEndpoints: number; totalEndpoints: number; notes: string[] };
  limitations: string[];
  blockchainIntelligence: { family: BlockchainNetworkFamily; nativeReferenceModel: string; capabilities: BlockchainCapability[]; evidence: BlockchainEvidenceRecord[] };
}
