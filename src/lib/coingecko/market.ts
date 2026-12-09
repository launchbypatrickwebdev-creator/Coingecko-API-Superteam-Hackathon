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
    const rawAddress = typeof a.address === "string" ? a.address : poolId;
    const address = normalizeTokenId(rawAddress);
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
    parsed.push({
      name: String(a.name || address || poolId || "Solana pool"), address, poolId,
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
  const verified = verifiedIdentity.filter((p) => p.reserveValidation === "positive_provider_value" && p.reserveFreshness !== "stale" && p.reserveUsd !== null && p.reserveUsd > 0);
  const identityUnknown = pools.filter((p) => p.mintMatch === "unknown").length;
  const identityMismatch = pools.filter((p) => p.mintMatch === "mismatch").length;
  const reserveValues = verified.map((p) => p.reserveUsd as number);
  const volumes = verified.map((p) => p.volume24hUsd).filter((n): n is number => n !== null && n >= 0);
  const reserveTotal = reserveValues.length ? reserveValues.reduce((a, b) => a + b, 0) : null;
  const volumeTotal = volumes.length ? volumes.reduce((a, b) => a + b, 0) : null;
  const sorted = [...reserveValues].sort((a, b) => b - a);
  const discrepancy = reserveTotal !== null && tokenReserveUsd !== null && tokenReserveUsd > 0
    ? Math.abs(reserveTotal - tokenReserveUsd) / tokenReserveUsd * 100 : null;
  const reserveToMarketCap = tokenReserveUsd !== null && tokenReserveUsd > 0 && marketCapUsd !== null && marketCapUsd > 0
    ? tokenReserveUsd / marketCapUsd : null;
  const reconciliationStatus: PoolComparison["reconciliationStatus"] =
    !verifiedIdentity.length ? "unverified_pool_identity"
    : stalePoolCount > 0 ? "stale_pool_data"
    : !verified.length ? "insufficient_data"
    : discrepancy !== null && discrepancy >= 20 ? "material_discrepancy"
    : reserveToMarketCap !== null && reserveToMarketCap > 5 ? "extreme_reserve_to_market_cap"
    : tokenReserveUsd === null || tokenReserveUsd <= 0 ? "insufficient_data" : "reconciled";
  const limitations = [
    "Pool identity matching confirms the investigated mint appears on one token side; it does not independently validate reserve quantities, USD conversion, pool solvency or executable depth. CoinGecko reserve fields are provider-reported USD values.",
    identityUnknown ? `${identityUnknown} returned pool record(s) did not expose both token-side addresses; mint identity could not be confirmed and they were excluded from reserve aggregation.` : null,
    identityMismatch ? `${identityMismatch} returned pool record(s) exposed both token-side addresses, but neither matched the investigated mint; they were excluded from reserve aggregation.` : null,
    pools.some((p) => p.reserveValidation !== "positive_provider_value") ? "One or more pools had missing or invalid provider-reported USD reserve values and were excluded from reserve aggregation." : null,
    stalePoolCount ? `${stalePoolCount} identity-verified pool(s) had reserve timestamps older than 24 hours and were excluded from reserve aggregation.` : null,
    unknownFreshnessPoolCount ? `${unknownFreshnessPoolCount} identity-verified pool(s) had no provider reserve-update timestamp; freshness could not be independently verified.` : null,
    discrepancy !== null && discrepancy >= 20 ? `Identity-matched, non-stale pool reserve sum differs from token-level reserve by ${discrepancy.toFixed(1)}%; preserve both source values and do not treat them as interchangeable.` : null,
    reserveToMarketCap !== null && reserveToMarketCap > 5 ? `Token-level reported reserves are ${(reserveToMarketCap * 100).toFixed(1)}% of reported market capitalisation (greater than 5×). Treat the reserve figure as an extreme source anomaly pending independent validation; it is not proof of incorrect provider data.` : null,
    pools.some((p) => p.duplicateAddress) ? `${pools.filter((p) => p.duplicateAddress).length} duplicate pool-address group(s) were detected and excluded from the reserve sum.` : null,
  ].filter((x): x is string => Boolean(x));
  return {
    poolCount: pools.length, verifiedPoolCount: verifiedIdentity.length, identityVerifiedPoolCount: verifiedIdentity.length, reserveUsablePoolCount: verified.length, unverifiedPoolCount: identityUnknown + identityMismatch,
    identityUnknownPoolCount: identityUnknown, mismatchedPoolCount: identityMismatch,
    stalePoolCount, unknownFreshnessPoolCount,
    duplicatePoolCount: pools.filter((p) => p.duplicateAddress).length,
    largestPoolSharePct: reserveTotal && reserveTotal > 0 ? sorted[0] / reserveTotal * 100 : null,
    topThreePoolSharePct: reserveTotal && reserveTotal > 0 ? sorted.slice(0, 3).reduce((a, b) => a + b, 0) / reserveTotal * 100 : null,
    poolVolumeTotalUsd: volumeTotal, reportedReserveTotalUsd: reserveTotal,
    reserveDiscrepancyPct: discrepancy, reconciliationStatus, limitations,
  };
}
