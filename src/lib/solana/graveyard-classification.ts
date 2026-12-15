export type GraveyardLifecycle = "dead" | "deteriorating" | "inactive" | "recovering" | "healthy" | "insufficient_evidence";
export type LifecycleAssessment = { status: GraveyardLifecycle; confidence: "low" | "moderate" | "high"; score: number | null; reasons: string[]; evidence: { candleCount: number; latestDailyVolumeUsd: number | null; latestLiquidityUsd: number | null; liquidityChangePct: number | null; holderCount: number; walletHasBalance: boolean | null; observationDays: number | null }; disclaimer: string };
const finite=(v:unknown):number|null=>typeof v==="number"&&Number.isFinite(v)?v:null;
export function classifyTokenLifecycle(input:{candles?:unknown[]; liquidityValues?:unknown[]; currentLiquidityUsd?:number|null; holders?:unknown[]; balanceValueUsd?:number|null; firstObservedAt?:string|null; lastObservedAt?:string|null}):LifecycleAssessment{
 const candles=(input.candles??[]).filter(Array.isArray) as unknown[][];
 const latest=candles.length?candles[candles.length-1]:null;
 const latestVolume=latest?finite(latest[5]):null;
 const liq=(input.liquidityValues??[]).map(finite).filter((x):x is number=>x!==null&&x>=0);
 const latestLiquidity=finite(input.currentLiquidityUsd) ?? (liq.length?liq[0]:null);
 const oldestLiquidity=liq.length>1?liq[liq.length-1]:null;
 const liquidityChange=oldestLiquidity&&oldestLiquidity>0&&latestLiquidity!==null?((latestLiquidity-oldestLiquidity)/oldestLiquidity)*100:null;
 const holderCount=(input.holders??[]).length;
 const balance=finite(input.balanceValueUsd);
 const days=input.firstObservedAt&&input.lastObservedAt?Math.max(0,(Date.parse(input.lastObservedAt)-Date.parse(input.firstObservedAt))/86400000):null;
 const reasons:string[]=[];let score=50;let known=0;
 if(candles.length>=7){known++;if(latestVolume===0){score-=35;reasons.push("Latest returned daily candle reports zero volume.");}else if(latestVolume!==null&&latestVolume>0){score+=12;reasons.push("Latest returned daily candle reports trading volume.");}else reasons.push("Latest candle volume is unavailable.");}else reasons.push("Fewer than seven daily candles were returned; volume trend is not established.");
 if(latestLiquidity!==null){known++;if(latestLiquidity<100){score-=25;reasons.push("Latest observed pool liquidity is below $100.");}else if(latestLiquidity>=10000){score+=12;reasons.push("Latest observed pool liquidity is at least $10,000.");}else reasons.push("Observed liquidity is between $100 and $10,000.");}else reasons.push("Pool liquidity is unavailable.");
 if(liquidityChange!==null){known++;if(liquidityChange<=-50){score-=20;reasons.push("Observed pool liquidity declined by at least 50% across returned samples.");}else if(liquidityChange>=20){score+=10;reasons.push("Observed pool liquidity increased by at least 20% across returned samples.");}}
 if(holderCount>0){known++;score+=Math.min(8,holderCount/5);reasons.push(`${holderCount} top-holder records were returned; this is not a complete holder census.`);}else reasons.push("No top-holder records were returned.");
 if(balance!==null){known++;reasons.push(balance>0?"Wallet balance value is present.":"Wallet balance value is zero.");}
 score=Math.max(0,Math.min(100,Math.round(score)));
 if(known<2)return {status:"insufficient_evidence",confidence:"low",score:null,reasons,evidence:{candleCount:candles.length,latestDailyVolumeUsd:latestVolume,latestLiquidityUsd:latestLiquidity,liquidityChangePct:liquidityChange,holderCount,walletHasBalance:balance===null?null:balance>0,observationDays:days},disclaimer:"Rules-based preliminary classification from bounded provider observations; not proof of abandonment, fraud or token safety."};
 let status:GraveyardLifecycle;
 if(latestVolume===0&&latestLiquidity!==null&&latestLiquidity<100)status="dead";
 else if(score<35)status="deteriorating";
 else if(latestVolume===0||latestLiquidity!==null&&latestLiquidity<1000)status="inactive";
 else if(score>=65&&((liquidityChange??0)>=20||latestVolume!==null&&latestVolume>0))status="recovering";
 else status="healthy";
 const confidence=known>=4&&candles.length>=14?"high":known>=3?"moderate":"low";
 return {status,confidence,score,reasons,evidence:{candleCount:candles.length,latestDailyVolumeUsd:latestVolume,latestLiquidityUsd:latestLiquidity,liquidityChangePct:liquidityChange,holderCount,walletHasBalance:balance===null?null:balance>0,observationDays:days},disclaimer:"Rules-based preliminary classification from bounded provider observations; not proof of abandonment, fraud or token safety."};
}
