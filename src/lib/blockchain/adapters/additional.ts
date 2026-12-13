import type { BlockchainCapability, BlockchainEvidenceRecord, BlockchainNetworkFamily } from "../types";
import { createBlockchainEvidence } from "../evidence";

export type AdditionalNetworkId = "bitcoin" | "xrpl" | "tron" | "ton" | "sui" | "aptos" | "near" | "cosmos";

export interface AdditionalChainInvestigation {
  network: AdditionalNetworkId;
  networkContext?: string;
  address: string;
  observedAt: string;
  account: { status: "available" | "unavailable"; exists: boolean | null; nativeBalance: string | null; nativeAsset: string | null; sequenceOrNonce: string | number | null; source: string; raw: unknown | null; reason?: string };
  assets: { status: "available" | "unavailable"; rows: Array<{ assetId: string; symbol: string | null; balance: string | null; decimals: number | null; raw: unknown }>; source: string; reason?: string };
  transactions: { status: "available" | "unavailable"; rows: Array<{ id: string; heightOrBlock: string | number | null; timestamp: string | null; success: boolean | null; direction: string | null; raw: unknown }>; returned: number; sampleCap: number; source: string; reason?: string };
  capabilities: BlockchainCapability[];
  evidence: BlockchainEvidenceRecord[];
  limitations: string[];
}

const CONFIG: Record<AdditionalNetworkId, { label: string; family: BlockchainNetworkFamily; explorer: string; source: string; sourceKind: "rpc" | "indexer" }> = {
  bitcoin: { label: "Bitcoin", family: "utxo", explorer: "https://mempool.space/", source: "Esplora-compatible API", sourceKind: "indexer" },
  xrpl: { label: "XRP Ledger", family: "account_based", explorer: "https://livenet.xrpl.org/", source: "XRP Ledger JSON-RPC", sourceKind: "rpc" },
  tron: { label: "TRON", family: "account_based", explorer: "https://tronscan.org/#/address/", source: "TronGrid API", sourceKind: "indexer" },
  ton: { label: "TON", family: "account_based", explorer: "https://tonscan.org/address/", source: "TON Center API", sourceKind: "indexer" },
  sui: { label: "Sui", family: "account_based", explorer: "https://suiscan.xyz/mainnet/account/", source: "Sui JSON-RPC", sourceKind: "rpc" },
  aptos: { label: "Aptos", family: "account_based", explorer: "https://explorer.aptoslabs.com/account/", source: "Aptos REST API", sourceKind: "indexer" },
  near: { label: "NEAR", family: "account_based", explorer: "https://nearblocks.io/address/", source: "NEAR JSON-RPC", sourceKind: "rpc" },
  cosmos: { label: "Cosmos ecosystem", family: "cosmos_sdk", explorer: "https://www.mintscan.io/", source: "Configured Cosmos SDK REST endpoint", sourceKind: "indexer" },
};

const CAP = 25;
const TIMEOUT = 12_000;
type Obj = Record<string, any>;

async function getJson(url: string, headers: Record<string, string> = {}): Promise<any> {
  const response = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT) });
  if (!response.ok) throw new Error(`HTTP ${response.status} from ${new URL(url).host}`);
  return response.json();
}
async function postJson(url: string, body: unknown, headers: Record<string, string> = {}): Promise<any> {
  const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), cache: "no-store", signal: AbortSignal.timeout(TIMEOUT) });
  if (!response.ok) throw new Error(`HTTP ${response.status} from ${new URL(url).host}`);
  const payload = await response.json();
  if (payload?.error) throw new Error(String(payload.error.message ?? payload.error));
  return payload?.result ?? payload;
}
function asString(v: unknown): string | null { return typeof v === "string" || typeof v === "number" ? String(v) : null; }
function formatUnits(rawValue: string | number | bigint, decimals: number): string {
  const raw = BigInt(String(rawValue));
  const scale = 10n ** BigInt(decimals);
  const whole = raw / scale;
  const fraction = raw % scale;
  return decimals ? `${whole}.${fraction.toString().padStart(decimals, "0").replace(/0+$/, "") || "0"}` : whole.toString();
}
function isoSeconds(v: unknown): string | null {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? new Date(n * 1000).toISOString() : null;
}
function validate(network: AdditionalNetworkId, address: string) {
  const patterns: Record<AdditionalNetworkId, RegExp> = {
    bitcoin: /^(bc1[023456789acdefghjklmnpqrstuvwxyz]{11,71}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/,
    xrpl: /^r[1-9A-HJ-NP-Za-km-z]{24,34}$/,
    tron: /^T[1-9A-HJ-NP-Za-km-z]{33}$/,
    ton: /^(?:-?\d+:[0-9a-fA-F]{64}|[A-Za-z0-9_-]{40,60})$/,
    sui: /^0x[0-9a-fA-F]{64}$/,
    aptos: /^0x[0-9a-fA-F]{1,64}$/,
    near: /^(?:[a-z0-9._-]{2,64}|[0-9a-f]{64})$/,
    cosmos: /^[a-z0-9]{2,20}1[0-9a-z]{20,100}$/,
  };
  if (!patterns[network].test(address)) throw new Error(`Enter a valid ${CONFIG[network].label} public address.`);
}
function capRows(rows: any[]) { return rows.slice(0, CAP); }

export async function inspectAdditionalChainWallet(network: AdditionalNetworkId, addressInput: string): Promise<AdditionalChainInvestigation> {
  const address = addressInput.trim();
  validate(network, address);
  const observedAt = new Date().toISOString();
  const config = CONFIG[network];
  let networkContext: string | undefined;
  let account: AdditionalChainInvestigation["account"] = { status: "unavailable", exists: null, nativeBalance: null, nativeAsset: null, sequenceOrNonce: null, source: config.source, raw: null };
  let assets: AdditionalChainInvestigation["assets"] = { status: "unavailable", rows: [], source: config.source };
  let transactions: AdditionalChainInvestigation["transactions"] = { status: "unavailable", rows: [], returned: 0, sampleCap: CAP, source: config.source };
  const limitations: string[] = [
    "This is a read-only public-address investigation. No private key, seed phrase, wallet connection or signature is requested.",
    `Transaction results are capped at ${CAP} records. A returned sample is not lifetime history or a complete chain scan.`,
    "Native asset quantities are not converted to USD without an independently configured pricing source.",
    "Address interactions do not establish real-world identity, common ownership, beneficial control, collusion or misconduct.",
    "Explorer URLs are provided for human cross-checking; explorer pages are not treated as the primary evidence source.",
  ];

  if (network === "bitcoin") {
    const base = (process.env.BITCOIN_ESPLORA_API_URL || "https://mempool.space/api").replace(/\/$/, "");
    const [stats, txs] = await Promise.allSettled([getJson(`${base}/address/${encodeURIComponent(address)}`), getJson(`${base}/address/${encodeURIComponent(address)}/txs`)]);
    if (stats.status === "fulfilled") {
      const chain = stats.value.chain_stats ?? {}, mempool = stats.value.mempool_stats ?? {};
      const funded = BigInt(String(chain.funded_txo_sum ?? 0)) + BigInt(String(mempool.funded_txo_sum ?? 0));
      const spent = BigInt(String(chain.spent_txo_sum ?? 0)) + BigInt(String(mempool.spent_txo_sum ?? 0));
      const balanceSats = funded - spent;
      account = { status: "available", exists: Number(chain.tx_count ?? 0) + Number(mempool.tx_count ?? 0) > 0, nativeBalance: formatUnits(balanceSats, 8), nativeAsset: "BTC", sequenceOrNonce: null, source: config.source, raw: stats.value };
      assets = { status: "available", rows: [{ assetId: "bitcoin:native:BTC", symbol: "BTC", balance: account.nativeBalance, decimals: 8, raw: { fundedSats: funded.toString(), spentSats: spent.toString() } }], source: config.source };
    } else account = { ...account, reason: errorText(stats.reason) };
    if (txs.status === "fulfilled" && Array.isArray(txs.value)) transactions = { status: "available", rows: capRows(txs.value).map((tx: Obj) => ({ id: String(tx.txid), heightOrBlock: tx.status?.block_height ?? null, timestamp: isoSeconds(tx.status?.block_time), success: tx.status?.confirmed === true ? true : null, direction: null, raw: tx })), returned: txs.value.length, sampleCap: CAP, source: config.source };
    else transactions.reason = txs.status === "rejected" ? errorText(txs.reason) : "Unexpected Esplora transaction response.";
  }

  if (network === "xrpl") {
    const url = process.env.XRPL_RPC_URL || "https://xrplcluster.com/";
    const [info, history] = await Promise.allSettled([
      postJson(url, { method: "account_info", params: [{ account: address, ledger_index: "validated", strict: true }] }),
      postJson(url, { method: "account_tx", params: [{ account: address, ledger_index_min: -1, ledger_index_max: -1, limit: CAP, forward: false }] }),
    ]);
    if (info.status === "fulfilled") {
      const data = info.value.account_data ?? info.value;
      account = { status: "available", exists: true, nativeBalance: formatUnits(String(data.Balance ?? "0"), 6), nativeAsset: "XRP", sequenceOrNonce: data.Sequence ?? null, source: config.source, raw: info.value };
      assets = { status: "available", rows: [{ assetId: "xrpl:native:XRP", symbol: "XRP", balance: account.nativeBalance, decimals: 6, raw: data }], source: config.source };
    } else account.reason = errorText(info.reason);
    if (history.status === "fulfilled") {
      const rows = history.value.transactions ?? [];
      transactions = { status: "available", rows: capRows(rows).map((entry: Obj) => ({ id: String(entry.tx?.hash ?? entry.hash ?? ""), heightOrBlock: entry.tx?.ledger_index ?? entry.ledger_index ?? null, timestamp: isoSeconds(entry.tx?.date === undefined ? null : Number(entry.tx.date) + 946684800), success: entry.meta?.TransactionResult ? entry.meta.TransactionResult === "tesSUCCESS" : null, direction: null, raw: entry })), returned: rows.length, sampleCap: CAP, source: config.source };
    } else transactions.reason = errorText(history.reason);
  }

  if (network === "tron") {
    const base = (process.env.TRON_API_URL || "https://api.trongrid.io").replace(/\/$/, "");
    const headers: Record<string, string> = process.env.TRONGRID_API_KEY ? { "TRON-PRO-API-KEY": process.env.TRONGRID_API_KEY } : {};
    const [acct, txs] = await Promise.allSettled([
      getJson(`${base}/v1/accounts/${encodeURIComponent(address)}`, headers),
      getJson(`${base}/v1/accounts/${encodeURIComponent(address)}/transactions?limit=${CAP}&order_by=block_timestamp,desc`, headers),
    ]);
    if (acct.status === "fulfilled") {
      const data = acct.value.data?.[0] ?? null;
      account = { status: "available", exists: Boolean(data), nativeBalance: data ? String(Number(data.balance ?? 0) / 1e6) : "0", nativeAsset: "TRX", sequenceOrNonce: null, source: config.source, raw: data };
      const tokens = data?.trc20 ?? [];
      assets = { status: "available", rows: [{ assetId: "tron:native:TRX", symbol: "TRX", balance: account.nativeBalance, decimals: 6, raw: data }, ...tokens.slice(0, CAP).flatMap((row: Obj) => Object.entries(row).map(([contract, amount]) => ({ assetId: contract, symbol: null, balance: String(amount), decimals: null, raw: row })))], source: config.source };
    } else account.reason = errorText(acct.reason);
    if (txs.status === "fulfilled" && Array.isArray(txs.value.data)) transactions = { status: "available", rows: capRows(txs.value.data).map((tx: Obj) => ({ id: String(tx.txID ?? ""), heightOrBlock: tx.blockNumber ?? null, timestamp: typeof tx.block_timestamp === "number" ? new Date(tx.block_timestamp).toISOString() : null, success: tx.ret?.[0]?.contractRet ? tx.ret[0].contractRet === "SUCCESS" : null, direction: null, raw: tx })), returned: txs.value.data.length, sampleCap: CAP, source: config.source };
    else transactions.reason = txs.status === "rejected" ? errorText(txs.reason) : "Unexpected TronGrid transaction response.";
  }

  if (network === "ton") {
    const base = (process.env.TON_API_URL || "https://toncenter.com/api/v2").replace(/\/$/, "");
    const headers: Record<string, string> = process.env.TON_API_KEY ? { "X-API-Key": process.env.TON_API_KEY } : {};
    const [info, txs] = await Promise.allSettled([
      getJson(`${base}/getAddressInformation?address=${encodeURIComponent(address)}`, headers),
      getJson(`${base}/getTransactions?address=${encodeURIComponent(address)}&limit=${CAP}`, headers),
    ]);
    if (info.status === "fulfilled" && info.value.ok !== false) {
      const data = info.value.result ?? info.value;
      account = { status: "available", exists: typeof data.state === "string" ? !["uninit", "nonexist"].includes(data.state.toLowerCase()) : null, nativeBalance: formatUnits(String(data.balance ?? "0"), 9), nativeAsset: "TON", sequenceOrNonce: data.seqno ?? null, source: config.source, raw: data };
      assets = { status: "available", rows: [{ assetId: "ton:native:TON", symbol: "TON", balance: account.nativeBalance, decimals: 9, raw: data }], source: config.source };
    } else account.reason = info.status === "rejected" ? errorText(info.reason) : String(info.value?.error ?? "TON account lookup failed.");
    if (txs.status === "fulfilled" && txs.value.ok !== false) {
      const rows = txs.value.result ?? [];
      transactions = { status: "available", rows: capRows(rows).map((tx: Obj) => ({ id: String(tx.transaction_id?.hash ?? tx.hash ?? ""), heightOrBlock: tx.transaction_id?.lt ?? null, timestamp: isoSeconds(tx.utime), success: tx.compute?.success === true ? true : tx.compute?.success === false ? false : null, direction: null, raw: tx })), returned: rows.length, sampleCap: CAP, source: config.source };
    } else transactions.reason = txs.status === "rejected" ? errorText(txs.reason) : String(txs.value?.error ?? "TON transaction lookup failed.");
  }

  if (network === "sui") {
    const url = process.env.SUI_RPC_URL || "https://fullnode.mainnet.sui.io:443";
    const [bal, txs] = await Promise.allSettled([
      postJson(url, { jsonrpc: "2.0", id: 1, method: "suix_getAllBalances", params: [address] }),
      postJson(url, { jsonrpc: "2.0", id: 2, method: "suix_queryTransactionBlocks", params: [{ filter: { FromOrToAddress: address }, options: { showInput: true, showEffects: true }, limit: CAP, order: "descending" }] }),
    ]);
    if (bal.status === "fulfilled") {
      const rows = Array.isArray(bal.value) ? bal.value : [];
      const native = rows.find((row: Obj) => row.coinType === "0x2::sui::SUI");
      const nativeRaw = BigInt(String(native?.totalBalance ?? "0"));
      account = { status: "available", exists: rows.length ? true : null, nativeBalance: formatUnits(nativeRaw, 9), nativeAsset: "SUI", sequenceOrNonce: null, source: config.source, raw: rows };
      assets = { status: "available", rows: capRows(rows).map((row: Obj) => {
        const rawBalance = BigInt(String(row.totalBalance ?? "0"));
        const decimals = row.coinType === "0x2::sui::SUI" ? 9 : null;
        const balance = decimals === null ? rawBalance.toString() : `${rawBalance / 1_000_000_000n}.${(rawBalance % 1_000_000_000n).toString().padStart(9, "0")}`;
        return { assetId: String(row.coinType), symbol: row.coinType === "0x2::sui::SUI" ? "SUI" : null, balance, decimals, raw: row };
      }), source: config.source };
    } else account.reason = errorText(bal.reason);
    if (txs.status === "fulfilled") {
      const rows = txs.value.data ?? [];
      transactions = { status: "available", rows: capRows(rows).map((tx: Obj) => ({ id: String(tx.digest), heightOrBlock: tx.checkpoint ?? null, timestamp: tx.timestampMs ? new Date(Number(tx.timestampMs)).toISOString() : null, success: tx.effects?.status?.status === "success" ? true : tx.effects?.status?.status === "failure" ? false : null, direction: null, raw: tx })), returned: rows.length, sampleCap: CAP, source: config.source };
    } else transactions.reason = errorText(txs.reason);
  }

  if (network === "aptos") {
    const base = (process.env.APTOS_REST_URL || "https://fullnode.mainnet.aptoslabs.com/v1").replace(/\/$/, "");
    const indexerUrl = process.env.APTOS_INDEXER_URL || "https://api.mainnet.aptoslabs.com/v1/graphql";
    const [acct, txs, resources, indexedBalances] = await Promise.allSettled([
      getJson(`${base}/accounts/${encodeURIComponent(address)}`),
      getJson(`${base}/accounts/${encodeURIComponent(address)}/transactions?limit=${CAP}`),
      getJson(`${base}/accounts/${encodeURIComponent(address)}/resources`),
      (async () => {
        const response = await fetch(indexerUrl, {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({
            query: `query GetFungibleAssetBalances($address: String!, $limit: Int!) {
              current_fungible_asset_balances(
                where: { owner_address: { _eq: $address } }
                limit: $limit
                order_by: { amount: desc }
              ) {
                asset_type amount is_frozen is_primary last_transaction_timestamp
                last_transaction_version metadata { name symbol decimals icon_uri }
              }
            }`,
            variables: { address: `0x${address.toLowerCase().replace(/^0x/, "").padStart(64, "0")}`, limit: 100 },
          }),
          cache: "no-store", signal: AbortSignal.timeout(TIMEOUT),
        });
        const payload = await response.json().catch(() => null) as any;
        if (!response.ok || payload?.errors?.length) throw new Error(String(payload?.errors?.[0]?.message || `Aptos Indexer returned HTTP ${response.status}.`));
        return payload?.data?.current_fungible_asset_balances ?? [];
      })(),
    ]);
    if (acct.status === "fulfilled") {
      account = { status: "available", exists: true, nativeBalance: null, nativeAsset: "APT", sequenceOrNonce: acct.value.sequence_number ?? null, source: config.source, raw: acct.value };
    } else account.reason = errorText(acct.reason);
    if (indexedBalances.status === "fulfilled") {
      const rows = indexedBalances.value.map((row: Obj) => {
        const metadata = row.metadata ?? {};
        const decimals = Number.isFinite(Number(metadata.decimals)) ? Number(metadata.decimals) : null;
        const rawAmount = String(row.amount ?? "0");
        const balance = decimals === null ? rawAmount : formatUnits(rawAmount, decimals);
        const assetType = String(row.asset_type ?? "");
        return {
          assetId: assetType, symbol: asString(metadata.symbol) ?? (assetType.includes("aptos_coin::AptosCoin") ? "APT" : null),
          balance, decimals, raw: {
            ...row, frozen: row.is_frozen ?? null, primary: row.is_primary ?? null,
            name: metadata.name ?? null, iconUri: metadata.icon_uri ?? null,
          },
        };
      });
      assets = { status: "available", rows: capRows(rows), source: "Aptos Indexer current_fungible_asset_balances", reason: "Unified current balance index includes legacy Coin and modern Fungible Asset standards; 100-row cap applies." };
      const apt = rows.find((row: Obj) => row.symbol === "APT" || row.assetId.includes("aptos_coin::AptosCoin"));
      if (apt) account.nativeBalance = apt.balance;
    } else if (resources.status === "fulfilled" && Array.isArray(resources.value)) {
      const coinStores = resources.value.filter((resource: Obj) => typeof resource.type === "string" && resource.type.includes("0x1::coin::CoinStore<"));
      const rows = coinStores.map((resource: Obj) => {
        const type = String(resource.type);
        const coinType = type.slice(type.indexOf("<") + 1, type.lastIndexOf(">"));
        const amount = String(resource.data?.coin?.value ?? "0");
        const decimals = coinType === "0x1::aptos_coin::AptosCoin" ? 8 : null;
        return { assetId: coinType, symbol: decimals === 8 ? "APT" : null, balance: decimals === null ? amount : formatUnits(amount, decimals), decimals, raw: resource };
      });
      assets = { status: "available", rows: capRows(rows), source: config.source, reason: `Aptos Indexer unavailable (${errorText(indexedBalances.reason)}); legacy CoinStore fallback only. Modern Fungible Asset coverage is unavailable.` };
      const apt = rows.find((row: Obj) => row.symbol === "APT");
      if (apt) account.nativeBalance = apt.balance;
    } else {
      assets = { status: "unavailable", rows: [], source: config.source, reason: indexedBalances.status === "rejected" ? errorText(indexedBalances.reason) : "Aptos Indexer and legacy resources unavailable." };
    }
    if (txs.status === "fulfilled" && Array.isArray(txs.value)) transactions = { status: "available", rows: capRows(txs.value).map((tx: Obj) => ({ id: String(tx.hash), heightOrBlock: tx.version ?? null, timestamp: tx.timestamp ? new Date(Number(tx.timestamp) / 1000).toISOString() : null, success: typeof tx.success === "boolean" ? tx.success : null, direction: null, raw: tx })), returned: txs.value.length, sampleCap: CAP, source: config.source };
    else transactions.reason = txs.status === "rejected" ? errorText(txs.reason) : "Unexpected Aptos transaction response.";
  }

  if (network === "near") {
    const url = process.env.NEAR_RPC_URL || "https://rpc.mainnet.near.org";
    try {
      const data = await postJson(url, { jsonrpc: "2.0", id: "jasnyx", method: "query", params: { request_type: "view_account", finality: "final", account_id: address } });
      account = { status: "available", exists: true, nativeBalance: formatUnits(String(data.amount ?? "0"), 24), nativeAsset: "NEAR", sequenceOrNonce: data.nonce ?? null, source: config.source, raw: data };
      assets = { status: "available", rows: [{ assetId: "near:native:NEAR", symbol: "NEAR", balance: account.nativeBalance, decimals: 24, raw: data }], source: config.source };
    } catch (error) { account.reason = errorText(error); }
    const configuredBase = (process.env.NEARBLOCKS_API_URL || "https://api.nearblocks.io/v3").replace(/\/$/, "").replace(/\/v[12]$/i, "");
    const historyBase = configuredBase.endsWith("/v3") ? configuredBase : `${configuredBase}/v3`;
    const historyHeaders: Record<string, string> = process.env.NEARBLOCKS_API_KEY
      ? { authorization: `Bearer ${process.env.NEARBLOCKS_API_KEY}` } : {};
    try {
      const response = await getJson(`${historyBase}/accounts/${encodeURIComponent(address)}/txns?limit=${CAP}`, historyHeaders);
      const list = Array.isArray(response) ? response
        : Array.isArray(response?.data) ? response.data
        : response?.data?.items ?? response?.data?.txns ?? response?.items ?? response?.txns ?? [];
      transactions = {
        status: "available",
        rows: capRows(list).map((tx: Obj) => ({
          id: String(tx.transaction_hash ?? tx.hash ?? tx.transaction?.hash ?? ""),
          heightOrBlock: tx.block_height ?? tx.block?.block_height ?? tx.block_height ?? null,
          timestamp: tx.block_timestamp ? (Number.isFinite(Number(tx.block_timestamp))
            ? new Date(Number(tx.block_timestamp) > 1e14 ? Number(tx.block_timestamp) / 1e6 : Number(tx.block_timestamp) > 1e11 ? Number(tx.block_timestamp) : Number(tx.block_timestamp) * 1000).toISOString()
            : new Date(String(tx.block_timestamp)).toISOString()) : tx.timestamp ?? null,
          success: typeof tx.outcome === "string" ? tx.outcome.toLowerCase() === "success"
            : typeof tx.status === "string" ? tx.status.toLowerCase() === "success" : null,
          direction: null, raw: tx,
        })),
        returned: list.length, sampleCap: CAP, source: "NEARBlocks v3 indexer",
      };
    } catch (error) {
      transactions.reason = `NEARBlocks v3 transaction history unavailable: ${errorText(error)}. Configure NEARBLOCKS_API_KEY if required by your plan.`;
    }
  }

  if (network === "cosmos") {
    const base = process.env.COSMOS_REST_URL?.replace(/\/$/, "");
    if (!base) {
      account.reason = "COSMOS_REST_URL is required because Cosmos is an ecosystem, not one universal network endpoint.";
      assets.reason = account.reason; transactions.reason = account.reason;
    } else {
      const [acct, balances, txs, node] = await Promise.allSettled([
        getJson(`${base}/cosmos/auth/v1beta1/accounts/${encodeURIComponent(address)}`),
        getJson(`${base}/cosmos/bank/v1beta1/balances/${encodeURIComponent(address)}?pagination.limit=${CAP}`),
        getJson(`${base}/cosmos/tx/v1beta1/txs?events=message.sender='${encodeURIComponent(address)}'&pagination.limit=${CAP}&order_by=2`),
        getJson(`${base}/cosmos/base/tendermint/v1beta1/node_info`),
      ]);
      if (node.status === "fulfilled") networkContext = asString(node.value?.default_node_info?.network ?? node.value?.node_info?.network) ?? undefined;
      if (acct.status === "fulfilled") account = { status: "available", exists: true, nativeBalance: null, nativeAsset: null, sequenceOrNonce: acct.value.account?.sequence ?? null, source: config.source, raw: acct.value };
      else account.reason = errorText(acct.reason);
      if (balances.status === "fulfilled") assets = { status: "available", rows: (balances.value.balances ?? []).slice(0, CAP).map((coin: Obj) => ({ assetId: String(coin.denom), symbol: String(coin.denom), balance: String(coin.amount), decimals: null, raw: coin })), source: config.source };
      else assets.reason = errorText(balances.reason);
      if (txs.status === "fulfilled") {
        const rows = txs.value.tx_responses ?? [];
        transactions = { status: "available", rows: capRows(rows).map((tx: Obj) => ({ id: String(tx.txhash), heightOrBlock: tx.height ?? null, timestamp: tx.timestamp ?? null, success: Number(tx.code ?? 0) === 0, direction: null, raw: tx })), returned: rows.length, sampleCap: CAP, source: config.source };
      } else transactions.reason = errorText(txs.reason);
    }
  }

  const accountCap: BlockchainCapability = { id: "account_state", label: "Account state", status: account.status === "available" ? "completed" : "unavailable", source: account.source, detail: account.reason ?? "Account state queried from the configured native chain endpoint." };
  const assetCap: BlockchainCapability = { id: "native_and_token_balances", label: "Native / token balances", status: assets.status === "available" ? (assets.reason || assets.rows.length >= CAP ? "partial" : "completed") : "unavailable", source: assets.source, detail: assets.reason ?? `${assets.rows.length} balance row(s) returned; an empty successful response is a zero-row observation, not proof that the wallet has no activity. USD valuation and complete token metadata are not inferred.` };
  const txCap: BlockchainCapability = { id: "transaction_history", label: "Recent transaction history", status: transactions.status === "available" ? "partial" : "unavailable", source: transactions.source, detail: transactions.reason ?? `${transactions.rows.length} transaction(s) retained from a maximum ${CAP}-record sample; this is not exhaustive history.` };
  const evidence: BlockchainEvidenceRecord[] = [];
  if (account.status === "available") evidence.push(createBlockchainEvidence({ id: `${network}:${address}:account:${observedAt}`, network, family: config.family, subject: address, subjectType: "wallet", evidenceType: "account_state", source: account.source, sourceKind: "rpc", verification: "rpc_observed", status: "completed", nativeReference: {}, raw: account.raw, limitations: ["Point-in-time account observation; does not establish complete history or real-world identity."] }));
  for (const asset of assets.rows) evidence.push(createBlockchainEvidence({
    id: `${network}:${address}:balance:${asset.assetId}:${observedAt}`, network, family: config.family,
    subject: address, subjectType: "wallet", evidenceType: "asset_balance_observation",
    source: assets.source, sourceKind: config.sourceKind,
    verification: config.sourceKind === "rpc" ? "rpc_observed" : "provider_reported",
    status: "partial", nativeReference: {}, raw: asset.raw,
    limitations: ["This is a point-in-time raw balance observation. USD valuation, full token metadata and complete asset coverage are not claimed."],
  }));
  for (const tx of transactions.rows) evidence.push(createBlockchainEvidence({
    id: `${network}:${tx.id}`, network, family: config.family, subject: address, subjectType: "wallet",
    evidenceType: "transaction", source: transactions.source,
    sourceKind: network === "near" && transactions.source === "NEARBlocks v3 indexer" ? "indexer" : config.sourceKind,
    verification: network === "near" && transactions.source === "NEARBlocks v3 indexer" || config.sourceKind === "indexer" ? "provider_reported" : "rpc_observed",
    status: "partial",
    nativeReference: network === "bitcoin" ? { transactionId: tx.id, height: tx.heightOrBlock === null ? undefined : Number(tx.heightOrBlock) }
      : network === "xrpl" ? { transactionId: tx.id, ledgerIndex: tx.heightOrBlock === null ? undefined : Number(tx.heightOrBlock) }
      : network === "ton" ? { transactionHash: tx.id, nativeFields: tx.heightOrBlock === null ? {} : { logicalTime: String(tx.heightOrBlock) } }
      : network === "sui" ? { transactionHash: tx.id, nativeFields: tx.heightOrBlock === null ? {} : { checkpoint: String(tx.heightOrBlock) } }
      : network === "aptos" ? { transactionHash: tx.id, nativeFields: tx.heightOrBlock === null ? {} : { version: String(tx.heightOrBlock) } }
      : { transactionHash: tx.id, blockNumber: tx.heightOrBlock === null ? undefined : String(tx.heightOrBlock) },
    raw: tx.raw, limitations: ["Returned transaction sample is bounded and provider/node dependent; full transaction decoding is not claimed."],
  }));
  const capabilities = [accountCap, assetCap, txCap,
    { id: "contract_analysis", label: "Contract / program analysis", status: "unavailable" as const, source: null, detail: "Network-specific contract, Move module, smart-contract or program analysis is not implemented by this wallet adapter." },
    { id: "authorization_monitoring", label: "Wallet authorization monitoring", status: "unavailable" as const, source: null, detail: "Chain-specific delegated permissions and approval monitoring are not yet reconstructed for this network." },
  ];
  if (network === "bitcoin") limitations.push("The Esplora adapter reports aggregate BTC balance and recent transaction IDs; it does not yet reconstruct individual UTXOs, spend graphs, script types or full transaction inputs/outputs.");
  if (network === "xrpl") limitations.push("Only native XRP balance and account_tx records are retrieved; issued-currency trustlines, DEX offers and token holdings are not reconstructed.");
  if (network === "tron") limitations.push("TRC-20 rows are limited to the account response returned by TronGrid; TRC-10 assets, full internal transactions and permission-change history are not comprehensively decoded.");
  if (network === "ton") limitations.push("Only native TON account balance and recent transaction records are retrieved; jetton balances, message traces and contract-method decoding are not reconstructed.");
  if (network === "sui") limitations.push("Sui balances are limited to coin types returned by suix_getAllBalances; object ownership, NFTs, programmable transaction effects and Move package analysis are not reconstructed.");
  if (network === "near" && !process.env.NEARBLOCKS_API_URL) limitations.push("NEAR standard RPC account-state lookup does not expose complete address-wide transaction history; NEARBlocks indexer is optional and must be configured separately.");
  if (network === "near") limitations.push("Only native NEAR balance is retrieved; NEP-141 fungible-token balances, receipts, access keys and contract method analysis are not reconstructed.");
  if (network === "cosmos") limitations.push("Cosmos support is chain-specific: configure a REST endpoint for one Cosmos SDK chain; denom metadata, IBC tracing, validator/delegation analysis and module-specific decoding are not universal.");
  if (network === "aptos") limitations.push("Aptos account resources are not automatically interpreted as a complete fungible-asset balance portfolio; legacy CoinStore resources do not cover all modern Fungible Asset objects.");
  return { network, ...(networkContext ? { networkContext } : {}), address, observedAt, account, assets, transactions, capabilities, evidence, limitations };
}
function errorText(error: unknown): string { return error instanceof Error ? error.message : "Provider request failed."; }
