"use client";

import { useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { ArrowDownToLine, ExternalLink, Fingerprint, LoaderCircle, Search, ShieldAlert, ShieldCheck } from "lucide-react";
import type { AdditionalChainInvestigation, AdditionalNetworkId } from "../lib/blockchain/adapters/additional";

const NETWORKS: Array<{ id: AdditionalNetworkId; label: string; placeholder: string; note: string; explorer: string }> = [
  { id: "bitcoin", label: "Bitcoin", placeholder: "Bitcoin address (bc1…, 1…, 3…)", note: "UTXO balance and recent address transactions via Esplora.", explorer: "https://mempool.space/address/" },
  { id: "xrpl", label: "XRP Ledger", placeholder: "r… classic address", note: "Validated account state and account transaction history via XRPL JSON-RPC.", explorer: "https://livenet.xrpl.org/accounts/" },
  { id: "tron", label: "TRON", placeholder: "T… TRON address", note: "TRX and returned TRC-20 balances plus recent account transactions via TronGrid.", explorer: "https://tronscan.org/#/address/" },
  { id: "ton", label: "TON", placeholder: "TON friendly or raw address", note: "TON balance and recent transactions via TON Center.", explorer: "https://tonscan.org/address/" },
  { id: "sui", label: "Sui", placeholder: "0x… 32-byte address", note: "Coin balances and recent transactions via Sui JSON-RPC.", explorer: "https://suiscan.xyz/mainnet/account/" },
  { id: "aptos", label: "Aptos", placeholder: "0x… Aptos account", note: "Account state, legacy CoinStore resources and recent account transactions via Aptos REST.", explorer: "https://explorer.aptoslabs.com/account/" },
  { id: "near", label: "NEAR", placeholder: "name.near or implicit account ID", note: "Account state via NEAR RPC; transaction history requires optional NEARBlocks indexing.", explorer: "https://nearblocks.io/address/" },
  { id: "cosmos", label: "Cosmos ecosystem", placeholder: "Chain-specific bech32 address", note: "Requires COSMOS_REST_URL for a specific Cosmos SDK chain.", explorer: "https://www.mintscan.io/" },
];

function saveReport(result: AdditionalChainInvestigation) {
  const blob = new Blob([JSON.stringify(result, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `jasnyx-${result.network}-blockchain-investigation-${result.address.slice(0, 10)}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
}
function short(value: string) { return value.length > 26 ? `${value.slice(0, 12)}…${value.slice(-9)}` : value; }
const GOLDRUSH_NETWORKS = [
  { id: "eth", label: "Ethereum" }, { id: "base", label: "Base" }, { id: "bsc", label: "BNB Chain" },
  { id: "polygon_pos", label: "Polygon" }, { id: "arbitrum", label: "Arbitrum" },
  { id: "optimism", label: "Optimism" }, { id: "avax", label: "Avalanche" },
] as const;
type GoldRushResult = { status: string; source: string; chain: string; records: any[]; returned: number; currentPage: number | null; nextCursor: string | null; resumable: boolean; coverage: string; limitations?: string[] };

export default function BlockchainIntelligence() {
  const [network, setNetwork] = useState<AdditionalNetworkId>("bitcoin");
  const [address, setAddress] = useState("");
  const [result, setResult] = useState<AdditionalChainInvestigation | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [goldRushNetwork, setGoldRushNetwork] = useState<(typeof GOLDRUSH_NETWORKS)[number]["id"]>("base");
  const [goldRushAddress, setGoldRushAddress] = useState("");
  const [goldRushResult, setGoldRushResult] = useState<GoldRushResult | null>(null);
  const [goldRushLoading, setGoldRushLoading] = useState(false);
  const [goldRushError, setGoldRushError] = useState("");
  const selected = NETWORKS.find(item => item.id === network)!;

  async function testGoldRush(cursor?: string) {
    setGoldRushLoading(true); setGoldRushError("");
    try {
      const response = await fetch("/api/advanced-intelligence", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "history", network: goldRushNetwork, address: goldRushAddress.trim(), limit: 100, ...(cursor ? { cursor } : {}) }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "GoldRush history request failed.");
      setGoldRushResult(payload.result as GoldRushResult);
    } catch (cause) {
      setGoldRushError(cause instanceof Error ? cause.message : "GoldRush history request failed.");
    } finally { setGoldRushLoading(false); }
  }

  async function investigate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setResult(null);
    setLoading(true);
    try {
      const response = await fetch("/api/blockchain-intelligence", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ network, address: address.trim() }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Blockchain investigation failed.");
      setResult(payload.investigation as AdditionalChainInvestigation);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Blockchain investigation failed.");
    } finally { setLoading(false); }
  }

  return <section className="wallet-intel blockchain-intel">
    <div className="wallet-intel-heading">
      <div><div className="eyebrow"><Fingerprint size={13}/> MULTI-CHAIN PUBLIC EVIDENCE</div><h2>Blockchain Intelligence</h2>
        <p>Investigate public addresses across the Phase 2 and Phase 3 networks using native RPC or indexed data sources.</p></div>
      <div className="wallet-readonly"><ShieldCheck size={17}/> READ ONLY</div>
    </div>
    <div className="wallet-search-card">
      <div className="wallet-search-title"><div className="section-icon"><Search size={18}/></div><div><h3>Investigate a public address</h3><p>Each network uses its own native address and evidence model.</p></div></div>
      <form className="wallet-search-form" onSubmit={investigate}>
        <label>Network<select value={network} onChange={(event: ChangeEvent<HTMLSelectElement>) => { setNetwork(event.target.value as AdditionalNetworkId); setResult(null); setError(""); }}>
          {NETWORKS.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select></label>
        <label className="wallet-address-field">Public address<input value={address} onChange={(event: ChangeEvent<HTMLInputElement>) => setAddress(event.target.value)} placeholder={selected.placeholder} autoComplete="off" spellCheck={false}/></label>
        <button type="submit" disabled={loading || !address.trim()}>{loading ? <><LoaderCircle className="spin" size={16}/> Investigating</> : <><Search size={16}/> Investigate <ExternalLink size={14}/></>}</button>
      </form>
      <div className="wallet-network-note"><span><i/> {selected.note}</span><span><i/> Maximum 25 recent transaction records</span><span><i/> No wallet connection or private keys required</span></div>
      {error && <div className="error-banner"><ShieldAlert size={16}/><span>{error}</span></div>}
    </div>
    {loading && <div className="loading-panel"><div className="loader-orbit"><LoaderCircle size={28}/></div><h3>Retrieving on-chain evidence</h3><p>Querying the selected network's configured public data endpoint.</p></div>}
    {!loading && result && <>
      <div className="wallet-result-head">
        <div><div className="eyebrow">{selected.label.toUpperCase()}{result.networkContext ? ` · ${result.networkContext}` : ""} · BLOCKCHAIN INTELLIGENCE</div><h3>{short(result.address)}</h3>
          <p><a href={`${selected.explorer}${encodeURIComponent(result.address)}`} target="_blank" rel="noreferrer">Open in explorer <ExternalLink size={13}/></a> · Observed {new Date(result.observedAt).toLocaleString()}</p></div>
        <button className="wallet-export" onClick={() => saveReport(result)}><ArrowDownToLine size={15}/> Export evidence</button>
      </div>
      <div className="wallet-result-grid">
        <section className="data-card">
          <div className="card-heading"><div><h3>Account state</h3><p>{result.account.source}</p></div><span className="source-tag">{result.account.status.toUpperCase()}</span></div>
          <div className="data-row"><span>Account observed</span><b>{result.account.exists === null ? "Unknown" : result.account.exists ? "Yes" : "No activity/account record returned"}</b></div>
          <div className="data-row"><span>Native balance</span><b>{result.account.nativeBalance === null ? "Unavailable" : `${result.account.nativeBalance} ${result.account.nativeAsset ?? ""}`}</b></div>
          <div className="data-row"><span>Sequence / nonce</span><b>{result.account.sequenceOrNonce ?? "Not applicable / unavailable"}</b></div>
          {result.account.reason && <p className="muted-copy">{result.account.reason}</p>}
          <details className="evidence-details"><summary>Inspect raw account response</summary><pre>{JSON.stringify(result.account.raw, null, 2)}</pre></details>
        </section>
        <section className="data-card">
          <div className="card-heading"><div><h3>Asset balances</h3><p>Native and supported token/coin rows</p></div><span className="source-tag">{result.assets.rows.length} ROWS</span></div>
          {result.assets.rows.length ? result.assets.rows.map((asset, index) => <div className="data-row" key={`${asset.assetId}-${index}`}><span><b>{asset.symbol ?? asset.assetId}</b><small>{asset.assetId}</small></span><b>{asset.balance ?? "Unavailable"}</b></div>) : <p className="muted-copy">{result.assets.reason ?? "No asset rows returned."}</p>}
          {result.assets.reason && <p className="muted-copy">{result.assets.reason}</p>}
        </section>
      </div>
      <section className="data-card">
        <div className="card-heading"><div><h3>Recent transactions</h3><p>Native transaction identifiers are preserved.</p></div><span className="source-tag">{result.transactions.returned} RETURNED</span></div>
        {result.transactions.rows.length ? <div className="blockchain-tx-list">{result.transactions.rows.map(tx => <div className="blockchain-tx-row" key={tx.id}>
          <div><b>{short(tx.id)}</b><small>{tx.heightOrBlock === null ? "Block / height unavailable" : `Block / height ${tx.heightOrBlock}`} · {tx.timestamp ? new Date(tx.timestamp).toLocaleString() : "Timestamp unavailable"}</small></div>
          <span>{tx.success === null ? "Status unknown" : tx.success ? "Successful" : "Failed"}</span>
        </div>)}</div> : <p className="muted-copy">{result.transactions.reason ?? "No transaction rows returned. This is not proof of no activity."}</p>}
        {result.transactions.returned >= result.transactions.sampleCap && <p className="muted-copy">The transaction sample may be capped at {result.transactions.sampleCap} rows. Completeness is not established.</p>}
      </section>
      <section className="data-card">
        <div className="card-heading"><div><h3>Capability assessment</h3><p>Coverage is evaluated separately for each capability.</p></div></div>
        {result.capabilities.map(capability => <div className="data-row" key={capability.id}><span><b>{capability.label}</b><small>{capability.detail}</small></span><b>{capability.status.replace(/_/g, " ").toUpperCase()}</b></div>)}
      </section>
      <section className="data-card">
        <div className="card-heading"><div><h3>Evidence limitations</h3><p>What this investigation does not establish.</p></div></div>
        {result.limitations.map((limitation, index) => <p className="muted-copy" key={index}>• {limitation}</p>)}
        {result.network === "near" && <p className="muted-copy">Powered by <a href="https://nearblocks.io/" target="_blank" rel="noreferrer">NearBlocks.io APIs</a>.</p>}
      </section>
    </>}
    <section className="wallet-search-card" style={{marginTop:24}}>
      <div className="wallet-search-title"><div className="section-icon"><Search size={18}/></div><div><h3>GoldRush EVM history verification</h3><p>Live Transactions V3 request using the configured GoldRush API key. This tests indexed address history only, not token security assessment.</p></div></div>
      <form className="wallet-search-form" onSubmit={event=>{event.preventDefault();void testGoldRush();}}>
        <label>GoldRush network<select value={goldRushNetwork} onChange={event=>{setGoldRushNetwork(event.target.value as typeof goldRushNetwork);setGoldRushResult(null);}}>{GOLDRUSH_NETWORKS.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
        <label className="wallet-address-field">Public EVM address<input value={goldRushAddress} onChange={event=>setGoldRushAddress(event.target.value)} placeholder="0x… (40 hexadecimal characters)" autoComplete="off" spellCheck={false}/></label>
        <button type="submit" disabled={goldRushLoading||!goldRushAddress.trim()}>{goldRushLoading?<><LoaderCircle className="spin" size={16}/> Testing GoldRush</>:<><Search size={16}/> Test EVM history</>}</button>
      </form>
      {goldRushError&&<div className="error-banner"><ShieldAlert size={16}/><span>{goldRushError}</span></div>}
      {goldRushResult&&<div className="data-card" style={{marginTop:14}}>
        <div className="card-heading"><div><h3>{goldRushResult.source}</h3><p>{goldRushResult.chain} · page {goldRushResult.currentPage??"latest"} · {goldRushResult.coverage}</p></div><span className="source-tag">{goldRushResult.status.toUpperCase()}</span></div>
        <div className="data-row"><span>Transactions returned</span><b>{goldRushResult.returned}</b></div>
        <div className="data-row"><span>Older page available</span><b>{goldRushResult.resumable?"Yes":"No / provider cursor exhausted"}</b></div>
        {goldRushResult.records.slice(0,10).map((tx,index)=><div className="data-row" key={tx.tx_hash??tx.txHash??`${tx.block_height}-${index}`}><span><b>{short(String(tx.tx_hash??tx.txHash??tx.hash??"Transaction ID unavailable"))}</b><small>{tx.block_height??tx.block_height??"Block unavailable"} · {tx.block_signed_at??tx.timestamp??"Timestamp unavailable"}</small></span><b>{tx.successful===false?"Failed":tx.successful===true?"Successful":"Status unknown"}</b></div>)}
        {goldRushResult.resumable&&goldRushResult.nextCursor&&<button className="wallet-open-asset" type="button" disabled={goldRushLoading} onClick={()=>void testGoldRush(goldRushResult.nextCursor!)}>Load older GoldRush page</button>}
        {(goldRushResult.limitations??[]).map((item,index)=><p className="muted-copy" key={index}>{item}</p>)}
        <p className="muted-copy">A successful response proves that this request returned provider-indexed transaction-history data for the selected address and chain. It does not establish complete lifetime indexing, EVM contract security, token risk coverage or wallet ownership.</p>
      </div>}
    </section>
  </section>;
}
