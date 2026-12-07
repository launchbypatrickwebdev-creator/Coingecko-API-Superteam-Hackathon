import type { AgentMandate, MandateCheck, TransactionIntent } from "@/types";
export function checkAgentMandate(mandate:AgentMandate|null,mint:string,intent:TransactionIntent|null,counterparty?:string|null):MandateCheck|null{
  if(!mandate||!intent)return null;
  const reasons:string[]=[];
  if(mandate.revoked)reasons.push("Mandate has been revoked.");
  const expiry=Date.parse(mandate.expiresAt);
  if(!Number.isFinite(expiry)||expiry<=Date.now())reasons.push("Mandate has expired or has an invalid expiry timestamp.");
  if(!Number.isFinite(mandate.maxTransactionUsd)||mandate.maxTransactionUsd<0)reasons.push("Mandate per-transaction limit is invalid.");
  if(!Number.isFinite(intent.amountUsd)||intent.amountUsd<=0)reasons.push("Proposed transaction amount must be greater than zero.");
  if(intent.amountUsd>mandate.maxTransactionUsd)reasons.push(`Proposed notional $${intent.amountUsd.toLocaleString()} exceeds the $${mandate.maxTransactionUsd.toLocaleString()} per-transaction limit.`);
  if(!mandate.permittedDirections.includes(intent.direction))reasons.push(`Direction ${intent.direction} is not permitted.`);
  if(mandate.permittedAssets.length&&!mandate.permittedAssets.includes(mint))reasons.push("This mint is not included in the mandate's permitted asset list.");
  if(!mandate.permittedNetworks.includes("solana"))reasons.push("Solana is not included in the mandate's permitted networks.");
  const allowlist=mandate.permittedCounterparties??[];
  if(allowlist.length&&(!counterparty||!allowlist.includes(counterparty)))reasons.push("The proposed counterparty is missing or is not in the permitted-counterparty allowlist.");
  const startOfDay=new Date();startOfDay.setUTCHours(0,0,0,0);
  const dailySpend=(mandate.actions??[]).filter(x=>x.allowed&&Date.parse(x.at)>=startOfDay.getTime()).reduce((sum,x)=>sum+Math.max(0,Number(x.amountUsd)||0),0);
  const dailyLimit=mandate.maxDailyTransactionUsd;
  if(dailyLimit!==undefined&&!Number.isFinite(dailyLimit))reasons.push("Mandate daily budget is invalid.");
  if(dailyLimit!==undefined&&Number.isFinite(dailyLimit)&&dailySpend+intent.amountUsd>dailyLimit)reasons.push(`Proposed notional plus recorded allowed actions today ($${(dailySpend+intent.amountUsd).toLocaleString()}) exceeds the daily limit of $${dailyLimit.toLocaleString()}.`);
  return {allowed:reasons.length===0,reasons:reasons.length?reasons:["The proposed action is within the locally stored mandate fields. Wallet authorization is still required."],checkedAt:new Date().toISOString(),mandateId:mandate.id,
    proposedAmountUsd:intent.amountUsd,proposedMint:mint,proposedDirection:intent.direction,proposedCounterparty:counterparty??null,dailySpendUsd:dailySpend};
}
