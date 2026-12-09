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
function timestampValue(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value < 10_000_000_000 ? value : Math.floor(value / 1000);
  if (typeof value === "string") {
    const numeric = Number(value);
    if (Number.isFinite(numeric) && value.trim() !== "") return numeric < 10_000_000_000 ? numeric : Math.floor(numeric / 1000);
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? Math.floor(parsed / 1000) : null;
  }
  return null;
}
function holderCountValue(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}
function extractHolderRows(payload: any): any[] {
  const candidates = [
    payload?.data?.attributes?.holders_chart,
    payload?.data?.attributes?.holders,
    payload?.data?.attributes?.chart,
    payload?.data?.attributes?.holder_count_chart,
    payload?.data?.attributes?.holder_count,
    payload?.data?.holders_chart,
    payload?.data?.holders,
    payload?.data?.chart,
    payload?.data,
  ];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) return candidate;
    if (candidate && typeof candidate === "object") {
      for (const key of ["data", "points", "items", "series", "values", "records"]) {
        if (Array.isArray(candidate[key])) return candidate[key];
      }
    }
  }
  return [];
}
export async function getHolderChart(mint: string): Promise<{ endpoint: string; trend: HolderTrend | null; responseShape: string }> {
  const endpoint = `/onchain/networks/solana/tokens/${encodeURIComponent(mint)}/holders_chart`;
  const payload = await cgGet(endpoint, { days: "30" });
  const raw = extractHolderRows(payload);
  const points = raw.map((row: any) => {
    if (Array.isArray(row)) return { timestamp: timestampValue(row[0]), count: holderCountValue(row[1]) };
    const a = row?.attributes ?? row?.data ?? row;
    return {
      timestamp: timestampValue(a?.timestamp ?? a?.time ?? a?.date ?? a?.block_timestamp ?? a?.t),
      count: holderCountValue(a?.holders ?? a?.holder_count ?? a?.holders_count ?? a?.count ?? a?.value ?? a?.y),
    };
  }).filter((x: any): x is { timestamp: number; count: number } => x.timestamp !== null && x.count !== null)
    .sort((a: any, b: any) => a.timestamp - b.timestamp);
  const deduped = [...new Map(points.map((point: any) => [point.timestamp, point])).values()];
  const first = deduped[0]?.count ?? null;
  const latest = deduped[deduped.length - 1]?.count ?? null;
  const attributes = payload?.data?.attributes ?? {};
  const responseShape = Object.keys(attributes).join(", ") || (Array.isArray(payload?.data) ? "data[]" : typeof payload?.data);
  return {
    endpoint,
    responseShape,
    trend: deduped.length >= 2 ? {
      observations: deduped.length,
      firstCount: first,
      latestCount: latest,
      changePct: first !== null && first > 0 && latest !== null ? (latest - first) / first * 100 : null,
      points: deduped,
    } : null,
  };
}
