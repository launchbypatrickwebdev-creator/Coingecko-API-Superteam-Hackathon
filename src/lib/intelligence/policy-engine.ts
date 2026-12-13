import { DEFAULT_POLICY, type AssessmentPolicy, type MarketData, type SolanaData } from "@/types";

export function resolvePolicy(input: unknown): AssessmentPolicy {
  const x = (input && typeof input === "object" ? input : {}) as Partial<AssessmentPolicy>;
  const number = (value: unknown, fallback: number, min: number, max: number) =>
    typeof value === "number" && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
  const bool = (value: unknown, fallback: boolean) => typeof value === "boolean" ? value : fallback;
  return {
    minMarketEvidence: number(x.minMarketEvidence, DEFAULT_POLICY.minMarketEvidence, 1, 10),
    minLiquidityToMarketCapRatio: number(x.minLiquidityToMarketCapRatio, DEFAULT_POLICY.minLiquidityToMarketCapRatio, 0, 1),
    maxVolumeToLiquidityRatio: number(x.maxVolumeToLiquidityRatio, DEFAULT_POLICY.maxVolumeToLiquidityRatio, 0.1, 1000),
    maxTop10HolderPercent: number(x.maxTop10HolderPercent, DEFAULT_POLICY.maxTop10HolderPercent, 0, 100),
    maxSinglePoolSharePercent: number(x.maxSinglePoolSharePercent, DEFAULT_POLICY.maxSinglePoolSharePercent, 0, 100),
    maxTopSenderVolumeSharePercent: number(x.maxTopSenderVolumeSharePercent, DEFAULT_POLICY.maxTopSenderVolumeSharePercent, 0, 100),
    maxPriceChange24hPct: number(x.maxPriceChange24hPct, DEFAULT_POLICY.maxPriceChange24hPct, 1, 10000),
    requireMintVerified: bool(x.requireMintVerified, DEFAULT_POLICY.requireMintVerified),
    blockPermanentDelegate: bool(x.blockPermanentDelegate, DEFAULT_POLICY.blockPermanentDelegate),
    blockTransferHook: bool(x.blockTransferHook, DEFAULT_POLICY.blockTransferHook),
    blockPausable: bool(x.blockPausable, DEFAULT_POLICY.blockPausable),
  };
}
export function evaluatePolicy(market: MarketData, solana: SolanaData, policy: AssessmentPolicy): string[] {
  const violations: string[] = [];
  if (policy.requireMintVerified && !solana.mintVerified) violations.push("A verified SPL Token or Token-2022 mint is required by policy.");
  if (policy.blockPermanentDelegate && solana.extensions.some((x) => x.name === "PermanentDelegate")) violations.push("Policy blocks tokens with a PermanentDelegate extension.");
  if (policy.blockTransferHook && solana.extensions.some((x) => x.name === "TransferHook")) violations.push("Policy blocks tokens with a TransferHook extension.");
  if (policy.blockPausable && solana.extensions.some((x) => ["Pausable", "PausableConfig"].includes(x.name))) violations.push("Policy blocks tokens with a Pausable extension.");
  const top10 = solana.ownerConcentration?.top10OwnerPercent ?? market.holderData?.top10Percent;
  if (top10 !== null && top10 !== undefined && top10 > policy.maxTop10HolderPercent) violations.push(`Top-10 ${solana.ownerConcentration?.top10OwnerPercent !== null && solana.ownerConcentration?.top10OwnerPercent !== undefined ? "resolved owner" : "provider holder-row"} concentration (${top10.toFixed(1)}%) exceeds the configured ${policy.maxTop10HolderPercent}% limit.`);
  const poolShare = market.poolComparison?.freshnessVerifiedLargestPoolSharePct ?? null;
  if (poolShare !== null && poolShare !== undefined && poolShare > policy.maxSinglePoolSharePercent) violations.push(`The largest freshness-verified indexed pool represents ${poolShare.toFixed(1)}% of freshness-verified provider-reported pool reserves, above the configured ${policy.maxSinglePoolSharePercent}% limit.`);
  const walletShare = market.tradeAnalysis?.identifiedWalletTopSharePct;
  if (walletShare !== null && walletShare !== undefined && walletShare > policy.maxTopSenderVolumeSharePercent) violations.push(`The largest wallet-candidate account in the sampled trade set accounts for ${walletShare.toFixed(1)}% of total sampled USD volume, above the configured ${policy.maxTopSenderVolumeSharePercent}% limit. This is a wallet-candidate account concentration signal, not evidence of a person's identity, beneficial ownership or control.`);
  if (market.priceChange24hPct !== null && Math.abs(market.priceChange24hPct) > policy.maxPriceChange24hPct) violations.push(`Absolute 24-hour price movement (${Math.abs(market.priceChange24hPct).toFixed(1)}%) exceeds the configured ${policy.maxPriceChange24hPct}% limit.`);
  const reservesReconciled = market.poolComparison?.reconciliationStatus === "reconciled";
  if (reservesReconciled && market.liquidityUsd !== null && market.marketCapUsd && market.marketCapUsd > 0 && market.liquidityUsd / market.marketCapUsd < policy.minLiquidityToMarketCapRatio) violations.push("Reconciled reported reserves are below the configured share of reported market capitalisation.");
  if (reservesReconciled && market.liquidityUsd && market.volume24hUsd !== null && market.volume24hUsd / market.liquidityUsd > policy.maxVolumeToLiquidityRatio) violations.push("Reconciled reported 24-hour volume is unusually high relative to reserves under the configured policy; investigate turnover and pool quality.");
  return violations;
}
