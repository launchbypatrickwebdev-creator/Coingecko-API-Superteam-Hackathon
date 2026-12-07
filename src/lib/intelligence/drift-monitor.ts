import type { Assessment } from "@/types";
export interface RiskDriftReport{
  previousAssessmentId:string;currentAssessmentId:string;elapsedMinutes:number;
  previousRisk:string;currentRisk:string;scoreDelta:number|null;coverageDelta:number;
  changes:string[];status:"material_change"|"no_material_change"|"insufficient_comparison";
  ownerSnapshotComparison?: {
    commonOwners: number;
    increased: Array<{ owner: string; deltaPct: number }>;
    decreased: Array<{ owner: string; deltaPct: number }>;
    notInCurrentSample: string[];
    newlyObserved: string[];
  };
}
export function compareAssessmentDrift(current:Assessment,previous:Assessment|null):RiskDriftReport|null{
  if(!previous)return null;
  if(current.mintAddress!==previous.mintAddress)return null;
  const changes:string[]=[];
  if(current.riskLevel!==previous.riskLevel)changes.push(`Risk classification changed from ${previous.riskLevel} to ${current.riskLevel}.`);
  const scoreDelta=current.indicatorScore!==null&&previous.indicatorScore!==null?current.indicatorScore-previous.indicatorScore:null;
  if(scoreDelta!==null&&Math.abs(scoreDelta)>=10)changes.push(`Risk signal score changed by ${scoreDelta>0?"+":""}${scoreDelta} points.`);
  const oldL=previous.market?.liquidityUsd,newL=current.market?.liquidityUsd;
  const reserveDeltaPct=oldL&&newL!==null&&newL!==undefined?(newL-oldL)/oldL*100:null;
  if(reserveDeltaPct!==null&&Math.abs(reserveDeltaPct)>=20)changes.push(`Reported pool reserves changed ${reserveDeltaPct>0?"+":""}${reserveDeltaPct.toFixed(1)}%.`);
  const oldVol=previous.market?.volume24hUsd,newVol=current.market?.volume24hUsd;
  const volumeDeltaPct=oldVol&&newVol!==null&&newVol!==undefined?(newVol-oldVol)/oldVol*100:null;
  if(volumeDeltaPct!==null&&Math.abs(volumeDeltaPct)>=50)changes.push(`Reported 24-hour volume changed ${volumeDeltaPct>0?"+":""}${volumeDeltaPct.toFixed(1)}%.`);
  if(volumeDeltaPct!==null&&volumeDeltaPct>=50&&reserveDeltaPct!==null&&Math.abs(reserveDeltaPct)<10){
    changes.push("Reported volume rose materially while reported reserves remained broadly flat; investigate turnover and pool quality.");
  }
  const oldSenderShare=previous.market?.tradeAnalysis?.topSenderVolumeSharePct;
  const newSenderShare=current.market?.tradeAnalysis?.topSenderVolumeSharePct;
  if(oldSenderShare!==null&&oldSenderShare!==undefined&&newSenderShare!==null&&newSenderShare!==undefined&&Math.abs(newSenderShare-oldSenderShare)>=15){
    changes.push(`Largest sampled sender-volume share changed by ${(newSenderShare-oldSenderShare).toFixed(1)} percentage points.`);
  }
  const oldPriceChange=previous.market?.priceChange24hPct,newPriceChange=current.market?.priceChange24hPct;
  if(oldPriceChange!==null&&oldPriceChange!==undefined&&newPriceChange!==null&&newPriceChange!==undefined&&Math.abs(newPriceChange-oldPriceChange)>=20){
    changes.push(`Reported 24-hour price-change metric moved by ${(newPriceChange-oldPriceChange).toFixed(1)} percentage points.`);
  }
  const oldHolder=previous.solana.ownerConcentration?.top10OwnerPercent??previous.market?.holderData?.top10Percent;
  const newHolder=current.solana.ownerConcentration?.top10OwnerPercent??current.market?.holderData?.top10Percent;
  if(oldHolder!==null&&oldHolder!==undefined&&newHolder!==null&&newHolder!==undefined&&Math.abs(newHolder-oldHolder)>=5)changes.push(`Top-10 observed concentration changed by ${(newHolder-oldHolder).toFixed(1)} percentage points.`);
  if(previous.solana.mintAuthority!==current.solana.mintAuthority)changes.push("Mint authority configuration changed.");
  if(previous.solana.freezeAuthority!==current.solana.freezeAuthority)changes.push("Freeze authority configuration changed.");
  if(previous.solana.transferHook?.programId!==current.solana.transferHook?.programId)changes.push("Transfer-hook configuration changed.");
  const oldOwners=previous.solana.ownerConcentration?.owners??[];
  const newOwners=current.solana.ownerConcentration?.owners??[];
  let ownerSnapshotComparison:RiskDriftReport["ownerSnapshotComparison"];
  if(oldOwners.length&&newOwners.length){
    const oldMap=new Map(oldOwners.map(x=>[x.owner,x.percentageOfSupply??0]));
    const increased:Array<{owner:string;deltaPct:number}>=[];
    const decreased:Array<{owner:string;deltaPct:number}>=[];
    let commonOwners=0;
    for(const item of newOwners){
      if(!oldMap.has(item.owner))continue;
      commonOwners++;
      const delta=(item.percentageOfSupply??0)-(oldMap.get(item.owner)??0);
      if(delta>=0.5)increased.push({owner:item.owner,deltaPct:delta});
      if(delta<=-0.5)decreased.push({owner:item.owner,deltaPct:delta});
    }
    const currentOwnerSet=new Set(newOwners.map(x=>x.owner));
    const previousOwnerSet=new Set(oldOwners.map(x=>x.owner));
    ownerSnapshotComparison={
      commonOwners,
      increased:increased.sort((a,b)=>b.deltaPct-a.deltaPct).slice(0,10),
      decreased:decreased.sort((a,b)=>a.deltaPct-b.deltaPct).slice(0,10),
      notInCurrentSample:oldOwners.filter(x=>!currentOwnerSet.has(x.owner)).map(x=>x.owner).slice(0,10),
      newlyObserved:newOwners.filter(x=>!previousOwnerSet.has(x.owner)).map(x=>x.owner).slice(0,10),
    };
    if(increased.length)changes.push(`${increased.length} overlapping sampled wallet owner(s) increased their observed share by at least 0.5 percentage points.`);
    if(decreased.length)changes.push(`${decreased.length} overlapping sampled wallet owner(s) decreased their observed share by at least 0.5 percentage points.`);
    if(decreased.length&&volumeDeltaPct!==null&&volumeDeltaPct>=50){
      changes.push("Some overlapping sampled owners' shares declined while reported volume rose; this is a correlated observation, not proof those owners sold into the volume.");
    }
  }
  return {
    previousAssessmentId:previous.id,currentAssessmentId:current.id,
    elapsedMinutes:Math.max(0,Math.round((Date.parse(current.assessedAt)-Date.parse(previous.assessedAt))/60000)),
    previousRisk:previous.riskLevel,currentRisk:current.riskLevel,scoreDelta,
    coverageDelta:current.dataQuality.coverage-previous.dataQuality.coverage,
    changes,status:changes.length?"material_change":"no_material_change",ownerSnapshotComparison,
  };
}
