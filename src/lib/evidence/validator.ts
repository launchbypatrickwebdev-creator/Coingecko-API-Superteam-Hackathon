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
  const reserves = market.poolComparison?.reportedReserveTotalUsd;
  if (reserves !== null && reserves !== undefined && market.liquidityUsd !== null && market.liquidityUsd > 0) {
    const relativeDifference = Math.abs(reserves - market.liquidityUsd) / market.liquidityUsd * 100;
    if (relativeDifference >= 20) conflicts.push({
      title: "Pool reserve figures differ across provider responses",
      detail: `The sum of the returned pool reserves (${reserves.toFixed(0)} USD) differs from the token-level reported reserve figure (${market.liquidityUsd.toFixed(0)} USD) by ${relativeDifference.toFixed(1)}%. Pool identity verification and reserve validation are applied before aggregation; these values may still use different pool coverage or update times. Preserve both source values and do not silently substitute one for the other. The discrepancy is not evidence of misconduct.`,
      observedValue: { poolReserveSumUsd: reserves, tokenReportedLiquidityUsd: market.liquidityUsd, relativeDifferencePct: relativeDifference },
    });
  }
  if ((market.poolComparison?.stalePoolCount ?? 0) > 0) conflicts.push({
    title: "Stale pool reserve observations excluded",
    detail: `${market.poolComparison?.stalePoolCount} identity-verified pool(s) carried reserve timestamps older than 24 hours and were excluded from reserve aggregation. The remaining pool sample may still be incomplete.`,
    observedValue: { stalePoolCount: market.poolComparison?.stalePoolCount, reserveSumUsd: market.poolComparison?.reportedReserveTotalUsd },
  });
  if (market.liquidityUsd !== null && market.marketCapUsd !== null && market.marketCapUsd > 0
    && market.liquidityUsd / market.marketCapUsd > 5) conflicts.push({
    title: "Reported reserves are extreme relative to market capitalisation",
    detail: "Token-level reported reserves exceed five times reported market capitalisation. This is an outlier requiring independent validation of pool coverage, duplicate inclusion, reserve units and valuation snapshots; it is not proof that the provider data is wrong.",
    observedValue: { tokenReportedLiquidityUsd: market.liquidityUsd, marketCapUsd: market.marketCapUsd, reserveToMarketCapPct: market.liquidityUsd !== null && market.marketCapUsd ? market.liquidityUsd / market.marketCapUsd * 100 : null },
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
