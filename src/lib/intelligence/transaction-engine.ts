import type { MarketData, SolanaData, TransactionIntent, TransactionIntelligence, TransactionQuote, RiskScenario } from "@/types";

const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const JUPITER_DEFAULT = "https://api.jup.ag/swap/v1/quote";

export async function assessTransactionIntent(
  mint: string, market: MarketData, solana: SolanaData, intent: TransactionIntent,
): Promise<TransactionIntelligence> {
  const reasons: string[] = [];
  const reserve = market.poolComparison?.reconciliationStatus === "reconciled" ? market.liquidityUsd : null;
  const reserveRatioPct = reserve && reserve > 0 ? intent.amountUsd / reserve * 100 : null;
  if (reserveRatioPct !== null) {
    if (reserveRatioPct >= 10) reasons.push(`The proposed notional is ${reserveRatioPct.toFixed(1)}% of reported pool reserves; reserve value is not executable depth.`);
    else if (reserveRatioPct >= 3) reasons.push(`The proposed notional is ${reserveRatioPct.toFixed(1)}% of reported reserves; obtain a live route quote and verify slippage.`);
  } else reasons.push(market.liquidityUsd !== null ? "Raw provider reserve data exists, but a validated liquidity baseline is unavailable because the pool and token-level reserve evidence has not reconciled." : "Reported reserve data is unavailable; transaction-size liquidity exposure cannot be contextualised.");
  if (solana.freezeAuthority) reasons.push("A freeze authority is active and may affect token-account transferability.");
  if (solana.mintAuthority) reasons.push("A mint authority is active; additional supply can potentially be issued.");
  if (solana.extensions.some(x=>x.name==="NonTransferable")) reasons.push("The mint has a NonTransferable extension.");
  if (solana.extensions.some(x=>["Pausable","PausableConfig"].includes(x.name))) reasons.push("A pause capability is configured.");
  if (solana.extensions.some(x=>x.name==="TransferFeeConfig")) reasons.push("A transfer-fee configuration may reduce the amount received; the applicable fee schedule must be checked for the actual transfer.");
  if (solana.extensions.some(x=>x.name==="DefaultAccountState")) reasons.push("A default token-account state is configured; newly created recipient accounts may require state-specific checks.");
  if (solana.transferHook) reasons.push("A transfer hook executes during transfers; its runtime behaviour has not been audited.");
  if (solana.extensions.some(x=>x.name==="PermanentDelegate")) reasons.push("A permanent delegate capability is configured.");
  if (market.tradeAnalysis?.identifiedWalletTopSharePct !== null && market.tradeAnalysis?.identifiedWalletTopSharePct !== undefined
      && market.tradeAnalysis.identifiedWalletTopSharePct >= 45) reasons.push("Sampled USD volume is concentrated among system-owned wallet-candidate senders; this does not establish human identity or common ownership.");
  if (!solana.mintVerified || market.priceUsd === null || solana.decimals === null) {
    return { intent, status:"insufficient_data", riskLevel:"unknown", reasons:[...reasons,"A verified mint, decimals and current price are required to size a route quote."], reserveRatioPct, quote:null, selectedPoolMatched:false, selectedPoolNote:"A selected pool address is contextual only; no pool-specific route was enforced." };
  }
  const amountRaw = intent.direction === "buy"
    ? BigInt(Math.round(intent.amountUsd * 1_000_000)).toString()
    : (() => {
        const tokenUnits = intent.amountUsd / market.priceUsd!;
        const raw = Math.floor(tokenUnits * (10 ** solana.decimals!));
        return Number.isFinite(raw) && raw > 0 && raw < Number.MAX_SAFE_INTEGER ? BigInt(raw).toString() : "0";
      })();
  if (amountRaw === "0") return { intent, status:"insufficient_data", riskLevel:"unknown", reasons:[...reasons,"The requested notional could not be converted into a valid input amount."], reserveRatioPct, quote:null, selectedPoolMatched:false, selectedPoolNote:"A selected pool address is contextual only; no pool-specific route was enforced." };
  const inputMint = intent.direction === "buy" ? USDC : mint;
  const outputMint = intent.direction === "buy" ? mint : USDC;
  const configuredBase = process.env.JUPITER_QUOTE_API_URL?.trim() || "";
  const hasApiKey = Boolean(process.env.JUPITER_API_KEY?.trim());
  const safeConfiguredBase = configuredBase && !/lite-api\.jup\.ag|quote-api\.jup\.ag/i.test(configuredBase)
    ? configuredBase : "";
  const base = ((hasApiKey && safeConfiguredBase) || (hasApiKey ? JUPITER_DEFAULT : "https://api.jup.ag/swap/v2/order")).replace(/\/+$/, "");
  let quote: TransactionQuote;
  try {
    const url=new URL(base);
    url.searchParams.set("inputMint",inputMint); url.searchParams.set("outputMint",outputMint);
    url.searchParams.set("amount",amountRaw);
    if (hasApiKey && base.includes("/swap/v1/quote")) {
      url.searchParams.set("slippageBps","100");
      url.searchParams.set("instructionVersion","V2");
    }
    const headers: Record<string,string> = { accept: "application/json" };
    if (hasApiKey) headers["x-api-key"] = process.env.JUPITER_API_KEY!;
    const response=await fetch(url,{headers,cache:"no-store",signal:AbortSignal.timeout(12000)});
    if(!response.ok) throw new Error(`Jupiter quote service returned HTTP ${response.status}.`);
    const data=await response.json();
    if(data?.outAmount===undefined||data?.outAmount===null)throw new Error("Jupiter quote response did not include an output amount.");
    const priceImpact=data?.priceImpactPct===null||data?.priceImpactPct===undefined||data?.priceImpactPct===""?NaN:Number(data.priceImpactPct);
    const labels:string[]=Array.isArray(data?.routePlan)?data.routePlan.map((x:any)=>String(x?.swapInfo?.label??"Unknown DEX")):[];
    quote={
      provider:"Jupiter Swap Quote API",status:"quoted",inputMint,outputMint,inputAmountRaw:String(data?.inAmount??amountRaw),
      outputAmountRaw:String(data?.outAmount??""),priceImpactPct:Number.isFinite(priceImpact)?priceImpact:null,
      routeLabels:[...new Set(labels)],routePlanCount:labels.length,
      contextSlot:Number.isFinite(Number(data?.contextSlot))?Number(data.contextSlot):null,error:null,
      assumptions:[
        "Indicative route quote only; no transaction was built, simulated or signed.",
        "Quote can change before execution.",
        "Buy-side sizing assumes 1 USDC is approximately USD 1; stablecoin depeg risk is not modelled.",
        "Sell-side input sizing uses CoinGecko spot price as a notional conversion proxy; actual fill value may differ.",
        "A selected pool address is not enforced as the route; Jupiter may route across venues.",
        "Displayed reserve-to-notional ratio is a reserve proxy, not executable depth.",
      ],
    };
  } catch(error) {
    quote={
      provider:"Jupiter Swap Quote API",status:"unavailable",inputMint,outputMint,inputAmountRaw:amountRaw,
      outputAmountRaw:null,priceImpactPct:null,routeLabels:[],routePlanCount:0,contextSlot:null,
      error:error instanceof Error?error.message:"Quote request failed.",
      assumptions:["No executable-depth conclusion is possible without a current quote."],
    };
  }
  const quoteSweep = await Promise.all([100,1000,10000].map(async (notionalUsd)=>{
    const sweepRaw = intent.direction === "buy"
      ? BigInt(Math.round(notionalUsd*1_000_000)).toString()
      : (()=>{const units=notionalUsd/market.priceUsd!;const raw=Math.floor(units*(10**solana.decimals!));return Number.isFinite(raw)&&raw>0&&raw<Number.MAX_SAFE_INTEGER?BigInt(raw).toString():"0";})();
    if(sweepRaw==="0")return {notionalUsd,status:"unavailable" as const,priceImpactPct:null,outputAmountRaw:null,routeLabels:[],error:"Notional could not be converted into a valid token amount."};
    try{
      const url=new URL(base);url.searchParams.set("inputMint",inputMint);url.searchParams.set("outputMint",outputMint);
      url.searchParams.set("amount",sweepRaw);url.searchParams.set("slippageBps","100");url.searchParams.set("restrictIntermediateTokens","true");
      const response=await fetch(url,{cache:"no-store",signal:AbortSignal.timeout(12000)});
      if(!response.ok)throw new Error(`HTTP ${response.status}`);
      const data=await response.json();if(data?.outAmount===undefined||data?.outAmount===null)throw new Error("Quote response did not include an output amount.");
      const impact=data?.priceImpactPct===null||data?.priceImpactPct===undefined||data?.priceImpactPct===""?NaN:Number(data.priceImpactPct);
      return {notionalUsd,status:"quoted" as const,priceImpactPct:Number.isFinite(impact)?impact:null,
        outputAmountRaw:String(data?.outAmount??""),routeLabels:Array.from(new Set<string>(Array.isArray(data?.routePlan)?data.routePlan.map((x:any):string=>String(x?.swapInfo?.label??"Unknown DEX")):[])),error:null};
    }catch(error){return {notionalUsd,status:"unavailable" as const,priceImpactPct:null,outputAmountRaw:null,routeLabels:[],error:error instanceof Error?error.message:"Quote unavailable."};}
  }));
  if(quote.status==="quoted" && quote.priceImpactPct!==null) {
    if(quote.priceImpactPct>=5) reasons.push(`The live quote reports ${quote.priceImpactPct.toFixed(2)}% price impact for this notional.`);
    else if(quote.priceImpactPct>=2) reasons.push(`The live quote reports ${quote.priceImpactPct.toFixed(2)}% price impact; review slippage and route assumptions.`);
  }
  if(quote.status==="unavailable") reasons.push(`Live route quote unavailable: ${quote.error}`);
  if(!reasons.length) reasons.push("No configured transaction-specific threshold was triggered by the returned evidence; this is not a guarantee of execution.");
  const impact=quote.priceImpactPct;
  const high= (impact!==null&&impact>=5) || (reserveRatioPct!==null&&reserveRatioPct>=10)
    || solana.extensions.some(x=>x.name==="NonTransferable");
  const moderate= high || (impact!==null&&impact>=2) || (reserveRatioPct!==null&&reserveRatioPct>=3)
    || Boolean(solana.freezeAuthority||solana.transferHook||solana.mintAuthority)
    || solana.extensions.some(x=>["Pausable","PausableConfig","PermanentDelegate","TransferFeeConfig","DefaultAccountState"].includes(x.name))
    || (market.tradeAnalysis?.identifiedWalletTopSharePct??0)>=45;
  return {
    intent,status:quote.status==="quoted"?"quoted":"quote_unavailable",
    riskLevel:quote.status!=="quoted"?(high?"high":moderate?"moderate":"unknown"):high?"high":moderate?"moderate":"low",
    reasons,reserveRatioPct,quote,quoteSweep,selectedPoolMatched:false,
    selectedPoolNote:intent.poolAddress
      ? "The supplied pool is recorded as user context but is not forced by the Jupiter quote. The quote may route through other venues."
      : "No individual pool was selected; the route quote may aggregate across supported venues.",
  };
}
export function buildRiskScenarios(market: MarketData, solana: SolanaData): RiskScenario[] {
  const reserveStatus = market.poolComparison?.reconciliationStatus ?? "insufficient_data";
  const reserveTrusted = reserveStatus === "reconciled";
  const liquidity = reserveTrusted ? market.liquidityUsd : null;
  const holder=market.holderData?.top10Percent;
  const scenarios:RiskScenario[]=[
    {
      id:"liquidity-half",title:"50% reported-liquidity reduction",
      assumption:"Hypothetically reduce the reported aggregate reserve figure by half; this is a sensitivity exercise, not a forecast.",
      observedBaseline:liquidity===null?(market.liquidityUsd!==null?`Raw provider reserve data is available, but a validated liquidity baseline is unavailable because the reserve evidence has not reconciled (${reserveStatus.replaceAll("_", " ")}).`: "No raw provider reserve baseline is available."):`Validated reported reserves: $${liquidity.toLocaleString("en-US",{maximumFractionDigits:0})}`,
      stressedCondition:liquidity===null?"Cannot quantify without a reserve baseline":`Illustrative remaining reserves: $${(liquidity/2).toLocaleString("en-US",{maximumFractionDigits:0})}`,
      implication:liquidity===null?"Liquidity stress remains qualitative; raw provider values are retained for transparency but are not used as a validated baseline.":"A fixed trade would represent twice the same share of the reduced reserve figure; actual price impact requires pool-specific curve and route data.",
      status:liquidity===null?"qualitative_only":"quantified_proxy",
    },
    {
      id:"holder-distribution",title:"Top holders distribute",
      assumption:"Hypothetically, the currently reported top-holder group sells a portion of its observed supply share.",
      observedBaseline:holder===null||holder===undefined?"Current top-holder concentration unavailable":`Top-10 provider-reported holder rows: ${holder.toFixed(2)}% of supply`,
      stressedCondition:holder===null||holder===undefined?"No holder concentration baseline":`Potential supply overhang is bounded by the observed ${holder.toFixed(2)}% group, not a forecast of actual selling.`,
      implication:"Wallet-level intent, correlated ownership and available bids are not established by a holder concentration snapshot.",
      status:"qualitative_only",
    },
    {
      id:"main-pool-unavailable",title:"Largest indexed pool becomes unavailable",
      assumption:"Hypothetically assume the largest indexed pool cannot be used.",
      observedBaseline:market.poolComparison?.largestPoolSharePct===null||market.poolComparison?.largestPoolSharePct===undefined?"Pool concentration unavailable":`Largest indexed pool share: ${market.poolComparison.largestPoolSharePct.toFixed(1)}% of reported reserves`,
      stressedCondition:market.poolComparison?.largestPoolSharePct===null||market.poolComparison?.largestPoolSharePct===undefined?"Impact cannot be quantified":"Remaining indexed reserve base may be materially lower; alternative routes must be re-quoted.",
      implication:"Pool reserve shares are not executable depth and do not establish the existence of an alternative route.",
      status:"qualitative_only",
    },
    {
      id:"transfer-restriction",title:"Transfer restriction or hook rejects a transfer",
      assumption:"Hypothetically assume a configured transfer control blocks a transfer.",
      observedBaseline:solana.transferHook?`Transfer hook configured: ${solana.transferHook.programId}`:solana.extensions.length?`${solana.extensions.length} supported Token-2022 extensions inspected`:"No supported Token-2022 transfer control identified in the current inspection",
      stressedCondition:solana.transferHook?"A transfer can fail if hook logic or required extra accounts reject/omit the transfer.":"A new or undiscovered transfer restriction cannot be ruled out from partial data.",
      implication:"The agent has not executed a transfer simulation or audited hook bytecode; inspect current configuration and simulate with a wallet before sending.",
      status:"qualitative_only",
    },
  ];
  scenarios.push({
    id:"trading-activity-collapse",title:"Trading activity falls by 75%",
    assumption:"Hypothetically reduce the reported 24-hour volume by 75%; this is a sensitivity assumption, not a prediction.",
    observedBaseline:market.volume24hUsd===null?"Reported 24-hour volume unavailable":`Reported 24-hour volume: $${market.volume24hUsd.toLocaleString("en-US",{maximumFractionDigits:0})}`,
    stressedCondition:market.volume24hUsd===null?"Cannot quantify without a volume baseline":`Illustrative stressed volume: $${(market.volume24hUsd*0.25).toLocaleString("en-US",{maximumFractionDigits:0})}`,
    implication:"A volume decline may reduce the opportunity to enter or exit, but volume alone does not establish executable depth or market-maker availability.",
    status:market.volume24hUsd===null?"qualitative_only":"quantified_proxy",
  });
  if(liquidity!==null&&liquidity>0){
    for(const reductionPct of [25,50,75]){
      const remaining=liquidity*(1-reductionPct/100);
      const exposure=market.volume24hUsd!==null&&remaining>0?market.volume24hUsd/remaining:null;
      scenarios.push({id:`liquidity-haircut-${reductionPct}`,title:`${reductionPct}% reported-reserve haircut`,
        assumption:`Apply a hypothetical ${reductionPct}% reduction to aggregate reported reserves. This is a deterministic sensitivity case, not an AMM curve or forecast.`,
        observedBaseline:`Reported aggregate reserves: $${liquidity.toLocaleString("en-US",{maximumFractionDigits:0})}`,
        stressedCondition:`Illustrative remaining reported reserves: $${remaining.toLocaleString("en-US",{maximumFractionDigits:0})}`,
        implication:exposure===null?"No volume-to-stressed-reserve proxy is available.":`Reported 24-hour volume / stressed reserves would be ${exposure.toFixed(2)}×. This is a turnover proxy, not executable depth or a predicted price impact.`,status:"quantified_proxy"});
    }
  }
  const ownerTop10=solana.ownerConcentration?.top10OwnerPercent;
  if(ownerTop10!==null&&ownerTop10!==undefined){
    for(const sellPct of [10,25,50])scenarios.push({id:`sampled-owner-sell-${sellPct}`,title:`Sampled top-owner group sells ${sellPct}% of its observed holdings`,
      assumption:"Hypothetically apply a sell-pressure assumption to the top resolved owners in the returned largest-account sample.",
      observedBaseline:`Top-10 resolved owner concentration in returned account sample: ${ownerTop10.toFixed(2)}% of supply`,
      stressedCondition:`Illustrative supply offered: ${(ownerTop10*sellPct/100).toFixed(2)}% of total supply`,
      implication:"This does not establish beneficial ownership, correlated intent, available bids, execution price or actual sell behaviour; owner coverage is limited to returned largest accounts.",status:"quantified_proxy"});
  }
  return scenarios;
}
