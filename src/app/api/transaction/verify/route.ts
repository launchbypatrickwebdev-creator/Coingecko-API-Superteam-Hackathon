import { NextRequest,NextResponse } from "next/server";
import { createHash, createPublicKey, verify as verifySignature } from "node:crypto";
import {allowApiRequest} from "@/lib/request-guard";
import { PublicKey } from "@solana/web3.js";
import { getSolanaConnection } from "@/lib/solana/connection";
import { createBlockchainEvidence } from "@/lib/blockchain/evidence";
import type { TransactionTruthRecord } from "@/types";
export const runtime="nodejs";
function decodeBase58(value:string):Buffer{
  const alphabet="123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";let number=0n;
  for(const char of value){const digit=alphabet.indexOf(char);if(digit<0)throw new Error("Signed agreement signature must be base58.");number=number*58n+BigInt(digit);}
  let hex=number.toString(16);if(hex.length%2)hex="0"+hex;const body=number===0n?Buffer.alloc(0):Buffer.from(hex,"hex");
  const zeros=value.match(/^1*/)?.[0].length??0;return Buffer.concat([Buffer.alloc(zeros),body]);
}
function stable(value:any):string{
  if(Array.isArray(value))return `[${value.map(stable).join(",")}]`;
  if(value&&typeof value==="object")return `{${Object.keys(value).sort().map(k=>`${JSON.stringify(k)}:${stable(value[k])}`).join(",")}}`;
  return JSON.stringify(value)??"null";
}
function verifySignedAgreement(input:any,expected:{mint:string;recipient:string;source:string;minimum:string;reference:string}):{status:"not_provided"|"verified"|"invalid";dealId:string|null;signer:string|null;signerObserved?:boolean|null;signatureBase58?:string|null;termsHash?:string|null;termsMatched:boolean;reason:string}{
  if(!input)return {status:"not_provided",dealId:null,signer:null,signatureBase58:null,termsHash:null,termsMatched:false,reason:"No cryptographically signed agreement was supplied; transaction checks use the explicit request fields only."};
  try{
    const terms=input?.terms,signature=String(input?.signature??""),signer=String(terms?.signerPublicKey??"");
    if(!terms||typeof terms!=="object"||!signature||!signer)throw new Error("Signed agreement must include terms, a base58 detached signature and signerPublicKey.");
    const publicKeyBytes=new PublicKey(signer).toBytes();
    const spkiPrefix=Buffer.from("302a300506032b6570032100","hex");
    const publicKey=createPublicKey({key:Buffer.concat([spkiPrefix,Buffer.from(publicKeyBytes)]),format:"der",type:"spki"});
    const signatureBytes=decodeBase58(signature);
    if(signatureBytes.length!==64)throw new Error("Ed25519 signature must decode to 64 bytes.");
    const canonicalTerms=stable(terms);
    if(canonicalTerms.length>16_000)throw new Error("Signed agreement terms exceed the 16 KB verification limit.");
    const termsHash=createHash("sha256").update(canonicalTerms).digest("hex");
    const valid=verifySignature(null,Buffer.from(canonicalTerms),publicKey,signatureBytes);
    if(!valid)throw new Error("Detached signature does not verify against the agreement terms.");
    const expires=Date.parse(String(terms.expiresAt??""));
    if(!Number.isFinite(expires)||expires<=Date.now())throw new Error("Signed agreement is expired or has no valid expiresAt.");
    const termsMatched=terms.network==="solana"&&terms.mint===expected.mint&&terms.recipient===expected.recipient
      &&(!expected.source||terms.sourceAddress===expected.source)
      &&String(terms.minimumAmount)===expected.minimum&&(!expected.reference||String(terms.dealId??"")===expected.reference);
    if(!termsMatched)throw new Error("Signed agreement signature is valid, but its network, mint, recipient, optional source address, minimum amount or deal reference differs from the verification request.");
    return {status:"verified",dealId:String(terms.dealId??"")||null,signer,signatureBase58:signature,termsHash,termsMatched:true,reason:"Ed25519 signature verified and signed network, mint, recipient, minimum amount and deal reference match the submitted verification request."};
  }catch(error){const terms=input?.terms;return {status:"invalid",dealId:typeof terms?.dealId==="string"?terms.dealId:null,signer:typeof terms?.signerPublicKey==="string"?terms.signerPublicKey:null,signatureBase58:typeof input?.signature==="string"?input.signature:null,termsHash:terms&&typeof terms==="object"?createHash("sha256").update(stable(terms)).digest("hex"):null,termsMatched:false,reason:error instanceof Error?error.message:"Signed agreement verification failed."};}
}
export async function POST(request:NextRequest){
  const gate=await allowApiRequest(request);
  if(!gate.allowed)return NextResponse.json({error:"Request rate limit reached. Try again shortly."},{status:429,headers:{"retry-after":String(gate.retryAfter)}});

  try{
    const contentLength=Number(request.headers.get("content-length")||0);
    if(contentLength>100_000)return NextResponse.json({error:"Transaction verification request is too large."},{status:413});
    const body=await request.json();
    const signature=String(body?.signature??"").trim(),mint=String(body?.mint??"").trim(),
      recipient=String(body?.expectedRecipient??"").trim(),minimum=String(body?.expectedMinimumAmount??"").trim(),
      sourceFromBody=typeof body?.expectedSource==="string"?body.expectedSource.trim():"",
      sourceFromAgreement=typeof body?.signedAgreement?.terms?.sourceAddress==="string"?body.signedAgreement.terms.sourceAddress.trim():"",
      expectedSource=sourceFromBody||sourceFromAgreement,
      agreementReference=typeof body?.agreementReference==="string"?body.agreementReference.trim().slice(0,128):"",
      assessmentId=typeof body?.assessmentId==="string"?body.assessmentId.trim().slice(0,128):"",
      signedAgreement=body?.signedAgreement??null;
    if(new PublicKey(mint).toBase58()!==mint||new PublicKey(recipient).toBase58()!==recipient)throw new Error("Mint and recipient must be canonical Solana public keys.");
    if(expectedSource&&new PublicKey(expectedSource).toBase58()!==expectedSource)throw new Error("Expected source must be a canonical Solana public key.");
    if(signature.length<80||signature.length>100||!/^([1-9A-HJ-NP-Za-km-z]+)$/.test(signature))throw new Error("Enter a valid Solana transaction signature.");
    if(!/^\d+(\.\d+)?$/.test(minimum))throw new Error("Minimum recipient amount must be a plain non-negative decimal number.");
    const minAmount=Number(minimum);
    if(!Number.isFinite(minAmount)||minAmount<0)throw new Error("Enter a valid minimum recipient amount.");
    const connection=getSolanaConnection();
    const [tx,status]=await Promise.all([
      connection.getParsedTransaction(signature,{commitment:"confirmed",maxSupportedTransactionVersion:0}),
      connection.getSignatureStatuses([signature],{searchTransactionHistory:true}),
    ]);
    if(!tx)return NextResponse.json({error:"Transaction was not found or parsed by the configured Solana RPC."},{status:404});
    const pre=tx.meta?.preTokenBalances??[],post=tx.meta?.postTokenBalances??[];
    const matchingPost=post.filter((x:any)=>x.mint===mint&&x.owner===recipient);
    const matchingPre=pre.filter((x:any)=>x.mint===mint&&x.owner===recipient);
    const sourcePost=expectedSource?post.filter((x:any)=>x.mint===mint&&x.owner===expectedSource):[];
    const sourcePre=expectedSource?pre.filter((x:any)=>x.mint===mint&&x.owner===expectedSource):[];
    const mintBalanceRows=[...pre,...post].filter((x:any)=>x.mint===mint);
    const decimals=Number(mintBalanceRows[0]?.uiTokenAmount?.decimals??0);
    const sumRaw=(rows:any[]):bigint=>rows.reduce<bigint>((acc,x)=>acc+BigInt(String(x.uiTokenAmount?.amount??"0")),0n);
    const deltaRaw=sumRaw(matchingPost)-sumRaw(matchingPre);
    const sourceDeltaRaw=sumRaw(sourcePost)-sumRaw(sourcePre);
    const formatRaw=(raw:bigint,places:number)=>{const negative=raw<0n;const absolute=negative?-raw:raw;const base=10n**BigInt(places);const whole=(absolute/base).toString();const fraction=places?(absolute%base).toString().padStart(places,"0").replace(/0+$/,""):"";return `${negative?"-":""}${whole}${fraction?`.${fraction}`:""}`;};
    const mintMatched=mintBalanceRows.length>0;
    const recipientMatched=matchingPost.length>0||matchingPre.length>0;
    const parts=minimum.split(".");
    if(mintMatched&&(parts.length>2||(parts[1]?.length??0)>decimals))throw new Error(`Minimum amount supports at most ${decimals} decimal places for this mint.`);
    const minRaw=mintMatched?BigInt(parts[0]||"0")*10n**BigInt(decimals)+BigInt(((parts[1]??"")+"0".repeat(decimals)).slice(0,decimals)||"0"):0n;
    const amountMatched=recipientMatched&&mintMatched&&deltaRaw>=minRaw;
    const actualAmountText=recipientMatched?formatRaw(deltaRaw,decimals):null;
    const sourceMatched=expectedSource?sourcePre.length>0&&sourceDeltaRaw<0n:null;
    const actualSourceAmount=expectedSource&&sourcePre.length?formatRaw(-sourceDeltaRaw,decimals):null;
    const agreementVerification=verifySignedAgreement(signedAgreement,{mint,recipient,source:expectedSource,minimum,reference:agreementReference});
    const succeeded=tx.meta?.err===null;
    const logs=(tx.meta?.logMessages??[]).join(" ").toLowerCase();
    let failureCategory:string|null=null;
    if(tx.meta?.err){
      failureCategory=logs.includes("transfer hook")?"transfer_hook_failure":logs.includes("insufficient")?"insufficient_funds_or_balance":logs.includes("custom program error")?"program_rejected":"onchain_execution_failure";
    }
    const slotStatus=status.value[0]?.confirmationStatus??null;
    const signers=(tx.transaction.message.accountKeys as any[]).filter((x:any)=>x?.signer===true).map((x:any)=>typeof x.pubkey?.toBase58==="function"?x.pubkey.toBase58():String(x.pubkey??""));
    const expectedSigner=agreementVerification.signer;
    const expectedSignerObserved=expectedSigner?signers.includes(expectedSigner):null;
    agreementVerification.signerObserved=expectedSignerObserved;
    const agreementFullyVerified=agreementVerification.status==="verified"&&expectedSignerObserved===true;
    if(agreementVerification.status==="verified"&&expectedSignerObserved===false)agreementVerification.reason="Signed agreement signature and terms verify, but its signer public key was not among the transaction's observed signers.";
    const sourceConditionMet=!expectedSource||sourceMatched===true;
    const outcome:TransactionTruthRecord["outcome"]=tx.meta?.err?"failed":tx.meta?.err!==null?"incomplete":agreementVerification.status==="invalid"||(agreementVerification.status==="verified"&&expectedSignerObserved!==true)?"incomplete":mintMatched&&recipientMatched&&amountMatched&&sourceConditionMet?"matched":mintMatched?"deviation":"incomplete";
    const record:TransactionTruthRecord={
      id:crypto.randomUUID(),signature,observedAt:new Date().toISOString(),
      agreementReference:agreementReference||null,assessmentId:assessmentId||null,expectedNetwork:"solana",
      mint,expectedRecipient:recipient,expectedSource:expectedSource||null,signers,
      expectedMinimumAmount:minimum,actualRecipientAmount:actualAmountText,actualSourceAmount,sourceMatched,
      recipientMatched,mintMatched,amountMatched,transactionSucceeded:succeeded,
      confirmationStatus:slotStatus,outcome,failureCategory,agreementVerification,
      evidence:{slot:tx.slot,blockTime:tx.blockTime,signers,expectedAgreementSigner:expectedSigner,expectedAgreementSignerObserved:expectedSignerObserved,
        agreementFullyVerified,agreementTerms:agreementVerification.status==="verified"?signedAgreement.terms:null,
        agreementTermsSha256:agreementVerification.termsHash??null,agreementSignatureBase58:agreementVerification.signatureBase58??null,
        metaError:tx.meta?.err??null,preTokenBalanceRows:matchingPre.length,postTokenBalanceRows:matchingPost.length,
        sourcePreTokenBalanceRows:sourcePre.length,sourcePostTokenBalanceRows:sourcePost.length,
        tokenDecimals:decimals,recipientDeltaRaw:deltaRaw.toString(),sourceDeltaRaw:expectedSource?sourceDeltaRaw.toString():null,feeLamports:tx.meta?.fee??null,logMessages:(tx.meta?.logMessages??[]).slice(-20)},
      blockchainEvidence: createBlockchainEvidence({
        id: `solana:${signature}:transaction-verification`, network: "solana", family: "solana",
        subject: signature, subjectType: "transaction", evidenceType: "transaction_execution_and_balance_deltas",
        source: "Configured Solana RPC getParsedTransaction + getSignatureStatuses", sourceKind: "rpc",
        nativeReference: { signature, slot: tx.slot }, verification: "rpc_observed", status: "completed",
        raw: { succeeded, outcome, failureCategory, blockTime: tx.blockTime, confirmationStatus: slotStatus, mint, recipient, source: expectedSource || null, recipientDeltaRaw: deltaRaw.toString(), sourceDeltaRaw: expectedSource ? sourceDeltaRaw.toString() : null, tokenDecimals: decimals, feeLamports: tx.meta?.fee ?? null, metaError: tx.meta?.err ?? null, signers, agreementFullyVerified },
        limitations: ["This record verifies the transaction observed by the configured Solana RPC; it does not prove real-world identity or legal authority.", "Observed token balance changes do not establish exchange credit, fiat redemption or off-chain performance."],
      }),
      note:"Recipient and optional source token-balance changes are summed using raw integer token amounts to avoid floating-point precision loss. If a signed agreement is supplied, its Ed25519 signature and terms are verified, and its signer is checked against observed transaction signers. This still does not prove a real-world identity, legal authority, complete deal performance, exchange credit, fiat redemption or usability beyond the observed on-chain state.",
    };
    return NextResponse.json({record});
  }catch(error){return NextResponse.json({error:error instanceof Error?error.message:"Transaction verification failed."},{status:400});}
}
