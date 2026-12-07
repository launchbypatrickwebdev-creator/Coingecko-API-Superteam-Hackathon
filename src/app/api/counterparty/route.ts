import { NextRequest,NextResponse } from "next/server";
import {allowApiRequest} from "@/lib/request-guard";
import { inspectCounterpartyWallet } from "@/lib/solana/counterparty";
export const runtime="nodejs";
export async function POST(request:NextRequest){
  const gate=allowApiRequest(request);
  if(!gate.allowed)return NextResponse.json({error:"Request rate limit reached. Try again shortly."},{status:429,headers:{"retry-after":String(gate.retryAfter)}});

  try{
    const body=await request.json();
    const address=typeof body?.address==="string"?body.address.trim():"";
    if(!address||address.length>64)return NextResponse.json({error:"A Solana wallet address is required."},{status:400});
    const passport=await inspectCounterpartyWallet(address);
    return NextResponse.json({passport});
  }catch(error){return NextResponse.json({error:error instanceof Error?error.message:"Counterparty research failed."},{status:400});}
}
