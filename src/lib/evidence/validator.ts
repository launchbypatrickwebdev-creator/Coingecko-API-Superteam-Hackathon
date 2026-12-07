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
    if (relativeDifference >= 50) conflicts.push({
      title: "Pool reserve figures differ across provider responses",
      detail: `The sum of the returned pool reserves (${reserves.toFixed(0)} USD) differs from the token-level reported reserve figure (${market.liquidityUsd.toFixed(0)} USD) by ${relativeDifference.toFixed(1)}%. These values may use different pool coverage or update times; the discrepancy is not evidence of misconduct.`,
      observedValue: { poolReserveSumUsd: reserves, tokenReportedLiquidityUsd: market.liquidityUsd, relativeDifferencePct: relativeDifference },
    });
  }
  return conflicts;
}
