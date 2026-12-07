import { cgGet, firstNum } from "./client";
import type { HolderTrend } from "@/types";

export async function getTopHolders(mint: string) {
  const endpoint = `/onchain/networks/solana/tokens/${encodeURIComponent(mint)}/top_holders`;
  const payload = await cgGet(endpoint);
  const rows = Array.isArray(payload?.data) ? payload.data : [];
  const percentages: number[] = rows
    .map((r: any) => firstNum(r?.attributes?.percentage, r?.attributes?.percentage_of_supply, r?.attributes?.balance_percentage))
    .filter((n: number | null): n is number => n !== null);
  return {
    endpoint,
    count: rows.length || null,
    topHolderPercentages: percentages,
    top10Percent: percentages.length ? percentages.slice(0, 10).reduce((a, b) => a + b, 0) : null,
  };
}
export async function getHolderChart(mint: string): Promise<{ endpoint: string; trend: HolderTrend | null }> {
  const endpoint = `/onchain/networks/solana/tokens/${encodeURIComponent(mint)}/holders_chart`;
  const payload = await cgGet(endpoint, { days: "30" });
  const raw = payload?.data?.attributes?.holders_chart ?? payload?.data?.attributes?.holders ?? payload?.data?.attributes?.chart ?? payload?.data;
  const rows = Array.isArray(raw) ? raw : [];
  const points = rows.map((row: any) => {
    if (Array.isArray(row)) return { timestamp: Number(row[0]), count: Number(row[1]) };
    const a = row?.attributes ?? row;
    return { timestamp: Number(a.timestamp ?? a.time ?? a.date), count: Number(a.holders ?? a.holder_count ?? a.count) };
  }).filter((x: any) => Number.isFinite(x.timestamp) && Number.isFinite(x.count))
    .sort((a: any, b: any) => a.timestamp - b.timestamp);
  const first = points[0]?.count ?? null;
  const latest = points[points.length - 1]?.count ?? null;
  return {
    endpoint,
    trend: points.length ? {
      observations: points.length,
      firstCount: first,
      latestCount: latest,
      changePct: first && first > 0 && latest !== null ? (latest - first) / first * 100 : null,
      points,
    } : null,
  };
}
