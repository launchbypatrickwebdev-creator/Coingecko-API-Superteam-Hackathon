"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { summarizeOhlcv } from "@/lib/coingecko/history";
import type { FormEvent, ReactNode } from "react";
import {
  Activity, ArrowDownRight, ArrowUpRight, CheckCircle2, CircleAlert,
  Clock3, Database, FileSearch, Fingerprint, Gauge,
  History, Layers3, LoaderCircle, Search, ShieldAlert, ShieldCheck,
  Sparkles, Wallet, Sun, Moon,
} from "lucide-react";
import { DEFAULT_POLICY, type Assessment, type AssessmentPolicy, type EvidenceItem } from "@/types";
import { readAssessmentHistory, writeAssessmentHistory } from "@/lib/storage";
import TrustWorkspace from "./trust-workspace";
import WalletIntelligence from "./wallet-intelligence";
import BlockchainIntelligence from "./blockchain-intelligence";
import SolanaMemeIntelligence from "./solana-meme-intelligence";

function fmtMoney(value: number | null) {
  if (value === null) return "—";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: value < 1 ? 8 : 2 }).format(value);
}
function fmtCompact(value: number | null) {
  if (value === null) return "—";
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }).format(value);
}
function dateLabel(value: string) {
  return new Date(value).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}
function shortAddress(value: string) {
  return `${value.slice(0, 6)}…${value.slice(-6)}`;
}
function severityClass(value: string) {
  return `severity severity-${value}`;
}

export default function Home() {
  const [mintAddress, setMintAddress] = useState("");
  const [assessment, setAssessment] = useState<Assessment | null>(null);
  const [history, setHistory] = useState<Assessment[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState<"overview" | "evidence">("overview");
  const [policy, setPolicy] = useState<AssessmentPolicy>(DEFAULT_POLICY);
  const [previousAssessment, setPreviousAssessment] = useState<Assessment | null>(null);
  const [transactionDirection, setTransactionDirection] = useState<"buy" | "sell">("buy");
  const [transactionAmount, setTransactionAmount] = useState("");
  const [transactionPool, setTransactionPool] = useState("");
  const [workspace, setWorkspace] = useState<"asset" | "wallet" | "blockchain" | "meme">("asset");
  const [theme, setTheme] = useState<"obsidian" | "paper">("obsidian");

  useEffect(() => {
    setHistory(readAssessmentHistory());
    const savedTheme = localStorage.getItem("jasnyx.theme");
    if (savedTheme === "paper" || savedTheme === "obsidian") setTheme(savedTheme);
  }, []);

  function toggleTheme() {
    const next = theme === "obsidian" ? "paper" : "obsidian";
    setTheme(next);
    localStorage.setItem("jasnyx.theme", next);
  }

  const saveHistory = (next: Assessment[]) => {
    setHistory(next);
    writeAssessmentHistory(next);
  };

  async function research(event: FormEvent) {
    event.preventDefault();
    setError("");
    setAssessment(null);
    setLoading(true);
    try {
      const response = await fetch("/api/research", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mintAddress: mintAddress.trim(), policy,
          transactionIntent: transactionAmount.trim() ? {
            direction: transactionDirection, amountUsd: Number(transactionAmount),
            poolAddress: transactionPool.trim() || null,
          } : undefined,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Research request failed.");
      const result = payload.assessment as Assessment;
      setAssessment(result);
      setPreviousAssessment(history.filter(item => item.mintAddress === result.mintAddress).sort((a,b)=>Date.parse(b.assessedAt)-Date.parse(a.assessedAt))[0] ?? null);
      setActiveTab("overview");
      saveHistory([result, ...history.filter((item) => item.mintAddress !== result.mintAddress)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to complete research.");
    } finally {
      setLoading(false);
    }
  }

  const market = assessment?.market;
  const orderedCandles = market?.ohlcv ? [...market.ohlcv].sort((a, b) => a.timestamp - b.timestamp) : [];
  const riskTone = assessment?.riskLevel === "high" || assessment?.riskLevel === "elevated" ? "danger" :
    assessment?.riskLevel === "moderate" ? "warning" : "neutral";

  function openHistory(item: Assessment) {
    setAssessment(item);
    setPreviousAssessment(history.filter(x => x.mintAddress === item.mintAddress && x.id !== item.id).sort((a,b)=>Date.parse(b.assessedAt)-Date.parse(a.assessedAt))[0] ?? null);
    setMintAddress(item.mintAddress);
    setActiveTab("overview");
    setError("");
  }

  function clearHistory() {
    saveHistory([]);
  }

  return (
    <main className="app-shell" data-theme={theme}>
      <aside className="sidebar">
        <div className="brand">
          <Image className="brand-logo" src="/jasnyx-logo.png" alt="Jasnyx — deals, settlement and trust" width={240} height={80} priority />
        </div>
        <div className="side-label">WORKSPACE</div>
        <button type="button" className={`side-link ${workspace === "asset" ? "active" : ""}`} onClick={() => setWorkspace("asset")}><Activity size={17} /> Token Intelligence</button>
        <button type="button" className={`side-link ${workspace === "wallet" ? "active" : ""}`} onClick={() => setWorkspace("wallet")}><Wallet size={17} /> Wallet Intelligence</button>
        <button type="button" className={`side-link ${workspace === "blockchain" ? "active" : ""}`} onClick={() => setWorkspace("blockchain")}><Database size={17} /> Blockchain Intelligence</button>
        <button type="button" className={`side-link ${workspace === "meme" ? "active" : ""}`} onClick={() => setWorkspace("meme")}><Search size={17} /> Meme & Launchpad Radar</button>
        <div className="side-link muted"><History size={17} /> Research history <span className="count">{history.length}</span></div>
        <div className="sidebar-bottom">
          <div className="connection-card">
            <div className="connection-title"><span className="pulse" /> SYSTEM STATUS</div>
            <p>Research engine ready</p>
            <small>CoinGecko + Solana/EVM RPC + multi-chain adapters</small>
          </div>
          <div className="sidebar-foot">JASNYX MARKET INTEGRITY AGENT <span>v0.13.0 · MARKET INTEGRITY + MULTI-CHAIN INTELLIGENCE</span></div>
        </div>
      </aside>

      <section className="main-area">
        <header className="topbar">
          <div className="breadcrumb">Workspace <span>/</span> <b>{workspace === "asset" ? "Token Intelligence" : workspace === "wallet" ? "Wallet Intelligence" : workspace === "meme" ? "Meme & Launchpad Radar" : "Blockchain Intelligence"}</b></div>
          <div className="topbar-right"><button type="button" className="theme-toggle" onClick={toggleTheme} aria-label={`Switch to ${theme === "obsidian" ? "Paper" : "Obsidian"} theme`}>{theme === "obsidian" ? <Sun size={14}/> : <Moon size={14}/>} {theme === "obsidian" ? "Paper" : "Obsidian"}</button><span className="network-pill"><i /> Solana + EVM + 8 additional networks</span><span className="avatar">J</span></div>
        </header>

        <div className="content">
          <div className="page-heading">
            <div>
              <div className="eyebrow"><Sparkles size={13} /> EVIDENCE-LED MARKET RESEARCH</div>
              <h1>Market integrity, <em>made visible.</em></h1>
              <p>{workspace === "asset" ? "Investigate a Solana asset before committing to a transaction." : workspace === "wallet" ? "Investigate public wallet activity, holdings and observable relationships across supported networks." : "Investigate public addresses across Bitcoin, XRP Ledger, TRON, TON, Sui, Aptos, NEAR and configured Cosmos SDK chains."}</p>
            </div>
            <div className="heading-mark"><ShieldCheck size={26} /><span>RESEARCH<br/>NOT EXECUTION</span></div>
          </div>

          <section className="investigation-chooser" aria-labelledby="investigation-chooser-title">
            <div className="investigation-chooser-heading">
              <div>
                <div className="eyebrow">INVESTIGATION WORKSPACES</div>
                <h2 id="investigation-chooser-title">Choose an investigation</h2>
                <p>Select what you want the agent to investigate. Each workspace has its own input and evidence.</p>
              </div>
            </div>
            <div className="investigation-options">
              <button type="button" className={`investigation-option ${workspace === "asset" ? "selected" : ""}`} aria-pressed={workspace === "asset"} onClick={() => setWorkspace("asset")}>
                <span className="investigation-option-icon"><Activity size={20}/></span>
                <span className="investigation-option-copy"><strong>Token Intelligence</strong><small>Investigate an asset using its token mint address.</small><em>ASSET INVESTIGATION</em></span>
                <ArrowUpRight className="investigation-option-arrow" size={18}/>
              </button>
              <button type="button" className={`investigation-option ${workspace === "wallet" ? "selected" : ""}`} aria-pressed={workspace === "wallet"} onClick={() => setWorkspace("wallet")}>
                <span className="investigation-option-icon"><Wallet size={20}/></span>
                <span className="investigation-option-copy"><strong>Wallet Intelligence</strong><small>Investigate a public wallet address and its observable activity.</small><em>WALLET INVESTIGATION</em></span>
                <ArrowUpRight className="investigation-option-arrow" size={18}/>
              </button>
              <button type="button" className={`investigation-option ${workspace === "blockchain" ? "selected" : ""}`} aria-pressed={workspace === "blockchain"} onClick={() => setWorkspace("blockchain")}>
                <span className="investigation-option-icon"><Database size={20}/></span>
                <span className="investigation-option-copy"><strong>Blockchain Intelligence</strong><small>Investigate public addresses across Phase 2 and Phase 3 networks.</small><em>MULTI-CHAIN INVESTIGATION</em></span>
                <ArrowUpRight className="investigation-option-arrow" size={18}/>
              </button>
            </div>
            <p className="investigation-chooser-note">The selected investigation displays its own input and evidence controls. Token mint address for Token Intelligence · Public wallet address for Wallet Intelligence · Native public address for Blockchain Intelligence · Meme/launchpad pool discovery and exit-liquidity research for Solana.</p>
          </section>

          {workspace === "wallet" ? <WalletIntelligence onInvestigateToken={(token) => { setMintAddress(token); setWorkspace("asset"); setAssessment(null); setPreviousAssessment(null); setActiveTab("overview"); setError(""); }} /> : workspace === "blockchain" ? <BlockchainIntelligence /> : workspace === "meme" ? <SolanaMemeIntelligence onInvestigateToken={(token) => { setMintAddress(token); setWorkspace("asset"); setAssessment(null); setPreviousAssessment(null); setActiveTab("overview"); setError(""); }} /> : <>
          <section className="search-panel">
            <div className="search-panel-top">
              <div className="section-icon"><Search size={18} /></div>
              <div><h2>Start an asset assessment</h2><p>Enter the token mint address on Solana mainnet.</p></div>
            </div>
            <form onSubmit={research} className="search-form">
              <div className="input-wrap"><Wallet size={17} /><input value={mintAddress} onChange={(e) => setMintAddress(e.target.value)} placeholder="Paste Solana token mint address…" spellCheck={false} autoComplete="off" /></div>
              <button type="submit" disabled={loading || !mintAddress.trim()}>{loading ? <><LoaderCircle className="spin" size={16}/> Researching</> : <><FileSearch size={16}/> Analyse asset <ArrowUpRight size={15}/></>}</button>
            </form>
            <div className="transaction-intent">
              <div className="transaction-intent-heading"><b>Optional transaction-specific assessment</b><span>Quote only · no wallet connection or execution</span></div>
              <div className="transaction-intent-fields">
                <label>Direction<select value={transactionDirection} onChange={e=>setTransactionDirection(e.target.value as "buy"|"sell")}><option value="buy">Buy token</option><option value="sell">Sell token</option></select></label>
                <label>Intended transaction value (USD)<input type="number" min="1" max="10000000" value={transactionAmount} onChange={e=>setTransactionAmount(e.target.value)} placeholder="e.g. 5000"/></label>
                <label>Pool address (optional)<input value={transactionPool} onChange={e=>setTransactionPool(e.target.value)} placeholder="Pool context; not enforced in route"/></label>
              </div>
            </div>
            {error && <div className="error-banner"><CircleAlert size={16}/><span>{error}</span></div>}
            <details className="policy-settings"><summary>Assessment policy <span>Configure evidence thresholds and token controls</span></summary>
              <div className="policy-grid">
                <label>Minimum market indicators<input type="number" min="1" max="10" value={policy.minMarketEvidence} onChange={(e) => setPolicy((v) => ({...v,minMarketEvidence:Number(e.target.value)}))}/></label>
                <label>Minimum liquidity / market cap<input type="number" min="0" max="1" step="0.001" value={policy.minLiquidityToMarketCapRatio} onChange={(e) => setPolicy((v) => ({...v,minLiquidityToMarketCapRatio:Number(e.target.value)}))}/></label>
                <label>Maximum volume / liquidity<input type="number" min="0.1" max="1000" step="0.5" value={policy.maxVolumeToLiquidityRatio} onChange={(e) => setPolicy((v) => ({...v,maxVolumeToLiquidityRatio:Number(e.target.value)}))}/></label>
                <label>Maximum top-10 holder share (%)<input type="number" min="0" max="100" step="1" value={policy.maxTop10HolderPercent} onChange={(e) => setPolicy((v) => ({...v,maxTop10HolderPercent:Number(e.target.value)}))}/></label>
                <label>Maximum single-pool reserve share (%)<input type="number" min="0" max="100" step="1" value={policy.maxSinglePoolSharePercent} onChange={(e) => setPolicy((v) => ({...v,maxSinglePoolSharePercent:Number(e.target.value)}))}/></label>
                <label>Maximum sampled transaction-sender volume share (%)<input type="number" min="0" max="100" step="1" value={policy.maxTopSenderVolumeSharePercent} onChange={(e) => setPolicy((v) => ({...v,maxTopSenderVolumeSharePercent:Number(e.target.value)}))}/></label>
                <label>Maximum absolute 24h price move (%)<input type="number" min="1" max="10000" step="1" value={policy.maxPriceChange24hPct} onChange={(e) => setPolicy((v) => ({...v,maxPriceChange24hPct:Number(e.target.value)}))}/></label>
              </div>
              <div className="policy-toggles">
                <label><input type="checkbox" checked={policy.requireMintVerified} onChange={(e) => setPolicy((v) => ({...v,requireMintVerified:e.target.checked}))}/> Require verified token mint</label>
                <label><input type="checkbox" checked={policy.blockPermanentDelegate} onChange={(e) => setPolicy((v) => ({...v,blockPermanentDelegate:e.target.checked}))}/> Block permanent delegate</label>
                <label><input type="checkbox" checked={policy.blockTransferHook} onChange={(e) => setPolicy((v) => ({...v,blockTransferHook:e.target.checked}))}/> Block transfer hook</label>
                <label><input type="checkbox" checked={policy.blockPausable} onChange={(e) => setPolicy((v) => ({...v,blockPausable:e.target.checked}))}/> Block pausable token</label>
              </div>
            </details>
            <div className="search-foot"><span><i/> CoinGecko market data</span><span><i/> Solana on-chain verification</span><span><i/> No wallet connection required</span></div>
          </section>

          {loading && <div className="loading-panel"><div className="loader-orbit"><LoaderCircle size={28}/></div><h3>Gathering market evidence</h3><p>Querying CoinGecko and verifying the mint account on Solana.</p><div className="loading-steps"><span>Asset lookup</span><span>On-chain verification</span><span>Risk indicators</span></div></div>}

          {!loading && assessment && (
            <>
              <div className="result-header">
                <div><div className="eyebrow">LATEST ASSESSMENT</div><h2>{market?.name || "Unidentified asset"} <span>{market?.symbol || "UNKNOWN"}</span></h2><p className="address-line">{shortAddress(assessment.mintAddress)} <button onClick={() => navigator.clipboard?.writeText(assessment.mintAddress)} title="Copy mint address">Copy address</button></p></div>
                <div className="assessed-time"><Clock3 size={14}/> {dateLabel(assessment.assessedAt)}</div>
              </div>

              <section className={`verdict-card ${riskTone}`}>
                <div className="verdict-icon"><ShieldAlert size={23}/></div>
                <div className="verdict-copy"><div className="verdict-label">AGENT RECOMMENDATION</div><h3>{assessment.recommendation}</h3><p>{assessment.summary}</p></div>
                <div className="score-block"><strong>{assessment.indicatorScore ?? "—"}<small>{assessment.indicatorScore === null ? "" : "/100"}</small></strong><span>RISK SIGNAL SCORE</span></div>
              </section>

              <div className="disclaimer"><CircleAlert size={15}/><span>This is an initial rules-based research assessment, not an audit, investment recommendation, safety certification or guarantee. A lower risk signal does not mean an asset is safe.</span></div>
              {(assessment.riskScoreBreakdown ?? []).length > 0 && <section className="data-card" style={{marginTop:12}}><div className="card-heading"><div><h3>Explainable risk-score breakdown</h3><p>Points are additive indicators from the bounded evidence sample; policy triggers are shown separately and force high severity.</p></div><span className="source-tag">{assessment.indicatorScore ?? "—"} / 100</span></div>{(assessment.riskScoreBreakdown ?? []).map((item,index)=><div className="data-row" key={`${item.indicator}-${index}`}><span><b>{item.indicator}</b><small>{item.detail} · Source: {item.source}</small></span><b>+{item.points}</b></div>)}<p className="muted-copy">Trading-volume share is not token-holding concentration. Missing or unverified reserve and holder evidence is not converted into a positive score.</p></section>}

              <div className="tabs"><button className={activeTab === "overview" ? "selected" : ""} onClick={() => setActiveTab("overview")}>Overview</button><button className={activeTab === "evidence" ? "selected" : ""} onClick={() => setActiveTab("evidence")}>Evidence <span>{assessment.evidence.length}</span></button></div>

              {activeTab === "overview" ? (
                <>
                  <div className="metrics-grid">
                    <Metric label="PRICE (USD)" value={fmtMoney(market?.priceUsd ?? null)} icon={<Activity size={16}/>} />
                    <Metric label="MARKET CAP" value={fmtCompact(market?.marketCapUsd ?? null)} icon={<Database size={16}/>} />
                    <Metric label="24H VOLUME" value={fmtCompact(market?.volume24hUsd ?? null)} icon={<Layers3 size={16}/>} />
                    <Metric label="REPORTED RESERVES" value={fmtCompact(market?.liquidityUsd ?? null)} icon={<Gauge size={16}/>} />
                  </div>
                  {assessment.mintAddress==="So11111111111111111111111111111111111111112" && <section className="data-card"><h3>Native wrapped-SOL supply interpretation</h3><p>This is Solana's canonical wrapped-SOL mint. Its mint-account supply field is not a proxy for circulating SOL; native SOL is wrapped into token accounts on demand and unwrapped back to native SOL. A zero mint supply must not be interpreted as zero circulating SOL or a token-supply anomaly.</p></section>}
                  <section className="limitations-card research-plan-card"><h3><Sparkles size={16}/> Evidence confidence & research coverage</h3><p>Risk severity: <b>{assessment.riskLevel}</b> · Evidence confidence: <b>{assessment.confidence}</b> · Research coverage: <b>{assessment.dataQuality?.coverage ?? 0}%</b> · {assessment.dataQuality?.marketEvidenceCount ?? 0} quantitative indicators</p><p>Successful sources: {(assessment.dataQuality?.sourcesSucceeded??[]).join(", ")||"None"} · Failed sources: {(assessment.dataQuality?.sourcesFailed??[]).join(", ")||"None"}</p><p className="muted-copy">Research coverage is weighted: completed capabilities count as 1, partial as 0.5, unavailable as 0; not-applicable capabilities are excluded from the denominator.</p><div className="coverage-status-grid">{(["completed","partial","unavailable","not_applicable"] as const).map(status=><div key={status}><b>{Object.values(assessment.dataQuality?.capabilities??{}).filter(x=>x.status===status).length}</b><span>{status.replaceAll("_"," ")}</span></div>)}</div><details open><summary>Capability-specific coverage and evidence gaps</summary>{Object.entries(assessment.dataQuality?.capabilities??{}).map(([id,capability])=><p key={id}><b>{capability.status.replaceAll("_"," ").toUpperCase()}</b> · {id}: {capability.detail}</p>)}<h4>Critical evidence gaps</h4>{Object.entries(assessment.dataQuality?.capabilities??{}).filter(([id,c])=>["holder_distribution","owner_aggregation","holder_distribution_history","authority_history","pool_comparison","market_integrity_graph"].includes(id)&&c.status!=="completed").map(([id,c])=><p key={`gap-${id}`}><b>{id.replaceAll("_"," ")}</b> · {c.status}: {c.detail}</p>)}</details></section>
                  {assessment.blockchainIntelligence && <section className="data-card"><div className="card-heading"><div><h3>Jasnyx Blockchain Intelligence</h3><p>Shared multi-chain evidence model · native Solana references preserved</p></div><span className="source-tag">{assessment.blockchainIntelligence.evidence.length} EVIDENCE RECORDS</span></div><DataRow label="Native reference model" value={assessment.blockchainIntelligence.nativeReferenceModel}/>{assessment.blockchainIntelligence.capabilities.map(capability=><div className="data-row" key={capability.id}><span>{capability.label}</span><b>{capability.status.replaceAll("_"," ")} · {capability.detail}</b></div>)}<p className="muted-copy">Pool and market-graph evidence is provider-indexed and sample-bounded. Mint-state evidence is queried through Solana RPC. Explorer links are navigation references, not substitutes for retrieved evidence.</p><details><summary>Inspect normalized blockchain evidence</summary><pre>{JSON.stringify(assessment.blockchainIntelligence.evidence,null,2)}</pre></details></section>}
                  {assessment.transactionIntelligence && <section className="data-card"><div className="card-heading"><div><h3>Transaction intelligence</h3><p>{assessment.transactionIntelligence.intent.direction.toUpperCase()} · {fmtMoney(assessment.transactionIntelligence.intent.amountUsd)} notional · quote only</p></div><span className={`source-tag ${assessment.transactionIntelligence.riskLevel==="high"?"danger":""}`}>{assessment.transactionIntelligence.riskLevel.toUpperCase()} EXECUTION RISK</span></div>
                    <DataRow label="Quote provider" value={assessment.transactionIntelligence.quote?.provider??"Unavailable"}/>
                    <DataRow label="Quote status" value={assessment.transactionIntelligence.status}/>
                    <DataRow label="Estimated price impact" value={assessment.transactionIntelligence.quote?.priceImpactPct===null||assessment.transactionIntelligence.quote?.priceImpactPct===undefined?"Unavailable":`${assessment.transactionIntelligence.quote.priceImpactPct.toFixed(3)}%`}/>
                    <DataRow label={assessment.transactionIntelligence.intent.direction==="buy"?"Estimated output (token units)":"Estimated output (USDC)"} value={assessment.transactionIntelligence.quote?.outputAmountRaw ? (Number(assessment.transactionIntelligence.quote.outputAmountRaw)/(10**(assessment.transactionIntelligence.intent.direction==="buy"?(assessment.solana.decimals??0):6))).toLocaleString("en-US",{maximumFractionDigits:8}) : "Unavailable"}/>
                    <DataRow label="Route venues" value={assessment.transactionIntelligence.quote?.routeLabels.join(" → ")||"—"}/>
                    <DataRow label="Notional / reported reserves" value={assessment.transactionIntelligence.reserveRatioPct===null?"Unavailable":`${assessment.transactionIntelligence.reserveRatioPct.toFixed(2)}%`}/>
                    {assessment.transactionIntelligence.quoteSweep?.map((item)=><DataRow key={item.notionalUsd} label={`Jupiter $${item.notionalUsd.toLocaleString()} quote sweep`} value={item.status==="quoted"?`Price impact ${item.priceImpactPct===null?"not supplied":`${item.priceImpactPct.toFixed(3)}%`} · ${item.routeLabels.join(" → ")||"route not supplied"}`:`Unavailable · ${item.error??"No quote returned"}`}/>)}
                    {assessment.transactionIntelligence.reasons.map((x,i)=><p key={i}>{x}</p>)}<p>{assessment.transactionIntelligence.selectedPoolNote}</p>
                    {assessment.transactionIntelligence.quote?.assumptions.map((x,i)=><p key={i} className="muted-copy">{x}</p>)}
                  </section>}
                  {assessment.marketGraph && <section className="data-card"><div className="card-heading"><div><h3>Market Integrity Graph</h3><p>Sender addresses → sampled trades → pools · sample-bounded relationship analysis</p></div><span className="source-tag">{assessment.marketGraph.senderAddressCount} SENDERS</span></div>
                    <div className="two-col"><div><DataRow label="Observed pools" value={String(assessment.marketGraph.poolCount)}/><DataRow label="Repeated address pairs" value={String(assessment.marketGraph.repeatedAddressPairs)}/></div><div><DataRow label="Senders across multiple pools" value={String(assessment.marketGraph.sendersAcrossMultiplePools)}/><DataRow label="5-minute activity clusters (sample)" value={`${assessment.marketGraph.timingClusters.length} displayed / ${assessment.marketGraph.timingClusterTotal ?? assessment.marketGraph.timingClusters.length} total in sample`}/></div></div>
                    {assessment.marketGraph.signals.map((x,i)=><p key={i}>{x}</p>)}{[...assessment.marketGraph.nodes.filter(node=>node.type==="address").slice(0,3),...assessment.marketGraph.nodes.filter(node=>node.type==="trade").slice(0,2),...assessment.marketGraph.nodes.filter(node=>node.type==="pool").slice(0,1),...assessment.marketGraph.nodes.filter(node=>node.type==="market_snapshot").slice(-2)].map((node)=><DataRow key={`${node.type}-${node.id}`} label={`${node.type} · ${node.label}`} value={node.type==="market_snapshot"?`Close ${node.priceUsd===null||node.priceUsd===undefined?"—":fmtMoney(node.priceUsd)} · O/H/L ${fmtMoney(node.openUsd??null)} / ${fmtMoney(node.highUsd??null)} / ${fmtMoney(node.lowUsd??null)} · volume ${fmtCompact(node.volumeUsd)} · reserves ${fmtCompact(node.liquidityUsd??null)}`:node.type==="trade"?`Trade event · ${fmtMoney(node.volumeUsd)} · ${node.observedAt??"time unavailable"}`:`${node.activityCount} observations · volume ${fmtCompact(node.volumeUsd)}${node.liquidityUsd!==undefined&&node.liquidityUsd!==null?` · reserves ${fmtCompact(node.liquidityUsd??null)}`:""}`}/>)}{assessment.marketGraph.edges.slice(0,8).map((edge,i)=><DataRow key={`${edge.from}-${edge.to}-${i}`} label={`${edge.type.replaceAll("_"," ")} · ${shortAddress(edge.from)} → ${shortAddress(edge.to)}`} value={`${edge.count} observations · ${fmtCompact(edge.volumeUsd)}`}/>)}<p className="muted-copy">Sender addresses are pseudonymous; these patterns do not establish common ownership, wash trading or manipulation.</p>
                  </section>}
                  {assessment.riskScenarios?.length ? <section className="data-card"><div className="card-heading"><div><h3>Risk Scenario Simulator</h3><p>Hypothetical stress conditions · not predictions</p></div><span className="source-tag">{assessment.riskScenarios.length} SCENARIOS</span></div>{assessment.riskScenarios.map(x=><div className="scenario-row" key={x.id}><b>{x.title}</b><small>{x.assumption}</small><p>{x.observedBaseline}</p><p>{x.stressedCondition}</p><p>{x.implication}</p><span className="source-tag">{x.status.replaceAll("_"," ")}</span></div>)}</section> : null}
                  {market?.topPools?.length ? <section className="data-card"><div className="card-heading"><div><h3>Indexed liquidity pools</h3><p>CoinGecko pool observations · not guaranteed executable depth</p></div><span className="source-tag">{market.topPools.length} POOLS</span></div>{market.poolComparison && <><DataRow label="Pool reconciliation" value={market.poolComparison.reconciliationStatus?.replaceAll("_"," ")??"Not assessed"}/><DataRow label="Identity-matched / unverified pool records" value={`${market.poolComparison.verifiedPoolCount??0} / ${market.poolComparison.unverifiedPoolCount??market.topPools.length}`}/><DataRow label="Identity unknown / token mismatch" value={`${market.poolComparison.identityUnknownPoolCount??0} / ${market.poolComparison.mismatchedPoolCount??0}`}/><DataRow label="Raw positive identity-matched reserves" value={`${fmtCompact(market.poolComparison.rawPositiveReserveTotalUsd??null)} · ${market.poolComparison.rawPositiveReservePoolCount??0} records`}/><DataRow label="Freshness-verified reserve total" value={`${fmtCompact(market.poolComparison.freshnessVerifiedReserveTotalUsd??null)} · ${market.poolComparison.freshnessVerifiedPoolCount??0} records`}/><DataRow label="Independently validated on-chain reserve total" value={`${fmtCompact(market.poolComparison.independentlyValidatedReserveTotalUsd??null)} · ${market.poolComparison.independentlyValidatedPoolCount??0} records`}/><DataRow label="Duplicate pool records excluded" value={String(market.poolComparison.duplicatePoolCount??0)}/><DataRow label="Stale / unknown-freshness pools" value={`${market.poolComparison.stalePoolCount??0} / ${market.poolComparison.unknownFreshnessPoolCount??0}`}/><DataRow label="Freshness-qualified reserve sum" value={fmtCompact(market.poolComparison.reportedReserveTotalUsd)}/><DataRow label="Token-level reported reserves" value={`${fmtCompact(market.liquidityUsd)} · ${market.liquiditySourceField??"source field unavailable"}`}/><DataRow label="Raw provider reserve discrepancy vs token-level reserve" value={market.poolComparison.rawReserveDiscrepancyPct===null||market.poolComparison.rawReserveDiscrepancyPct===undefined?"Unavailable":`${market.poolComparison.rawReserveDiscrepancyPct.toFixed(1)}%`}/><DataRow label="Largest pool share of raw positive reserve sum" value={market.poolComparison.largestPoolSharePct === null ? "—" : `${market.poolComparison.largestPoolSharePct.toFixed(1)}%`}/><DataRow label="Top-three share of raw positive reserve sum" value={market.poolComparison.topThreePoolSharePct === null ? "—" : `${market.poolComparison.topThreePoolSharePct.toFixed(1)}%`}/><DataRow label="Largest pool share of freshness-verified reserve sum" value={market.poolComparison.freshnessVerifiedLargestPoolSharePct===null||market.poolComparison.freshnessVerifiedLargestPoolSharePct===undefined?"Unavailable":`${market.poolComparison.freshnessVerifiedLargestPoolSharePct.toFixed(1)}%`}/><DataRow label="Top-three share of freshness-verified reserve sum" value={market.poolComparison.freshnessVerifiedTopThreePoolSharePct===null||market.poolComparison.freshnessVerifiedTopThreePoolSharePct===undefined?"Unavailable":`${market.poolComparison.freshnessVerifiedTopThreePoolSharePct.toFixed(1)}%`}/>{(market.poolComparison.limitations??[]).map((line,i)=><p className="muted-copy" key={i}>{line}</p>)}</>}{market.topPools.slice(0,5).map((pool) => <div className="pool-row-group" key={pool.address || pool.poolId || pool.name}><DataRow label={`${pool.name} · mint ${pool.mintMatch??"identity unknown"}`} value={`Pool address ${pool.address??"unavailable"} · pool ID ${pool.poolId??"unavailable"} · provider reserve ${fmtCompact(pool.reserveUsd)} · raw ${pool.rawReserveValue??"unavailable"} ${pool.reserveUnit??""} · ${pool.reserveSourceField??"field unavailable"} · timestamp ${pool.reserveTimestampRaw??"not supplied"} · freshness ${pool.reserveFreshness??"unknown"}`}/><DataRow label="Base token identity" value={`${pool.baseTokenName??"Name unavailable"} (${pool.baseTokenSymbol??"symbol unavailable"}) · mint ${pool.baseTokenAddress??"unknown"} · metadata ${pool.baseTokenMetadataSource??"unavailable"}`}/><DataRow label="Quote token identity" value={`${pool.quoteTokenName??"Name unavailable"} (${pool.quoteTokenSymbol??"symbol unavailable"}) · mint ${pool.quoteTokenAddress??"unknown"} · metadata ${pool.quoteTokenMetadataSource??"unavailable"}`}/></div>)}<p className="muted-copy">Mint identity matching is not reserve validation. Raw reserve totals include positive provider-reported USD values from identity-matched, non-duplicate records even when freshness is unknown. Freshness-verified totals include only records with a verified fresh timestamp. Independent validation against on-chain pool token-account balances has not been performed; none of these figures establishes executable depth.</p></section> : null}
                  {market?.tradeAnalysis && <section className="data-card"><div className="card-heading"><div><h3>Trade-pattern sample</h3><p>Recent sampled trades · not complete market surveillance</p></div><span className="source-tag">{market.tradeAnalysis.sampleSize} TRADES</span></div><div className="two-col"><div><DataRow label="Buy / sell" value={`${market.tradeAnalysis.buyCount} / ${market.tradeAnalysis.sellCount}`}/><DataRow label="Identifiable transaction senders" value={String(market.tradeAnalysis.uniqueSenders)}/><DataRow label="Buy-to-sell count ratio" value={market.tradeAnalysis.buySellRatio === null ? "—" : `${market.tradeAnalysis.buySellRatio.toFixed(2)}×`}/><DataRow label="Buy / sell USD volume" value={market.tradeAnalysis.buyVolumeUsd===null||market.tradeAnalysis.buyVolumeUsd===undefined||market.tradeAnalysis.sellVolumeUsd===null||market.tradeAnalysis.sellVolumeUsd===undefined?`Incomplete USD side coverage (buy ${market.tradeAnalysis.buyUsdCoverageCount??0}, sell ${market.tradeAnalysis.sellUsdCoverageCount??0})`:`${fmtMoney(market.tradeAnalysis.buyVolumeUsd)} / ${fmtMoney(market.tradeAnalysis.sellVolumeUsd)}`}/><DataRow label="Buy / sell volume imbalance" value={market.tradeAnalysis.buySellVolumeImbalancePct===null||market.tradeAnalysis.buySellVolumeImbalancePct===undefined?"—":`${market.tradeAnalysis.buySellVolumeImbalancePct.toFixed(1)}% (buy minus sell / known-side USD volume)`}/></div><div><DataRow label="USD trade-value coverage" value={`${market.tradeAnalysis.usdVolumeCoverageCount??0}/${market.tradeAnalysis.sampleSize} (${(market.tradeAnalysis.usdVolumeCoveragePct??0).toFixed(1)}%)`}/><DataRow label="Median trade" value={fmtMoney(market.tradeAnalysis.medianTradeUsd)}/><DataRow label="Largest sampled trade" value={fmtMoney(market.tradeAnalysis.largestTradeUsd)}/><DataRow label="Trades ≥5× sample median" value={String(market.tradeAnalysis.largeTradeCount??0)}/><DataRow label="Large-trade volume share" value={market.tradeAnalysis.largeTradeVolumeSharePct===null||market.tradeAnalysis.largeTradeVolumeSharePct===undefined?"—":`${market.tradeAnalysis.largeTradeVolumeSharePct.toFixed(1)}%`}/><DataRow label="Largest sender volume share" value={market.tradeAnalysis.topSenderVolumeSharePct === null ? "—" : `${market.tradeAnalysis.topSenderVolumeSharePct.toFixed(1)}%`}/><DataRow label="Largest wallet-candidate account share of sampled volume" value={market.tradeAnalysis.identifiedWalletTopSharePct===null||market.tradeAnalysis.identifiedWalletTopSharePct===undefined?"Unavailable — insufficient classified sender/volume coverage":`${market.tradeAnalysis.identifiedWalletTopSharePct.toFixed(1)}%`}/><DataRow label="Largest program/pool infrastructure sender share" value={market.tradeAnalysis.infrastructureSenderTopSharePct===null||market.tradeAnalysis.infrastructureSenderTopSharePct===undefined?"Unavailable":`${market.tradeAnalysis.infrastructureSenderTopSharePct.toFixed(1)}%`}/>{market.tradeAnalysis.senderClassification&&<DataRow label="Sender classification counts" value={`wallet candidates ${market.tradeAnalysis.senderClassification.walletCandidates} · programs ${market.tradeAnalysis.senderClassification.knownPrograms} · routers/aggregators ${market.tradeAnalysis.senderClassification.routerAggregators} · pool/vaults ${market.tradeAnalysis.senderClassification.knownPoolVaults} · unknown ${market.tradeAnalysis.senderClassification.unknownAddresses} · unclassified ${market.tradeAnalysis.senderClassification.unclassified}`}/>} {market.tradeAnalysis.senderClassification&&<><DataRow label="Sender-address classification coverage" value={`${market.tradeAnalysis.senderClassification.classifiedSenderCount??"—"} / ${market.tradeAnalysis.senderClassification.totalSenderCount??"—"} (${market.tradeAnalysis.senderClassification.senderCoveragePct?.toFixed(1)??"—"}%)`}/><DataRow label="Classified USD-volume coverage" value={`${market.tradeAnalysis.senderClassification.classifiedUsdVolumeCoveragePct?.toFixed(1)??"—"}%`}/><p className="muted-copy">{market.tradeAnalysis.senderClassification.note}</p></>}<DataRow label="Repeated transaction-ID observations across feeds" value={String(market.tradeAnalysis.repeatedTransactionCount)}/><DataRow label="Provider-flagged anomalous trades" value={String(market.tradeAnalysis.flaggedAnomalousCount)}/><DataRow label="Sample window" value={market.tradeAnalysis.sampleWindow??"Unavailable"}/><DataRow label="Pools sampled" value={String(market.tradeAnalysis.poolCount??1)}/><DataRow label="Pages fetched" value={String(market.tradeAnalysis.pagesFetched??1)}/><DataRow label="Actual 5-minute timing clusters" value={`${market.tradeAnalysis.timingClusterCount??0} · ${market.tradeAnalysis.timingClusterDefinition??"definition unavailable"}`}/><DataRow label="Pagination cap reached" value={market.tradeAnalysis.sampleCapReached?"Yes":"No"}/><DataRow label="Cursor exhausted" value={market.tradeAnalysis.paginationCursorExhausted===false?"No":"Yes / no next cursor"}/></div></div></section>}
                  {orderedCandles.length >= 2 && <section className="data-card"><div className="card-heading"><div><h3>Historical price & volume signals</h3><p>Daily CoinGecko OHLCV sample · descriptive statistics</p></div><span className="source-tag">{orderedCandles.length} CANDLES</span></div><DataRow label="Period price movement" value={`${((orderedCandles[orderedCandles.length - 1].close / orderedCandles[0].close - 1) * 100).toFixed(2)}%`}/><DataRow label="Latest candle close" value={fmtMoney(orderedCandles[orderedCandles.length - 1].close)}/><DataRow label="Daily return volatility" value={(()=>{const h=summarizeOhlcv(orderedCandles);return h?.dailyReturnVolatilityPct===null||h?.dailyReturnVolatilityPct===undefined?`Insufficient observations (${h?.returnObservations??Math.max(0,orderedCandles.length-1)} returns; 3 required)`:`${h.dailyReturnVolatilityPct.toFixed(2)}%`;})()}/><DataRow label="Latest candle volume" value={fmtCompact(orderedCandles[orderedCandles.length - 1].volume)}/></section>}
                  {market?.holderData && <section className="data-card"><div className="card-heading"><div><h3>Provider holder distribution</h3><p>{market.holderData.source} · provider-reported rows, not verified beneficial owners</p></div><span className="source-tag">{market.holderData.providerOwnerCount??market.holderData.count??"—"} ROWS</span></div><DataRow label={market.holderData.top10MetricType==="wallet_owner"?"Top 10 wallet-owner share":"Top 10 provider holder-row share"} value={market.holderData.top10Percent===null?"Unavailable":`${market.holderData.top10Percent.toFixed(2)}%`}/><DataRow label="Current top-holder share status" value={market.holderData.distributionSnapshotStatus??"unknown"}/>{market.holderData.historicalSnapshot&&<><DataRow label={`Historical snapshot · ${new Date(market.holderData.historicalSnapshot.asOf).toLocaleDateString()}`} value={`${market.holderData.historicalSnapshot.uniqueHolders} resolved owners`}/><DataRow label="Historical top 10 share · reconstructed balances" value={market.holderData.historicalSnapshot.top10Percent===null?"Unavailable":`${market.holderData.historicalSnapshot.top10Percent.toFixed(2)}%`}/><DataRow label="Historical top 20 share · reconstructed balances" value={market.holderData.historicalSnapshot.top20Percent===null||market.holderData.historicalSnapshot.top20Percent===undefined?"Unavailable":`${market.holderData.historicalSnapshot.top20Percent.toFixed(2)}%`}/></>}{(market.holderData.limitations??[]).map((line,i)=><p className="muted-copy" key={i}>{line}</p>)}</section>}
                  {market?.holderTrend && <section className="data-card"><div className="card-heading"><div><h3>Holder-count trend</h3><p>CoinGecko historical holder observations</p></div><span className="source-tag">{market.holderTrend.observations} POINTS</span></div><DataRow label="First observation" value={market.holderTrend.firstCount?.toLocaleString() ?? "—"}/><DataRow label="Latest observation" value={market.holderTrend.latestCount?.toLocaleString() ?? "—"}/><DataRow label="Change" value={market.holderTrend.changePct === null ? "—" : `${market.holderTrend.changePct >= 0 ? "+" : ""}${market.holderTrend.changePct.toFixed(2)}%`}/></section>}
                  {market?.categoryComparison && <section className="data-card"><div className="card-heading"><div><h3>Category-relative performance</h3><p>CoinGecko category peer sample</p></div><span className="source-tag">{market.categoryComparison.category}</span></div><DataRow label="Token 24h move" value={`${market.categoryComparison.token24hChangePct?.toFixed(2) ?? "—"}%`}/><DataRow label="Peer median" value={`${market.categoryComparison.median24hChangePct?.toFixed(2) ?? "—"}%`}/><DataRow label="Relative difference" value={`${market.categoryComparison.relative24hPerformancePct?.toFixed(2) ?? "—"} pp`}/><DataRow label="Peers sampled" value={String(market.categoryComparison.peerCount)}/></section>}
                  <div className="two-col">
                    <section className="data-card">
                      <div className="card-heading"><div><h3>Market snapshot</h3><p>CoinGecko indexed market data</p></div><span className="source-tag">COINGECKO</span></div>
                      <DataRow label="Asset" value={`${market?.name ?? "—"} (${market?.symbol ?? "—"})`}/>
                      <DataRow label="CoinGecko ID" value={market?.coingeckoId ?? "Not linked"}/>
                      <DataRow label="Fully diluted valuation" value={fmtMoney(market?.fdvUsd ?? null)}/>
                      <DataRow label="24h price change" value={market?.priceChange24hPct === null ? "—" : `${market?.priceChange24hPct! >= 0 ? "+" : ""}${market?.priceChange24hPct?.toFixed(2)}%`} tone={market?.priceChange24hPct === null || market?.priceChange24hPct === undefined ? "" : market.priceChange24hPct >= 0 ? "positive" : "negative"}/>
                    </section>
                    <section className="data-card">
                      <div className="card-heading"><div><h3>Solana verification</h3><p>Mint account inspection</p></div><span className="source-tag solana">SOLANA RPC</span></div>
                      <DataRow label="Account status" value={assessment.solana.exists === null ? "Unable to query RPC" : assessment.solana.exists ? "Found on mainnet" : "Not found"}/>
                      <DataRow label="Token program" value={assessment.solana.tokenProgram ?? "—"}/>
                      <DataRow label="Decimals" value={assessment.solana.decimals?.toString() ?? "—"}/>
                      <DataRow label="Mint authority" value={assessment.solana.mintAuthority ? shortAddress(assessment.solana.mintAuthority) : assessment.solana.mintVerified ? "None" : "—"} tone={assessment.solana.mintAuthority ? "negative" : assessment.solana.mintVerified ? "positive" : ""}/>
                      <DataRow label="Freeze authority" value={assessment.solana.freezeAuthority ? shortAddress(assessment.solana.freezeAuthority) : assessment.solana.mintVerified ? "None" : "—"} tone={assessment.solana.freezeAuthority ? "negative" : assessment.solana.mintVerified ? "positive" : ""}/>
                      <DataRow label="Mint verified" value={assessment.solana.mintVerified ? "Yes" : "No"} tone={assessment.solana.mintVerified ? "positive" : "negative"}/>
                    </section>
                  </div>
                  {assessment.solana.extensions?.length > 0 && <section className="limitations-card"><h3><Layers3 size={16}/> Token-2022 capabilities</h3>{assessment.solana.extensions.map((x) => <p key={x.name}><b>{x.name}</b> — {x.description}{x.configuration ? ` Configuration: ${JSON.stringify(x.configuration)}` : ""}</p>)}</section>}
                  {assessment.solana.transferHook && <section className="data-card"><div className="card-heading"><div><h3>Transfer-hook program</h3><p>Account metadata inspection, not source-code audit</p></div><span className="source-tag solana">SOLANA RPC</span></div><DataRow label="Program ID" value={assessment.solana.transferHook.programId}/><DataRow label="Account exists" value={assessment.solana.transferHook.accountExists ? "Yes" : "No"}/><DataRow label="Executable" value={assessment.solana.transferHook.executable === null ? "Unknown" : assessment.solana.transferHook.executable ? "Yes" : "No"}/><DataRow label="Program owner" value={assessment.solana.transferHook.ownerProgram ?? "—"}/><DataRow label="Upgrade authority" value={assessment.solana.transferHook.upgradeAuthorityKnown ? assessment.solana.transferHook.upgradeAuthority ?? "None (immutable)" : "Unknown"}/><DataRow label="Last deployed slot" value={assessment.solana.transferHook.lastDeployedSlot?.toLocaleString() ?? "—"}/><DataRow label="Source verification" value={assessment.solana.transferHook.sourceVerification}/>{assessment.solana.transferHook.sourceUrl&&<p><a href={assessment.solana.transferHook.sourceUrl} target="_blank" rel="noreferrer">Open program/source reference</a></p>}{assessment.solana.transferHook.sourceAnalysis&&<p>{assessment.solana.transferHook.sourceAnalysis}</p>}<p>{assessment.solana.transferHook.note}</p></section>}
                  {assessment.solana.ownerConcentration && <section className="data-card"><div className="card-heading"><div><h3>Wallet-owner distribution</h3><p>{assessment.solana.ownerConcentration.source??"Resolved on-chain owner sample"} · not a complete holder census</p></div><span className="source-tag solana">{assessment.solana.ownerConcentration.coverage.replaceAll("_"," ")}</span></div><DataRow label="Resolved distinct owners" value={String(assessment.solana.ownerConcentration.uniqueOwners)}/><DataRow label="Top 10 wallet-owner share" value={assessment.solana.ownerConcentration.top10OwnerPercent===null?"Unavailable":`${assessment.solana.ownerConcentration.top10OwnerPercent.toFixed(2)}%`}/><DataRow label="Top 20 wallet-owner share" value={assessment.solana.ownerConcentration.top20OwnerPercent===null||assessment.solana.ownerConcentration.top20OwnerPercent===undefined?"Unavailable":`${assessment.solana.ownerConcentration.top20OwnerPercent.toFixed(2)}%`}/><p>{assessment.solana.ownerConcentration.note}</p></section>}
                  {assessment.solana.largestAccounts?.length > 0 && <section className="data-card"><div className="card-heading"><div><h3>Largest on-chain token accounts</h3><p>Account balances, not unique wallet owners</p></div><span className="source-tag solana">SOLANA RPC</span></div><DataRow label="Top 10 account share" value={assessment.solana.top10AccountConcentrationPct === null ? "—" : `${assessment.solana.top10AccountConcentrationPct.toFixed(2)}%`}/>{assessment.solana.largestAccounts.slice(0,5).map((account) => <DataRow key={account.account} label={`${account.account.slice(0,6)}…${account.account.slice(-5)}`} value={`${account.percentageOfSupply?.toFixed(2) ?? "—"}% of supply`}/>)}</section>}
                  {assessment.solana.mintVerified && <section className="data-card"><div className="card-heading"><div><h3>Authority history</h3><p>Recent parsed mint-address transactions · bounded sample</p></div><span className="source-tag solana">{assessment.solana.authorityHistoryStatus?.replaceAll("_"," ")??assessment.solana.authorityHistoryCoverage}</span></div><DataRow label="Signatures inspected" value={String(assessment.solana.authoritySignaturesSampled??"—")}/><DataRow label="Recognised authority events" value={String(assessment.solana.authorityEvents.length)}/><DataRow label="Historical search complete" value={assessment.solana.authorityHistoryIncomplete?"No · bounded recent sample":"Not established"}/>{assessment.solana.authorityHistoryNote&&<p>{assessment.solana.authorityHistoryNote}</p>}{assessment.solana.authorityEvents.slice(0,5).map((event) => <DataRow key={`${event.signature}-${event.instruction}`} label={`${event.instruction}${event.authorityType ? ` · ${event.authorityType}` : ""}`} value={`${event.newAuthority ?? "—"} · ${event.signature.slice(0,8)}…`}/>)}</section>}
                  {assessment.policyViolations?.length > 0 && <section className="limitations-card"><h3><ShieldAlert size={16}/> Configured policy conditions</h3>{assessment.policyViolations.map((line, i) => <p key={i}>{line}</p>)}</section>}
                  {assessment.nextEvidenceNeeded?.length ? <section className="limitations-card"><h3><FileSearch size={16}/> Evidence that would strengthen this conclusion</h3>{assessment.nextEvidenceNeeded.map((line,i)=><p key={i}>{line}</p>)}</section> : null}
                  {assessment.limitations.length > 0 && <section className="limitations-card"><h3><CircleAlert size={16}/> Data gaps & limitations</h3>{assessment.limitations.map((line, i) => <p key={i}>{line}</p>)}</section>}
                </>
              ) : (
                <section className="evidence-list">
                  <div className="evidence-intro"><div><h3>Evidence register</h3><p>Findings include source, endpoint, observed value and interpretation where available.</p></div><span>{assessment.evidence.length} RECORDS</span></div>
                  {assessment.evidence.map((entry) => <EvidenceRow key={entry.id} entry={entry}/>)}
                </section>
              )}

              <div className="report-footer"><span>Assessment ID: {assessment.id} · Confidence: {assessment.confidence} · Coverage: {assessment.dataQuality?.coverage ?? 0}%</span><button onClick={() => {
                const blob = new Blob([JSON.stringify(assessment, null, 2)], { type: "application/json" });
                const url = URL.createObjectURL(blob); const a = document.createElement("a");
                a.href = url; a.download = `jasnyx-assessment-${assessment.mintAddress.slice(0, 8)}.json`; a.click(); URL.revokeObjectURL(url);
              }}>Export evidence report <ArrowDownRight size={14}/></button></div>
            </>
          )}

          {!loading && assessment && <TrustWorkspace assessment={assessment} previousAssessment={previousAssessment}/>}

          {!loading && !assessment && (
            <div className="empty-state">
              <div className="empty-art"><div className="orbit orbit-one"/><div className="orbit orbit-two"/><div className="empty-shield"><ShieldCheck size={34}/></div></div>
              <h2>Your research workspace</h2><p>Enter a Solana token mint above to begin. The agent will gather market data, verify the on-chain mint and explain the signals it finds.</p>
              <div className="empty-features"><span><CheckCircle2 size={15}/> Market intelligence</span><span><CheckCircle2 size={15}/> Mint verification</span><span><CheckCircle2 size={15}/> Evidence trail</span></div>
            </div>
          )}

          <section className="history-section">
            <div className="history-heading"><div><h3><History size={16}/> Recent research</h3><p>Saved in this browser · no database account required</p></div>{history.length > 0 && <button onClick={clearHistory}>Clear history</button>}</div>
            {history.length === 0 ? <div className="history-empty">Your completed assessments will appear here.</div> : history.slice(0, 5).map((entry) => <button className="history-row" key={entry.id} onClick={() => openHistory(entry)}><span className="history-token"><Fingerprint size={16}/></span><span className="history-main"><b>{entry.market?.name || shortAddress(entry.mintAddress)}</b><small>{entry.market?.symbol || shortAddress(entry.mintAddress)} · {dateLabel(entry.assessedAt)}</small></span><span className={`history-status ${entry.riskLevel}`}>{entry.riskLevel}</span><ArrowUpRight size={15}/></button>)}
          </section>

          <footer className="main-footer"><span>© 2026 JASNYX · MARKET INTEGRITY AGENT</span><span>Market data provided by <a href="https://www.coingecko.com/" target="_blank" rel="noreferrer">CoinGecko</a> · Solana + EVM + 8 additional networks</span></footer>
          </>}
        </div>
      </section>
    </main>
  );
}

function Metric({ label, value, icon }: { label: string; value: string; icon: ReactNode }) {
  return <div className="metric-card"><div className="metric-top"><span>{label}</span>{icon}</div><strong>{value}</strong></div>;
}
function DataRow({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return <div className="data-row"><span>{label}</span><b className={tone || ""}>{value}</b></div>;
}
function EvidenceRow({ entry }: { entry: EvidenceItem }) {
  return <div className="evidence-row"><div className={`evidence-symbol ${entry.category}`}>{entry.category === "solana" ? <Fingerprint size={17}/> : entry.category === "liquidity" ? <Layers3 size={17}/> : <Activity size={17}/>}</div><div className="evidence-body"><div className="evidence-title"><b>{entry.title}</b><span className={severityClass(entry.severity)}>{entry.severity}</span></div><p>{entry.detail}</p><div className="evidence-meta"><span>{entry.source}{entry.endpoint ? ` · ${entry.endpoint}` : ""}</span><span>{dateLabel(entry.observedAt)}</span></div></div></div>;
}