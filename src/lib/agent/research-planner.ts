import type { MarketData, ResearchStep } from "@/types";
import { summarizeOhlcv } from "../coingecko/history";

export function createResearchPlan(market?: MarketData): ResearchStep[] {
  const indicators = market ? summarizeOhlcv(market.ohlcv) : null;
  const turnover = market?.liquidityUsd && market.volume24hUsd !== null
    ? market.volume24hUsd / market.liquidityUsd : null;
  const holderConcentration = market?.holderData?.top10Percent ?? null;
  const unusualActivity = (turnover !== null && turnover >= 8)
    || (indicators?.dailyReturnVolatilityPct !== null && indicators?.dailyReturnVolatilityPct !== undefined && indicators.dailyReturnVolatilityPct >= 12)
    || (market?.tradeAnalysis?.topSenderVolumeSharePct !== null && market?.tradeAnalysis?.topSenderVolumeSharePct !== undefined && market.tradeAnalysis.topSenderVolumeSharePct >= 45);
  const categoryUseful = Boolean(market?.coingeckoId)
    && (Math.abs(market?.priceChange24hPct ?? 0) >= 15 || (indicators?.dailyReturnVolatilityPct ?? 0) >= 10);
  return [
    { id: "asset_identity", reason: "Resolve the supplied mint against CoinGecko's Solana onchain token index.", priority: "required", status: "completed" },
    { id: "solana_mint", reason: "Independently verify current mint state; optional largest-account and authority-history checks are tracked separately.", priority: "required", status: "completed" },
    { id: "pool_comparison", reason: "Compare indexed pool reserves, volume and concentration.", priority: "required", status: market?.topPools.length ? "completed" : "unavailable" },
    { id: "historical_ohlcv", reason: "Calculate period movement, daily returns, realized dispersion, drawdown and volume outliers; volatility requires at least three return observations.", priority: "required", status: (indicators?.volatilityStatus === "available") ? "completed" : (market?.ohlcv.length ?? 0) >= 2 ? "partial" : "unavailable", detail: indicators?.volatilityStatus === "available" ? `${indicators.returnObservations} daily returns support a volatility estimate.` : (market?.ohlcv.length ?? 0) >= 2 ? `${indicators?.returnObservations ?? (market?.ohlcv.length ?? 0)-1} return observation(s); period movement remains available but volatility is withheld.` : "Insufficient OHLCV observations." },
    { id: "holder_distribution", reason: "Inspect top-holder concentration and provider coverage.", priority: "conditional", status: market?.holderData?.top10Percent !== null && market?.holderData?.top10Percent !== undefined ? "completed" : "unavailable" },
    { id: "trade_patterns", reason: "Analyse sampled trade sides, transaction senders, trade sizes and concentration.", priority: "required", status: market?.tradeAnalysis ? "completed" : "unavailable" },
    { id: "holder_trend", reason: holderConcentration === null ? "Holder concentration is missing, so retrieve historical holder counts if available." : "Check holder-count trend to contextualise current concentration.", priority: "conditional", status: holderConcentration === null || holderConcentration >= 65 ? "planned" : "skipped" },
    { id: "pool_trade_followup", reason: "Investigate individual pool trades because market activity has unusual turnover, volatility or transaction-sender concentration.", priority: "conditional", status: unusualActivity ? "planned" : "skipped" },
    { id: "category_benchmark", reason: "Compare token 24-hour movement with its CoinGecko category peers when the signal is material.", priority: "conditional", status: categoryUseful ? "planned" : "skipped" },
    { id: "token2022_controls", reason: "Inspect supported Token-2022 extensions and any transfer-hook program account.", priority: "conditional", status: "planned" },
    { id: "authority_history", reason: "Sample recent mint-address transactions for parsed authority changes.", priority: "conditional", status: "planned" },
    { id: "owner_aggregation", reason: "Resolve owners of largest token accounts and aggregate balances by owner where RPC returns owner data.", priority: "conditional", status: "planned" },
    { id: "holder_distribution_history", reason: "Retrieve dated wallet-owner distribution snapshots from Bitquery when configured; distinguish these from holder-count-only charts.", priority: "conditional", status: "planned" },
    { id: "market_integrity_graph", reason: "Build a sample-bounded relationship graph across wallets, trades and leading pools.", priority: "conditional", status: "planned" },
    { id: "transaction_intelligence", reason: "Evaluate the proposed transaction notional, direction, restrictions and live route quote when supplied.", priority: "conditional", status: "planned" },
  ];
}
export function setStep(steps: ResearchStep[], id: string, status: ResearchStep["status"], detail?: string) {
  const step = steps.find((x) => x.id === id);
  if (step) { step.status = status; if (detail) step.detail = detail; }
}
