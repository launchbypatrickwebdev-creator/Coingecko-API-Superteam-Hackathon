import type { BlockchainNetworkFamily, BlockchainEvidenceStatus } from "./types";

export interface BlockchainNetworkDefinition {
  id: string;
  label: string;
  family: BlockchainNetworkFamily;
  phase: 1 | 2 | 3;
  adapter: string;
  status: "active" | "configuration_required" | "planned";
  nativeReference: "signature_slot" | "transaction_hash_block" | "transaction_id_height" | "ledger_index" | "transaction_id_ledger" | "chain_native";
  explorer: string;
  note: string;
}

export const BLOCKCHAIN_NETWORK_CATALOG: BlockchainNetworkDefinition[] = [
  { id: "solana", label: "Solana", family: "solana", phase: 1, adapter: "solana_adapter", status: "active", nativeReference: "signature_slot", explorer: "https://solscan.io/", note: "Existing Solana RPC, Helius and optional Bitquery evidence paths." },
  { id: "eth", label: "Ethereum", family: "evm", phase: 1, adapter: "evm_adapter", status: "configuration_required", nativeReference: "transaction_hash_block", explorer: "https://etherscan.io/", note: "Direct JSON-RPC account-state checks; indexed history and token/approval reconstruction remain separate capabilities." },
  { id: "base", label: "Base", family: "evm", phase: 1, adapter: "evm_adapter", status: "configuration_required", nativeReference: "transaction_hash_block", explorer: "https://basescan.org/", note: "Direct JSON-RPC account-state checks; indexed history and token/approval reconstruction remain separate capabilities." },
  { id: "bsc", label: "BNB Smart Chain", family: "evm", phase: 1, adapter: "evm_adapter", status: "configuration_required", nativeReference: "transaction_hash_block", explorer: "https://bscscan.com/", note: "Direct JSON-RPC account-state checks; indexed history and token/approval reconstruction remain separate capabilities." },
  { id: "polygon_pos", label: "Polygon", family: "evm", phase: 1, adapter: "evm_adapter", status: "configuration_required", nativeReference: "transaction_hash_block", explorer: "https://polygonscan.com/", note: "Direct JSON-RPC account-state checks; indexed history and token/approval reconstruction remain separate capabilities." },
  { id: "arbitrum", label: "Arbitrum One", family: "evm", phase: 1, adapter: "evm_adapter", status: "configuration_required", nativeReference: "transaction_hash_block", explorer: "https://arbiscan.io/", note: "Direct JSON-RPC account-state checks; indexed history and token/approval reconstruction remain separate capabilities." },
  { id: "optimism", label: "Optimism", family: "evm", phase: 1, adapter: "evm_adapter", status: "configuration_required", nativeReference: "transaction_hash_block", explorer: "https://optimistic.etherscan.io/", note: "Direct JSON-RPC account-state checks; indexed history and token/approval reconstruction remain separate capabilities." },
  { id: "avax", label: "Avalanche C-Chain", family: "evm", phase: 1, adapter: "evm_adapter", status: "configuration_required", nativeReference: "transaction_hash_block", explorer: "https://snowtrace.io/", note: "Direct JSON-RPC account-state checks; indexed history and token/approval reconstruction remain separate capabilities." },
  { id: "bitcoin", label: "Bitcoin", family: "utxo", phase: 2, adapter: "bitcoin_adapter", status: "active", nativeReference: "transaction_id_height", explorer: "https://mempool.space/", note: "Read-only Esplora adapter returns address balance and a bounded recent transaction sample; full UTXO spend-graph analysis remains unavailable." },
  { id: "xrpl", label: "XRP Ledger", family: "account_based", phase: 2, adapter: "xrpl_adapter", status: "active", nativeReference: "transaction_id_ledger", explorer: "https://livenet.xrpl.org/", note: "Read-only XRPL JSON-RPC adapter checks validated account state and a bounded account_tx sample." },
  { id: "tron", label: "TRON", family: "account_based", phase: 2, adapter: "tron_adapter", status: "active", nativeReference: "transaction_hash_block", explorer: "https://tronscan.org/", note: "Read-only TronGrid adapter checks account/TRX, returned TRC-20 rows and bounded recent transactions; permission history remains unavailable." },
  { id: "ton", label: "TON", family: "account_based", phase: 2, adapter: "ton_adapter", status: "active", nativeReference: "chain_native", explorer: "https://tonscan.org/", note: "Read-only TON Center adapter checks account information and a bounded recent transaction sample; message/trace decoding remains unavailable." },
  { id: "sui", label: "Sui", family: "account_based", phase: 3, adapter: "sui_adapter", status: "active", nativeReference: "chain_native", explorer: "https://suiscan.xyz/", note: "Read-only Sui adapter retrieves coin balances and bounded FromOrTo transaction blocks; object ownership/programmable transaction decoding remains partial." },
  { id: "aptos", label: "Aptos", family: "account_based", phase: 3, adapter: "aptos_adapter", status: "active", nativeReference: "transaction_id_height", explorer: "https://explorer.aptoslabs.com/", note: "Read-only Aptos REST + Indexer adapter retrieves unified current Fungible Asset and legacy Coin balances, account state and bounded account transactions; full historical transaction decoding remains partial." },
  { id: "near", label: "NEAR", family: "account_based", phase: 3, adapter: "near_adapter", status: "active", nativeReference: "transaction_id_height", explorer: "https://nearblocks.io/", note: "Read-only NEAR RPC account-state adapter; indexed transaction history requires optional NEARBlocks configuration." },
  { id: "cosmos", label: "Cosmos ecosystem", family: "cosmos_sdk", phase: 3, adapter: "cosmos_adapter", status: "configuration_required", nativeReference: "transaction_hash_block", explorer: "https://www.mintscan.io/", note: "Read-only Cosmos SDK REST adapter requires one explicitly configured chain endpoint; denom metadata, IBC and module decoding remain chain-specific." },
];

export function getNetworkCapabilityStatus(networkId: string): { status: BlockchainEvidenceStatus; detail: string } {
  const network = BLOCKCHAIN_NETWORK_CATALOG.find(item => item.id === networkId);
  if (!network) return { status: "unavailable", detail: "Network is not registered." };
  if (network.status === "planned") return { status: "planned", detail: network.note };
  if (network.id === "solana") return { status: "completed", detail: "Existing Solana RPC adapter is active; Helius/Bitquery enrichments depend on credentials and provider availability." };
  const envByNetwork: Record<string, string> = {
    eth: "ETHEREUM_RPC_URL", base: "BASE_RPC_URL", bsc: "BSC_RPC_URL", polygon_pos: "POLYGON_RPC_URL",
    arbitrum: "ARBITRUM_RPC_URL", optimism: "OPTIMISM_RPC_URL", avax: "AVALANCHE_CCHAIN_RPC_URL",
    bitcoin: "BITCOIN_ESPLORA_API_URL", xrpl: "XRPL_RPC_URL", tron: "TRON_API_URL",
    ton: "TON_API_URL", sui: "SUI_RPC_URL", aptos: "APTOS_REST_URL", near: "NEAR_RPC_URL",
    cosmos: "COSMOS_REST_URL",
  };
  const env = envByNetwork[networkId];
  const configured = Boolean(env && process.env[env]?.trim());
  const hasPublicDefault = ["bitcoin", "xrpl", "tron", "ton", "sui", "aptos", "near"].includes(networkId);
  if (networkId === "cosmos" && !configured) {
    return { status: "unavailable", detail: "COSMOS_REST_URL is required. Cosmos is an ecosystem, so a specific chain endpoint must be selected; no universal endpoint is assumed." };
  }
  if (configured || hasPublicDefault) {
    const endpoint = configured ? `configured via ${env}` : "using a public default endpoint (may be rate-limited or unavailable)";
    return { status: "partial", detail: `${network.note} Read-only wallet adapter is implemented and ${endpoint}. Live connectivity is checked when an investigation is run; token/contract decoding, authorization monitoring and complete history are not implied.` };
  }
  return { status: "unavailable", detail: `${env ?? "Provider endpoint"} is not configured.` };
}
