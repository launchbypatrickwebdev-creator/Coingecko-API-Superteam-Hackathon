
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
  };
  portfolio: {
    status: "available" | "unavailable";
    holdingsCount: number | null;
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
    pnl: { realizedUsd: number | null; unrealizedUsd: number | null; raw: unknown | null };
    feed: WalletActivityItem[];
  };
  counterparties: WalletCounterparty[];
  relationshipGraph: WalletGraph;
  riskIndicators: WalletRiskIndicator[];
  endpointChecks: WalletEndpointCheck[];
  coverage: { score: number; label: "high" | "moderate" | "low"; successfulEndpoints: number; totalEndpoints: number; notes: string[] };
  limitations: string[];
}
