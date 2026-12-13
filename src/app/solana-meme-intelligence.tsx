"use client";

import { useMemo, useState } from "react";
import type { FormEvent } from "react";
import { Activity, AlertTriangle, ArrowDownToLine, ExternalLink, Filter, LoaderCircle, Search, ShieldAlert, Wallet } from "lucide-react";

type Pool = {
  poolAddress: string | null; poolId: string | null; dexId: string; dexName: string; createdAt: string | null;
  ageHours: number | null; name: string; symbol: string | null; mint: string | null; quoteMint: string | null;
  priceUsd: number | null; liquidityUsd: number | null; volume24hUsd: number | null; buys24h: number | null;
  sells24h: number | null; transactions24h: number | null; turnover24h: number | null; priceChange24hPct: number | null; coingeckoGtScore?: number | null;
  lifecycle: "active" | "declining" | "inactive" | "uncertain"; metadataStatus: string; source: string;
  jupiter?: { status: string; isVerified: boolean | null; organicScore: number | null; organicScoreLabel: string | null; holderCount: number | null; numTraders24h: number | null; numOrganicBuyers24h: number | null; numBuys24h: number | null; numSells24h: number | null; topHoldersPercentage: number | null; mintAuthorityDisabled: boolean | null; freezeAuthorityDisabled: boolean | null; suspiciousFlag: boolean | null; tokenProgram: string | null; firstPoolCreatedAt: string | null; raw: unknown };
  jupiterSource?: string;
};
type Result = { observedAt: string; endpoint: string; source?: string; providerStatus?: { coingecko: string; jupiter: string }; trace?: Array<{provider:string;endpoint:string;status:string;latencyMs:number|null;returned:number}>; records: Pool[]; returned: number; limitations: string[]; filters: Record<string, unknown> };
type PoolSnapshot = { mint: string; name: string; symbol: string | null; observedAt: string; liquidityUsd: number | null; volume24hUsd: number | null; transactions24h: number | null; poolAddress: string | null };
const SNAPSHOT_KEY = "jasnyx.solanaMemePoolSnapshots.v1";
function persistSnapshots(records: Pool[], observedAt: string): PoolSnapshot[] {
  try {
    const existing = JSON.parse(localStorage.getItem(SNAPSHOT_KEY) || "[]") as PoolSnapshot[];
    const cutoff = Date.now() - 90 * 24 * 60 * 60 * 1000;
    const retained = existing.filter(item => Date.parse(item.observedAt) >= cutoff);
    const added = records.filter(item => item.mint).map(item => ({ mint: item.mint!, name: item.name, symbol: item.symbol, observedAt, liquidityUsd: item.liquidityUsd, volume24hUsd: item.volume24hUsd, transactions24h: item.transactions24h, poolAddress: item.poolAddress }));
    const merged = [...retained, ...added].slice(-5000);
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(merged));
    return merged;
  } catch { return []; }
}
function screeningFlags(pool: Pool): string[] {
  const flags: string[] = [];
  if (pool.liquidityUsd !== null && pool.liquidityUsd < 1_000) flags.push("Thin reported liquidity: below $1,000.");
  if (pool.turnover24h !== null && pool.turnover24h >= 5 && pool.jupiter?.numTraders24h !== null && pool.jupiter?.numTraders24h !== undefined && pool.jupiter.numTraders24h < 500) flags.push("High turnover with limited Jupiter-reported trader breadth; investigate possible artificial activity.");
  if (pool.jupiter?.topHoldersPercentage !== null && pool.jupiter?.topHoldersPercentage !== undefined && pool.jupiter.topHoldersPercentage >= 50) flags.push("High Jupiter-reported top-holder concentration (50% or more).");
  if (pool.jupiter?.suspiciousFlag === true) flags.push("Jupiter returned its suspicious-token flag.");
  if (pool.jupiter?.numTraders24h === null || pool.jupiter?.numTraders24h === undefined) flags.push("Trader breadth unavailable; artificial-activity screening is incomplete.");
  if (!flags.length) flags.push("No configured screening flag triggered from the returned fields; this is not a safety clearance.");
  return flags;
}
const money = (n: number | null) => n === null ? "Unavailable" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: n > 1_000_000 ? "compact" : "standard", maximumFractionDigits: n < 1 ? 6 : 2 }).format(n);
const compact = (n: number | null) => n === null ? "—" : new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);
const age = (n: number | null) => n === null ? "Unknown" : n < 24 ? `${n.toFixed(1)}h` : `${(n / 24).toFixed(1)}d`;

export default function SolanaMemeIntelligence({ onInvestigateToken }: { onInvestigateToken: (mint: string) => void }) {
  const [dexes, setDexes] = useState<string[]>(["pumpswap", "raydium", "orca", "meteora"]);
  const [ageHours, setAgeHours] = useState("720");
  const [liquidity, setLiquidity] = useState("100");
  const [minVolume, setMinVolume] = useState("0");
  const [minTransactions, setMinTransactions] = useState("0");
  const [minTraders, setMinTraders] = useState("0");
  const [sort, setSort] = useState("h24_volume_usd_desc");
  const [page, setPage] = useState(1);
  const [minTurnover, setMinTurnover] = useState("0");
  const [hideDust, setHideDust] = useState(true);
  const [result, setResult] = useState<Result | null>(null);
  const [selected, setSelected] = useState<Pool | null>(null);
  const [selectedHistory, setSelectedHistory] = useState<PoolSnapshot[]>([]);
  const [graveyardHistory, setGraveyardHistory] = useState<PoolSnapshot[]>([]);
  const [recentLaunches, setRecentLaunches] = useState<any[]>([]);
  const [recentObservedAt, setRecentObservedAt] = useState<string | null>(null);
  const [recentLoading, setRecentLoading] = useState(false);
  const [recentError, setRecentError] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [mint, setMint] = useState("");
  const [amount, setAmount] = useState("");
  const [quote, setQuote] = useState<any>(null);
  const [quoteError, setQuoteError] = useState("");
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [capacity, setCapacity] = useState<any>(null);
  const [capacityLoading, setCapacityLoading] = useState(false);
  const [capacityError, setCapacityError] = useState("");

  const visible = useMemo(() => (result?.records || []).filter(pool => {
    if (hideDust && pool.liquidityUsd !== null && pool.liquidityUsd < 100) return false;
    
    if (minTurnover !== "0" && (pool.turnover24h === null || pool.turnover24h < Number(minTurnover))) return false;
    return true;
  }), [result, hideDust, minTurnover]);

  const graveyardCandidates = useMemo(() => {
    const grouped = new Map<string, PoolSnapshot[]>();
    for (const snapshot of graveyardHistory) {
      const rows = grouped.get(snapshot.mint) || [];
      rows.push(snapshot); grouped.set(snapshot.mint, rows);
    }
    return [...grouped.values()].map(rows => rows.sort((a,b)=>Date.parse(a.observedAt)-Date.parse(b.observedAt)))
      .filter(rows => rows.length >= 2 && (Date.parse(rows[rows.length-1].observedAt)-Date.parse(rows[0].observedAt)) >= 7*24*60*60*1000
        && rows[rows.length-1].transactions24h === 0 && (rows[rows.length-1].liquidityUsd ?? 100) < 100)
      .map(rows => ({ ...rows[rows.length-1], observations: rows.length, spanDays: (Date.parse(rows[rows.length-1].observedAt)-Date.parse(rows[0].observedAt))/86400000 }));
  }, [graveyardHistory]);
  async function discover(event?: FormEvent, requestedPage = page) {
    event?.preventDefault();
    setLoading(true); setError(""); setResult(null); setSelected(null);
    try {
      const params = new URLSearchParams({ dexes: dexes.join(","), ageHours, minLiquidity: hideDust ? String(Math.max(100, Number(liquidity))) : liquidity, minVolume, minTransactions, minTraders, sort, page: String(requestedPage) });
      const response = await fetch(`/api/solana-meme-discovery?${params}`, { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Pool discovery failed.");
      setResult(payload);
      setGraveyardHistory(persistSnapshots(payload.records || [], payload.observedAt));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Pool discovery failed."); }
    finally { setLoading(false); }
  }
  async function getQuote(event: FormEvent) {
    event.preventDefault(); setQuote(null); setQuoteError(""); setQuoteLoading(true);
    try {
      const response = await fetch("/api/solana-exit-quote", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mint: mint.trim(), amount: amount.trim() }) });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Quote unavailable.");
      setQuote(payload);
    } catch (cause) { setQuoteError(cause instanceof Error ? cause.message : "Quote unavailable."); }
    finally { setQuoteLoading(false); }
  }
  async function loadRecentLaunches() {
    setRecentLoading(true); setRecentError("");
    try {
      const response = await fetch("/api/solana-recent-launches", { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Recent launch feed unavailable.");
      setRecentLaunches(payload.records || []); setRecentObservedAt(payload.observedAt || null);
    } catch (cause) { setRecentError(cause instanceof Error ? cause.message : "Recent launch feed unavailable."); }
    finally { setRecentLoading(false); }
  }
  async function estimateCapacity() {
    setCapacity(null); setCapacityError(""); setCapacityLoading(true);
    try {
      const response = await fetch("/api/solana-exit-capacity", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mint: mint.trim(), maxAmount: amount.trim() }) });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Exit capacity estimate failed.");
      setCapacity(payload);
    } catch (cause) { setCapacityError(cause instanceof Error ? cause.message : "Exit capacity estimate failed."); }
    finally { setCapacityLoading(false); }
  }
  function toggleDex(value: string) { setDexes(old => old.includes(value) ? old.filter(x => x !== value) : [...old, value]); }
  function exportJson() {
    if (!result) return;
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob); const a = document.createElement("a");
    a.href = url; a.download = "jasnyx-solana-meme-pool-research.json"; a.click(); URL.revokeObjectURL(url);
  }

  return <section className="meme-intel">
    <div className="wallet-intel-heading">
      <div><div className="eyebrow"><Activity size={13}/> SOLANA MEME & LAUNCHPAD INTELLIGENCE</div><h2>Token & Pool Radar</h2>
      <p>Discover meme coins and ecosystem launchpad pools, inspect market integrity and test exit liquidity.</p></div>
      <div className="wallet-readonly"><ShieldAlert size={16}/> READ-ONLY RESEARCH</div>
    </div>
    <div className="meme-filter-panel">
      <div className="meme-panel-title"><Filter size={17}/><div><h3>Combined discovery filters</h3><p>Filters apply together to the returned CoinGecko pool sample.</p></div></div>
      <form onSubmit={event=>{setPage(1);void discover(event,1);}}>
        <div className="meme-filter-grid">
          <label>DEX venues<div className="meme-chip-row">{[["pumpswap","PumpSwap"],["raydium","Raydium"],["orca","Orca"],["meteora","Meteora"]].map(([id,label])=><button type="button" key={id} className={`meme-chip ${dexes.includes(id)?"selected":""}`} onClick={()=>toggleDex(id)}>{label}</button>)}</div></label>
          <label>Pool age<select value={ageHours} onChange={e=>setAgeHours(e.target.value)}><option value="24">24 hours</option><option value="168">7 days</option><option value="720">30 days</option><option value="0">Any age</option></select></label>
          <label>Minimum liquidity<select value={liquidity} onChange={e=>setLiquidity(e.target.value)}><option value="0">Any liquidity (include dust)</option><option value="100">$100+</option><option value="1000">$1,000+</option><option value="10000">$10,000+</option><option value="50000">$50,000+</option><option value="100000">$100,000+</option></select></label>
          <label>Minimum 24h volume<select value={minVolume} onChange={e=>setMinVolume(e.target.value)}><option value="0">Any volume</option><option value="1000">$1,000+</option><option value="10000">$10,000+</option><option value="100000">$100,000+</option></select></label>
          <label>Minimum Jupiter-reported 24h traders<select value={minTraders} onChange={e=>setMinTraders(e.target.value)}><option value="0">Any / not applied</option><option value="100">100+</option><option value="500">500+</option><option value="1000">1,000+</option></select></label>
          <label>Sort results<select value={sort} onChange={e=>setSort(e.target.value)}><option value="h24_volume_usd_desc">24h volume</option><option value="h24_tx_count_desc">Transaction count</option><option value="pool_created_at_desc">Newest pools</option><option value="m5_trending">5m trending</option><option value="h24_trending">24h trending</option></select></label>
          <label>Minimum 24h transactions<select value={minTransactions} onChange={e=>setMinTransactions(e.target.value)}><option value="0">Any transaction count</option><option value="100">100+</option><option value="500">500+</option><option value="1000">1,000+</option></select></label>
          <label>Minimum turnover<select value={minTurnover} onChange={e=>setMinTurnover(e.target.value)}><option value="0">Any turnover</option><option value="1">1x+</option><option value="5">5x+</option><option value="10">10x+</option></select></label>
        </div>
        <div className="meme-actions"><label className="meme-check"><input type="checkbox" checked={hideDust} onChange={e=>setHideDust(e.target.checked)}/> Hide pools below $100</label><button className="primary-button" type="submit" disabled={loading || dexes.length===0}>{loading?<LoaderCircle className="spin" size={16}/>:<Search size={16}/>} Discover pools</button></div>
        <p className="meme-inline-warning">Jupiter-reported distinct trader counts are shown separately from CoinGecko transaction counts. If Jupiter enrichment is unavailable, trader counts remain unavailable and trader filters cannot be satisfied.</p>
      </form>
    </div>
    <div className="meme-filter-panel">
      <div className="meme-panel-title"><Activity size={17}/><div><h3>Recent first-pool launches</h3><p>Jupiter's recent feed is ordered by when a token's first liquidity pool was created.</p></div></div>
      <div className="meme-actions"><span className="meme-note">{recentObservedAt ? `Observed ${new Date(recentObservedAt).toLocaleString()}` : "No recent-launch scan loaded yet."}</span><button className="primary-button" onClick={loadRecentLaunches} disabled={recentLoading}>{recentLoading?<LoaderCircle size={15} className="spin"/>:<Search size={15}/>} Load recent launches</button></div>
      {recentError && <p className="meme-inline-warning">{recentError}</p>}
      {recentLaunches.length>0 && <div className="meme-table-wrap"><table className="meme-table"><thead><tr><th>Token</th><th>First pool</th><th>Organic score</th><th>24h traders</th><th>Liquidity</th><th>Jupiter verification</th></tr></thead><tbody>{recentLaunches.map((item:any)=><tr key={item.mint} onClick={()=>{setMint(item.mint || "");setSelected(null);}}><td><b>{item.name || "Unknown"}</b><small>{item.symbol || "—"} · {item.mint ? `${item.mint.slice(0,8)}…${item.mint.slice(-5)}` : "Mint unavailable"}</small></td><td>{item.firstPool?.createdAt ? new Date(item.firstPool.createdAt).toLocaleString() : "Unavailable"}</td><td>{item.organicScore===null?"—":Number(item.organicScore).toFixed(1)}</td><td>{item.stats24h?.numTraders ?? "—"}</td><td>{money(item.liquidityUsd===null || item.liquidityUsd===undefined ? null : Number(item.liquidityUsd))}</td><td>{item.isVerified===true?"Verified":item.isVerified===false?"Not verified":"Unknown"}</td></tr>)}</tbody></table></div>}
      <p className="meme-inline-warning">A recent first-pool record is not proof of launchpad origin or safety. Verify the mint address; symbols are not unique identifiers.</p>
    </div>
    {error && <div className="meme-error"><AlertTriangle size={16}/>{error}</div>}
    {result && <>
      <div className="meme-result-head"><div><h3>{visible.length} matching pool records</h3><p>Observed {new Date(result.observedAt).toLocaleString()} · Source: {result.records[0]?.source || "CoinGecko Onchain"}</p></div><button className="secondary-button" onClick={exportJson}><ArrowDownToLine size={15}/> Export evidence</button></div>
      <details className="meme-api-trace"><summary><Activity size={13}/> API Trace · {result.source || "CoinGecko Onchain"} · {result.returned} records</summary><code>{result.endpoint}</code>{result.trace?.map((item,i)=><small key={i}>{item.provider}: {item.status} · {item.latencyMs===null?"latency unavailable":`${item.latencyMs} ms`} · {item.returned} records · {item.endpoint}</small>)}<small>Observed at {new Date(result.observedAt).toISOString()} · Server-side requests · API credentials are not exposed to the browser.</small></details>
      <div className="meme-table-wrap"><table className="meme-table"><thead><tr><th>Token / pool</th><th>DEX</th><th>Age</th><th>Liquidity</th><th>24h volume</th><th>Txns</th><th>Jupiter traders</th><th>Jupiter organic</th><th>GT Score</th><th>Turnover</th><th>Lifecycle</th></tr></thead><tbody>
        {visible.map((pool,i)=><tr key={pool.poolAddress || pool.poolId || i} onClick={()=>{setSelected(pool);setMint(pool.mint || "");try{const all=JSON.parse(localStorage.getItem(SNAPSHOT_KEY)||"[]") as PoolSnapshot[];setSelectedHistory(all.filter(item=>item.mint===pool.mint).sort((a,b)=>Date.parse(a.observedAt)-Date.parse(b.observedAt)));}catch{setSelectedHistory([]);}}} className={selected===pool?"active":""}>
          <td><b>{pool.name}</b><small>{pool.symbol || "Unknown symbol"} · {pool.mint ? `${pool.mint.slice(0,6)}…${pool.mint.slice(-5)}` : "Mint unavailable"}</small></td>
          <td>{pool.dexName}</td><td>{age(pool.ageHours)}</td><td>{money(pool.liquidityUsd)}</td><td>{money(pool.volume24hUsd)}</td><td>{compact(pool.transactions24h)}</td><td>{compact(pool.jupiter?.numTraders24h ?? null)}</td><td>{pool.jupiter?.organicScore===null||pool.jupiter?.organicScore===undefined?"—":pool.jupiter.organicScore.toFixed(1)}</td><td>{pool.coingeckoGtScore===null||pool.coingeckoGtScore===undefined?"—":pool.coingeckoGtScore.toFixed(1)}</td><td>{pool.turnover24h===null?"—":`${pool.turnover24h.toFixed(2)}x`}</td>
          <td><span className={`meme-status ${pool.lifecycle}`}>{pool.lifecycle}</span></td>
        </tr>)}
        {!visible.length && <tr><td colSpan={11}>No matching records. Relax filters or select additional DEX venues.</td></tr>}
      </tbody></table></div>
      <div className="meme-pagination"><button className="secondary-button" disabled={page<=1 || loading} onClick={()=>{const next=Math.max(1,page-1);setPage(next);void discover(undefined,next);}}>Previous</button><span>Page {page} · up to 20 provider rows</span><button className="secondary-button" disabled={result.records.length<20 || page>=10 || loading} onClick={()=>{const next=Math.min(10,page+1);setPage(next);void discover(undefined,next);}}>Next</button></div>
      {selected && <div className="meme-detail">
        <div className="meme-panel-title"><div><h3>{selected.name} {selected.symbol ? `(${selected.symbol})` : ""}</h3><p>{selected.dexName} · current pool venue (not proof of launchpad origin)</p></div><button className="secondary-button" onClick={()=>setSelected(null)}>Close</button></div>
        <div className="meme-detail-grid">
          <div><small>Mint address</small><b className="mono">{selected.mint || "Unavailable"}</b></div><div><small>Pool address</small><b className="mono">{selected.poolAddress || "Unavailable"}</b></div>
          <div><small>Pool created</small><b>{selected.createdAt ? new Date(selected.createdAt).toLocaleString() : "Timestamp unavailable"}</b></div>
          <div><small>Token metadata</small><b>{selected.metadataStatus === "provider_metadata_available" ? "Provider metadata returned" : "Mint available; metadata missing"}</b></div>
          <div><small>24h buys / sells</small><b>{selected.buys24h ?? "Unavailable"} / {selected.sells24h ?? "Unavailable"}</b></div>
          <div><small>Jupiter verification</small><b>{selected.jupiter?.isVerified === true ? "Verified by Jupiter" : selected.jupiter?.isVerified === false ? "Not verified by Jupiter" : "Not returned — delisting not established"}</b></div>
          <div><small>CoinGecko GT Score</small><b>{selected.coingeckoGtScore === null || selected.coingeckoGtScore === undefined ? "Not returned" : selected.coingeckoGtScore.toFixed(1)}</b></div>
          <div><small>Jupiter Organic Score</small><b>{selected.jupiter?.organicScore === null || selected.jupiter?.organicScore === undefined ? "Unavailable" : `${selected.jupiter.organicScore.toFixed(2)} (${selected.jupiter.organicScoreLabel || "label unavailable"})`}</b></div>
          <div><small>Jupiter 24h traders</small><b>{selected.jupiter?.numTraders24h ?? "Unavailable"}</b></div>
          <div><small>Jupiter top-holder share</small><b>{selected.jupiter?.topHoldersPercentage === null || selected.jupiter?.topHoldersPercentage === undefined ? "Unavailable" : `${selected.jupiter.topHoldersPercentage.toFixed(2)}%`}</b></div>
          <div><small>Mint authority disabled</small><b>{selected.jupiter?.mintAuthorityDisabled === null || selected.jupiter?.mintAuthorityDisabled === undefined ? "Unknown" : selected.jupiter.mintAuthorityDisabled ? "Yes" : "No"}</b></div>
          <div><small>Freeze authority disabled</small><b>{selected.jupiter?.freezeAuthorityDisabled === null || selected.jupiter?.freezeAuthorityDisabled === undefined ? "Unknown" : selected.jupiter.freezeAuthorityDisabled ? "Yes" : "No"}</b></div>
          <div><small>Jupiter suspicious flag</small><b>{selected.jupiter?.suspiciousFlag === true ? "Flagged by Jupiter" : selected.jupiter?.status === "provider_record_returned" ? "No flag returned" : "Unknown"}</b></div>
        </div>
        <div className="meme-history-line"><b>Browser-local observation history:</b> {selectedHistory.length} snapshots over {selectedHistory.length > 1 ? `${((Date.parse(selectedHistory[selectedHistory.length-1].observedAt)-Date.parse(selectedHistory[0].observedAt))/86400000).toFixed(1)} days` : "one observation or less"}.
          {selectedHistory.length > 1 && (() => { const previous=selectedHistory[selectedHistory.length-2]; const current=selectedHistory[selectedHistory.length-1]; const change=(a:number|null,b:number|null)=>a!==null&&b!==null&&b!==0?`${(((a-b)/b)*100).toFixed(1)}%`:"unavailable"; return <span> Latest vs previous scan: liquidity {change(current.liquidityUsd,previous.liquidityUsd)}, volume {change(current.volume24hUsd,previous.volume24hUsd)}, transactions {change(current.transactions24h,previous.transactions24h)}.</span>; })()}
        </div>
        <div className="meme-screening-flags"><b>Jasnyx screening indicators</b><ul>{screeningFlags(selected).map((flag,i)=><li key={i}>{flag}</li>)}</ul><small>These are screening indicators, not proof of wash trading, fraud, maliciousness or safety.</small></div>
        <div className="meme-provider-separation"><b>Provider facts vs Jasnyx analysis</b><p>CoinGecko values (price, reserves, volume, transactions) and Jupiter values (verification, Organic Score, traders, audit flags) are displayed as separate provider observations. Jasnyx lifecycle labels and turnover are derived indicators, not provider scores. A missing Jupiter record is not evidence of delisting.</p></div>
        {selected.mint && <div className="meme-actions"><a className="secondary-button" href={`https://solscan.io/token/${encodeURIComponent(selected.mint)}`} target="_blank" rel="noreferrer"><ExternalLink size={14}/> Open mint explorer</a><button className="secondary-button" onClick={()=>navigator.clipboard.writeText(selected.mint!)}>Copy mint</button><button className="primary-button" onClick={()=>onInvestigateToken(selected.mint!)}><ShieldAlert size={14}/> Run full token security assessment</button></div>}
      </div>}
      <div className="meme-limitations"><b>Evidence limitations</b><ul>{result.limitations.map((item,i)=><li key={i}>{item}</li>)}</ul></div>
    </>}
    <div className="meme-filter-panel">
      <div className="meme-panel-title"><Wallet size={17}/><div><h3>Exit liquidity quote</h3><p>Get a fresh quote for an exact token amount. This does not execute a sale.</p></div></div>
      <form className="meme-quote-form" onSubmit={getQuote}>
        <label>Solana token mint<input value={mint} onChange={e=>setMint(e.target.value)} placeholder="Token mint address" required/></label>
        <label>Token amount to sell<input value={amount} onChange={e=>setAmount(e.target.value)} placeholder="Example: 1000000.5" inputMode="decimal" required/></label>
        <div className="meme-quote-buttons"><button className="primary-button" type="submit" disabled={quoteLoading}>{quoteLoading?<LoaderCircle size={16} className="spin"/>:"Get live sell quote"}</button><button className="secondary-button" type="button" disabled={capacityLoading || !mint.trim() || !amount.trim()} onClick={estimateCapacity}>{capacityLoading?<LoaderCircle size={15} className="spin"/>:"Estimate 1% / 5% / 10% sell capacity"}</button></div>
      </form>
      {quoteError && <p className="meme-inline-warning">{quoteError}</p>}
      {capacityError && <p className="meme-inline-warning">{capacityError}</p>}
      {capacity && <div className="meme-capacity-result"><b>Largest tested sale within price-impact thresholds</b><div className="meme-capacity-grid">{capacity.thresholds.map((item: any)=><div key={item.thresholdPct}><small>{item.thresholdPct}% impact</small><strong>{item.largestTestedAmountRaw ? Number(item.largestTestedAmountRaw)/(10**capacity.decimals) : "No qualifying quote"}</strong><span>{item.estimatedUsdcOut === null ? "Output unavailable" : money(item.estimatedUsdcOut)} estimated USDC</span></div>)}</div><p>Four quote sizes tested. This is the largest sampled amount under each threshold, not a continuous maximum. {capacity.samples.filter((x:any)=>x.status!=="quoted").length} sample(s) unavailable.</p></div>}
      {quote && <div className="meme-quote-result"><div><small>Estimated USDC output</small><strong>{money(quote.output?.uiAmount ?? null)}</strong></div><div><small>Token amount</small><strong>{quote.input?.uiAmount?.toLocaleString() ?? "—"}</strong></div><div><small>Price impact</small><strong>{quote.priceImpactPct === null ? "Not returned" : `${Number(quote.priceImpactPct).toFixed(3)}%`}</strong></div><p>Jupiter v2 · {new Date(quote.observedAt).toLocaleTimeString()} · quote only; no transaction signed.</p></div>}
    </div>
    <div className="meme-detail">
      <div className="meme-panel-title"><div><h3>Local token graveyard watch</h3><p>Only tokens with repeated browser-local observations can qualify as candidates.</p></div><span className="meme-status inactive">{graveyardCandidates.length} candidates</span></div>
      {graveyardCandidates.length ? <div className="meme-table-wrap"><table className="meme-table"><thead><tr><th>Token</th><th>Observations</th><th>Observed span</th><th>Latest 24h txns</th><th>Latest liquidity</th></tr></thead><tbody>{graveyardCandidates.map(item=><tr key={item.mint}><td><b>{item.name}</b><small>{item.symbol || "Unknown"} · {item.mint.slice(0,8)}…</small></td><td>{item.observations}</td><td>{item.spanDays.toFixed(1)} days</td><td>0</td><td>{money(item.liquidityUsd)}</td></tr>)}</tbody></table></div> : <p className="meme-empty-note">No graveyard candidates meet the evidence rule yet. Scan with “Any liquidity (include dust)” and hide-dust disabled, then repeat observations over at least seven days.</p>}
    </div>
    <div className="meme-limitations"><b>Lifecycle and graveyard methodology</b><ul>
      <li>Active/declining/inactive are preliminary pool-screening labels, not token-level verdicts.</li>
      <li>A reliable graveyard classification needs repeated observations over 7/30/90 days. This release does not claim historical inactivity from one scan.</li>
      <li>Provider delisting is separate from Solana protocol status. No Solana-wide delisting registry exists.</li><li>DEX selection identifies the current pool venue, not the original launchpad. Launchpad provenance requires launch transaction/program evidence and is not inferred from a PumpSwap/Raydium/Orca/Meteora pool.</li>
      <li>Mint/freeze authorities and Token-2022 controls remain available through the existing Token Intelligence assessment; use the mint above there for full security analysis.</li>
    </ul></div>
  </section>;
}
