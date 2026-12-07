import type { Assessment, AgentMandate, CounterpartyPassport, TransactionTruthRecord } from "@/types";
const HISTORY_KEY="jasnyx-market-integrity-history-v3";
const LEGACY_HISTORY_KEY="jasnyx-market-integrity-history-v2";
const TRUTH_KEY="jasnyx-transaction-truth-history-v1";
const MANDATE_KEY="jasnyx-agent-mandate-v1";
const COUNTERPARTY_KEY="jasnyx-counterparty-passports-v1";
const MAX_HISTORY=30;
function readJson<T>(key:string,fallback:T):T{
  if(typeof window==="undefined")return fallback;
  try{const raw=window.localStorage.getItem(key);return raw?JSON.parse(raw) as T:fallback;}catch{return fallback;}
}
function writeJson(key:string,value:unknown):boolean{
  if(typeof window==="undefined")return false;
  try{window.localStorage.setItem(key,JSON.stringify(value));return true;}catch{return false;}
}
export function readAssessmentHistory():Assessment[]{
  let parsed=readJson<unknown>(HISTORY_KEY,null);
  if(parsed===null){
    parsed=readJson<unknown>(LEGACY_HISTORY_KEY,[]);
    if(Array.isArray(parsed))writeJson(HISTORY_KEY,parsed);
  }
  return Array.isArray(parsed)?parsed.filter((x):x is Assessment=>Boolean(x&&typeof x==="object"&&typeof (x as Assessment).id==="string")).slice(0,MAX_HISTORY):[];
}
export function writeAssessmentHistory(items:Assessment[]){return writeJson(HISTORY_KEY,items.slice(0,MAX_HISTORY));}
export function readTransactionTruthHistory():TransactionTruthRecord[]{const x=readJson<unknown>(TRUTH_KEY,[]);return Array.isArray(x)?x.slice(0,20) as TransactionTruthRecord[]:[];}
export function writeTransactionTruthHistory(items:TransactionTruthRecord[]){return writeJson(TRUTH_KEY,items.slice(0,20));}
export function readAgentMandate():AgentMandate|null{return readJson<AgentMandate|null>(MANDATE_KEY,null);}
export function writeAgentMandate(item:AgentMandate|null){return writeJson(MANDATE_KEY,item);}
export function readCounterpartyPassports():CounterpartyPassport[]{const x=readJson<unknown>(COUNTERPARTY_KEY,[]);return Array.isArray(x)?x.slice(0,20) as CounterpartyPassport[]:[];}
export function writeCounterpartyPassports(items:CounterpartyPassport[]){return writeJson(COUNTERPARTY_KEY,items.slice(0,20));}
