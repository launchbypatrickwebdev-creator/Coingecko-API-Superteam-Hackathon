import type { EvidenceItem, MarketData } from "@/types";

export function validateEvidence(items: EvidenceItem[]): EvidenceItem[] {
  const ids = new Set<string>();
  return items.filter((item) => {
    if (!item || typeof item.id !== "string" || ids.has(item.id)) return false;
    if (!item.source?.trim() || !item.endpoint?.trim() || !item.title?.trim()) return false;
    if (!Number.isFinite(Date.parse(item.observedAt))) return false;
    ids.add(item.id);
    return true;
  });
}
export function findMarketEvidenceConflicts(market: MarketData): Array<{ title: string; detail: string; observedValue: unknown }> {
  const conflicts: Array<{ title: string; detail: string; observedValue: unknown }> = [];
  const reserves = market.poolComparison?.rawPositiveReserveTotalUsd ?? market.poolComparison?.reportedReserveTotalUsd;
  if (reserves !== null && reserves !== undefined && market.liquidityUsd !== null && market.liquidityUsd > 0) {
    const relativeDifference = Math.abs(reserves - market.liquidityUsd) / market.liquidityUsd * 100;
    if (relativeDifference >= 20) conflicts.push({
      title: "Pool reserve figures differ across provider responses",
      detail: `The raw sum of positive identity-matched provider-reported pool USD values (${reserves.toFixed(0)} USD) differs from the token-level reported reserve figure (${market.liquidityUsd.toFixed(0)} USD) by ${relativeDifference.toFixed(1)}%. Unknown-freshness records remain in this raw total; only timestamp-verified fresh records enter the freshness-qualified total. No independent on-chain pool token-account balance validation was performed. Preserve both source values and do not silently substitute one for the other. The discrepancy is not evidence of misconduct.`,
      observedValue: { poolReserveSumUsd: reserves, tokenReportedLiquidityUsd: market.liquidityUsd, relativeDifferencePct: relativeDifference },
    });
  }
  if ((market.poolComparison?.stalePoolCount ?? 0) > 0) conflicts.push({
    title: "Stale pool reserve observations excluded from freshness-qualified total",
    detail: `${market.poolComparison?.stalePoolCount} identity-verified pool(s) carried reserve timestamps older than 24 hours and were excluded from the freshness-qualified total. Raw provider values remain separately reported.`,
    observedValue: { stalePoolCount: market.poolComparison?.stalePoolCount, freshnessVerifiedReserveSumUsd: market.poolComparison?.freshnessVerifiedReserveTotalUsd, rawPositiveReserveSumUsd: market.poolComparison?.rawPositiveReserveTotalUsd },
  });
  if (market.liquidityUsd !== null && market.marketCapUsd !== null && market.marketCapUsd > 0
    && market.liquidityUsd / market.marketCapUsd > 5) conflicts.push({
    title: "Reported reserves are extreme relative to market capitalisation",
    detail: "Token-level reported reserves exceed five times reported market capitalisation. This is an outlier requiring independent validation of pool coverage, duplicate inclusion, reserve units and valuation snapshots; it is not proof that the provider data is wrong.",
    observedValue: { tokenReportedLiquidityUsd: market.liquidityUsd, marketCapUsd: market.marketCapUsd, reserveToMarketCapPct: market.liquidityUsd !== null && market.marketCapUsd ? market.liquidityUsd / market.marketCapUsd * 100 : null },
  });
  if ((market.poolComparison?.unknownFreshnessPoolCount ?? 0) > 0) conflicts.push({
    title: "Pool reserve freshness could not be verified",
    detail: `${market.poolComparison?.unknownFreshnessPoolCount} identity-matched pool record(s) have no reserve-update timestamp. Their positive provider-reported USD values are included only in the raw total and excluded from the freshness-verified total. Missing timestamps are not evidence that records are fresh.`,
    observedValue: { unknownFreshnessPoolCount: market.poolComparison?.unknownFreshnessPoolCount, rawPositiveReserveSumUsd: market.poolComparison?.rawPositiveReserveTotalUsd, freshnessVerifiedReserveSumUsd: market.poolComparison?.freshnessVerifiedReserveTotalUsd },
  });
  if ((market.poolComparison?.duplicatePoolCount ?? 0) > 0) conflicts.push({
    title: "Duplicate pool addresses detected",
    detail: `${market.poolComparison?.duplicatePoolCount} pool address(es) appeared more than once. Repeated records are excluded from the reserve sum; each retained address is counted once.`,
    observedValue: { duplicatePoolCount: market.poolComparison?.duplicatePoolCount, verifiedPoolCount: market.poolComparison?.verifiedPoolCount },
  });
  if (market.poolComparison?.reconciliationStatus === "unverified_pool_identity") conflicts.push({
    title: "Pool reserve aggregation could not be identity-verified",
    detail: "Returned pool records did not expose enough base/quote-token relationship data to confirm that each pool contains the investigated mint. These records are excluded from verified pool-reserve aggregation.",
    observedValue: { returnedPools: market.poolComparison.poolCount, verifiedPools: market.poolComparison.verifiedPoolCount ?? 0, unverifiedPools: market.poolComparison.unverifiedPoolCount ?? 0 },
  });
  return conflicts;
}
