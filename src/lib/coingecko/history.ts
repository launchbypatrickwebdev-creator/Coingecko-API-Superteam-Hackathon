import { cgGet } from "./client";
export async function getTokenOhlcv(mint: string) {
  const endpoint = `/onchain/networks/solana/tokens/${encodeURIComponent(mint)}/ohlcv/day`;
  const payload = await cgGet(endpoint, { aggregate: "1", limit: "30" });
  const rows = payload?.data?.attributes?.ohlcv_list ?? [];
  return {
    endpoint,
    candles: Array.isArray(rows) ? rows.map((r: any) => ({
      timestamp: Number(r[0]), open: Number(r[1]), high: Number(r[2]),
      low: Number(r[3]), close: Number(r[4]), volume: Number(r[5]),
    })).filter((x: any) => Object.values(x).every(Number.isFinite) && x.close > 0) : [],
  };
}
export function summarizeOhlcv(candles: { timestamp: number; open: number; high: number; low: number; close: number; volume: number }[]) {
  if (!candles.length) return null;
  const ordered = [...candles].sort((a, b) => a.timestamp - b.timestamp);
  const closes = ordered.map((x) => x.close).filter((x) => Number.isFinite(x) && x > 0);
  if (closes.length < 2) return null;
  const returns = closes.slice(1).map((close, i) => (close / closes[i] - 1) * 100).filter(Number.isFinite);
  // A single return has no dispersion estimate. Require at least three returns
  // (four valid closes) before publishing a volatility statistic.
  const volatilityAvailable = returns.length >= 3;
  const meanReturn = returns.reduce((a, b) => a + b, 0) / returns.length;
  const variance = volatilityAvailable ? returns.reduce((a, b) => a + (b - meanReturn) ** 2, 0) / (returns.length - 1) : null;
  let peak = closes[0], maxDrawdownPct = 0;
  for (const close of closes) {
    peak = Math.max(peak, close);
    maxDrawdownPct = Math.max(maxDrawdownPct, peak > 0 ? (peak - close) / peak * 100 : 0);
  }
  const volumes = ordered.map((x) => x.volume).filter((x) => Number.isFinite(x) && x >= 0).sort((a, b) => a - b);
  const medianVolume = volumes.length ? volumes[Math.floor(volumes.length / 2)] : null;
  const latestVolume = ordered[ordered.length - 1].volume;
  return {
    periodChangePct: closes[0] ? (closes[closes.length - 1] / closes[0] - 1) * 100 : null,
    dailyReturnVolatilityPct: variance === null ? null : Math.sqrt(variance),
    volatilityStatus: volatilityAvailable ? "available" as const : "insufficient_observations" as const,
    returnObservations: returns.length,
    minimumReturnObservations: 3,
    maxDrawdownPct,
    maxSingleDayMovePct: returns.length ? Math.max(...returns.map(Math.abs)) : null,
    medianDailyVolumeUsd: medianVolume,
    latestVolumeVsMedian: medianVolume && medianVolume > 0 ? latestVolume / medianVolume : null,
    observations: closes.length,
  };
}
