import { NextRequest,NextResponse } from "next/server";
import {allowApiRequest} from "@/lib/request-guard";
import { PublicKey } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID,TOKEN_2022_PROGRAM_ID,unpackMint,getTransferHook,getDefaultAccountState,getTransferFeeConfig,getPermanentDelegate } from "@solana/spl-token";
import { getSolanaConnection } from "@/lib/solana/connection";
import { readToken2022Extensions } from "@/lib/solana/token2022";
export const runtime="nodejs";
export async function POST(request:NextRequest){
  const gate=await allowApiRequest(request);
  if(!gate.allowed)return NextResponse.json({error:"Request rate limit reached. Try again shortly."},{status:429,headers:{"retry-after":String(gate.retryAfter)}});

  try{
    const body=await request.json();
    const wallet=String(body?.wallet??"").trim(),mint=String(body?.mint??"").trim();
    const owner=new PublicKey(wallet),mintKey=new PublicKey(mint);
    if(owner.toBase58()!==wallet||mintKey.toBase58()!==mint)throw new Error("Enter canonical Solana wallet and mint addresses.");
    const connection=getSolanaConnection();
    const [account,spl,token22,mintAccount]=await Promise.all([
      connection.getAccountInfo(owner,"confirmed"),
      connection.getParsedTokenAccountsByOwner(owner,{programId:TOKEN_PROGRAM_ID},"confirmed"),
      connection.getParsedTokenAccountsByOwner(owner,{programId:TOKEN_2022_PROGRAM_ID},"confirmed"),
      connection.getAccountInfo(mintKey,"confirmed"),
    ]);
    if(!mintAccount)throw new Error("The supplied mint account was not found on Solana mainnet.");
    const isSpl=mintAccount.owner.equals(TOKEN_PROGRAM_ID),is22=mintAccount.owner.equals(TOKEN_2022_PROGRAM_ID);
    if(!isSpl&&!is22)throw new Error("The supplied address exists but is not owned by the SPL Token or Token-2022 program.");
    const decodedMint=unpackMint(mintKey,mintAccount,is22?TOKEN_2022_PROGRAM_ID:TOKEN_PROGRAM_ID);
    const extensions=is22?await readToken2022Extensions(decodedMint,mintKey,connection):[];
    const extensionNames=new Set(extensions.map(x=>x.name));
    let defaultAccountState:string|null=null,transferHookConfigured=false,transferFeeConfigured=false,permanentDelegateConfigured=false;
    if(is22&&extensionNames.has("DefaultAccountState")){try{const state=Number((getDefaultAccountState(decodedMint) as any)?.state);defaultAccountState=state===2?"Frozen":state===1?"Initialized":state===0?"Uninitialized":"unknown";}catch{defaultAccountState="unknown";}}
    if(is22&&extensionNames.has("TransferHook")){try{transferHookConfigured=Boolean(getTransferHook(decodedMint)?.programId);}catch{transferHookConfigured=true;}}
    if(is22&&extensionNames.has("TransferFeeConfig")){try{transferFeeConfigured=Boolean(getTransferFeeConfig(decodedMint));}catch{transferFeeConfigured=true;}}
    if(is22&&extensionNames.has("PermanentDelegate")){try{permanentDelegateConfigured=Boolean(getPermanentDelegate(decodedMint)?.delegate);}catch{permanentDelegateConfigured=true;}}
    const nonTransferable=extensionNames.has("NonTransferable");
    const rows=[...spl.value,...token22.value].map((x:any)=>{
      const info=x.account.data.parsed?.info??{};
      return {address:x.pubkey.toBase58(),mint:String(info.mint??""),amount:String(info.tokenAmount?.amount??"0"),state:String(info.state??"unknown")};
    }).filter(x=>x.mint===mint);
    const hasFrozenAccount=rows.some(x=>x.state.toLowerCase()==="frozen");
    const checks=[
      account?"Recipient wallet account exists on Solana.":"No system account data was returned for this address.",
      rows.length?`${rows.length} token account(s) for the specified mint were found.`:"No token account for this mint was found; an associated token account may need to be created.",
      hasFrozenAccount?"At least one matching token account is frozen.":"No matching frozen token account was identified.",
      nonTransferable?"Mint has the NonTransferable extension; ordinary token transfers are restricted.":"No NonTransferable extension was identified.",
      transferHookConfigured?"A transfer hook is configured and may impose additional transfer conditions.":"No transfer hook was identified.",
      transferFeeConfigured?"A transfer-fee configuration is active; recipient net amount may be lower than sender amount.":"No transfer-fee configuration was identified.",
      permanentDelegateConfigured?"A permanent delegate is configured and may retain token-account transfer/burn authority.":"No permanent delegate was identified.",
      defaultAccountState==="Frozen"?"New token accounts default to Frozen; a thaw/authority action may be required.":defaultAccountState==="unknown"?"Default token-account state is configured but could not be decoded.":"No frozen default-account state was identified.",
    ];
    const limitations=[
      "This is a point-in-time account and mint-control inspection, not a successful transfer simulation.",
      "This check does not prove that a centralized exchange will credit a deposit or that an issuer will redeem the asset.",
      "A transfer hook's runtime logic and required extra accounts were not executed or audited here.",
      "A token account's presence does not prove that the recipient controls the wallet or can convert the asset to fiat.",
    ];
    const attention=hasFrozenAccount||nonTransferable||transferHookConfigured||transferFeeConfigured||permanentDelegateConfigured||defaultAccountState==="Frozen"||defaultAccountState==="unknown";
    return NextResponse.json({readiness:{
      wallet,mint,accountExists:Boolean(account),tokenAccountCount:rows.length,tokenAccounts:rows,
      hasFrozenAccount,readiness:attention?"attention":rows.length?"ready_observed":"attention",
      mintVerified:true,tokenProgram:is22?"Token-2022":"SPL Token",nonTransferable,transferHookConfigured,
      transferFeeConfigured,permanentDelegateConfigured,defaultAccountState,checks,limitations,
    }});
  }catch(error){return NextResponse.json({error:error instanceof Error?error.message:"Recipient readiness check failed."},{status:400});}
}
