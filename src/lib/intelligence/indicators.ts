import type { MarketData } from "@/types";
import { summarizeOhlcv } from "../coingecko/history";
export function calculateIndicators(market: MarketData) {
  const historical = summarizeOhlcv(market.ohlcv);
  const reserveReconciled = market.poolComparison?.reconciliationStatus === "reconciled";
  const liquidityToMarketCap = reserveReconciled && market.liquidityUsd !== null && market.marketCapUsd && market.marketCapUsd > 0 ? market.liquidityUsd / market.marketCapUsd : null;
  const volumeToLiquidity = reserveReconciled && market.volume24hUsd !== null && market.liquidityUsd && market.liquidityUsd > 0 ? market.volume24hUsd / market.liquidityUsd : null;
  const fdvToMarketCap = market.fdvUsd !== null && market.marketCapUsd && market.marketCapUsd > 0 ? market.fdvUsd / market.marketCapUsd : null;
  return { liquidityToMarketCap, volumeToLiquidity, fdvToMarketCap, historical };
}
