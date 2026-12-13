"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { AgentMandate, Assessment, CounterpartyPassport, RecipientReadiness, TransactionTruthRecord } from "@/types";
import { checkAgentMandate } from "@/lib/authorization/mandate";
import { assessDeclaredSettlement } from "@/lib/intelligence/settlement-intelligence";
import {
  readAgentMandate,writeAgentMandate,readCounterpartyPassports,writeCounterpartyPassports,
  readTransactionTruthHistory,writeTransactionTruthHistory,readAssessmentHistory,writeAssessmentHistory,
} from "@/lib/storage";
import { compareAssessmentDrift } from "@/lib/intelligence/drift-monitor";

function short(value:string){return value.length>16?`${value.slice(0,7)}…${value.slice(-6)}`:value;}
function money(value:number){return new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:2}).format(value);}
async function post<T>(url:string,body:unknown):Promise<T>{
  const response=await fetch(url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
  const payload=await response.json();
  if(!response.ok)throw new Error(payload.error||"Request failed.");
  return payload as T;
}
function readWalletInvestigationHistory():unknown[]{
  try{
    const value=JSON.parse(window.localStorage.getItem("jasnyx.wallet-investigations.v1")??"[]");
    return Array.isArray(value)?value:[];
  }catch{return [];}
}
export default function TrustWorkspace({assessment,previousAssessment}:{assessment:Assessment;previousAssessment:Assessment|null}){
  const [mandate,setMandate]=useState<AgentMandate|null>(null);
  const [agentName,setAgentName]=useState("Jasnyx purchasing agent");
  const [principal,setPrincipal]=useState("Local user-defined principal");
  const [maxSpend,setMaxSpend]=useState("500");
  const [maxDailySpend,setMaxDailySpend]=useState("1500");
  const [permittedCounterparties,setPermittedCounterparties]=useState("");
  const [proposedCounterparty,setProposedCounterparty]=useState("");
  const [mandateExpiry,setMandateExpiry]=useState("24");
  const [counterpartyAddress,setCounterpartyAddress]=useState("");
  const [counterparty,setCounterparty]=useState<CounterpartyPassport|null>(null);
  const [counterpartyHistory,setCounterpartyHistory]=useState<CounterpartyPassport[]>([]);
  const [recipientWallet,setRecipientWallet]=useState("");
  const [recipient,setRecipient]=useState<RecipientReadiness|null>(null);
  const [signature,setSignature]=useState("");
  const [agreementReference,setAgreementReference]=useState("");
  const [signedAgreementJson,setSignedAgreementJson]=useState("");
  const [agreementSignature,setAgreementSignature]=useState("");
  const [expectedRecipient,setExpectedRecipient]=useState("");
  const [expectedSource,setExpectedSource]=useState("");
  const [minimumAmount,setMinimumAmount]=useState("");
  const [truth,setTruth]=useState<TransactionTruthRecord|null>(null);
  const [truthHistory,setTruthHistory]=useState<TransactionTruthRecord[]>([]);
  const [busy,setBusy]=useState("");
  const [message,setMessage]=useState("");
  const [diagnostics,setDiagnostics]=useState<any>(null);
  const [autoMonitor,setAutoMonitor]=useState(false);
  const [monitorBusy,setMonitorBusy]=useState(false);
  const [monitorAssessment,setMonitorAssessment]=useState<Assessment|null>(null);
  const [monitorReport,setMonitorReport]=useState<any>(null);
  const [mandateCheckResult,setMandateCheckResult]=useState<any>(null);
  const [destinationCurrency,setDestinationCurrency]=useState("NGN");
  const [fxRate,setFxRate]=useState("");
  const [providerFeePct,setProviderFeePct]=useState("1");
  const [fixedFee,setFixedFee]=useState("0");
  const [provider,setProvider]=useState("User-supplied provider quote");
  const [assetAmount,setAssetAmount]=useState("100");
  const [assetPrice,setAssetPrice]=useState(assessment.market?.priceUsd!==null&&assessment.market?.priceUsd!==undefined?String(assessment.market.priceUsd):"");

  useEffect(()=>{
    setMandate(readAgentMandate());
    setCounterpartyHistory(readCounterpartyPassports());
    setTruthHistory(readTransactionTruthHistory());
  },[]);
  useEffect(()=>{setAssetPrice(assessment.market?.priceUsd!==null&&assessment.market?.priceUsd!==undefined?String(assessment.market.priceUsd):"");},[assessment.id,assessment.market?.priceUsd]);
  useEffect(()=>{
    setAutoMonitor(false);setMonitorAssessment(null);setMonitorReport(null);
    setRecipient(null);setTruth(null);setMandateCheckResult(null);
    setSignature("");setMinimumAmount("");
  },[assessment.mintAddress]);

  const settlement=useMemo(()=>{
    const values=[Number(assetAmount),Number(assetPrice),Number(fxRate),Number(providerFeePct),Number(fixedFee)];
    if(values.some(x=>!Number.isFinite(x))||values[0]<=0||values[1]<=0||values[2]<=0||values[3]<0||values[4]<0)return null;
    return assessDeclaredSettlement({assetAmount:values[0],assetUsdPrice:values[1],destinationCurrency,fxRate:values[2],providerFeePct:values[3],fixedFee:values[4],quoteSource:provider});
  },[assetAmount,assetPrice,fxRate,providerFeePct,fixedFee,destinationCurrency,provider]);

  async function runCounterparty(){
    setBusy("counterparty");setMessage("");
    try{
      const result=await post<{passport:CounterpartyPassport}>("/api/counterparty",{address:counterpartyAddress.trim()});
      setCounterparty(result.passport);
      const next=[result.passport,...counterpartyHistory.filter(x=>x.address!==result.passport.address)].slice(0,20);
      setCounterpartyHistory(next);writeCounterpartyPassports(next);
    }catch(e){setMessage(e instanceof Error?e.message:"Counterparty inspection failed.");}
    finally{setBusy("");}
  }
  async function checkRecipient(){
    setBusy("recipient");setMessage("");
    try{
      const result=await post<{readiness:RecipientReadiness}>("/api/recipient/readiness",{wallet:recipientWallet.trim(),mint:assessment.mintAddress});
      setRecipient(result.readiness);
    }catch(e){setMessage(e instanceof Error?e.message:"Recipient readiness check failed.");}
    finally{setBusy("");}
  }
  async function verifyTransaction(){
    setBusy("truth");setMessage("");
    try{
      let signedAgreement:unknown=null;
      if(signedAgreementJson.trim()){
        const terms=JSON.parse(signedAgreementJson);
        signedAgreement={terms,signature:agreementSignature.trim()};
        if(!agreementSignature.trim())throw new Error("Add the detached Ed25519 signature for the agreement terms.");
      }else if(agreementSignature.trim())throw new Error("Paste the signed agreement terms JSON as well as its signature.");
      const result=await post<{record:TransactionTruthRecord}>("/api/transaction/verify",{
        signature:signature.trim(),agreementReference:agreementReference.trim(),assessmentId:assessment.id,
        mint:assessment.mintAddress,expectedRecipient:expectedRecipient.trim(),expectedSource:expectedSource.trim(),expectedMinimumAmount:minimumAmount.trim(),signedAgreement,
      });
      setTruth(result.record);
      const next=[result.record,...truthHistory.filter(x=>x.signature!==result.record.signature)].slice(0,20);
      setTruthHistory(next);writeTransactionTruthHistory(next);
    }catch(e){setMessage(e instanceof Error?e.message:"Transaction verification failed.");}
    finally{setBusy("");}
  }
  function evaluateMandate(){
    const check=checkAgentMandate(mandate,assessment.mintAddress,assessment.transactionIntelligence?.intent??null,proposedCounterparty.trim()||null);
    setMandateCheckResult(check);
    if(mandate&&check){
      const updated={...mandate,lastCheck:check,actions:[...(mandate.actions??[]),{id:crypto.randomUUID(),action:"proposed_transaction_check",at:check.checkedAt,allowed:check.allowed,reasons:check.reasons,amountUsd:check.proposedAmountUsd,mint:check.proposedMint,direction:check.proposedDirection,counterparty:check.proposedCounterparty}].slice(-100)};
      setMandate(updated);writeAgentMandate(updated);
    }
  }
  function saveMandate(){
    const hours=Math.max(1,Math.min(8760,Number(mandateExpiry)||24));
    const value:AgentMandate={
      id:crypto.randomUUID(),agentName:agentName.trim()||"Unnamed agent",principal:principal.trim()||"Unspecified principal",
      maxTransactionUsd:Math.max(0,Number(maxSpend)||0),permittedDirections:["buy","sell"],
      permittedAssets:[assessment.mintAddress],permittedNetworks:["solana"],
      permittedCounterparties:permittedCounterparties.split(/[\s,;]+/).map(x=>x.trim()).filter(Boolean),
      maxDailyTransactionUsd:Math.max(0,Number(maxDailySpend)||0),
      expiresAt:new Date(Date.now()+hours*3600000).toISOString(),revoked:false,createdAt:new Date().toISOString(),
    };
    setMandate(value);setMandateCheckResult(null);writeAgentMandate(value);setMessage("Mandate saved in this browser. It is a local policy record, not a cryptographic credential.");
  }
  function revokeMandate(){
    if(!mandate)return;
    const next={...mandate,revoked:true};setMandate(next);writeAgentMandate(next);
  }
  const runMonitorCheck=useCallback(async()=>{
    if(monitorBusy)return;
    setMonitorBusy(true);setMessage("");
    try{
      const response=await fetch("/api/research",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({
        mintAddress:assessment.mintAddress,policy:assessment.policy,
        transactionIntent:assessment.transactionIntelligence?.intent,
      })});
      const payload=await response.json();
      if(!response.ok)throw new Error(payload.error||"Scheduled assessment failed.");
      const next=payload.assessment as Assessment;
      const previous=monitorAssessment??assessment;
      setMonitorReport(compareAssessmentDrift(next,previous));
      setMonitorAssessment(next);
      const history=readAssessmentHistory();
      writeAssessmentHistory([next,...history.filter(x=>x.id!==next.id)].slice(0,30));
      setMessage("A new point-in-time assessment was completed and saved to browser history.");
    }catch(e){setMessage(e instanceof Error?e.message:"Risk drift check failed.");}
    finally{setMonitorBusy(false);}
  },[assessment,monitorAssessment,monitorBusy]);
  useEffect(()=>{
    if(!autoMonitor)return;
    const timer=window.setInterval(()=>{void runMonitorCheck();},15*60*1000);
    return ()=>window.clearInterval(timer);
  },[autoMonitor,runMonitorCheck]);
  async function runDiagnostics(){
    setBusy("diagnostics");setMessage("");
    try{const result=await post<any>("/api/diagnostics/coingecko",{mint:assessment.mintAddress,wallet:counterpartyAddress.trim()||undefined});setDiagnostics(result);}
    catch(e){setMessage(e instanceof Error?e.message:"Endpoint diagnostics failed.");}
    finally{setBusy("");}
  }
  function exportPassport(){
    const walletInvestigations=readWalletInvestigationHistory();
    const passport={schemaVersion:"2.1",generatedAt:new Date().toISOString(),assessment,previousAssessmentId:previousAssessment?.id??null,previousAssessment,
      walletInvestigations,agentMandate:mandate,counterpartyPassport:counterparty,recipientReadiness:recipient,transactionTruth:truth,
      crossBorderSettlementEstimate:settlement,coinGeckoEndpointDiagnostics:diagnostics,latestMonitorAssessment:monitorAssessment,
      localTransactionFailureHistory:truthHistory,limitations:["Browser-local supplementary records are not server-authenticated or immutable.","Research evidence is not a safety guarantee."]};
    const blob=new Blob([JSON.stringify(passport,null,2)],{type:"application/json"});
    const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=`jasnyx-market-integrity-passport-${assessment.mintAddress.slice(0,8)}.json`;a.click();URL.revokeObjectURL(url);
  }
  function exportReadableReport(){
    const walletInvestigations=readWalletInvestigationHistory();
    const lines=[
      "# Jasnyx Market Integrity Passport",
      `Generated: ${new Date().toISOString()}`,
      `Assessment: ${assessment.id}`,
      `Asset mint: ${assessment.mintAddress}`,
      `Risk: ${assessment.riskLevel} · Score: ${assessment.indicatorScore??"not established"} · Confidence: ${assessment.confidence} · Coverage: ${assessment.dataQuality.coverage}%`,
      "",
      "## Summary",assessment.summary,"",
      "## Market observations",
      `Price USD: ${assessment.market?.priceUsd??"unavailable"}`,
      `Market cap USD: ${assessment.market?.marketCapUsd??"unavailable"}`,
      `24h volume USD: ${assessment.market?.volume24hUsd??"unavailable"}`,
      `Reported reserves USD: ${assessment.market?.liquidityUsd??"unavailable"} · raw ${assessment.market?.liquidityRawValue??"unavailable"} · field ${assessment.market?.liquiditySourceField??"unavailable"}`,
      `Pool reconciliation: ${assessment.market?.poolComparison?.reconciliationStatus??"unavailable"}`,
      `Raw positive identity-matched provider reserve sum USD: ${assessment.market?.poolComparison?.rawPositiveReserveTotalUsd??"unavailable"}`,
      `Freshness-verified provider reserve sum USD: ${assessment.market?.poolComparison?.freshnessVerifiedReserveTotalUsd??"unavailable"}`,
      `Independently validated on-chain reserve sum USD: ${assessment.market?.poolComparison?.independentlyValidatedReserveTotalUsd??"unavailable"}`,
      `Raw provider reserve discrepancy: ${assessment.market?.poolComparison?.rawReserveDiscrepancyPct??"unavailable"}%`,
      `Trade sample: ${assessment.market?.tradeAnalysis?.sampleSize??0} rows across ${assessment.market?.tradeAnalysis?.poolCount??0} pools`,
      `Trade sample window: ${assessment.market?.tradeAnalysis?.sampleWindow??"unavailable"}`,
      `Sender classification: ${JSON.stringify(assessment.market?.tradeAnalysis?.senderClassification??"unavailable")}`,
      `Sender concentration: all senders ${assessment.market?.tradeAnalysis?.topSenderVolumeSharePct??"unavailable"}%; wallet candidates ${assessment.market?.tradeAnalysis?.identifiedWalletTopSharePct??"unavailable"}%; program/pool infrastructure ${assessment.market?.tradeAnalysis?.infrastructureSenderTopSharePct??"unavailable"}%`,
      `Pool records with raw identity/reserve fields: ${JSON.stringify((assessment.market?.topPools??[]).map(p=>({name:p.name,address:p.address,poolId:p.poolId,baseTokenAddress:p.baseTokenAddress,quoteTokenAddress:p.quoteTokenAddress,mintMatch:p.mintMatch,rawReserveValue:p.rawReserveValue,reserveSourceField:p.reserveSourceField,reserveUnit:p.reserveUnit,reserveValidation:p.reserveValidation,reserveObservedAt:p.reserveObservedAt,reserveTimestampRaw:p.reserveTimestampRaw,reserveFreshness:p.reserveFreshness,duplicateAddress:p.duplicateAddress})))}`,
      `Holder distribution: ${JSON.stringify(assessment.market?.holderData??"unavailable")}`,
      `Wallet-owner concentration: ${JSON.stringify(assessment.solana.ownerConcentration??"unavailable")}`,
      `Native wrapped-SOL supply interpretation: ${assessment.mintAddress==="So11111111111111111111111111111111111111112"?"Canonical wrapped-SOL mint; mint-account supply is not a proxy for circulating SOL.":"Not applicable."}`,
      `Authority history: ${JSON.stringify({source:assessment.solana.authorityHistorySource,status:assessment.solana.authorityHistoryStatus,incomplete:assessment.solana.authorityHistoryIncomplete,signaturesSampled:assessment.solana.authoritySignaturesSampled,events:assessment.solana.authorityEvents,note:assessment.solana.authorityHistoryNote})}`,
      `Capability-specific coverage: ${JSON.stringify(assessment.dataQuality.capabilities??{})}`,
      `Coverage status counts: ${JSON.stringify(["completed","partial","unavailable","not_applicable"].reduce((acc,status)=>({...acc,[status]:Object.values(assessment.dataQuality.capabilities??{}).filter(x=>x.status===status).length}),{}))}`,
      `Critical evidence gaps: ${JSON.stringify(Object.entries(assessment.dataQuality.capabilities??{}).filter(([id,c])=>["holder_distribution","owner_aggregation","holder_distribution_history","authority_history","pool_comparison","market_integrity_graph"].includes(id)&&c.status!=="completed").map(([id,c])=>({capability:id,status:c.status,detail:c.detail})))}`,
      "",
      "## Transaction intelligence",
      assessment.transactionIntelligence?JSON.stringify(assessment.transactionIntelligence,null,2):"No transaction intent supplied.",
      "",
      "## Cross-border settlement estimate",
      settlement?JSON.stringify(settlement,null,2):"No user-supplied FX/fee estimate was entered.",
      "",
      "## Market integrity graph",
      assessment.marketGraph?JSON.stringify(assessment.marketGraph,null,2):"No usable trade sample.",
      "",
      "## Solana controls",
      JSON.stringify({tokenProgram:assessment.solana.tokenProgram,mintAuthority:assessment.solana.mintAuthority,freezeAuthority:assessment.solana.freezeAuthority,extensions:assessment.solana.extensions,transferHook:assessment.solana.transferHook,ownerConcentration:assessment.solana.ownerConcentration},null,2),
      "",
      "## Risk scenarios",...(assessment.riskScenarios??[]).map(x=>`- **${x.title}:** ${x.assumption} ${x.implication}`),
      "",
      "## Evidence needed",...(assessment.nextEvidenceNeeded??[]).map(x=>`- ${x}`),
      "",
      "## Local assurance records",
      "## Recent multi-chain wallet investigations",walletInvestigations.length?JSON.stringify(walletInvestigations,null,2):"No saved wallet investigations in this browser.",
      "## Counterparty passport",counterparty?JSON.stringify(counterparty,null,2):"No counterparty wallet inspected.",
      "## Recipient readiness",recipient?JSON.stringify(recipient,null,2):"No recipient readiness check run.",
      "## Transaction truth record",truth?JSON.stringify(truth,null,2):"No transaction signature verified.",
      "## Agent mandate and action log",mandate?JSON.stringify(mandate,null,2):"No local mandate configured.",
      "## CoinGecko endpoint diagnostics",diagnostics?JSON.stringify(diagnostics,null,2):"Diagnostics not run.",
      `CoinGecko diagnostics summary: ${diagnostics?`${diagnostics.summary.success}/${diagnostics.summary.total} endpoint checks succeeded`:"not run"}`,
      "## Previous assessment",previousAssessment?JSON.stringify(previousAssessment,null,2):"No previous local assessment.",
      "## Latest monitor assessment",monitorAssessment?JSON.stringify(monitorAssessment,null,2):"No monitor assessment run.",
      "## Local transaction failure history",truthHistory.length?JSON.stringify(truthHistory,null,2):"No local transaction observations.",
      "",
      "## Limitations",...assessment.limitations.map(x=>`- ${x}`),
      "- Browser-local records are not server-authenticated or immutable.",
      "- This report is research evidence, not a safety certification or guarantee.",
    ];
    const blob=new Blob([lines.join("\n")],{type:"text/markdown;charset=utf-8"});
    const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=`jasnyx-market-integrity-passport-${assessment.mintAddress.slice(0,8)}.md`;a.click();URL.revokeObjectURL(url);
  }
  const drift=useMemo(()=>compareAssessmentDrift(assessment,previousAssessment),[assessment,previousAssessment]);

  return <section className="trust-workspace">
    <div className="trust-heading"><div><div className="eyebrow">TRANSACTION ASSURANCE LAYER</div><h2>Beyond token research</h2><p>Connect asset evidence to authorization, recipient readiness, execution and outcome. These checks do not sign or move funds.</p></div><div className="trust-export-actions"><button onClick={exportPassport}>Export JSON Passport</button><button onClick={exportReadableReport}>Export readable report</button></div></div>
    {message&&<div className="trust-message">{message}</div>}
    <div className="trust-grid">
      <article className="trust-card">
        <h3>Risk Drift Monitor</h3>
        <p>Compares this assessment with the previous browser-local assessment of the same mint.</p>
        {previousAssessment?<><div className="trust-kv"><span>Previous assessment</span><b>{new Date(previousAssessment.assessedAt).toLocaleString()}</b></div><div className="trust-kv"><span>Risk change</span><b>{previousAssessment.riskLevel} → {assessment.riskLevel}</b></div>
          {drift?.changes?.length?<ul>{drift.changes.map((x:string,i:number)=><li key={i}>{x}</li>)}</ul>:<p className="muted-copy">No configured material change threshold was crossed.</p>}
          {drift?.ownerSnapshotComparison&&<><div className="trust-kv"><span>Overlapping sampled wallet owners</span><b>{drift.ownerSnapshotComparison.commonOwners}</b></div>{drift.ownerSnapshotComparison.increased.map((x,i)=><p className="muted-copy" key={`inc-${i}`}>Owner {short(x.owner)} increased {x.deltaPct.toFixed(2)} percentage points.</p>)}{drift.ownerSnapshotComparison.decreased.map((x,i)=><p className="muted-copy" key={`dec-${i}`}>Owner {short(x.owner)} decreased {x.deltaPct.toFixed(2)} percentage points.</p>)}{drift.ownerSnapshotComparison.notInCurrentSample.map((x,i)=><p className="muted-copy" key={`gone-${i}`}>Owner {short(x)} is no longer in the returned largest-account sample; this is not evidence of a zero balance or a sale.</p>)}</>}</>
          :<p className="muted-copy">No earlier local assessment exists for this mint. Run another assessment later to compare drift.</p>}
        <label className="monitor-toggle"><input type="checkbox" checked={autoMonitor} onChange={e=>setAutoMonitor(e.target.checked)}/> Reassess every 15 minutes while this browser tab is open</label>
        <button className="trust-action" disabled={monitorBusy} onClick={runMonitorCheck}>{monitorBusy?"Refreshing assessment…":"Run drift check now"}</button>
        {monitorAssessment&&<><div className="trust-kv"><span>Latest monitor result</span><b>{monitorAssessment.riskLevel} · {new Date(monitorAssessment.assessedAt).toLocaleString()}</b></div>{monitorReport?.changes?.length?monitorReport.changes.map((x:string,i:number)=><p className="muted-copy" key={i}>{x}</p>):<p className="muted-copy">No material change identified against the previous monitor snapshot.</p>}
          {monitorReport?.ownerSnapshotComparison&&<p className="muted-copy">Overlapping sampled owners: {monitorReport.ownerSnapshotComparison.commonOwners}; increases: {monitorReport.ownerSnapshotComparison.increased.length}; decreases: {monitorReport.ownerSnapshotComparison.decreased.length}; no longer in current top-account sample: {monitorReport.ownerSnapshotComparison.notInCurrentSample.length}. Absence from the sample is not a zero balance.</p>}</>}
        <small>Automatic polling runs only while this tab is open and opted in. It is not a server-side scheduler, push alert or guaranteed continuous monitor.</small>
      </article>
      <article className="trust-card">
        <h3>Agent Mandate & Accountability</h3>
        <p>Define a local policy boundary and check the proposed action against it before wallet authorization.</p>
        <label>Agent name<input value={agentName} onChange={e=>setAgentName(e.target.value)}/></label>
        <label>Principal / owner<input value={principal} onChange={e=>setPrincipal(e.target.value)}/></label>
        <div className="trust-form-row"><label>Maximum USD per transaction<input type="number" min="0" value={maxSpend} onChange={e=>setMaxSpend(e.target.value)}/></label><label>Maximum allowed USD per UTC day<input type="number" min="0" value={maxDailySpend} onChange={e=>setMaxDailySpend(e.target.value)}/></label><label>Expiry (hours)<input type="number" min="1" max="8760" value={mandateExpiry} onChange={e=>setMandateExpiry(e.target.value)}/></label></div>
        <label>Permitted counterparty wallet addresses (optional allowlist; comma or newline separated)<textarea rows={2} value={permittedCounterparties} onChange={e=>setPermittedCounterparties(e.target.value)} placeholder="Leave blank to allow any counterparty"/></label>
        <button className="trust-action" onClick={saveMandate}>Save local mandate</button>
        {mandate&&<><div className="trust-kv"><span>Mandate</span><b>{mandate.revoked?"REVOKED":"ACTIVE"}</b></div><div className="trust-kv"><span>Per-transaction / daily limits</span><b>{money(mandate.maxTransactionUsd)} / {mandate.maxDailyTransactionUsd===undefined?"Not configured":money(mandate.maxDailyTransactionUsd)}</b></div><div className="trust-kv"><span>Permitted counterparties</span><b>{mandate.permittedCounterparties?.length??0} allowlisted (0 = unrestricted)</b></div><div className="trust-kv"><span>Permitted mint</span><b>{short(mandate.permittedAssets[0]??"All")}</b></div>
          {mandateCheckResult&&<div className={`trust-result ${mandateCheckResult.allowed?"good":"bad"}`}><b>{mandateCheckResult.allowed?"WITHIN MANDATE":"OUTSIDE MANDATE"}</b>{mandateCheckResult.reasons.map((x:string,i:number)=><p key={i}>{x}</p>)}<p>Recorded allowed notional today: {money(mandateCheckResult.dailySpendUsd??0)} · proposed: {money(mandateCheckResult.proposedAmountUsd??0)}</p></div>}
          {assessment.transactionIntelligence&&<><label>Proposed counterparty wallet (required when allowlist is configured)<input value={proposedCounterparty} onChange={e=>setProposedCounterparty(e.target.value)} placeholder="Counterparty public key"/></label><button className="trust-action" onClick={evaluateMandate}>Evaluate proposed transaction against mandate</button></>}
          <div className="trust-kv"><span>Recorded mandate checks</span><b>{mandate.actions?.length??0}</b></div>
          {(mandate.actions??[]).slice(-5).reverse().map(action=><div className="trust-kv" key={action.id}><span>{action.direction??"action"} · {action.amountUsd===undefined?"—":money(action.amountUsd)} · {new Date(action.at).toLocaleString()}</span><b>{action.allowed?"allowed":"rejected"}</b></div>)}
          {!mandate.revoked&&<button className="trust-subtle" onClick={revokeMandate}>Revoke mandate</button>}</>}
        <small>Checks include per-transaction and UTC-day allowed-notional budgets, direction, mint, network, optional counterparty allowlist, expiry and revocation. The daily budget counts locally recorded allowed checks, not chain-confirmed executed spend. Actions are local browser records; this is not a cryptographic agent identity, wallet permission or on-chain authorization.</small>
      </article>
      <article className="trust-card">
        <h3>Solana Counterparty Evidence (token context)</h3>
        <p>Supplement this token assessment with a focused Solana counterparty sample. Use the dedicated Wallet Intelligence workspace for full multi-chain wallet investigations.</p>
        <label>Solana wallet address<input value={counterpartyAddress} onChange={e=>setCounterpartyAddress(e.target.value)} placeholder="Counterparty wallet public key"/></label>
        <button className="trust-action" disabled={!counterpartyAddress.trim()||busy==="counterparty"} onClick={runCounterparty}>{busy==="counterparty"?"Investigating…":"Investigate counterparty"}</button>
        {counterparty&&<><div className="trust-kv"><span>Sampled transactions</span><b>{counterparty.sampledTransactions}</b></div><div className="trust-kv"><span>Failed in sample</span><b>{counterparty.failedTransactions}</b></div><div className="trust-kv"><span>Observed counterparties</span><b>{counterparty.uniqueCounterparties}</b></div>
          <div className="trust-kv"><span>Oldest sampled transaction</span><b>{counterparty.oldestObservedTransaction?new Date(counterparty.oldestObservedTransaction).toLocaleString():"Unavailable"}</b></div>
          <div className="trust-kv"><span>RPC transfer instructions sampled</span><b>{counterparty.transferInstructionCount}</b></div>
          <div className="trust-kv"><span>RPC signature success rate (sample)</span><b>{counterparty.successRatePct===null?"Unavailable":`${counterparty.successRatePct.toFixed(1)}%`}</b></div>
          <div className="trust-kv"><span>Solana RPC holdings</span><b>{counterparty.coinGeckoBalances.tokenCount??"count unavailable"}</b></div>
          {counterparty.coinGeckoBalances.data&&<pre className="trust-json">{JSON.stringify(counterparty.coinGeckoBalances.data,null,2).slice(0,1800)}</pre>}
          <div className="trust-kv"><span>RPC transfer instructions / swap-like candidates</span><b>{counterparty.coinGeckoActivity.transferCount} / {counterparty.coinGeckoActivity.tradeCount}</b></div>
          <p className="muted-copy">This supplementary Solana view samples at most 50 recent signatures and parses up to 40 transactions. Swap-like candidates are not verified buy/sell trades; USD trade volume and PnL are unavailable.</p>
          {counterparty.coinGeckoActivity.behavior&&<><h4>Sampled wallet behaviour analysis</h4>
            <div className="trust-kv"><span>Transfer counterparties / repeated</span><b>{counterparty.coinGeckoActivity.behavior.distinctTransferCounterparties} / {counterparty.coinGeckoActivity.behavior.repeatedTransferCounterparties}</b></div>
            <div className="trust-kv"><span>Largest counterparty share of sampled transfer rows</span><b>{counterparty.coinGeckoActivity.behavior.largestCounterpartyTransferSharePct===null?"Unavailable":`${counterparty.coinGeckoActivity.behavior.largestCounterpartyTransferSharePct.toFixed(1)}%`}</b></div>
            <div className="trust-kv"><span>Sampled buys / sells / unknown</span><b>{counterparty.coinGeckoActivity.behavior.buyTrades} / {counterparty.coinGeckoActivity.behavior.sellTrades} / {counterparty.coinGeckoActivity.behavior.unknownSideTrades}</b></div>
            <div className="trust-kv"><span>Buy / sell USD volume</span><b>{counterparty.coinGeckoActivity.behavior.buyVolumeUsd===null?`Incomplete (${counterparty.coinGeckoActivity.behavior.buyUsdCoverageCount}/${counterparty.coinGeckoActivity.behavior.buyTrades})`:money(counterparty.coinGeckoActivity.behavior.buyVolumeUsd)} / {counterparty.coinGeckoActivity.behavior.sellVolumeUsd===null?`Incomplete (${counterparty.coinGeckoActivity.behavior.sellUsdCoverageCount}/${counterparty.coinGeckoActivity.behavior.sellTrades})`:money(counterparty.coinGeckoActivity.behavior.sellVolumeUsd)}</b></div>
            <div className="trust-kv"><span>Repeated trade counterparties / provider-flagged anomalous</span><b>{counterparty.coinGeckoActivity.behavior.repeatedTradeCounterparties} / {counterparty.coinGeckoActivity.behavior.anomalousTradeCount}</b></div>
            <p className="muted-copy">Behaviour indicators are sample-derived and do not establish identity, common ownership, collusion or misconduct.</p></>}
          <div className="trust-kv"><span>CoinGecko PnL</span><b>{counterparty.coinGeckoActivity.pnlStatus}</b></div>
          {counterparty.coinGeckoActivity.pnlMetrics?.length?counterparty.coinGeckoActivity.pnlMetrics.map((x,i)=><div className="trust-kv" key={`${x.key}-${i}`}><span>{x.key}</span><b>{x.value.toLocaleString(undefined,{maximumFractionDigits:4})}{x.unit==="percent"?"%":x.unit==="usd"?" USD":""}</b></div>):<p className="muted-copy">No recognised numeric PnL fields were returned in the provider payload.</p>}
          {counterparty.relationshipGraph&&<><h4>Observed wallet relationship graph</h4><div className="trust-kv"><span>Address nodes / sampled edges</span><b>{counterparty.relationshipGraph.nodes.length} / {counterparty.relationshipGraph.edges.length}</b></div>{counterparty.relationshipGraph.edges.slice(0,12).map((x,i)=><div className="trust-kv" key={`${x.to}-${x.type}-${i}`}><span>{x.type} · {short(x.to)}</span><b>{x.count} observations</b></div>)}</>}
          {counterparty.coinGeckoActivity.endpointErrors.map((x,i)=><p className="muted-copy" key={i}>{x.endpoint}: {x.reason}</p>)}
          {counterparty.limitations.map((x,i)=><p className="muted-copy" key={i}>{x}</p>)}</>}
      </article>
      <article className="trust-card">
        <h3>Recipient Readiness</h3>
        <p>Check whether the recipient wallet and a token account for this mint are visible on Solana.</p>
        <label>Recipient wallet<input value={recipientWallet} onChange={e=>setRecipientWallet(e.target.value)} placeholder="Recipient wallet public key"/></label>
        <button className="trust-action" disabled={!recipientWallet.trim()||busy==="recipient"} onClick={checkRecipient}>{busy==="recipient"?"Checking…":"Check recipient"}</button>
        {recipient&&<><div className={`trust-result ${recipient.readiness==="ready_observed"?"good":"bad"}`}><b>{recipient.readiness.replaceAll("_"," ").toUpperCase()}</b>{recipient.checks.map((x,i)=><p key={i}>{x}</p>)}</div><div className="trust-kv"><span>Mint / token program verified</span><b>{String(recipient.mintVerified)} · {recipient.tokenProgram??"unknown"}</b></div><div className="trust-kv"><span>Transfer controls</span><b>{[recipient.nonTransferable?"non-transferable":null,recipient.transferHookConfigured?"transfer hook":null,recipient.transferFeeConfigured?"transfer fee":null,recipient.permanentDelegateConfigured?"permanent delegate":null,recipient.defaultAccountState?`default ${recipient.defaultAccountState.toLowerCase()}`:null].filter(Boolean).join(" · ")||"No listed controls detected"}</b></div>{recipient.tokenAccounts.map(x=><div className="trust-kv" key={x.address}><span>{short(x.address)} · {x.state}</span><b>{x.amount}</b></div>)}{recipient.limitations.map((x,i)=><p className="muted-copy" key={i}>{x}</p>)}</>}
      </article>
      <article className="trust-card trust-card-wide">
        <h3>Transaction Truth Engine · Intent-to-Outcome Verification</h3>
        <p>Compare an agreed recipient, mint and minimum amount with the parsed on-chain token-balance delta for a submitted transaction signature.</p>
        <div className="trust-form-row"><label>Agreement / deal reference (optional)<input value={agreementReference} onChange={e=>setAgreementReference(e.target.value)} placeholder="Jasnyx deal ID or agreement reference"/></label><label>Transaction signature<input value={signature} onChange={e=>setSignature(e.target.value)} placeholder="Solana transaction signature"/></label><label>Expected recipient wallet<input value={expectedRecipient} onChange={e=>setExpectedRecipient(e.target.value)} placeholder="Recipient public key"/></label><label>Expected source wallet (optional)<input value={expectedSource} onChange={e=>setExpectedSource(e.target.value)} placeholder="Sender public key"/></label><label>Minimum received token amount<input type="number" min="0" step="any" value={minimumAmount} onChange={e=>setMinimumAmount(e.target.value)} placeholder="e.g. 1000"/></label></div>
        <label>Optional signed agreement terms (JSON)<textarea rows={5} value={signedAgreementJson} onChange={e=>setSignedAgreementJson(e.target.value)} placeholder='{"dealId":"...","network":"solana","mint":"...","recipient":"...","sourceAddress":"optional","minimumAmount":"100","expiresAt":"...","signerPublicKey":"..."}'/></label>
        <label>Detached Ed25519 signature (base58)<input value={agreementSignature} onChange={e=>setAgreementSignature(e.target.value)} placeholder="Signature over canonical JSON terms"/></label>
        <small>When supplied, the server verifies the Ed25519 signature, expiry, network, mint, recipient, minimum amount and deal reference, then checks optional sourceAddress, whether the agreement signer appears among transaction signers, and records a SHA-256 terms fingerprint. This is a signed evidence object—not a live lookup of an authoritative Jasnyx deal.</small>
        <button className="trust-action" disabled={!signature.trim()||!expectedRecipient.trim()||!minimumAmount.trim()||busy==="truth"} onClick={verifyTransaction}>{busy==="truth"?"Verifying on-chain…":"Verify transaction outcome"}</button>
        {truth&&<div className={`trust-result ${truth.outcome==="matched"?"good":"bad"}`}><b>OUTCOME: {truth.outcome.toUpperCase()}</b><p>Agreement: {truth.agreementReference??"Not linked"} · assessment: {truth.assessmentId??"Not linked"} · network: {truth.expectedNetwork}</p><p>Signed agreement: {truth.agreementVerification?.status??"not checked"} · {truth.agreementVerification?.reason??"No signed agreement details returned."} · signer observed in transaction: {truth.agreementVerification?.signerObserved===null||truth.agreementVerification?.signerObserved===undefined?"not checked":String(truth.agreementVerification.signerObserved)} · terms SHA-256: {truth.agreementVerification?.termsHash??"not available"}</p><div className="trust-form-row"><span>Transaction succeeded: {String(truth.transactionSucceeded)}</span><span>Mint matched: {String(truth.mintMatched)}</span><span>Recipient matched: {String(truth.recipientMatched)}</span><span>Amount matched: {String(truth.amountMatched)}</span><span>Source matched: {truth.sourceMatched===null||truth.sourceMatched===undefined?"not checked":String(truth.sourceMatched)}</span></div><p>Recipient delta: {truth.actualRecipientAmount??"Unavailable"} · source debit: {truth.actualSourceAmount??"not checked"} · confirmation: {truth.confirmationStatus??"unknown"}</p><p>Observed transaction signers: {truth.signers.map(short).join(", ")||"Unavailable"}</p>{mandate&&<p>Mandate principal signer observed: {truth.signers.includes(mandate.principal)?"Yes (address match only)":"No exact address match; principal identity/mandate linkage not established."}</p>}<p>{truth.note}</p></div>}
      </article>
      <article className="trust-card">
        <h3>Cross-Border Settlement Intelligence</h3>
        <p>Model the local-currency outcome using user-supplied FX and fee inputs. No live provider quote, bank credit, redemption or payout is verified in this release.</p>
        <div className="trust-form-row"><label>Asset units<input type="number" value={assetAmount} onChange={e=>setAssetAmount(e.target.value)}/></label><label>Asset USD price<input type="number" value={assetPrice} onChange={e=>setAssetPrice(e.target.value)}/></label></div>
        <div className="trust-form-row"><label>FX rate (local per USD)<input type="number" value={fxRate} onChange={e=>setFxRate(e.target.value)} placeholder="e.g. 1500"/></label><label>Destination currency<input value={destinationCurrency} onChange={e=>setDestinationCurrency(e.target.value.toUpperCase())}/></label></div>
        <div className="trust-form-row"><label>Provider fee (%)<input type="number" value={providerFeePct} onChange={e=>setProviderFeePct(e.target.value)}/></label><label>Fixed fee (USD)<input type="number" value={fixedFee} onChange={e=>setFixedFee(e.target.value)}/></label></div>
        <label>Provider / quote source<input value={provider} onChange={e=>setProvider(e.target.value)}/></label>
        {settlement&&<div className="trust-result"><b>USER-SUPPLIED ESTIMATE</b><div className="trust-kv"><span>Gross USD value</span><b>{money(settlement.grossUsd)}</b></div><div className="trust-kv"><span>Estimated net USD</span><b>{money(settlement.netUsd)}</b></div><div className="trust-kv"><span>Estimated destination</span><b>{settlement.estimatedDestinationAmount.toLocaleString(undefined,{maximumFractionDigits:2})} {settlement.destinationCurrency}</b></div>{settlement.limitations.map((x,i)=><p key={i}>{x}</p>)}</div>}
      </article>
      <article className="trust-card">
        <h3>CoinGecko Endpoint Diagnostics</h3>
        <p>Tests the configured server-side API key against this token's live endpoints and the optional counterparty wallet balance endpoint.</p>
        <button className="trust-action" disabled={busy==="diagnostics"} onClick={runDiagnostics}>{busy==="diagnostics"?"Testing endpoints…":"Test CoinGecko endpoint access"}</button>
        {diagnostics&&<><div className="trust-kv"><span>Endpoints succeeded</span><b>{diagnostics.summary.success}/{diagnostics.summary.total}</b></div>{diagnostics.checks.map((x:any,i:number)=><div className="trust-kv" key={`${x.endpoint}-${i}`}><span>{x.endpoint}</span><b className={x.status==="success"?"good-text":"bad-text"}>{x.status}{x.reason?` · ${x.reason}`:""}</b></div>)}<small>{diagnostics.note}</small></>}
      </article>
    </div>
    <article className="trust-card trust-card-wide">
      <h3>Transaction Failure Observatory</h3>
      <p>Local, user-submitted transaction observations only. This is not a market-wide failure-rate dataset.</p>
      <div className="trust-form-row"><span>Total observations: {truthHistory.length}</span><span>Matched: {truthHistory.filter(x=>x.outcome==="matched").length}</span><span>Deviations: {truthHistory.filter(x=>x.outcome==="deviation").length}</span><span>Failed: {truthHistory.filter(x=>x.outcome==="failed").length}</span><span>Incomplete: {truthHistory.filter(x=>x.outcome==="incomplete").length}</span></div>
      {Object.entries(truthHistory.reduce<Record<string,number>>((acc,x)=>{const key=x.failureCategory??x.outcome;acc[key]=(acc[key]??0)+1;return acc;},{})).map(([category,count])=><div className="trust-kv" key={category}><span>{category.replaceAll("_"," ")}</span><b>{count}</b></div>)}
      {truthHistory.length?truthHistory.slice(0,8).map(x=><div className="trust-kv" key={x.id}><span>{x.failureCategory??x.outcome} · {short(x.signature)} · {new Date(x.observedAt).toLocaleString()}</span><b>{x.outcome}</b></div>):<p className="muted-copy">No transaction observations saved in this browser yet.</p>}
    </article>
  </section>;
}
