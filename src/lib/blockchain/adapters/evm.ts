import type { EvmAccountEvidence } from "../types";

const NETWORKS: Record<string, { chainId: string; env: string; label: string }> = {
  eth: { chainId: "0x1", env: "ETHEREUM_RPC_URL", label: "Ethereum" },
  base: { chainId: "0x2105", env: "BASE_RPC_URL", label: "Base" },
  bsc: { chainId: "0x38", env: "BSC_RPC_URL", label: "BNB Smart Chain" },
  polygon_pos: { chainId: "0x89", env: "POLYGON_RPC_URL", label: "Polygon" },
  arbitrum: { chainId: "0xa4b1", env: "ARBITRUM_RPC_URL", label: "Arbitrum One" },
  optimism: { chainId: "0xa", env: "OPTIMISM_RPC_URL", label: "Optimism" },
  avax: { chainId: "0xa86a", env: "AVALANCHE_CCHAIN_RPC_URL", label: "Avalanche C-Chain" },
};

const APPROVAL_TOPIC = "0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925";
const APPROVAL_FOR_ALL_TOPIC = "0x17307eab39ab6107e8899845ad3d59bd9653f200f220920489ca2b5937696c31";
const MAX_UINT256 = (1n << 256n) - 1n;
const ZERO_ADDRESS = `0x${"0".repeat(40)}`;

export interface EvmAuthorizationObservation {
  kind: "erc20_allowance" | "erc721_token_approval" | "erc721_operator_approval";
  tokenContract: string;
  spender: string;
  eventValueRaw: string | null;
  currentValueRaw: string | null;
  currentState: "active" | "revoked_or_zero" | "unknown";
  unlimited: boolean;
  transactionHash: string;
  blockNumber: string;
  logIndex: string | null;
  observedAt: string;
}

async function rpc(url: string, method: string, params: unknown[]) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(12_000),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`RPC HTTP ${response.status}`);
  const payload = await response.json() as { result?: unknown; error?: { message?: string; code?: number } };
  if (payload.error) throw new Error(payload.error.message || `RPC error ${payload.error.code ?? "unknown"}`);
  return payload.result;
}

function topicAddress(topic: unknown): string | null {
  if (typeof topic !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(topic)) return null;
  return `0x${topic.slice(-40)}`.toLowerCase();
}
function paddedAddress(address: string): string { return address.toLowerCase().replace(/^0x/, "").padStart(64, "0"); }
function asBigInt(value: unknown): bigint | null {
  if (typeof value !== "string" || !/^0x[0-9a-fA-F]+$/.test(value)) return null;
  try { return BigInt(value); } catch { return null; }
}

async function inspectRecentAuthorizations(url: string, address: string, blockTag: string) {
  const latest = asBigInt(blockTag) ?? 0n;
  const configuredWindow = Number(process.env.EVM_AUTHORIZATION_SCAN_BLOCKS ?? 2000);
  const windowSize = Number.isFinite(configuredWindow) ? Math.max(100, Math.min(5000, Math.floor(configuredWindow))) : 2000;
  const fromBlock = latest > BigInt(windowSize) ? latest - BigInt(windowSize) : 0n;
  const fromBlockTag = `0x${fromBlock.toString(16)}`;
  const ownerTopic = `0x${paddedAddress(address)}`;
  try {
    const rawLogs = await rpc(url, "eth_getLogs", [{
      fromBlock: fromBlockTag,
      toBlock: blockTag,
      topics: [[APPROVAL_TOPIC, APPROVAL_FOR_ALL_TOPIC], ownerTopic],
    }]);
    if (!Array.isArray(rawLogs)) throw new Error("eth_getLogs returned an unrecognised response.");
    const logs = rawLogs as any[];
    const sampleCapReached = logs.length >= 100;
    const boundedLogs = logs.slice(-100);
    const latestByPair = new Map<string, any>();
    for (const log of boundedLogs) {
      const topics: unknown[] = Array.isArray(log?.topics) ? log.topics : [];
      const topic0 = String(topics[0] ?? "").toLowerCase();
      const spender = topicAddress(topics[2]);
      const tokenContract = typeof log?.address === "string" ? log.address.toLowerCase() : null;
      if (!spender || !tokenContract) continue;
      const kind = topic0 === APPROVAL_TOPIC
        ? (topics.length >= 4 && (!log.data || log.data === "0x" || log.data === "0x0") ? "erc721_token_approval" : "erc20_allowance")
        : topic0 === APPROVAL_FOR_ALL_TOPIC ? "erc721_operator_approval" : null;
      if (!kind) continue;
      const key = `${kind}:${tokenContract}:${spender}:${kind === "erc721_token_approval" ? String(topics[3] ?? "") : ""}`;
      latestByPair.set(key, { log, kind, spender, tokenContract, topics });
    }

    const authorizationCandidates = [...latestByPair.values()]
      .sort((a, b) => Number.parseInt(String(b.log.blockNumber ?? "0x0"), 16) - Number.parseInt(String(a.log.blockNumber ?? "0x0"), 16))
      .slice(0, 20);
    const currentStateSampleCapReached = latestByPair.size > authorizationCandidates.length;
    const authorizations: EvmAuthorizationObservation[] = [];
    for (let offset = 0; offset < authorizationCandidates.length; offset += 5) {
      const batch = await Promise.all(authorizationCandidates.slice(offset, offset + 5).map(async ({ log, kind, spender, tokenContract, topics }) => {
        let currentValueRaw: string | null = null;
        let currentState: EvmAuthorizationObservation["currentState"] = "unknown";
        let unlimited = false;
        try {
          let callData = "";
          if (kind === "erc20_allowance") callData = `0xdd62ed3e${paddedAddress(address)}${paddedAddress(spender)}`;
          else if (kind === "erc721_operator_approval") callData = `0xe985e9c5${paddedAddress(address)}${paddedAddress(spender)}`;
          else callData = `0x081812fc${String(topics[3] ?? "").replace(/^0x/, "").padStart(64, "0")}`;
          const state = await rpc(url, "eth_call", [{ to: tokenContract, data: callData }, blockTag]);
          if (typeof state === "string") {
            if (kind === "erc20_allowance") {
              const amount = asBigInt(state);
              if (amount !== null) {
                currentValueRaw = amount.toString();
                currentState = amount > 0n ? "active" : "revoked_or_zero";
                unlimited = amount === MAX_UINT256;
              }
            } else if (kind === "erc721_operator_approval") {
              const flag = asBigInt(state);
              if (flag !== null) {
                const isApproved = flag === 1n;
                currentValueRaw = String(isApproved);
                currentState = isApproved ? "active" : "revoked_or_zero";
              }
            } else {
              const approvedAddress = topicAddress(state);
              if (approvedAddress !== null) {
                currentValueRaw = approvedAddress;
                currentState = approvedAddress !== ZERO_ADDRESS ? "active" : "revoked_or_zero";
              }
            }
          }
        } catch { /* Keep the event observation and report current state as unknown. */ }
        return {
          kind, tokenContract, spender,
          eventValueRaw: kind === "erc20_allowance" ? (asBigInt(log.data)?.toString() ?? null) : kind === "erc721_token_approval" ? String(topics[3] ?? "") : String(log.data ?? ""),
          currentValueRaw, currentState, unlimited,
          transactionHash: String(log.transactionHash ?? ""), blockNumber: String(log.blockNumber ?? ""),
          logIndex: typeof log.logIndex === "string" ? log.logIndex : null,
          observedAt: new Date().toISOString(),
        } satisfies EvmAuthorizationObservation;
      }));
      authorizations.push(...batch);
    }
    return {
      status: "partial" as const, fromBlock: fromBlockTag, toBlock: blockTag,
      returnedLogs: logs.length, sampleCapReached, currentStateSampleCapReached, authorizations,
      reason: sampleCapReached ? "Approval log results reached the 100-record display cap; additional records may exist. Only the most recent 100 were retained." : null,
    };
  } catch (error) {
    return {
      status: "unavailable" as const, fromBlock: fromBlockTag, toBlock: blockTag,
      returnedLogs: 0, sampleCapReached: false, currentStateSampleCapReached: false, authorizations: [] as EvmAuthorizationObservation[],
      reason: error instanceof Error ? error.message : "Approval log scan failed.",
    };
  }
}

export async function inspectEvmAccount(address: string, networkId: string): Promise<EvmAccountEvidence> {
  const network = NETWORKS[networkId];
  if (!network) throw new Error(`No EVM adapter is registered for ${networkId}.`);
  const url = process.env[network.env]?.trim();
  const observedAt = new Date().toISOString();
  const unavailableCapabilities = [
    { id: "account_state", label: "Account state", status: "unavailable" as const, source: "EVM JSON-RPC", detail: "RPC endpoint is not configured." },
    { id: "transaction_history", label: "Historical transactions", status: "unavailable" as const, source: null, detail: "Requires an indexed history provider; a standard RPC node does not provide address-wide history." },
    { id: "token_balances", label: "Token balances", status: "unavailable" as const, source: null, detail: "Requires token indexer or bounded contract-log reconstruction." },
    { id: "authorization_monitoring", label: "Token approvals", status: "unavailable" as const, source: null, detail: "Configure an RPC endpoint to inspect recent Approval and ApprovalForAll events." },
  ];
  if (!url) return {
    network: networkId, rpcConfigured: false, rpcStatus: "not_configured", chainId: null, blockNumber: null,
    nativeBalanceWei: null, transactionCount: null, contractCodePresent: null, accountStateObserved: null,
    source: "EVM JSON-RPC (not configured)", observedAt, capabilities: unavailableCapabilities,
    authorizations: [], authorizationScan: { status: "unavailable", fromBlock: null, toBlock: null, returnedLogs: 0, sampleCapReached: false, currentStateSampleCapReached: false, reason: `${network.env} is not configured.` },
    raw: null, reason: `${network.env} is not configured. CoinGecko indexed evidence remains separate.`,
  };
  try {
    const chainId = await rpc(url, "eth_chainId", []);
    if (String(chainId).toLowerCase() !== network.chainId) {
      throw new Error(`Configured endpoint returned chain ID ${String(chainId)}; expected ${network.chainId} for ${network.label}.`);
    }
    const blockNumber = await rpc(url, "eth_blockNumber", []);
    const blockTag = String(blockNumber);
    const [balance, nonce, code] = await Promise.all([
      rpc(url, "eth_getBalance", [address, blockTag]),
      rpc(url, "eth_getTransactionCount", [address, blockTag]),
      rpc(url, "eth_getCode", [address, blockTag]),
    ]);
    const authorizationScan = await inspectRecentAuthorizations(url, address, blockTag);
    const nativeBalanceWei = String(balance);
    const nonceValue = asBigInt(nonce);
    const transactionCount = nonceValue !== null && nonceValue <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(nonceValue) : null;
    const contractCodePresent = typeof code === "string" && code !== "0x" && code !== "0x0";
    const accountStateObserved = BigInt(nativeBalanceWei) > 0n || (transactionCount !== null && transactionCount > 0) || contractCodePresent ? true : null;
    const capabilities = [
      { id: "account_state", label: "Account state", status: "completed" as const, source: "EVM JSON-RPC", detail: "Chain ID, pinned block, native balance, transaction count and contract code queried directly from the configured chain RPC." },
      { id: "transaction_history", label: "Historical transactions", status: "unavailable" as const, source: null, detail: "Standard JSON-RPC does not provide complete address-wide history; configure an indexer adapter." },
      { id: "token_balances", label: "Token balances", status: "unavailable" as const, source: null, detail: "ERC-20 holdings require indexed token transfers or a bounded contract registry; not inferred from native account state." },
      { id: "authorization_monitoring", label: "Wallet authorization monitoring", status: authorizationScan.status, source: "EVM JSON-RPC eth_getLogs + eth_call", detail: authorizationScan.status === "partial" ? `${authorizationScan.authorizations.length} current/historical approval observations decoded within blocks ${authorizationScan.fromBlock}–${authorizationScan.toBlock}; this is a bounded recent window, not a lifetime approval inventory.` : `Recent Approval/ApprovalForAll log scan unavailable: ${authorizationScan.reason ?? "unknown RPC error"}` },
    ];
    return {
      network: networkId, rpcConfigured: true, rpcStatus: "checked", chainId: String(chainId), blockNumber: String(blockNumber),
      nativeBalanceWei, transactionCount, contractCodePresent, accountStateObserved,
      source: "Configured EVM JSON-RPC", observedAt, capabilities,
      authorizations: authorizationScan.authorizations,
      authorizationScan: { status: authorizationScan.status, fromBlock: authorizationScan.fromBlock, toBlock: authorizationScan.toBlock, returnedLogs: authorizationScan.returnedLogs, sampleCapReached: authorizationScan.sampleCapReached, currentStateSampleCapReached: authorizationScan.currentStateSampleCapReached, reason: authorizationScan.reason },
      raw: { chainId, blockNumber, balance, nonce, code, authorizationLogCount: authorizationScan.returnedLogs },
    };
  } catch (error) {
    return {
      network: networkId, rpcConfigured: true, rpcStatus: "unavailable", chainId: null, blockNumber: null,
      nativeBalanceWei: null, transactionCount: null, contractCodePresent: null, accountStateObserved: null,
      source: "Configured EVM JSON-RPC", observedAt,
      capabilities: unavailableCapabilities.map(x => ({ ...x, detail: error instanceof Error ? error.message : "RPC request failed." })),
      authorizations: [], authorizationScan: { status: "unavailable", fromBlock: null, toBlock: null, returnedLogs: 0, sampleCapReached: false, currentStateSampleCapReached: false, reason: error instanceof Error ? error.message : "RPC request failed." },
      raw: null, reason: error instanceof Error ? error.message : "RPC request failed.",
    };
  }
}
