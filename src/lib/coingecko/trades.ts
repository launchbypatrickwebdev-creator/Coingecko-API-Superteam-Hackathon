import { cgGet, firstNum } from "./client";
import type { MarketIntegrityGraph, TradeAnalysis } from "@/types";

function attrs(row: any) { return row?.attributes ?? row ?? {}; }
function sideOf(a: any): "buy" | "sell" | "unknown" {
  const raw = String(a.kind ?? a.trade_type ?? a.side ?? "").toLowerCase();
  if (raw.includes("buy")) return "buy";
  if (raw.includes("sell")) return "sell";
  return "unknown";
}
function tradeUsd(a: any) { return firstNum(a.volume_in_usd, a.amount_in_usd, a.trade_volume_in_usd, a.usd_value); }
function address(value: unknown) { return typeof value === "string" && value.length > 20 ? value : null; }
function median(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b), mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
function timestampOf(a: any): number | null {
  const raw = a.block_timestamp ?? a.timestamp ?? a.block_time ?? a.created_at;
  if (typeof raw === "number") return raw < 10_000_000_000 ? raw * 1000 : raw;
  const parsed = Date.parse(String(raw ?? ""));
  return Number.isFinite(parsed) ? parsed : null;
}
function poolAddressesOf(a:any):string[]{
  const values=[a?.pool_address,a?.pool?.address,...(Array.isArray(a?.pool_addresses)?a.pool_addresses:[])];
  return [...new Set(values.filter((x):x is string=>typeof x==="string"&&x.length>20))];
}
export function deduplicateTradeRows(rows: any[]): any[] {
  const byTransaction = new Map<string, any>();
  const noTransaction = new Map<string, any>();
  for (const [rowIndex,row] of rows.entries()) {
    const a = attrs(row);
    const tx = String(a?.tx_hash ?? a?.transaction_hash ?? a?.signature ?? "");
    const pools = poolAddressesOf(a);
    if (!tx) {
      const fallback=`${pools.join(",")}:${a?.block_timestamp??a?.timestamp??a?.created_at??""}:${a?.tx_from_address??a?.from_address??""}:${a?.volume_in_usd??a?.amount_in_usd??""}`;
      const key=fallback.replace(/:/g,"")?fallback:`unidentified:${rowIndex}`;
      if(!noTransaction.has(key))noTransaction.set(key,row);
      continue;
    }
    const previous=byTransaction.get(tx);
    if(!previous){byTransaction.set(tx,{...row,attributes:{...a,pool_addresses:pools}});continue;}
    const previousAttrs=attrs(previous);
    const mergedPools=[...new Set([...poolAddressesOf(previousAttrs),...pools])];
    // Keep the first provider observation's trade-side/volume fields while filling
    // missing attributes from overlapping pool feeds and retaining every pool link.
    const mergedAttrs={...a,...previousAttrs,pool_addresses:mergedPools};
    for(const key of ["volume_in_usd","amount_in_usd","trade_volume_in_usd","usd_value","kind","trade_type","side","tx_from_address","from_address","sender","tx_to_address","to_address","receiver","block_timestamp","timestamp","block_time","created_at"]){
      if((mergedAttrs[key]===null||mergedAttrs[key]===undefined||mergedAttrs[key]==="")&&a[key]!==null&&a[key]!==undefined&&a[key]!=="")mergedAttrs[key]=a[key];
    }
    if(!mergedAttrs.pool_address&&mergedPools.length)mergedAttrs.pool_address=mergedPools[0];
    byTransaction.set(tx,{...previous,attributes:mergedAttrs});
  }
  return [...byTransaction.values(),...noTransaction.values()];
}

export function analyzeTrades(rows: any[], poolCount = 1, sampleMeta?: { pagesFetched: number; sampleCapReached: boolean; cursorExhausted: boolean; repeatedTransactionObservations?: number }): TradeAnalysis | null {
  if (!rows.length) return null;
  const rawTransactionIds=rows.map(row=>{const a=attrs(row);return String(a?.tx_hash??a?.transaction_hash??a?.signature??"");}).filter(Boolean);
  const rawRepeatedTransactionObservations=rawTransactionIds.length-new Set(rawTransactionIds).size;
  const analysisRows=deduplicateTradeRows(rows);
  if(!analysisRows.length)return null;
  const parsed = analysisRows.map((row) => {
    const a = attrs(row);
    return { a, side: sideOf(a), usd: tradeUsd(a), sender: address(a.tx_from_address ?? a.from_address ?? a.sender),
      receiver: address(a.tx_to_address ?? a.to_address ?? a.receiver), tx: a.tx_hash ?? a.transaction_hash ?? a.signature ?? null,
      timestamp: timestampOf(a), pool: address(a.pool_address ?? a.pool?.address), pools:poolAddressesOf(a), anomalous: a.is_anomalous === true };
  });
  const buys = parsed.filter(x => x.side === "buy"), sells = parsed.filter(x => x.side === "sell");
  const buyUsdRows=buys.filter(x=>x.usd!==null).length,sellUsdRows=sells.filter(x=>x.usd!==null).length;
  const buyUsd=buys.reduce((sum,x)=>sum+(x.usd??0),0),sellUsd=sells.reduce((sum,x)=>sum+(x.usd??0),0);
  const sideUsdComplete=buyUsdRows===buys.length&&sellUsdRows===sells.length;
  const knownSideUsd=buyUsd+sellUsd;
  const senderVolumes = new Map<string, number>(), senderCounts = new Map<string, number>();
  const pairCounts = new Map<string, number>(), senderPools = new Map<string, Map<string, Set<string>>>();
  for (const item of parsed) {
    if (item.sender) { senderVolumes.set(item.sender,(senderVolumes.get(item.sender)??0)+(item.usd??0)); senderCounts.set(item.sender,(senderCounts.get(item.sender)??0)+1);
      const senderPoolMap=senderPools.get(item.sender)??new Map<string,Set<string>>();
      const txKey=String(item.tx??`${item.timestamp??"unknown"}:${item.sender}:${item.usd??"unknown"}`);
      for(const pool of item.pools){const txSet=senderPoolMap.get(pool)??new Set<string>();txSet.add(txKey);senderPoolMap.set(pool,txSet);}
      senderPools.set(item.sender,senderPoolMap);
    }
    if(item.sender&&item.receiver){const key=[item.sender,item.receiver].sort().join("|");pairCounts.set(key,(pairCounts.get(key)??0)+1);}
  }
  const usdValues=parsed.map(x=>x.usd).filter((x):x is number=>x!==null), totalUsd=usdValues.length?usdValues.reduce((a,b)=>a+b,0):null;
  const usdCoverageComplete=usdValues.length===parsed.length;
  const largestSenderVolume=Math.max(0,...senderVolumes.values()), med=median(usdValues);
  const largeTrades=med!==null&&med>0?parsed.filter(x=>(x.usd??0)>=med*5):[];
  const largeTradeVolume=largeTrades.reduce((sum,x)=>sum+(x.usd??0),0);
  const largestSender=[...senderCounts.entries()].sort((a,b)=>b[1]-a[1])[0];
  const txs=parsed.map(x=>x.tx).filter((x):x is string=>typeof x==="string"), anomalous=parsed.filter(x=>x.anomalous);
  const anomalousVolume=anomalous.map(x=>x.usd).filter((x):x is number=>x!==null);
  const times=parsed.map(x=>x.timestamp).filter((x):x is number=>x!==null).sort((a,b)=>a-b);
  const uniqueTx=new Set(txs), uniquePools=new Set(parsed.flatMap(x=>x.pools));
  const fiveMinuteBuckets=new Map<number,{trades:number;senders:Set<string>}>();
  for(const x of parsed){if(x.timestamp===null)continue;const bucket=Math.floor(x.timestamp/300_000)*300_000;const v=fiveMinuteBuckets.get(bucket)??{trades:0,senders:new Set<string>()};v.trades++;if(x.sender)v.senders.add(x.sender);fiveMinuteBuckets.set(bucket,v);}
  const clusters=[...fiveMinuteBuckets.values()].filter(x=>x.trades>=3&&x.senders.size>=2).length;
  return {
    sampleSize:parsed.length,buyCount:buys.length,sellCount:sells.length,unknownSideCount:parsed.length-buys.length-sells.length,
    uniqueSenders:senderVolumes.size,buySellRatio:sells.length?buys.length/sells.length:null,
    buyVolumeUsd:buyUsdRows===buys.length?buyUsd:null,sellVolumeUsd:sellUsdRows===sells.length?sellUsd:null,
    buySellVolumeRatio:sideUsdComplete&&sells.length>0&&sellUsd>0?buyUsd/sellUsd:null,
    buySellVolumeImbalancePct:sideUsdComplete&&knownSideUsd>0?(buyUsd-sellUsd)/knownSideUsd*100:null,
    buyUsdCoverageCount:buyUsdRows,sellUsdCoverageCount:sellUsdRows,
    largestTradeUsd:usdValues.length?Math.max(...usdValues):null,medianTradeUsd:med,largeTradeCount:largeTrades.length,
    largeTradeVolumeSharePct:usdCoverageComplete&&totalUsd!==null&&totalUsd>0?largeTradeVolume/totalUsd*100:null,
    topSenderVolumeSharePct:usdCoverageComplete&&senderVolumes.size>0&&totalUsd!==null&&totalUsd>0?largestSenderVolume/totalUsd*100:null,
    topSenderTradeCount:largestSender?.[1]??null,repeatedTransactionCount:sampleMeta?.repeatedTransactionObservations??rawRepeatedTransactionObservations,
    flaggedAnomalousCount:anomalous.length,flaggedAnomalousVolumeUsd:anomalous.length>0&&anomalousVolume.length===anomalous.length?anomalousVolume.reduce((a,b)=>a+b,0):null,
    sampledVolumeUsd:usdCoverageComplete?totalUsd:null,usdVolumeCoverageCount:usdValues.length,usdVolumeCoveragePct:parsed.length?usdValues.length/parsed.length*100:0,
    poolCount:Math.max(poolCount,uniquePools.size),
    sampleWindow:times.length?`${new Date(times[0]).toISOString()} — ${new Date(times[times.length-1]).toISOString()}`:"Provider recent-trade window (exact timestamps unavailable)",
    oldestTradeAt:times.length?new Date(times[0]).toISOString():null,newestTradeAt:times.length?new Date(times[times.length-1]).toISOString():null,
    maxRequestedPerEndpoint:300,uniqueTransactions:uniqueTx.size,pagesFetched:sampleMeta?.pagesFetched??1,
    sampleCapReached:sampleMeta?.sampleCapReached??false,paginationCursorExhausted:sampleMeta?.cursorExhausted??true,
    repeatedAddressPairCount:[...pairCounts.values()].filter(x=>x>1).length,timingClusterCount:clusters,
    timingClusterDefinition:"Five-minute buckets with at least 3 sampled trades and at least 2 distinct identified senders.",
    sendersAcrossMultiplePools:[...senderPools.values()].filter(poolMap=>poolMap.size>1&&new Set([...poolMap.values()].flatMap(x=>[...x])).size>1).length,
    coverageLabel:"Sample-based surveillance; trade-side volume metrics include only rows with recognised side labels and USD values; not exhaustive market-wide coverage."
  };
}

export function applySenderClassification(
  analysis: TradeAnalysis | null, rows: any[], classifications: Map<string, "wallet_candidate" | "known_program" | "router_or_aggregator" | "known_pool_vault" | "unknown_address" | "unclassified">,
): TradeAnalysis | null {
  if (!analysis) return null;
  const deduped = deduplicateTradeRows(rows);
  const totals = new Map<string, number>();
  const classes = new Map<string, "wallet_candidate" | "known_program" | "router_or_aggregator" | "known_pool_vault" | "unknown_address" | "unclassified">();
  let totalUsd = 0;
  for (const row of deduped) {
    const a = attrs(row), usd = tradeUsd(a), sender = address(a.tx_from_address ?? a.from_address ?? a.sender);
    if (usd !== null) totalUsd += usd;
    if (!sender) continue;
    classes.set(sender, classifications.get(sender) ?? "unclassified");
    if (usd !== null) totals.set(sender, (totals.get(sender) ?? 0) + usd);
  }
  const categoryCounts = { wallet_candidate: 0, known_program: 0, router_or_aggregator: 0, known_pool_vault: 0, unknown_address: 0, unclassified: 0 };
  const categoryMaxima = { wallet_candidate: 0, known_program: 0, router_or_aggregator: 0, known_pool_vault: 0, unknown_address: 0, unclassified: 0 };
  let classifiedUsd = 0;
  for (const category of classes.values()) categoryCounts[category] += 1;
  for (const [sender, volume] of totals) {
    const category = classes.get(sender) ?? "unclassified";
    if (category !== "unclassified") classifiedUsd += volume;
    categoryMaxima[category] = Math.max(categoryMaxima[category], volume);
  }
  const totalSenderCount = classes.size;
  const classifiedSenderCount = totalSenderCount - categoryCounts.unclassified;
  const senderCoveragePct = totalSenderCount ? classifiedSenderCount / totalSenderCount * 100 : 0;
  const classifiedUsdVolumeCoveragePct = totalUsd > 0 ? Math.min(100, classifiedUsd / totalUsd * 100) : 0;
  const enoughClassification = senderCoveragePct >= 80 && classifiedUsdVolumeCoveragePct >= 80;
  const walletShare = enoughClassification && categoryCounts.wallet_candidate > 0 && categoryMaxima.wallet_candidate > 0 && totalUsd > 0
    ? categoryMaxima.wallet_candidate / totalUsd * 100 : null;
  const infrastructureShare = enoughClassification && totalUsd > 0 &&
    (categoryCounts.known_program + categoryCounts.router_or_aggregator + categoryCounts.known_pool_vault) > 0
    ? Math.max(categoryMaxima.known_program, categoryMaxima.router_or_aggregator, categoryMaxima.known_pool_vault) / totalUsd * 100 : null;
  const unknownShare = enoughClassification && categoryCounts.unknown_address > 0 && totalUsd > 0
    ? categoryMaxima.unknown_address / totalUsd * 100 : null;
  return {
    ...analysis,
    identifiedWalletTopSharePct: walletShare,
    infrastructureSenderTopSharePct: infrastructureShare,
    unknownSenderTopSharePct: unknownShare,
    senderClassification: {
      walletCandidates: categoryCounts.wallet_candidate,
      knownPrograms: categoryCounts.known_program,
      routerAggregators: categoryCounts.router_or_aggregator,
      knownPoolVaults: categoryCounts.known_pool_vault,
      unknownAddresses: categoryCounts.unknown_address,
      unclassified: categoryCounts.unclassified,
      classifiedSenderCount, totalSenderCount, senderCoveragePct, classifiedUsdVolumeCoveragePct,
      note: `Classified ${classifiedSenderCount} of ${totalSenderCount} sampled sender addresses (${senderCoveragePct.toFixed(1)}%); classified senders account for ${classifiedUsdVolumeCoveragePct.toFixed(1)}% of sampled USD volume. RPC account classification is bounded to 2,000 unique sender addresses. A system-owned, non-executable, empty-data account is only a wallet candidate, not a verified person or beneficial owner. Executable accounts are programs. Router/aggregator and additional pool/vault labels require the local address registry. A wallet-candidate concentration percentage is withheld unless both address and USD-volume classification coverage reach 80% and at least one wallet candidate has observed USD volume.`
    },
  };
}
export function buildMarketIntegrityGraph(
  rows: any[], poolLabels: Map<string, string> = new Map(),
  marketContext?: { priceUsd: number | null; liquidityUsd: number | null; ohlcv: Array<{timestamp:number;open:number;high:number;low:number;close:number;volume:number}> },
  poolContext: Map<string,{reserveUsd:number|null;volume24hUsd:number|null}> = new Map(),
): MarketIntegrityGraph {
  const senders = new Map<string,{count:number;volume:number;volumeKnown:boolean;volumeComplete:boolean}>(), pools = new Map<string,{count:number;volume:number;volumeKnown:boolean;volumeComplete:boolean}>(),
    pairs = new Map<string,{count:number;volume:number;volumeKnown:boolean;volumeComplete:boolean}>(), senderPool = new Map<string,Map<string,Set<string>>>(),
    senderPoolMetrics = new Map<string,{sender:string;pool:string;count:number;volume:number;volumeKnown:boolean;volumeComplete:boolean}>(),
    eventNodes: MarketIntegrityGraph["nodes"] = [], eventEdges: MarketIntegrityGraph["edges"] = [],
    minuteBuckets = new Map<string,{count:number;senders:Set<string>}>();
  for (const [rowIndex,row] of rows.entries()) {
    const a=attrs(row), sender=address(a.tx_from_address ?? a.from_address ?? a.sender),
      receiver=address(a.tx_to_address ?? a.to_address ?? a.receiver),
      poolAddresses=poolAddressesOf(a), tradeUsdValue=tradeUsd(a), usd=tradeUsdValue ?? 0, ts=timestampOf(a);
    if(sender){const w=senders.get(sender)??{count:0,volume:0,volumeKnown:false,volumeComplete:true};w.count++;if(tradeUsdValue!==null){w.volume+=tradeUsdValue;w.volumeKnown=true;}else w.volumeComplete=false;senders.set(sender,w);
      const senderPoolMap=senderPool.get(sender)??new Map<string,Set<string>>();
      const txKey=String(a?.tx_hash??a?.transaction_hash??a?.signature??`sample-${rowIndex}`);
      for(const poolAddress of poolAddresses){
        const senderPoolSet=senderPoolMap.get(poolAddress)??new Set<string>();senderPoolSet.add(txKey);senderPoolMap.set(poolAddress,senderPoolSet);
        const key=`${sender}|${poolAddress}`,metric=senderPoolMetrics.get(key)??{sender,pool:poolAddress,count:0,volume:0,volumeKnown:false,volumeComplete:true};
        metric.count++;if(poolAddresses.length===1&&tradeUsdValue!==null){metric.volume+=tradeUsdValue;metric.volumeKnown=true;}else metric.volumeComplete=false;senderPoolMetrics.set(key,metric);
      }
      senderPool.set(sender,senderPoolMap);
    }
    for(const poolAddress of poolAddresses){const p=pools.get(poolAddress)??{count:0,volume:0,volumeKnown:false,volumeComplete:true};p.count++;if(poolAddresses.length===1&&tradeUsdValue!==null){p.volume+=tradeUsdValue;p.volumeKnown=true;}else p.volumeComplete=false;pools.set(poolAddress,p);}
    if(sender&&receiver){const key=[sender,receiver].sort().join("|");const p=pairs.get(key)??{count:0,volume:0,volumeKnown:false,volumeComplete:true};p.count++;if(tradeUsdValue!==null){p.volume+=tradeUsdValue;p.volumeKnown=true;}else p.volumeComplete=false;pairs.set(key,p);}
    if(ts!==null){const key=new Date(Math.floor(ts/300_000)*300_000).toISOString();const b=minuteBuckets.get(key)??{count:0,senders:new Set<string>()};b.count++;if(sender)b.senders.add(sender);minuteBuckets.set(key,b);}
    if(eventNodes.length<100){
      const tx=String(a?.tx_hash??a?.transaction_hash??a?.signature??`sample-${rowIndex}`);
      const tradeId=`trade:${tx}`;
      const price=firstNum(a.price_from_in_usd,a.price_to_in_usd,a.price_usd,a.token_price_usd);
      eventNodes.push({id:tradeId,type:"trade",label:`Trade ${rowIndex+1}${price!==null?` · $${price}`:""}`,activityCount:1,volumeUsd:tradeUsd(a),observedAt:ts===null?null:new Date(ts).toISOString(),priceUsd:price});
      if(sender)eventEdges.push({from:sender,to:tradeId,type:"initiated",count:1,volumeUsd:tradeUsd(a)});
      if(receiver)eventEdges.push({from:tradeId,to:receiver,type:"received_by",count:1,volumeUsd:tradeUsd(a)});
      for(const poolAddress of poolAddresses)eventEdges.push({from:tradeId,to:poolAddress,type:"routed_through",count:1,volumeUsd:poolAddresses.length===1?tradeUsd(a):null});
    }
  }
  const addressEntries=new Map([...senders.entries()].sort((a,b)=>b[1].count-a[1].count).slice(0,100));
  const poolEntries=new Map([...pools.entries()].sort((a,b)=>b[1].count-a[1].count).slice(0,10));
  const eventAddressIds=new Set(eventEdges.flatMap(edge=>[edge.from,edge.to]).filter(id=>!id.startsWith("trade:")&&!pools.has(id)));
  const eventAddressCounts=new Map<string,number>();
  for(const edge of eventEdges){for(const id of [edge.from,edge.to])if(!id.startsWith("trade:")&&!pools.has(id))eventAddressCounts.set(id,(eventAddressCounts.get(id)??0)+1);}
  for(const id of eventAddressIds)if(!addressEntries.has(id))addressEntries.set(id,senders.get(id)??{count:0,volume:0,volumeKnown:false,volumeComplete:false});
  const nodes = [
    ...[...addressEntries.entries()].map(([id,v])=>({id,type:"address" as const,label:`${id.slice(0,5)}…${id.slice(-5)}`,activityCount:Math.max(v.count,eventAddressCounts.get(id)??0),volumeUsd:v.volumeKnown&&v.volumeComplete?v.volume:null})),
    ...[...poolEntries.entries()].map(([id,v])=>({id,type:"pool" as const,label:poolLabels.get(id)??`${id.slice(0,5)}…${id.slice(-5)}`,activityCount:v.count,volumeUsd:v.volumeKnown&&v.volumeComplete?v.volume:null,liquidityUsd:poolContext.get(id)?.reserveUsd??null})),
    ...eventNodes,
    ...(marketContext?.ohlcv??[]).slice(-30).map(c=>({id:`market:${c.timestamp}`,type:"market_snapshot" as const,label:`Market candle · ${new Date(c.timestamp<10_000_000_000?c.timestamp*1000:c.timestamp).toISOString().slice(0,10)}`,activityCount:1,volumeUsd:c.volume,observedAt:new Date(c.timestamp<10_000_000_000?c.timestamp*1000:c.timestamp).toISOString(),priceUsd:c.close,openUsd:c.open,highUsd:c.high,lowUsd:c.low,liquidityUsd:null})),
    ...(marketContext?[{id:"market:current",type:"market_snapshot" as const,label:"Current market snapshot",activityCount:1,volumeUsd:null,observedAt:new Date().toISOString(),priceUsd:marketContext.priceUsd,liquidityUsd:marketContext.liquidityUsd}]:[]),
  ];
  const edges: MarketIntegrityGraph["edges"]=[];
  for(const metric of [...senderPoolMetrics.values()].filter(x=>addressEntries.has(x.sender)&&poolEntries.has(x.pool)).sort((a,b)=>b.count-a.count).slice(0,60))edges.push({from:metric.sender,to:metric.pool,type:"traded_in",count:metric.count,volumeUsd:metric.volumeKnown&&metric.volumeComplete?metric.volume:null});
  edges.push(...eventEdges.slice(0,180));
  const candles=marketContext?.ohlcv??[];
  if(candles.length){
    for(const node of eventNodes.slice(0,40)){if(!node.observedAt)continue;const at=Date.parse(node.observedAt);let nearest:{timestamp:number}|null=null;let distance=Infinity;
      for(const candle of candles){const candleMs=candle.timestamp<10_000_000_000?candle.timestamp*1000:candle.timestamp;const d=Math.abs(candleMs-at);if(d<distance){distance=d;nearest=candle;}}
      if(nearest&&distance<=24*60*60*1000)edges.push({from:node.id,to:`market:${nearest.timestamp}`,type:"near_market_observation",count:1,volumeUsd:node.volumeUsd});}
  }
  for(const [pair,v] of [...pairs.entries()].filter(([,v])=>v.count>1).sort((a,b)=>b[1].count-a[1].count).slice(0,20)){const [from,to]=pair.split("|");if(addressEntries.has(from)&&addressEntries.has(to))edges.push({from,to,type:"repeated_address_pair",count:v.count,volumeUsd:v.volumeKnown&&v.volumeComplete?v.volume:null});}
  const repeated=[...pairs.values()].filter(v=>v.count>1).length;
  const multi=[...senderPool.values()].filter(poolMap=>poolMap.size>1&&new Set([...poolMap.values()].flatMap(x=>[...x])).size>1).length;
  const allTimingClusters=[...minuteBuckets.entries()].filter(([,v])=>v.count>=3&&v.senders.size>=2).map(([bucket,v])=>({bucket,tradeCount:v.count,senderAddressCount:v.senders.size})).sort((a,b)=>a.bucket.localeCompare(b.bucket));
  const timingClusterTotal=allTimingClusters.length;
  const timingClusters=allTimingClusters.slice(0,20);
  const signals:string[]=[];
  if(repeated) signals.push(`${repeated} address pairs interacted more than once in the sampled trades; repeated interaction is not proof of coordination.`);
  if(multi) signals.push(`${multi} sampled senders traded across multiple observed pools.`);
  if(timingClusterTotal) signals.push(`${timingClusterTotal} five-minute buckets contained at least three sampled trades and two distinct identified senders (${timingClusters.length} records displayed; display cap 20); clustering alone is not proof of manipulation.`);
  if(!signals.length) signals.push("No repeated-pair or timing-cluster signal was identified in this sample; incomplete sender attribution may conceal relationships.");
  if(candles.length)signals.push(`${Math.min(candles.length,30)} token-level OHLCV observations are included as temporal context; nearest-time links are associations, not causal relationships.`);
  signals.push("Pool-level USD volume is withheld where one sampled transaction spans multiple pools because its notional cannot safely be attributed to each pool.");
  signals.push("Historical pool-specific liquidity depth is not available in this graph unless the provider returns dated pool reserve observations; current reserve snapshots are not a liquidity time series.");
  return {senderAddressCount:senders.size,poolCount:pools.size,repeatedAddressPairs:repeated,sendersAcrossMultiplePools:multi,timingClusterTotal,timingClusterDisplayCap:20,timingClusters,nodes,edges:edges.slice(0,300),signals,sampleOnly:true};
}
const PER_PAGE = 300;
const MAX_PAGES = 3;
async function getPagedTrades(endpoint:string,params:Record<string,string>){
  const trades:any[]=[];
  let cursor:string|null=null,pagesFetched=0;
  for(let page=0;page<MAX_PAGES;page++){
    const query={...params,per_page:String(PER_PAGE),...(cursor?{cursor}:{})};
    const payload=await cgGet(endpoint,query);
    const rows=Array.isArray(payload?.data)?payload.data:[];
    trades.push(...rows);pagesFetched++;
    const next=payload?.meta?.next_cursor??payload?.meta?.nextCursor??payload?.meta?.cursor??payload?.meta?.pagination?.next_cursor??null;
    if(typeof next!=="string"||!next||next===cursor){cursor=null;break;}
    cursor=next;
  }
  return {endpoint,trades,pagesFetched,perPage:PER_PAGE,pageCap:MAX_PAGES,sampleCapReached:pagesFetched===MAX_PAGES&&Boolean(cursor),cursorExhausted:!cursor};
}
export async function getRecentTrades(mint:string){
  const endpoint=`/onchain/networks/solana/tokens/${encodeURIComponent(mint)}/trades`;
  return getPagedTrades(endpoint,{trading_period:"1d",include_anomalous:"true"});
}
export async function getPoolTrades(poolAddress:string,tokenAddress:string){
  const endpoint=`/onchain/networks/solana/pools/${encodeURIComponent(poolAddress)}/trades`;
  return getPagedTrades(endpoint,{token:tokenAddress,trading_period:"1d",include_anomalous:"true"});
}
