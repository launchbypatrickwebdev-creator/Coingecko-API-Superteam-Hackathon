export type GraveyardLifecycle = "dead" | "deteriorating" | "inactive" | "recovering" | "healthy" | "insufficient_evidence";
export type LifecycleAssessment = { status: GraveyardLifecycle; confidence: "low" | "moderate" | "high"; score: number | null; reasons: string[]; evidence: { candleCount: number; latestDailyVolumeUsd: number | null; latestLiquidityUsd: number | null; liquidityChangePct: number | null; holderCount: number; walletHasBalance: boolean | null; observationDays: number | null }; disclaimer: string };
const finite=(v:unknown):number|null=>typeof v==="number"&&Number.isFinite(v)?v:null;
const WRAPPED_ASSETS = new Set(["wsol","wrapped sol","wrapped solana","wbtc","wrapped btc","wrapped bitcoin"]);
const STABLECOINS = new Set(["usdc","usdt","usde","dai","fdusd","pyusd","eurc","tusd","usds","frax","lusd"]);
export function classifyTokenLifecycle(input:{candles?:unknown[]; liquidityValues?:unknown[]; currentLiquidityUsd?:number|null; holders?:unknown[]; balanceValueUsd?:number|null; firstObservedAt?:string|null; lastObservedAt?:string|null; mint?:string|null; symbol?:string|null; name?:string|null}):LifecycleAssessment{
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
 const symbol=(input.symbol??"").trim().toLowerCase();
 const name=(input.name??"").trim().toLowerCase();
 const isWrapped=WRAPPED_ASSETS.has(symbol)||WRAPPED_ASSETS.has(name)||input.mint==="So11111111111111111111111111111111111111112";
 const isStable=STABLECOINS.has(symbol)||STABLECOINS.has(name);
 const reasons:string[]=[];
 const evidence={candleCount:candles.length,latestDailyVolumeUsd:latestVolume,latestLiquidityUsd:latestLiquidity,liquidityChangePct:liquidityChange,holderCount,walletHasBalance:balance===null?null:balance>0,observationDays:days};
 if(isWrapped||isStable){
   reasons.push(isWrapped
     ? "Wrapped-asset lifecycle requires underlying-asset backing, redemption and peg evidence; token activity and pool liquidity alone cannot establish recovery or health."
     : "Stablecoin lifecycle requires peg, redemption, reserve and issuer evidence; token activity and pool liquidity alone cannot establish stability or recovery.");
   if(candles.length) reasons.push(`${candles.length} daily OHLCV candle(s) were returned; price/volume observations do not verify backing or peg integrity.`);
   if(latestLiquidity!==null) reasons.push(`Reported pool liquidity is ${latestLiquidity.toLocaleString("en-US",{style:"currency",currency:"USD",maximumFractionDigits:0})}; this is provider-reported and not independently validated.`);
   return {status:"insufficient_evidence",confidence:"low",score:null,reasons,evidence,disclaimer:"Asset-aware preliminary assessment. Wrapped-asset backing or stablecoin peg/redemption integrity is not assessed by this activity-only lifecycle model."};
 }
 let score=0;let known=0;let positiveSignals=0;let negativeSignals=0;
 if(candles.length>=7){known++;if(latestVolume===0){negativeSignals++;score+=25;reasons.push("Latest returned daily candle reports zero volume.");}else if(latestVolume!==null&&latestVolume>0){positiveSignals++;score+=20;reasons.push("Latest returned daily candle reports trading volume.");}else reasons.push("Latest candle volume is unavailable.");}
 else reasons.push("Fewer than seven daily candles were returned; a recent activity trend is not established.");
 if(latestLiquidity!==null){known++;if(latestLiquidity<100){negativeSignals++;score+=30;reasons.push("Latest observed pool liquidity is below $100.");}else if(latestLiquidity<10000){negativeSignals++;score+=15;reasons.push("Observed provider-reported liquidity is below $10,000.");}else{positiveSignals++;reasons.push("Reported pool liquidity is at least $10,000; it is not independently validated or proof of executable exit depth.");}}
 else reasons.push("Pool liquidity is unavailable.");
 if(liquidityChange!==null){known++;if(liquidityChange<=-50){negativeSignals++;score+=20;reasons.push("Observed liquidity declined by at least 50% across the supplied samples.");}else if(liquidityChange>=20){positiveSignals++;reasons.push("Observed liquidity increased by at least 20% across the supplied samples.");}}
 if(holderCount>0){known++;reasons.push(`${holderCount} provider holder rows were returned; this is a bounded snapshot, not holder growth or a complete holder census.`);}else reasons.push("No top-holder records were returned.");
 if(balance!==null){known++;reasons.push(balance>0?"The investigated wallet has a provider-reported positive holding value.":"The investigated wallet's provider-reported holding value is zero.");}
 if(known<2||candles.length<3||positiveSignals+negativeSignals===0){
   return {status:"insufficient_evidence",confidence:"low",score:null,reasons,evidence,disclaimer:"Rules-based preliminary classification from bounded provider observations; insufficient independent signals to label recovery, health or abandonment."};
 }
 let status:GraveyardLifecycle;
 if(latestVolume===0&&latestLiquidity!==null&&latestLiquidity<100)status="dead";
 else if(negativeSignals>=2)status="deteriorating";
 else if(latestVolume===0||latestLiquidity!==null&&latestLiquidity<1000)status="inactive";
 else if(positiveSignals>=2&&liquidityChange!==null&&liquidityChange>=20&&candles.length>=14)status="healthy";
 else status="insufficient_evidence";
 // A static snapshot cannot establish a recovery trajectory. Do not emit "recovering".
 if(status==="insufficient_evidence") reasons.push("A recovery trajectory is not established: this sample lacks multiple independent, time-series improvement signals.");
 const confidence=known>=4&&candles.length>=14&&positiveSignals+negativeSignals>=2?"moderate":"low";
 return {status,confidence,score:status==="insufficient_evidence"?null:Math.max(0,Math.min(100,score)),reasons,evidence,disclaimer:"Rules-based preliminary classification from bounded provider observations; indicator points are not a probability, safety rating or recovery score. A single active candle or liquidity threshold does not establish recovery."};
}
