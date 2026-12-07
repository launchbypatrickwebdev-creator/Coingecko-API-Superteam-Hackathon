export interface SettlementInputs{
  assetAmount:number;assetUsdPrice:number;destinationCurrency:string;fxRate:number;providerFeePct:number;fixedFee:number;quoteSource:string;
}
export function assessDeclaredSettlement(input:SettlementInputs){
  const grossUsd=input.assetAmount*input.assetUsdPrice;
  const variableFee=grossUsd*input.providerFeePct/100;
  const netUsd=Math.max(0,grossUsd-variableFee-input.fixedFee);
  return {
    grossUsd,variableFee,fixedFee:input.fixedFee,netUsd,fxRate:input.fxRate,
    estimatedDestinationAmount:netUsd*input.fxRate,destinationCurrency:input.destinationCurrency,
    quoteSource:input.quoteSource,
    status:"user_supplied_estimate" as const,
    limitations:[
      "FX rate, fees and provider name are user-supplied inputs, not independently verified provider quotes.",
      "This is not a redemption guarantee, payment instruction or confirmation of fiat availability.",
      "Provider settlement, bank credit, compliance review and local payout status require separate provider evidence.",
    ],
  };
}
