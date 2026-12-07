import { getCoinGeckoCoreData } from "../coingecko";
import { getHolderChart } from "../coingecko/holders";
import { getPoolTrades } from "../coingecko/trades";
import { getCategoryBenchmark } from "../coingecko/discovery";
import { inspectSolanaMint } from "../solana";

export const researchTools = {
  coingeckoCoreResearch: getCoinGeckoCoreData,
  holderTrendResearch: getHolderChart,
  poolTradeResearch: getPoolTrades,
  categoryBenchmarkResearch: getCategoryBenchmark,
  solanaMintInspection: inspectSolanaMint,
};
