import type { AssessmentPolicy, MarketData, TransactionIntent, TransactionIntelligence } from "@/types";
import { buildAssessment } from "../assessment";
import { emptyMarket, recordEndpointFailure, recordEndpointSuccess } from "../coingecko";
import { summarizeOhlcv } from "../coingecko/history";
import { analyzeTrades, buildMarketIntegrityGraph, deduplicateTradeRows } from "../coingecko/trades";
import { assessTransactionIntent, buildRiskScenarios } from "../intelligence/transaction-engine";
import { createResearchPlan, setStep } from "./research-planner";
import { researchTools } from "./tool-registry";

async function optional<T>(work:()=>Promise<T>):Promise<{ok:true;value:T}|{ok:false;reason:string}>{
  try{return {ok:true,value:await work()};}catch(error){return {ok:false,reason:error instanceof Error?error.message:"Follow-up research failed."};}
}
function shouldCheckHolderTrend(market:MarketData){
  return market.holderData?.top10Percent===null||market.holderData?.top10Percent===undefined||market.holderData.top10Percent>=55;
}
function shouldInspectPoolTrades(market:MarketData){
  const history=summarizeOhlcv(market.ohlcv);
  const turnover=market.liquidityUsd&&market.volume24hUsd!==null?market.volume24hUsd/market.liquidityUsd:null;
  const trades=market.tradeAnalysis;
  const tradeSignal=Boolean(trades&&(trades.sampleCapReached||trades.flaggedAnomalousCount>0
    ||(trades.topSenderVolumeSharePct??0)>=45||(trades.repeatedAddressPairCount??0)>0
    ||(trades.largeTradeVolumeSharePct??0)>=30));
  return tradeSignal || (turnover!==null&&turnover>=3)
    || (history?.dailyReturnVolatilityPct!==null&&history?.dailyReturnVolatilityPct!==undefined&&history.dailyReturnVolatilityPct>=8);
}
export async function runResearchAgent(mint:string,policy:AssessmentPolicy,intent?:TransactionIntent){
  const [marketResult,solana]=await Promise.all([
    optional(()=>researchTools.coingeckoCoreResearch(mint)),
    researchTools.solanaMintInspection(mint),
  ]);
  const market=marketResult.ok?marketResult.value:emptyMarket(marketResult.reason);
  const steps=createResearchPlan(market),toolsInvoked=["coingeckoCoreResearch","solanaMintInspection"];
  const identityEndpoint=`/onchain/networks/solana/tokens/${encodeURIComponent(mint)}`;
  const identitySucceeded=market.successfulEndpoints.includes(identityEndpoint) && Boolean(market.name || market.symbol || market.priceUsd !== null);
  setStep(steps,"asset_identity",identitySucceeded?"completed":"failed",identitySucceeded?"Token identity resolved through CoinGecko.":market.unavailableEndpoints.find(x=>x.endpoint===identityEndpoint)?.reason??"Token identity was not returned.");
  setStep(steps,"solana_mint",solana.mintVerified?"completed":"failed",solana.error??"Mint decoded and verified.");
  setStep(steps,"pool_comparison",market.topPools.length?"completed":"unavailable",`${market.topPools.length} indexed pools returned.`);
  setStep(steps,"historical_ohlcv",market.ohlcv.length>=2?"completed":"unavailable",`${market.ohlcv.length} daily candles returned.`);
  setStep(steps,"holder_distribution",market.holderData?.top10Percent!==null&&market.holderData?.top10Percent!==undefined?"completed":"unavailable",market.holderData?`${market.holderData.count??market.holderData.topHolderPercentages.length} provider holder rows returned.`:"Holder endpoint unavailable.");
  setStep(steps,"trade_patterns",market.tradeAnalysis?"completed":"unavailable",market.tradeAnalysis?`${market.tradeAnalysis.sampleSize} token-level trades sampled.`:"No usable trade sample returned.");
  setStep(steps,"token2022_controls",!solana.mintVerified||solana.tokenProgram==="SPL Token"?"skipped":solana.error?.includes("Token-2022 extension decoding failed")?"unavailable":"completed",solana.tokenProgram==="SPL Token"?"Standard SPL mint; Token-2022 extension analysis not applicable.":`${solana.extensions.length} supported extensions decoded.`);
  setStep(steps,"authority_history",solana.authorityHistoryCoverage==="sampled"?"completed":"unavailable",`${solana.authorityEvents.length} recent parsed authority events sampled.`);
  setStep(steps,"owner_aggregation",solana.ownerConcentration?.coverage==="complete_for_returned_accounts"?"completed":solana.ownerConcentration?"unavailable":"unavailable",solana.ownerConcentration?.note??"Owner-level aggregation unavailable.");
  setStep(steps,"holder_distribution_history","unavailable","Historical holder-count series is not a dated wallet-ownership snapshot; no historical owner-distribution endpoint was confirmed.");
  let holderTrendResult:{ok:true;value:any}|{ok:false;reason:string}|null=null;
  if(marketResult.ok&&shouldCheckHolderTrend(market)){
    toolsInvoked.push("holderTrendResearch");
    holderTrendResult=await optional(()=>researchTools.holderTrendResearch(mint));
    if(holderTrendResult.ok){
      market.holderTrend=holderTrendResult.value.trend;
      if(market.holderTrend)recordEndpointSuccess(market,holderTrendResult.value.endpoint);
      else recordEndpointFailure(market,holderTrendResult.value.endpoint,"Endpoint responded but no recognised historical holder-count series was returned.");
      setStep(steps,"holder_trend",market.holderTrend?"completed":"unavailable",market.holderTrend?`${market.holderTrend.observations} holder-count observations; not historical ownership distribution.`:"No recognised holder-count series returned.");
    }else{
      recordEndpointFailure(market,"/onchain/networks/solana/tokens/{token_address}/holders_chart",holderTrendResult.reason);
      setStep(steps,"holder_trend","unavailable",holderTrendResult.reason);
    }
  }else setStep(steps,"holder_trend","skipped","Current provider concentration did not trigger historical holder-count follow-up.");
  const allTrades:any[]=[];
  if(market.tradeAnalysis){
    // The token-level feed is already a bounded sample. Preserve it and add independently sampled leading pools.
    allTrades.push(...((market.tradeRowsSample??[]) as any[]));
  }
  if(marketResult.ok&&shouldInspectPoolTrades(market)){
    const pools=market.topPools.filter(x=>x.address).slice(0,5);
    if(!pools.length)setStep(steps,"pool_trade_followup","unavailable","No pool addresses were available for multi-pool trade sampling.");
    else{
      toolsInvoked.push("multiPoolTradeResearch");
      const results=await Promise.all(pools.map(pool=>optional(()=>researchTools.poolTradeResearch(pool.address!,mint))));
      const sampled=results.flatMap((r,i)=>r.ok?r.value.trades.map((row:any)=>({ ...row, attributes:{ ...(row?.attributes??row), pool_address:pools[i].address } })):[]);
      results.forEach((r,i)=>{
        const endpoint=r.ok?r.value.endpoint:`/onchain/networks/solana/pools/${pools[i].address}/trades`;
        if(r.ok&&r.value.trades.length)recordEndpointSuccess(market,endpoint);
        else recordEndpointFailure(market,endpoint,r.ok?"No trades returned in the bounded pool sample.":r.reason);
      });
      allTrades.push(...sampled);
      const rawTransactionIds=allTrades.map(row=>{const a=row?.attributes??row;return String(a?.tx_hash??a?.transaction_hash??a?.signature??"");}).filter(Boolean);
      const repeatedTransactionObservations=rawTransactionIds.length-new Set(rawTransactionIds).size;
      const deduped=deduplicateTradeRows(allTrades);
      if(sampled.length){
        const successfulPoolMeta=results.filter((r):r is {ok:true;value:any}=>r.ok).map(r=>r.value);
        const combinedMeta={
          pagesFetched:(market.tradeSampleMetadata?.pagesFetched??0)+successfulPoolMeta.reduce((n,r)=>n+r.pagesFetched,0),
          sampleCapReached:Boolean(market.tradeSampleMetadata?.sampleCapReached)||successfulPoolMeta.some(r=>r.sampleCapReached),
          cursorExhausted:market.tradeSampleMetadata?.cursorExhausted!==false&&successfulPoolMeta.every(r=>r.cursorExhausted),
          repeatedTransactionObservations,
        };
        const combinedAnalysis=analyzeTrades(deduped,pools.length,combinedMeta);
        if(combinedAnalysis)market.tradeAnalysis=combinedAnalysis;
        market.recentTradeCount=deduped.length;
        setStep(steps,"pool_trade_followup","completed",`${sampled.length} additional raw trades sampled across ${pools.length} leading pools; ${deduped.length} combined deduplicated observations retained. Up to 300 rows per page, up to 3 cursor pages per endpoint; not exhaustive.`);
      }else setStep(steps,"pool_trade_followup","unavailable","All selected pool trade requests returned no usable rows.");
    }
  }else setStep(steps,"pool_trade_followup","skipped","No available token trade sample or market trigger required pool-level follow-up.");
  const graphRows=allTrades.length?deduplicateTradeRows(allTrades):[];
  const graph=buildMarketIntegrityGraph(
    graphRows,
    new Map(market.topPools.filter(p=>p.address).map(p=>[p.address!,p.name])),
    {priceUsd:market.priceUsd,liquidityUsd:market.liquidityUsd,ohlcv:market.ohlcv},
    new Map(market.topPools.filter(p=>p.address).map(p=>[p.address!,{reserveUsd:p.reserveUsd,volume24hUsd:p.volume24hUsd}])),
  );
  // Keep the bounded sample's metrics and graph, not every raw trade payload, in browser-local history.
  market.tradeRowsSample = [];
  setStep(steps,"market_integrity_graph",graphRows.length?"completed":"unavailable",graphRows.length?`${graph.senderAddressCount} sender addresses, ${graph.poolCount} pools, ${graph.repeatedAddressPairs} repeated address pairs from sampled trades.`:"Graph unavailable because no trade sample was returned.");
  const categoryTrigger=Boolean(marketResult.ok&&market.coingeckoId&&(Math.abs(market.priceChange24hPct??0)>=15||(summarizeOhlcv(market.ohlcv)?.dailyReturnVolatilityPct??0)>=10));
  if(categoryTrigger&&market.coingeckoId){
    toolsInvoked.push("categoryBenchmarkResearch");
    const result=await optional(()=>researchTools.categoryBenchmarkResearch(market.coingeckoId!,market.priceChange24hPct));
    if(result.ok){market.categoryComparison=result.value.comparison;if(result.value.comparison)recordEndpointSuccess(market,result.value.endpoint);else recordEndpointFailure(market,result.value.endpoint,"No category peer sample with enough price observations.");setStep(steps,"category_benchmark",result.value.comparison?"completed":"unavailable",result.value.comparison?`Compared with ${result.value.comparison.peerCount} peers.`:"No usable peer sample.");}
    else{recordEndpointFailure(market,"/coins/{id} + /coins/markets?category={category}",result.reason);setStep(steps,"category_benchmark","unavailable",result.reason);}
  }else setStep(steps,"category_benchmark","skipped","No material price/volatility trigger or no linked CoinGecko coin ID.");
  let transactionIntelligence:TransactionIntelligence|null=null;
  if(intent){
    toolsInvoked.push("transactionIntentAssessment");
    transactionIntelligence=await assessTransactionIntent(mint,market,solana,intent);
    setStep(steps,"transaction_intelligence",transactionIntelligence.status==="quoted"?"completed":transactionIntelligence.status==="quote_unavailable"?"unavailable":"unavailable",transactionIntelligence.quote?.status==="quoted"?"Live Jupiter route quote retrieved.":transactionIntelligence.quote?.error??"Insufficient evidence to quote this transaction.");
  }else setStep(steps,"transaction_intelligence","skipped","No transaction notional and direction were supplied.");
  const researchPlan=steps.map(s=>`${s.id} [${s.status}]: ${s.reason}${s.detail?` — ${s.detail}`:""}`);
  const assessment=buildAssessment(mint,market,solana,policy,researchPlan,steps,graphRows.length?graph:null);
  assessment.marketGraph=graphRows.length?graph:null;
  assessment.riskScenarios=buildRiskScenarios(market,solana);
  assessment.transactionIntelligence=transactionIntelligence??undefined;
  if(transactionIntelligence?.quoteSweep){
    for(const item of transactionIntelligence.quoteSweep)assessment.riskScenarios?.push({
      id:`jupiter-quote-${item.notionalUsd}`,title:`Jupiter route quote at $${item.notionalUsd.toLocaleString("en-US")} notional`,
      assumption:"A live indicative quote was requested for a fixed notional at assessment time; no transaction was built or signed.",
      observedBaseline:item.status==="quoted"?`Observed price impact: ${item.priceImpactPct===null?"not supplied":`${item.priceImpactPct.toFixed(3)}%`}`:"No quote returned",
      stressedCondition:item.status==="quoted"?`Observed route venues: ${item.routeLabels.join(", ")||"not supplied"}`:`Quote unavailable: ${item.error}`,
      implication:"A route quote is time-sensitive and not an execution guarantee; a separate quote does not model price impact for every pool or future market state.",status:item.status==="quoted"?"quantified_proxy":"qualitative_only"});
  }
  assessment.passportVersion="2.0";
  if(transactionIntelligence){
    assessment.evidence.push({
      id:"transaction-intelligence-1",category:"transaction",title:"Proposed transaction assessment",
      detail:`${intent!.direction.toUpperCase()} notional $${intent!.amountUsd.toLocaleString("en-US")}; execution risk ${transactionIntelligence.riskLevel}. ${transactionIntelligence.reasons.join(" ")}`,
      severity:transactionIntelligence.riskLevel==="high"?"high":transactionIntelligence.riskLevel==="moderate"?"medium":"info",
      source:transactionIntelligence.quote?.provider??"Jasnyx transaction intelligence",
      endpoint:"derived:transaction-intelligence",observedAt:new Date().toISOString(),observedValue:transactionIntelligence,
      interpretation:"The route quote is indicative and is not an executed or signed transaction.",
    });
  }
  return {assessment,agent:{
    name:"Jasnyx Market Integrity Agent",version:"0.5.0",mode:"deterministic-adaptive-evidence-driven",
    steps,toolsInvoked,completedAt:new Date().toISOString(),
  }};
}
