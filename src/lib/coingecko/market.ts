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
    priceChange24hPct: firstNum(a.price_change_percentage?.h24, a.price_change_percentage?.["24h"]),
  };
}

export function parsePools(payload: any): PoolData[] {
  const rows = Array.isArray(payload?.data) ? payload.data : [];
  return rows.map((item: any) => {
    const a = item?.attributes ?? {};
    const dex = item?.relationships?.dex?.data?.id;
    return {
      name: String(a.name || a.address || "Solana pool"),
      address: a.address ? String(a.address) : null,
      dex: dex ? String(dex) : null,
      reserveUsd: firstNum(a.reserve_in_usd, a.total_reserve_in_usd),
      volume24hUsd: firstNum(a.volume_usd?.h24, a.volume_usd?.["24h"]),
      priceChange24hPct: firstNum(a.price_change_percentage?.h24, a.price_change_percentage?.["24h"]),
    };
  });
}

export function comparePools(pools: PoolData[]): PoolComparison | null {
  if (!pools.length) return null;
  const reserves = pools.map((p) => p.reserveUsd ?? 0);
  const volumes = pools.map((p) => p.volume24hUsd ?? 0);
  const reserveTotal = reserves.some((n) => n > 0) ? reserves.reduce((a, b) => a + b, 0) : null;
  const volumeTotal = volumes.some((n) => n > 0) ? volumes.reduce((a, b) => a + b, 0) : null;
  const sorted = [...reserves].sort((a, b) => b - a);
  return {
    poolCount: pools.length,
    largestPoolSharePct: reserveTotal && reserveTotal > 0 ? sorted[0] / reserveTotal * 100 : null,
    topThreePoolSharePct: reserveTotal && reserveTotal > 0 ? sorted.slice(0, 3).reduce((a, b) => a + b, 0) / reserveTotal * 100 : null,
    poolVolumeTotalUsd: volumeTotal,
    reportedReserveTotalUsd: reserveTotal,
  };
}
