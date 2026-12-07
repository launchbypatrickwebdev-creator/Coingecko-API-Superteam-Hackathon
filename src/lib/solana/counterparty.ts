import { PublicKey } from "@solana/web3.js";
import type { CounterpartyPassport } from "@/types";
import { getSolanaConnection } from "./connection";
import { cgGet } from "../coingecko/client";
import { deduplicateTradeRows } from "../coingecko/trades";

async function getWalletSample(endpoint:string,params:Record<string,string>){
  const rows:any[]=[];let cursor:string|null=null,pagesFetched=0;
  for(let page=0;page<3;page++){
    const payload=await cgGet(endpoint,{...params,per_page:"300",...(cursor?{cursor}:{})});
    rows.push(...(Array.isArray(payload?.data)?payload.data:[]));pagesFetched++;
    const next=payload?.meta?.next_cursor??payload?.meta?.nextCursor??payload?.meta?.cursor??null;
    if(typeof next!=="string"||!next||next===cursor){cursor=null;break;}
    cursor=next;
  }
  return {rows,pagesFetched,sampleCapReached:Boolean(cursor)&&pagesFetched===3};
}

function rowAttributes(row:any){return row?.attributes??row??{};}
function deduplicateWalletTransfers(rows:any[]){
  const seen=new Set<string>(),unique:any[]=[];
  for(const row of rows){const a=rowAttributes(row);const id=a.id??row?.id;
    const tx=a.tx_hash??a.transaction_hash??a.signature;
    const index=a.log_index??a.event_index??a.instruction_index??a.transfer_index;
    const mint=a.mint??a.token_address??a.address??"";
    const key=id!==undefined&&id!==null?`id:${id}`:tx&&index!==undefined&&index!==null?`tx:${tx}:${index}:${mint}`:null;
    if(key){if(seen.has(String(key)))continue;seen.add(String(key));}
    unique.push(row);
  }
  return unique;
}
function numeric(...values:unknown[]){for(const value of values){if(value===null||value===undefined||value==="")continue;const n=Number(value);if(Number.isFinite(n)&&n>=0)return n;}return null;}
function timestamp(row:any){const a=rowAttributes(row);const raw=a.block_timestamp??a.timestamp??a.block_time??a.created_at;const n=typeof raw==="number"?(raw<10_000_000_000?raw*1000:raw):Date.parse(String(raw??""));return Number.isFinite(n)?n:null;}
function analyzeWalletActivity(wallet:string,transferRows:any[],tradeRows:any[]){
  const transferCounterparties=new Map<string,number>();let transferRowsWithDirection=0;
  for(const row of transferRows){const a=rowAttributes(row);const from=a.from??a.from_address??a.sender??a.tx_from_address;const to=a.to??a.to_address??a.recipient??a.tx_to_address;
    const cp=from===wallet?(typeof to==="string"?to:null):to===wallet?(typeof from==="string"?from:null):typeof from==="string"&&from.length>20?from:typeof to==="string"&&to.length>20?to:null;
    if(cp&&cp!==wallet){transferRowsWithDirection++;transferCounterparties.set(cp,(transferCounterparties.get(cp)??0)+1);}}
  const tradeCounterparties=new Map<string,number>();let buyTrades=0,sellTrades=0,unknownSideTrades=0,buyVolume=0,sellVolume=0,buyUsdCoverageCount=0,sellUsdCoverageCount=0,anomalousTradeCount=0;
  for(const row of tradeRows){const a=rowAttributes(row);const side=String(a.kind??a.trade_type??a.side??"").toLowerCase();const usd=numeric(a.volume_in_usd,a.amount_in_usd,a.trade_volume_in_usd,a.usd_value);
    if(side.includes("buy")){buyTrades++;if(usd!==null){buyVolume+=usd;buyUsdCoverageCount++;}}
    else if(side.includes("sell")){sellTrades++;if(usd!==null){sellVolume+=usd;sellUsdCoverageCount++;}}
    else unknownSideTrades++;
    if(a.is_anomalous===true)anomalousTradeCount++;
    const from=a.tx_from_address??a.from_address??a.sender,to=a.tx_to_address??a.to_address??a.receiver;
    const cp=from===wallet?(typeof to==="string"?to:null):to===wallet?(typeof from==="string"?from:null):typeof from==="string"&&from.length>20?from:typeof to==="string"&&to.length>20?to:null;
    if(cp&&cp!==wallet)tradeCounterparties.set(cp,(tradeCounterparties.get(cp)??0)+1);
  }
  const transferTotal=[...transferCounterparties.values()].reduce((a,b)=>a+b,0),largestTransfer=Math.max(0,...transferCounterparties.values());
  const times=[...transferRows,...tradeRows].map(timestamp).filter((x):x is number=>x!==null).sort((a,b)=>a-b);
  const allCp=new Set([...transferCounterparties.keys(),...tradeCounterparties.keys()]);
  return {transferRowsWithDirection,distinctTransferCounterparties:transferCounterparties.size,
    repeatedTransferCounterparties:[...transferCounterparties.values()].filter(x=>x>1).length,
    largestCounterpartyTransferSharePct:transferTotal?largestTransfer/transferTotal*100:null,
    buyTrades,sellTrades,unknownSideTrades,buyVolumeUsd:buyUsdCoverageCount===buyTrades?buyVolume:null,sellVolumeUsd:sellUsdCoverageCount===sellTrades?sellVolume:null,
    buyUsdCoverageCount,sellUsdCoverageCount,
    buySellVolumeRatio:buyUsdCoverageCount===buyTrades&&sellUsdCoverageCount===sellTrades&&sellVolume>0?buyVolume/sellVolume:null,repeatedTradeCounterparties:[...tradeCounterparties.values()].filter(x=>x>1).length,
    anomalousTradeCount,oldestObservedActivityAt:times.length?new Date(times[0]).toISOString():null,
    newestObservedActivityAt:times.length?new Date(times[times.length-1]).toISOString():null,sampleOnly:true as const,
    combinedDistinctObservedCounterparties:allCp.size};
}

function extractPnlMetrics(value:any):Array<{key:string;value:number;unit:"usd"|"percent"|"unknown"}>{
  const found:Array<{key:string;value:number;unit:"usd"|"percent"|"unknown"}>=[];
  const visit=(node:any,path:string,depth:number)=>{if(depth>5||node===null||node===undefined)return;
    if(Array.isArray(node)){node.slice(0,30).forEach((v,i)=>visit(v,`${path}[${i}]`,depth+1));return;}
    if(typeof node!=="object")return;
    for(const [key,v] of Object.entries(node)){const full=path?`${path}.${key}`:key;const lower=key.toLowerCase();
      if(typeof v==="number"&&Number.isFinite(v)&&/(pnl|profit|loss|return|gain)/i.test(lower)){
        const unit=/(pct|percent|rate|roi)/i.test(lower)?"percent":/(usd|_value|value_usd)/i.test(lower)?"usd":"unknown";
        found.push({key:full,value:v,unit});
      }else if(v&&typeof v==="object")visit(v,full,depth+1);
    }
  };visit(value,"",0);return found.slice(0,30);
}
function buildRelationshipGraph(wallet:string,transfers:any[],trades:any[]){
  const counts=new Map<string,{transfer:number;trade:number}>();
  const add=(address:string|undefined,type:"transfer"|"trade")=>{if(!address||address===wallet||!isAddress(address))return;const item=counts.get(address)??{transfer:0,trade:0};item[type]++;counts.set(address,item);};
  for(const row of transfers){const a=rowAttributes(row);const from=a.from??a.from_address??a.sender??a.tx_from_address;const to=a.to??a.to_address??a.recipient??a.tx_to_address;
    if(from===wallet)add(typeof to==="string"?to:undefined,"transfer");else if(to===wallet)add(typeof from==="string"?from:undefined,"transfer");else add(typeof from==="string"?from:typeof to==="string"?to:undefined,"transfer");}
  for(const row of trades){const a=rowAttributes(row);const from=a.tx_from_address??a.from_address??a.sender;const to=a.tx_to_address??a.to_address??a.receiver;
    if(from===wallet)add(typeof to==="string"?to:undefined,"trade");else if(to===wallet)add(typeof from==="string"?from:undefined,"trade");else add(typeof from==="string"?from:typeof to==="string"?to:undefined,"trade");}
  const ranked=[...counts.entries()].sort((a,b)=>(b[1].transfer+b[1].trade)-(a[1].transfer+a[1].trade)).slice(0,50);
  const selected=new Set(ranked.map(([id])=>id));
  const nodes=[{id:wallet,type:"wallet" as const,activityCount:transfers.length+trades.length},...ranked.map(([id,v])=>({id,type:"counterparty" as const,activityCount:v.transfer+v.trade}))];
  const edges:Array<{from:string;to:string;type:"transfer"|"trade";count:number}>=[];
  for(const [id,v] of counts){if(!selected.has(id))continue;if(v.transfer)edges.push({from:wallet,to:id,type:"transfer",count:v.transfer});if(v.trade)edges.push({from:wallet,to:id,type:"trade",count:v.trade});}
  return {nodes,edges:edges.sort((a,b)=>b.count-a.count).slice(0,100),sampleOnly:true as const};
}
function isAddress(v: unknown): v is string {
  if (typeof v !== "string" || v.length < 32 || v.length > 44) return false;
  try { return new PublicKey(v).toBase58() === v; } catch { return false; }
}
export async function inspectCounterpartyWallet(address: string): Promise<CounterpartyPassport> {
  if (!isAddress(address)) throw new Error("Enter a canonical Solana wallet public key.");
  const limitations:string[]=[];
  const connection=getSolanaConnection();
  const [accountResult, signaturesResult, balancesResult, transfersResult, tradesResult, pnlResult]=await Promise.allSettled([
    connection.getAccountInfo(new PublicKey(address),"confirmed"),
    connection.getSignaturesForAddress(new PublicKey(address),{limit:50},"confirmed"),
    cgGet(`/onchain/wallets/${encodeURIComponent(address)}/balances`,{networks:"solana",per_page:"100"}),
    getWalletSample(`/onchain/networks/solana/wallets/${encodeURIComponent(address)}/transfers`,{}),
    getWalletSample(`/onchain/networks/solana/wallets/${encodeURIComponent(address)}/trades`,{include_anomalous:"true"}),
    cgGet(`/onchain/wallets/${encodeURIComponent(address)}/pnl`,{networks:"solana",per_page:"100"}),
  ]);
  const accountExists=accountResult.status==="fulfilled"?Boolean(accountResult.value):null;
  if(accountResult.status==="rejected")limitations.push("Solana account existence could not be checked.");
  let sampledTransactions=0,failedTransactions=0,oldestObservedTransaction:string|null=null;
  let uniqueCounterparties:string[]=[];
  let transferInstructionCount=0;
  if(signaturesResult.status==="fulfilled"){
    const signatures=signaturesResult.value;
    sampledTransactions=signatures.length;
    failedTransactions=signatures.filter(x=>Boolean(x.err)).length;
    const oldest=signatures.map(x=>x.blockTime).filter((x):x is number=>typeof x==="number").sort((a,b)=>a-b)[0];
    oldestObservedTransaction=oldest?new Date(oldest*1000).toISOString():null;
    try{
      const parsed=await connection.getParsedTransactions(signatures.slice(0,40).map(x=>x.signature),{commitment:"confirmed",maxSupportedTransactionVersion:0});
      const counterparties=new Set<string>();
      for(const tx of parsed){
        if(!tx)continue;
        const instructions=[...(tx.transaction.message.instructions as any[]),...(tx.meta?.innerInstructions??[]).flatMap((x:any)=>x.instructions??[])];
        for(const ix of instructions){
          const info=ix?.parsed?.info??{};
          const type=String(ix?.parsed?.type??"").toLowerCase();
          if(type.includes("transfer")){
            transferInstructionCount++;
            for(const key of ["source","destination","authority","owner","from","to"]) if(isAddress(info[key])&&info[key]!==address)counterparties.add(info[key]);
          }
        }
      }
      uniqueCounterparties=[...counterparties].slice(0,50);
    }catch{limitations.push("Parsed transaction instructions were unavailable; counterparties could not be reliably extracted.");}
  }else limitations.push("Solana transaction history could not be retrieved.");
  const balancesAvailable=balancesResult.status==="fulfilled";
  const balanceData=balancesAvailable?(balancesResult.value as any)?.data??null:null;
  const includedBalances=balancesAvailable&&Array.isArray((balancesResult.value as any)?.included)?(balancesResult.value as any).included:null;
  const attributeBalances=balanceData?.attributes??balanceData;
  const balanceArray=Array.isArray(balanceData)?balanceData
    : ["tokens","balances","items","token_balances","holdings"].map(key=>attributeBalances?.[key]).find(Array.isArray)
      ?? includedBalances;
  const balanceCount=Array.isArray(balanceArray)?balanceArray.length
    : Number.isFinite(Number(attributeBalances?.token_count??attributeBalances?.total_tokens??attributeBalances?.count))
      ? Number(attributeBalances?.token_count??attributeBalances?.total_tokens??attributeBalances?.count) : null;
  const transfersAvailable=transfersResult.status==="fulfilled";
  const rawTransferRows=transfersAvailable?(transfersResult.value as any).rows:[];
  const transferRows=deduplicateWalletTransfers(rawTransferRows);
  const tradesAvailable=tradesResult.status==="fulfilled";
  const rawTradeRows=tradesAvailable?(tradesResult.value as any).rows:[];
  const tradeRows=deduplicateTradeRows(rawTradeRows);
  const pnlAvailable=pnlResult.status==="fulfilled";
  const pnlData=pnlAvailable?(pnlResult.value as any)?.data??null:null;
  const pnlMetrics=extractPnlMetrics(pnlData);
  const relationshipGraph=buildRelationshipGraph(address,transferRows,tradeRows);
  const allCounterparties=[...new Set([...uniqueCounterparties,...relationshipGraph.nodes.filter(x=>x.type==="counterparty").map(x=>x.id)])];
  const endpointErrors:Array<{endpoint:string;reason:string}>=[];
  const errorOf=(result:any)=>result.status==="rejected"?(result.reason instanceof Error?result.reason.message:"Request failed"):"";
  if(!balancesAvailable)endpointErrors.push({endpoint:"/onchain/wallets/{address}/balances",reason:errorOf(balancesResult)});
  if(!transfersAvailable)endpointErrors.push({endpoint:"/onchain/networks/solana/wallets/{address}/transfers",reason:errorOf(transfersResult)});
  if(!tradesAvailable)endpointErrors.push({endpoint:"/onchain/networks/solana/wallets/{address}/trades",reason:errorOf(tradesResult)});
  if(!pnlAvailable)endpointErrors.push({endpoint:"/onchain/wallets/{address}/pnl",reason:errorOf(pnlResult)});
  if(endpointErrors.length)limitations.push("One or more CoinGecko wallet endpoints were unavailable; inspect per-endpoint results and verify Analyst plan permission and wallet coverage.");
  return {
    address,observedAt:new Date().toISOString(),accountExists,oldestObservedTransaction,
    sampledTransactions,failedTransactions,
    successRatePct:sampledTransactions?((sampledTransactions-failedTransactions)/sampledTransactions)*100:null,
    uniqueCounterparties:allCounterparties.length,counterparties:allCounterparties.slice(0,100),
    transferInstructionCount,relationshipGraph,
    coinGeckoBalances:{status:balancesAvailable?"available":"unavailable",endpoint:`/onchain/wallets/{address}/balances?networks=solana`,tokenCount:balanceCount,data:balanceData,
      ...(!balancesAvailable?{reason:errorOf(balancesResult)}:{})},
    coinGeckoActivity:{
      transfersStatus:transfersAvailable?"available":"unavailable",transferCount:rawTransferRows.length,deduplicatedTransferCount:transferRows.length,
      transferPagesFetched:transfersAvailable?(transfersResult.value as any).pagesFetched:0,
      transferSampleCapReached:transfersAvailable?Boolean((transfersResult.value as any).sampleCapReached):false,
      tradesStatus:tradesAvailable?"available":"unavailable",tradeCount:rawTradeRows.length,deduplicatedTradeCount:tradeRows.length,
      tradePagesFetched:tradesAvailable?(tradesResult.value as any).pagesFetched:0,
      tradeSampleCapReached:tradesAvailable?Boolean((tradesResult.value as any).sampleCapReached):false,
      pnlStatus:pnlAvailable?"available":"unavailable",pnlData,pnlMetrics,
      behavior:analyzeWalletActivity(address,transferRows,tradeRows),endpointErrors,
    },
    limitations:[...limitations,
      "CoinGecko transfer/trade behaviour metrics are derived from returned samples; endpoint field coverage and USD valuation may vary.",
      "Counterparty overlap is address-level observation only; it does not establish common ownership, identity, collusion or beneficial control.",
    ],
  };
}
