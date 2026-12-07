import {NextRequest,NextResponse} from "next/server";
import {allowApiRequest} from "@/lib/request-guard";
import {PublicKey} from "@solana/web3.js";
import {getCoinGeckoCoreData} from "@/lib/coingecko";
import {getHolderChart} from "@/lib/coingecko/holders";
import {getPoolTrades} from "@/lib/coingecko/trades";
import {getCategoryBenchmark} from "@/lib/coingecko/discovery";
import {cgGet} from "@/lib/coingecko/client";
export const runtime="nodejs";
async function check(endpoint:string,fn:()=>Promise<unknown>){
  try{const value=await fn();return {endpoint,status:"success",sampleCount:Array.isArray((value as any)?.data)?(value as any).data.length:undefined};}
  catch(error){return {endpoint,status:"failed",reason:error instanceof Error?error.message:"Request failed"};}
}
export async function POST(request:NextRequest){
  const gate=allowApiRequest(request);
  if(!gate.allowed)return NextResponse.json({error:"Request rate limit reached. Try again shortly."},{status:429,headers:{"retry-after":String(gate.retryAfter)}});

  try{
    const body=await request.json(),mint=String(body?.mint??"").trim(),wallet=String(body?.wallet??"").trim();
    if(new PublicKey(mint).toBase58()!==mint)throw new Error("Enter a canonical Solana mint address.");
    const checks:any[]=[];
    let market:any=null;
    try{
      market=await getCoinGeckoCoreData(mint);
      checks.push(...market.successfulEndpoints.map((endpoint:string)=>({endpoint,status:"success"})));
      checks.push(...market.unavailableEndpoints.map((x:any)=>({endpoint:x.endpoint,status:"failed",reason:x.reason})));
    }catch(error){checks.push({endpoint:`/onchain/networks/solana/tokens/${mint}`,status:"failed",reason:error instanceof Error?error.message:"Token lookup failed"});}
    const holderEndpoint=`/onchain/networks/solana/tokens/${mint}/holders_chart`;
    checks.push(await check(holderEndpoint,()=>getHolderChart(mint)));
    for(const pool of (market?.topPools??[]).filter((x:any)=>x.address).slice(0,5)){
      checks.push(await check(`/onchain/networks/solana/pools/${pool.address}/trades`,()=>getPoolTrades(pool.address,mint)));
    }
    if(market?.coingeckoId)checks.push(await check(`/coins/${market.coingeckoId} + /coins/markets?category=...`,()=>getCategoryBenchmark(market.coingeckoId,market.priceChange24hPct)));
    if(wallet){
      if(new PublicKey(wallet).toBase58()!==wallet)throw new Error("Wallet must be a canonical Solana public key.");
      checks.push(await check("/onchain/wallets/{address}/balances?networks=solana",()=>cgGet(`/onchain/wallets/${encodeURIComponent(wallet)}/balances`,{networks:"solana",per_page:"100"})));
      checks.push(await check("/onchain/networks/solana/wallets/{address}/transfers",()=>cgGet(`/onchain/networks/solana/wallets/${encodeURIComponent(wallet)}/transfers`,{per_page:"300"})));
      checks.push(await check("/onchain/networks/solana/wallets/{address}/trades",()=>cgGet(`/onchain/networks/solana/wallets/${encodeURIComponent(wallet)}/trades`,{per_page:"300",include_anomalous:"true"})));
      checks.push(await check("/onchain/wallets/{address}/pnl?networks=solana",()=>cgGet(`/onchain/wallets/${encodeURIComponent(wallet)}/pnl`,{networks:"solana",per_page:"100"})));
    }
    return NextResponse.json({
      checkedAt:new Date().toISOString(),mint,wallet:wallet||null,
      keyConfigured:Boolean(process.env.COINGECKO_API_KEY),
      checks,summary:{success:checks.filter(x=>x.status==="success").length,failed:checks.filter(x=>x.status==="failed").length,total:checks.length},
      note:"This diagnostic uses the COINGECKO_API_KEY configured on the server. Results reflect this token, wallet, API plan, current provider availability and current indexing; they do not prove universal endpoint coverage.",
    });
  }catch(error){return NextResponse.json({error:error instanceof Error?error.message:"CoinGecko diagnostics failed."},{status:400});}
}
