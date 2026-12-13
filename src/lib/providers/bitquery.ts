import { PublicKey, SystemProgram } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, unpackAccount } from "@solana/spl-token";
import { getSolanaConnection } from "../solana/connection";

const V1_ENDPOINT = "https://graphql.bitquery.io/";
const V2_ENDPOINT = "https://streaming.bitquery.io/graphql";

export interface BitqueryHolder {
  owner: string;
  rawBalance: string | null;
  balance: number;
  percentageOfSupply: number | null;
  tokenAccountCount: number | null;
}
export interface BitqueryHolderResult {
  holders: BitqueryHolder[];
  top10Percent: number | null;
  top20Percent: number | null;
  uniqueHolders: number;
  source: string;
  asOf: string;
  historical: boolean;
  historySnapshot: { asOf: string; uniqueHolders: number; top10Percent: number | null; top20Percent: number | null; denominator: "reconstructed_net_positive_balances" } | null;
  sampleCapReached: boolean;
  note: string;
}

function key(): string | null {
  return process.env.BITQUERY_API_KEY?.trim() || null;
}
type BitqueryFailureCode = "CREDITS_EXHAUSTED" | "RATE_LIMITED" | "AUTHENTICATION_FAILED" | "QUERY_FAILED";
class BitqueryProviderError extends Error {
  constructor(readonly code: BitqueryFailureCode, message: string) { super(message); this.name = "BitqueryProviderError"; }
}
function isNonRetryableAccessError(error: unknown): boolean {
  return error instanceof BitqueryProviderError && error.code !== "QUERY_FAILED";
}
async function graphql(endpoint: string, query: string, variables: Record<string, unknown>): Promise<any> {
  const token = key();
  if (!token) throw new Error("BITQUERY_API_KEY is not configured.");
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ query, variables }),
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  });
  const payload = await response.json().catch(() => null) as any;
  if (!response.ok || payload?.errors?.length) {
    const message = String(payload?.errors?.[0]?.message || payload?.message || `Bitquery returned HTTP ${response.status}.`);
    const lower = message.toLowerCase();
    if (response.status === 402 || /points limit|not enough points|points exhausted|credit limit|credits exhausted|quota exceeded|no active billing period|billing period expired/.test(lower)) {
      throw new BitqueryProviderError("CREDITS_EXHAUSTED", "Bitquery credits or billing allowance are exhausted. No further Bitquery dataset fallback was attempted; wait for renewal or review the plan.");
    }
    if (response.status === 429) throw new BitqueryProviderError("RATE_LIMITED", "Bitquery rate limit reached. No additional Bitquery request was attempted.");
    if (response.status === 401 || response.status === 403) throw new BitqueryProviderError("AUTHENTICATION_FAILED", `Bitquery authentication or access was rejected (HTTP ${response.status}). Check the API token and dataset permissions.`);
    throw new BitqueryProviderError("QUERY_FAILED", message);
  }
  return payload?.data;
}

const HISTORICAL_QUERY = `query TopHoldersV1($token: String!, $since: ISO8601DateTime, $till: ISO8601DateTime) {
  solana(network: solana) {
    inflow: transfers(currency: {is: $token}, date: {since: $since, till: $till}, success: {is: true}, options: {limit: 25000, asc: "receiver.address"}) {
      receiver { address }
      amount(calculate: sum)
    }
    outflow: transfers(currency: {is: $token}, date: {since: $since, till: $till}, success: {is: true}, options: {limit: 25000, asc: "sender.address"}) {
      sender { address }
      amount(calculate: sum)
    }
  }
}`;

const REALTIME_QUERY = `query TopHolders($token: String!) {
  Solana(dataset: realtime) {
    BalanceUpdates(
      limit: {count: 100}
      orderBy: {descendingByField: "Holding"}
      where: {
        BalanceUpdate: {Currency: {MintAddress: {is: $token, not: ""}}}
        Transaction: {Result: {Success: true}}
      }
    ) {
      BalanceUpdate { Account { Owner } }
      Holding: sum(of: BalanceUpdate_Amount)
    }
  }
}`;

function asRawAmount(value: unknown): bigint {
  if (value === null || value === undefined || value === "") return 0n;
  try {
    const raw = typeof value === "bigint" ? value : BigInt(String(value));
    return raw;
  } catch {
    return 0n;
  }
}
async function resolveWalletOwners(addresses: string[]): Promise<Map<string, string>> {
  const connection = getSolanaConnection();
  const resolved = new Map<string, string>();
  const unique = [...new Set(addresses)].filter((address) => {
    try { return new PublicKey(address).toBase58() === address; } catch { return false; }
  }).slice(0, 2500);
  for (let i = 0; i < unique.length; i += 100) {
    const batch = unique.slice(i, i + 100);
    try {
      const keys = batch.map((address) => new PublicKey(address));
      const accounts = await connection.getMultipleAccountsInfo(keys, "confirmed");
      for (let index = 0; index < accounts.length; index++) {
        const info = accounts[index];
        if (!info) continue;
        const key = keys[index];
        if (info.owner.equals(TOKEN_PROGRAM_ID) || info.owner.equals(TOKEN_2022_PROGRAM_ID)) {
          try {
            const tokenAccount = unpackAccount(key, info, info.owner);
            resolved.set(batch[index], tokenAccount.owner.toBase58());
          } catch {
            // Keep unresolved token accounts out of wallet-level concentration.
          }
        } else if (info.owner.equals(SystemProgram.programId)) {
          resolved.set(batch[index], batch[index]);
        }
      }
    } catch {
      // A failed batch remains unresolved; it is not silently treated as a wallet.
    }
  }
  return resolved;
}
function aggregate(rows: Array<{ address: string; amount: bigint }>, decimals: number, supplyUi: number | null, owners: Map<string, string>): BitqueryHolder[] {
  const totals = new Map<string, { raw: bigint; accounts: Set<string> }>();
  for (const row of rows) {
    if (!row.address || row.amount <= 0n) continue;
    const owner = owners.get(row.address);
    if (!owner) continue;
    const prior = totals.get(owner) || { raw: 0n, accounts: new Set<string>() };
    prior.raw += row.amount;
    prior.accounts.add(row.address);
    totals.set(owner, prior);
  }
  return [...totals.entries()].map(([owner, value]) => {
    const balance = Number(value.raw) / (10 ** decimals);
    return {
      owner, rawBalance: value.raw.toString(), balance,
      percentageOfSupply: supplyUi && supplyUi > 0 ? balance / supplyUi * 100 : null,
      tokenAccountCount: value.accounts.size,
    };
  }).filter((row) => row.balance > 0).sort((a, b) => b.balance - a.balance);
}

function summarize(holders: BitqueryHolder[]) {
  const top10 = holders.slice(0, 10).map((x) => x.percentageOfSupply).filter((x): x is number => x !== null);
  const top20 = holders.slice(0, 20).map((x) => x.percentageOfSupply).filter((x): x is number => x !== null);
  return {
    top10Percent: top10.length === 10 ? top10.reduce((a, b) => a + b, 0) : null,
    top20Percent: top20.length === 20 ? top20.reduce((a, b) => a + b, 0) : null,
    uniqueHolders: holders.length,
  };
}

export async function getBitquerySolanaHolders(
  mint: string, decimals: number, supplyUi: number | null,
): Promise<BitqueryHolderResult> {
  if (!key()) throw new Error("BITQUERY_API_KEY is not configured.");
  const now = new Date();
  const currentIso = now.toISOString();
  const historyDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const since = "2020-03-01T00:00:00Z";

  // V1 transfer sums reconstruct holder balances. The provider's documented
  // 25,000-row cap is surfaced rather than treated as a complete census.
  let currentData: any = null;
  try {
    currentData = await graphql(V1_ENDPOINT, HISTORICAL_QUERY, { token: mint, since, till: currentIso });
  } catch (error) {
    if (isNonRetryableAccessError(error)) throw error;
    currentData = null;
  }
  const currentRows = currentData?.solana;
  if (!currentRows || !Array.isArray(currentRows.inflow) || !Array.isArray(currentRows.outflow)
    || (currentRows.inflow.length === 0 && currentRows.outflow.length === 0)) {
    // V2 is only a short-window fallback; it must not be represented as a full
    // holder census for an established token.
    const realtime = await graphql(V2_ENDPOINT, REALTIME_QUERY, { token: mint });
    const raw = Array.isArray(realtime?.Solana?.BalanceUpdates) ? realtime.Solana.BalanceUpdates : [];
    const holders: BitqueryHolder[] = raw.map((row: unknown): BitqueryHolder => {
      const item = row as { Holding?: unknown; BalanceUpdate?: { Account?: { Owner?: unknown } } } | null;
      const holding = Number(item?.Holding);
      return {
        owner: String(item?.BalanceUpdate?.Account?.Owner || ""),
        rawBalance: null,
        balance: Number.isFinite(holding) ? holding : 0,
        percentageOfSupply: null,
        tokenAccountCount: null,
      };
    }).filter((row: BitqueryHolder) => row.owner && row.balance > 0)
      .sort((a: BitqueryHolder, b: BitqueryHolder) => b.balance - a.balance);
    const summary = summarize(holders);
    return {
      holders: holders.slice(0, 100), ...summary, top10Percent: null, top20Percent: null, source: "Bitquery Solana realtime BalanceUpdates (approximately 12-hour window)",
      asOf: currentIso, historical: false, historySnapshot: null, sampleCapReached: raw.length >= 100,
      note: "Realtime BalanceUpdates cover approximately the last 12 hours and are not a complete holder census for established tokens. Owner is provider-reported Account.Owner.",
    };
  }

  const currentResultRows = currentData.solana;
  const inflow = currentResultRows.inflow.map((row: any) => ({ address: String(row?.receiver?.address || ""), amount: asRawAmount(row?.amount) }));
  const outflow = currentResultRows.outflow.map((row: any) => ({ address: String(row?.sender?.address || ""), amount: -asRawAmount(row?.amount) }));
  const all = [...inflow, ...outflow];
  const netRows = new Map<string, bigint>();
  for (const row of all) {
    if (row.address) netRows.set(row.address, (netRows.get(row.address) || 0n) + row.amount);
  }
  const tokenAccountRows = [...netRows.entries()].filter(([, amount]) => amount > 0n)
    .map(([address, amount]) => ({ address, amount }))
    .sort((a, b) => a.amount > b.amount ? -1 : a.amount < b.amount ? 1 : 0);
  const ownerMap = await resolveWalletOwners(tokenAccountRows.slice(0, 2500).map((row) => row.address));
  const ownerResolutionCapped = tokenAccountRows.length > 2500;
  const holders = aggregate(tokenAccountRows, decimals, supplyUi, ownerMap);
  const summary = summarize(holders);
  const unresolvedOwnerAddresses = tokenAccountRows.slice(0, 2500).filter((row) => !ownerMap.has(row.address)).length;
  let sampleCapReached = currentResultRows.inflow.length >= 25_000
    || currentResultRows.outflow.length >= 25_000 || ownerResolutionCapped || unresolvedOwnerAddresses > 0;

  let historySnapshot: BitqueryHolderResult["historySnapshot"] = null;
  let historyError: string | null = null;
  try {
    const historicalData = await graphql(V1_ENDPOINT, HISTORICAL_QUERY, { token: mint, since, till: historyDate });
    const historic = historicalData?.solana;
    if (Array.isArray(historic?.inflow) && Array.isArray(historic?.outflow)) {
      const historicalProviderCapReached = historic.inflow.length >= 25_000 || historic.outflow.length >= 25_000;
      if (historicalProviderCapReached) sampleCapReached = true;
      const historicNet = new Map<string, bigint>();
      for (const row of historic.inflow) {
        const address = String(row?.receiver?.address || "");
        if (address) historicNet.set(address, (historicNet.get(address) || 0n) + asRawAmount(row?.amount));
      }
      for (const row of historic.outflow) {
        const address = String(row?.sender?.address || "");
        if (address) historicNet.set(address, (historicNet.get(address) || 0n) - asRawAmount(row?.amount));
      }
      const histRows = [...historicNet.entries()].filter(([, amount]) => amount > 0n)
        .map(([address, amount]) => ({ address, amount }))
        .sort((a, b) => a.amount > b.amount ? -1 : a.amount < b.amount ? 1 : 0);
      const histOwners = await resolveWalletOwners(histRows.slice(0, 2500).map((x) => x.address));
      const histResolutionComplete = histRows.length <= 2500 && histRows.every((row) => histOwners.has(row.address));
      const historicalNetSupplyUi = Number(histRows.reduce((sum, row) => sum + row.amount, 0n)) / (10 ** decimals);
      const histHolders = aggregate(histRows, decimals, historicalNetSupplyUi > 0 ? historicalNetSupplyUi : null, histOwners);
      const histSummary = summarize(histHolders);
      if (histResolutionComplete && !historicalProviderCapReached && !sampleCapReached) {
        historySnapshot = { asOf: historyDate, uniqueHolders: histSummary.uniqueHolders, top10Percent: histSummary.top10Percent, top20Percent: histSummary.top20Percent, denominator: "reconstructed_net_positive_balances" };
      }
    }
  } catch (error) {
    historySnapshot = null;
    historyError = error instanceof Error ? error.message : "Historical Bitquery snapshot unavailable.";
  }

  return {
    holders: holders.slice(0, 100), ...summary, top10Percent: sampleCapReached ? null : summary.top10Percent,
    top20Percent: sampleCapReached ? null : summary.top20Percent, source: "Bitquery Solana V1 transfer-based historical balance reconstruction",
    asOf: currentIso, historical: true, historySnapshot,
    sampleCapReached,
    note: `Balances are reconstructed from provider transfer history. Jasnyx resolves up to 2,500 returned transfer addresses to their on-chain owner and aggregates only addresses that could be resolved as token-account owners or system wallets. Unresolved addresses are excluded from owner concentration. The 25,000-row per-alias provider cap, 2,500-address owner-resolution limit and unresolved addresses limit completeness; concentration is suppressed when the returned sample cannot support it. Historical concentration uses reconstructed net-positive holder balances as its denominator. This is not a beneficial-ownership determination.${historyError ? ` Historical snapshot follow-up unavailable: ${historyError}` : ""}`,
  };
}
