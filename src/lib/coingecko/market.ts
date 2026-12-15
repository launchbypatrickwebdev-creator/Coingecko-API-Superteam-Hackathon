import { cgGet, firstNum } from "./client";
import type { PoolData, PoolComparison } from "@/types";

export async function getTokenPools(mint: string) {
  const endpoint = `/onchain/networks/solana/tokens/${encodeURIComponent(mint)}/pools`;
  const payload = await cgGet(endpoint, { page: "1" });
  return { payload, endpoint };
}

export function parseMarket(payload: any) {
  const a = payload?.data?.attributes ?? {};
  return {
    name: a.name ? String(a.name) : null,
    symbol: a.symbol ? String(a.symbol).toUpperCase() : null,
    coingeckoId: a.coingecko_coin_id ? String(a.coingecko_coin_id) : null,
    priceUsd: firstNum(a.price_usd),
    marketCapUsd: firstNum(a.market_cap_usd),
    fdvUsd: firstNum(a.fdv_usd),
    volume24hUsd: firstNum(a.volume_usd?.h24, a.volume_usd?.["24h"]),
    liquidityUsd: firstNum(a.total_reserve_in_usd),
    liquidityRawValue: typeof a.total_reserve_in_usd === "string" || typeof a.total_reserve_in_usd === "number" ? a.total_reserve_in_usd : null,
    liquiditySourceField: a.total_reserve_in_usd !== null && a.total_reserve_in_usd !== undefined ? "total_reserve_in_usd" : null,
    priceChange24hPct: firstNum(a.price_change_percentage?.h24, a.price_change_percentage?.["24h"]),
  };
}

function normalizeTokenId(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const id = value.trim();
  return id.startsWith("solana_") ? id.slice("solana_".length) : id;
}
function relationshipTokenId(item: any, key: string): string | null {
  const attributeAddress = key === "base_token" ? item?.attributes?.base_token_address
    : key === "quote_token" ? item?.attributes?.quote_token_address : null;
  return normalizeTokenId(attributeAddress ?? item?.relationships?.[key]?.data?.id);
}
export function parsePools(payload: any, mint?: string): PoolData[] {
  const rows = Array.isArray(payload?.data) ? payload.data : [];
  const seen = new Set<string>();
  const parsed: PoolData[] = [];
  for (const item of rows) {
    const a = item?.attributes ?? {};
    const poolId = typeof item?.id === "string" ? item.id : null;
    const address = typeof a.address === "string" ? normalizeTokenId(a.address) : null;
    const baseToken = relationshipTokenId(item, "base_token");
    const quoteToken = relationshipTokenId(item, "quote_token");
    const relatedTokens = [baseToken, quoteToken].filter((x): x is string => Boolean(x));
    const mintMatch: PoolData["mintMatch"] = !mint ? "unknown"
      : relatedTokens.length !== 2 ? "unknown"
      : relatedTokens.includes(mint) ? "verified" : "mismatch";
    const identityKey = address || poolId;
    const duplicateAddress = Boolean(identityKey && seen.has(identityKey));
    if (duplicateAddress) {
      const prior = parsed.find((pool) => (pool.address || pool.poolId) === identityKey);
      if (prior) prior.duplicateAddress = true;
      continue;
    }
    if (identityKey) seen.add(identityKey);
    const rawReserveField = a.reserve_in_usd !== null && a.reserve_in_usd !== undefined
      ? "reserve_in_usd" : a.total_reserve_in_usd !== null && a.total_reserve_in_usd !== undefined
        ? "total_reserve_in_usd" : null;
    const rawReserve = rawReserveField ? a[rawReserveField] : null;
    const reserve = firstNum(rawReserve);
    const reserveValidation: PoolData["reserveValidation"] = rawReserveField === null
      ? "missing" : reserve === null || reserve <= 0 ? "invalid" : "positive_provider_value";
    const rawObservedAt = a.reserve_updated_at ?? null;
    const observedMs = typeof rawObservedAt === "number"
      ? (rawObservedAt < 10_000_000_000 ? rawObservedAt * 1000 : rawObservedAt)
      : typeof rawObservedAt === "string" && rawObservedAt.trim() && Number.isFinite(Number(rawObservedAt))
        ? (Number(rawObservedAt) < 10_000_000_000 ? Number(rawObservedAt) * 1000 : Number(rawObservedAt))
        : typeof rawObservedAt === "string" ? Date.parse(rawObservedAt) : NaN;
    const reserveDate = new Date(observedMs);
    const reserveObservedAt = Number.isFinite(reserveDate.getTime()) ? reserveDate.toISOString() : null;
    const reserveFreshness: PoolData["reserveFreshness"] = reserveObservedAt === null ? "unknown"
      : Date.now() - observedMs > 24 * 60 * 60 * 1000 || observedMs > Date.now() + 5 * 60 * 1000 ? "stale" : "fresh";
    const included = Array.isArray(payload?.included) ? payload.included : [];
    const baseId = item?.relationships?.base_token?.data?.id;
    const quoteId = item?.relationships?.quote_token?.data?.id;
    const baseIncluded = included.find((entry:any) => entry?.id === baseId)?.attributes ?? {};
    const quoteIncluded = included.find((entry:any) => entry?.id === quoteId)?.attributes ?? {};
    const baseAttrs = item?.relationships?.base_token?.data?.attributes ?? a.base_token ?? baseIncluded;
    const quoteAttrs = item?.relationships?.quote_token?.data?.attributes ?? a.quote_token ?? quoteIncluded;
    parsed.push({
      name: String(a.name || address || poolId || "Solana pool"), address, poolId,
      baseTokenName: typeof (a.base_token_name ?? baseAttrs.name) === "string" ? String(a.base_token_name ?? baseAttrs.name) : null,
      baseTokenSymbol: typeof (a.base_token_symbol ?? baseAttrs.symbol) === "string" ? String(a.base_token_symbol ?? baseAttrs.symbol).toUpperCase() : null,
      quoteTokenName: typeof (a.quote_token_name ?? quoteAttrs.name) === "string" ? String(a.quote_token_name ?? quoteAttrs.name) : null,
      quoteTokenSymbol: typeof (a.quote_token_symbol ?? quoteAttrs.symbol) === "string" ? String(a.quote_token_symbol ?? quoteAttrs.symbol).toUpperCase() : null,
      baseTokenMetadataSource: (a.base_token_name ?? baseAttrs.name ?? a.base_token_symbol ?? baseAttrs.symbol) ? "CoinGecko Onchain included metadata" : null,
      quoteTokenMetadataSource: (a.quote_token_name ?? quoteAttrs.name ?? a.quote_token_symbol ?? quoteAttrs.symbol) ? "CoinGecko Onchain included metadata" : null,
      dex: item?.relationships?.dex?.data?.id ? String(item.relationships.dex.data.id) : null,
      baseTokenAddress: baseToken, quoteTokenAddress: quoteToken,
      reserveUsd: reserveValidation === "positive_provider_value" ? reserve : null,
      rawReserveValue: typeof rawReserve === "string" || typeof rawReserve === "number" ? rawReserve : null,
      reserveSourceField: rawReserveField, reserveUnit: rawReserveField ? "USD" : "unknown",
      reserveTimestampRaw: typeof rawObservedAt === "string" || typeof rawObservedAt === "number" ? rawObservedAt : null,
      volume24hUsd: firstNum(a.volume_usd?.h24, a.volume_usd?.["24h"]),
      priceChange24hPct: firstNum(a.price_change_percentage?.h24, a.price_change_percentage?.["24h"]),
      mintMatch, duplicateAddress, reserveValidation, reserveObservedAt, reserveFreshness,
    });
  }
  return parsed;
}
export function comparePools(pools: PoolData[], tokenReserveUsd: number | null = null, marketCapUsd: number | null = null): PoolComparison | null {
  if (!pools.length) return null;
  const verifiedIdentity = pools.filter((p) => p.mintMatch === "verified" && !p.duplicateAddress);
  const stalePoolCount = verifiedIdentity.filter((p) => p.reserveFreshness === "stale").length;
  const unknownFreshnessPoolCount = verifiedIdentity.filter((p) => p.reserveFreshness === "unknown").length;
  const positive = verifiedIdentity.filter((p) => p.reserveValidation === "positive_provider_value" && p.reserveUsd !== null && p.reserveUsd > 0);
  const freshnessVerified = positive.filter((p) => p.reserveFreshness === "fresh");
  const rawValues = positive.map((p) => p.reserveUsd as number);
  const freshValues = freshnessVerified.map((p) => p.reserveUsd as number);
  const rawTotal = rawValues.length ? rawValues.reduce((a,b)=>a+b,0) : null;
  const freshTotal = freshValues.length ? freshValues.reduce((a,b)=>a+b,0) : null;
  const volumes = freshnessVerified.map((p) => p.volume24hUsd).filter((n): n is number => n !== null && n >= 0);
  const volumeTotal = volumes.length ? volumes.reduce((a,b)=>a+b,0) : null;
  const sorted = [...rawValues].sort((a,b)=>b-a);
  const freshSorted = [...freshValues].sort((a,b)=>b-a);
  const discrepancy = rawTotal !== null && tokenReserveUsd !== null && tokenReserveUsd > 0
    ? Math.abs(rawTotal-tokenReserveUsd)/tokenReserveUsd*100 : null;
  const reserveToMarketCap = tokenReserveUsd !== null && tokenReserveUsd > 0 && marketCapUsd !== null && marketCapUsd > 0
    ? tokenReserveUsd/marketCapUsd : null;
  const reconciliationStatus: PoolComparison["reconciliationStatus"] =
    !verifiedIdentity.length ? "unverified_pool_identity"
    : stalePoolCount > 0 ? "stale_pool_data"
    : !freshnessVerified.length ? "insufficient_data"
    : discrepancy !== null && discrepancy >= 20 ? "material_discrepancy"
    : reserveToMarketCap !== null && reserveToMarketCap > 5 ? "extreme_reserve_to_market_cap"
    : tokenReserveUsd === null || tokenReserveUsd <= 0 ? "insufficient_data" : "provider_totals_match_unverified";
  const identityUnknown = pools.filter((p)=>p.mintMatch==="unknown").length;
  const identityMismatch = pools.filter((p)=>p.mintMatch==="mismatch").length;
  const limitations = [
    "Pool identity matching confirms the investigated mint appears on one token side; it does not independently validate reserve quantities, USD conversion, pool solvency or executable depth. CoinGecko reserve fields are provider-reported USD values.",
    identityUnknown ? `${identityUnknown} returned pool record(s) did not expose both token-side addresses; mint identity could not be confirmed and they were excluded from reserve aggregation.` : null,
    identityMismatch ? `${identityMismatch} returned pool record(s) exposed both token-side addresses, but neither matched the investigated mint; they were excluded from reserve aggregation.` : null,
    pools.some((p) => p.reserveValidation !== "positive_provider_value") ? "One or more pools had missing or invalid provider-reported USD reserve values and were excluded from raw positive-reserve aggregation." : null,
    stalePoolCount ? `${stalePoolCount} identity-verified pool(s) had reserve timestamps older than 24 hours; excluded from freshness-verified aggregation.` : null,
    unknownFreshnessPoolCount ? `${unknownFreshnessPoolCount} identity-verified pool(s) had no provider reserve-update timestamp; included only in raw positive provider-value totals, not freshness-verified totals.` : null,
    !freshnessVerified.length ? "Freshness-verified pool reserve total is unavailable because no positive identity-matched pool record has a verified fresh reserve timestamp." : null,
    "Independent reserve validation against on-chain pool token-account balances was not performed; independently validated reserve total is unavailable. Even when fresh provider totals match the token-level reserve, the result is provider_totals_match_unverified, not independently validated liquidity.",
    "Quote-asset balances, quote-asset USD valuation inputs and pool token-account balances were not independently queried in this assessment; provider-reported USD reserve values must not be presented as independently verified liquidity.",
    discrepancy !== null && discrepancy >= 20 ? `Raw positive identity-matched provider reserve sum differs from token-level reported reserve by ${discrepancy.toFixed(1)}%; freshness is accounted for separately and neither value is independently validated.` : null,
    reserveToMarketCap !== null && reserveToMarketCap > 5 ? `Token-level reported reserves are ${(reserveToMarketCap*100).toFixed(1)}% of reported market capitalisation (greater than 5×). Treat this as a source anomaly pending independent validation.` : null,
    pools.some((p) => p.duplicateAddress) ? `${pools.filter((p)=>p.duplicateAddress).length} duplicate pool-address group(s) were detected and excluded.` : null,
  ].filter((x): x is string => Boolean(x));
  return {
    poolCount:pools.length, verifiedPoolCount:verifiedIdentity.length, identityVerifiedPoolCount:verifiedIdentity.length,
    reserveUsablePoolCount:positive.length, unverifiedPoolCount:identityUnknown+identityMismatch,
    identityUnknownPoolCount:identityUnknown,mismatchedPoolCount:identityMismatch,
    stalePoolCount,unknownFreshnessPoolCount,duplicatePoolCount:pools.filter((p)=>p.duplicateAddress).length,
    largestPoolSharePct:rawTotal&&rawTotal>0?sorted[0]/rawTotal*100:null,
    topThreePoolSharePct:rawTotal&&rawTotal>0?sorted.slice(0,3).reduce((a,b)=>a+b,0)/rawTotal*100:null,
    poolVolumeTotalUsd:volumeTotal,reportedReserveTotalUsd:freshTotal,
    rawPositiveReserveTotalUsd:rawTotal,freshnessVerifiedReserveTotalUsd:freshTotal,
    independentlyValidatedReserveTotalUsd:null,rawPositiveReservePoolCount:positive.length,
    freshnessVerifiedPoolCount:freshnessVerified.length,independentlyValidatedPoolCount:0,
    freshnessVerifiedLargestPoolSharePct:freshTotal&&freshTotal>0?freshSorted[0]/freshTotal*100:null,
    freshnessVerifiedTopThreePoolSharePct:freshTotal&&freshTotal>0?freshSorted.slice(0,3).reduce((a,b)=>a+b,0)/freshTotal*100:null,
    reserveDiscrepancyPct:discrepancy,rawReserveDiscrepancyPct:discrepancy,
    reconciliationStatus,limitations,
  };
}
