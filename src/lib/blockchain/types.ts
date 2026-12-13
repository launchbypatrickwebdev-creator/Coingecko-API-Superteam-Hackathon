export type BlockchainEvidenceStatus = "completed" | "partial" | "unavailable" | "not_applicable" | "planned";
export type BlockchainNetworkFamily = "solana" | "evm" | "utxo" | "account_based" | "cosmos_sdk";

/** Common envelope. Native identifiers and raw provider payloads remain intact. */
export interface BlockchainEvidenceRecord {
  id: string;
  network: string;
  family: BlockchainNetworkFamily;
  subject: string;
  subjectType: "wallet" | "token" | "transaction" | "pool" | "contract";
  evidenceType: string;
  source: string;
  sourceKind: "rpc" | "indexer" | "parsed_provider" | "explorer_reference";
  observedAt: string;
  nativeReference: { transactionHash?: string; signature?: string; blockNumber?: string; slot?: number; ledgerIndex?: number; height?: number; transactionId?: string; nativeFields?: Record<string, string | number> };
  verification: "rpc_observed" | "provider_reported" | "cross_checked" | "unverified";
  status: BlockchainEvidenceStatus;
  raw: unknown;
  limitations: string[];
}

export interface BlockchainCapability {
  id: string;
  label: string;
  status: BlockchainEvidenceStatus;
  source: string | null;
  detail: string;
}

export interface EvmAccountEvidence {
  network: string;
  rpcConfigured: boolean;
  rpcStatus: "checked" | "unavailable" | "not_configured";
  chainId: string | null;
  blockNumber: string | null;
  nativeBalanceWei: string | null;
  transactionCount: number | null;
  contractCodePresent: boolean | null;
  accountStateObserved: boolean | null;
  source: string;
  observedAt: string;
  capabilities: BlockchainCapability[];
  authorizations: Array<{ kind: "erc20_allowance" | "erc721_token_approval" | "erc721_operator_approval"; tokenContract: string; spender: string; eventValueRaw: string | null; currentValueRaw: string | null; currentState: "active" | "revoked_or_zero" | "unknown"; unlimited: boolean; transactionHash: string; blockNumber: string; logIndex: string | null; observedAt: string }>;
  authorizationScan: { status: "partial" | "unavailable"; fromBlock: string | null; toBlock: string | null; returnedLogs: number; sampleCapReached: boolean; currentStateSampleCapReached: boolean; reason: string | null };
  raw: Record<string, unknown> | null;
  reason?: string;
}
