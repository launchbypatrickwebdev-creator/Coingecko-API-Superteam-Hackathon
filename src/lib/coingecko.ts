import type { MarketData } from "@/types";
import { discoverToken } from "./coingecko/discovery";
import { comparePools, getTokenPools, parseMarket, parsePools } from "./coingecko/market";
import { getTokenOhlcv } from "./coingecko/history";
import { getTopHolders } from "./coingecko/holders";
import { getTokenSecurityInfo } from "./coingecko/security";
import { analyzeTrades, getRecentTrades } from "./coingecko/trades";

type Outcome<T> = { ok: true; value: T; endpoint: string } | { ok: false; endpoint: string; reason: string };
async function attempt<T>(endpoint: string, fn: () => Promise<{ endpoint: string } & T>): Promise<Outcome<T>> {
  try { const result = await fn(); return { ok: true, value: result, endpoint: result.endpoint }; }
  catch (error) { return { ok: false, endpoint, reason: error instanceof Error ? error.message : "Request failed" }; }
}
export function emptyMarket(reason = "CoinGecko research has not completed."): MarketData {
  return {
    name: null, symbol: null, coingeckoId: null, priceUsd: null, marketCapUsd: null, fdvUsd: null,
    volume24hUsd: null, liquidityUsd: null, priceChange24hPct: null, topPools: [], poolComparison: null,
    ohlcv: [], holderData: null, holderTrend: null, tradeAnalysis: null, tradeRowsSample: [], recentTradeCount: null,
    securityInfo: null, categoryComparison: null, successfulEndpoints: [],
    unavailableEndpoints: [{ endpoint: "CoinGecko token lookup", reason }],
  };
}
export async function getCoinGeckoCoreData(mint: string): Promise<MarketData> {
  const basePath = `/onchain/networks/solana/tokens/${encodeURIComponent(mint)}`;
  const identity = await attempt(basePath, () => discoverToken(mint));
  const base = identity.ok ? identity.value.payload : null;
  const [pools, ohlcv, holders, security, trades] = await Promise.all([
    attempt(`${basePath}/pools`, () => getTokenPools(mint)),
    attempt(`${basePath}/ohlcv/day`, () => getTokenOhlcv(mint)),
    attempt(`${basePath}/top_holders`, () => getTopHolders(mint)),
    attempt(`${basePath}/info`, () => getTokenSecurityInfo(mint)),
    attempt(`${basePath}/trades`, () => getRecentTrades(mint)),
  ]);
  const included = Array.isArray(base?.included) ? base.included : [];
  const embeddedPools = included.filter((x: any) => x?.type === "pool").map((x: any) => ({
    name: String(x.attributes?.name || x.attributes?.address || "Solana pool"),
    address: x.attributes?.address ? String(x.attributes.address) : null,
    dex: x.relationships?.dex?.data?.id ? String(x.relationships.dex.data.id) : null,
    reserveUsd: Number.isFinite(Number(x.attributes?.reserve_in_usd)) ? Number(x.attributes.reserve_in_usd) : null,
    volume24hUsd: Number.isFinite(Number(x.attributes?.volume_usd?.h24)) ? Number(x.attributes.volume_usd.h24) : null,
    priceChange24hPct: Number.isFinite(Number(x.attributes?.price_change_percentage?.h24)) ? Number(x.attributes.price_change_percentage.h24) : null,
  }));
  const parsed = base ? parseMarket(base) : emptyMarket(identity.ok ? "CoinGecko token identity response was empty." : identity.reason);
  const poolList = pools.ok ? parsePools(pools.value.payload) : embeddedPools;
  const unavailable = [pools, ohlcv, holders, security, trades]
    .filter((x): x is Extract<Outcome<any>, { ok: false }> => !x.ok)
    .map((x) => ({ endpoint: x.endpoint, reason: x.reason }));
  return {
    ...parsed,
    topPools: poolList.slice(0, 20),
    poolComparison: comparePools(poolList),
    ohlcv: ohlcv.ok ? ohlcv.value.candles : [],
    holderData: holders.ok ? {
      count: holders.value.count,
      topHolderPercentages: holders.value.topHolderPercentages,
      top10Percent: holders.value.top10Percent,
      source: "CoinGecko Onchain Top Holders",
      distributionSnapshotStatus: "unsupported",
    } : null,
    holderTrend: null,
    tradeAnalysis: trades.ok ? analyzeTrades(trades.value.trades, 1, trades.value) : null,
    tradeRowsSample: trades.ok ? trades.value.trades : [],
    tradeSampleMetadata: trades.ok ? { pagesFetched: trades.value.pagesFetched, perPage: trades.value.perPage, pageCap: trades.value.pageCap, sampleCapReached: trades.value.sampleCapReached, cursorExhausted: trades.value.cursorExhausted } : undefined,
    recentTradeCount: trades.ok ? trades.value.trades.length : null,
    securityInfo: security.ok ? security.value.info : null,
    categoryComparison: null,
    successfulEndpoints: [...(identity.ok ? [identity.endpoint] : []), ...[pools, ohlcv, holders, security, trades]
      .filter((x): x is Extract<Outcome<any>, { ok: true }> => x.ok).map((x) => x.endpoint)],
    unavailableEndpoints: [...(!identity.ok ? [{ endpoint: identity.endpoint, reason: identity.reason }] : []), ...unavailable],
  };
}
export function recordEndpointSuccess(market: MarketData, endpoint: string) {
  if (!market.successfulEndpoints.includes(endpoint)) market.successfulEndpoints.push(endpoint);
  market.unavailableEndpoints = market.unavailableEndpoints.filter((x) => x.endpoint !== endpoint);
}
export function recordEndpointFailure(market: MarketData, endpoint: string, reason: string) {
  if (!market.unavailableEndpoints.some((x) => x.endpoint === endpoint)) market.unavailableEndpoints.push({ endpoint, reason });
}
