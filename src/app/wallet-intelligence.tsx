
"use client";

import { useEffect, useMemo, useState } from "react";
import { Activity, ArrowDownToLine, ArrowUpRight, ExternalLink, Fingerprint, LoaderCircle, Network, Search, ShieldAlert, Wallet } from "lucide-react";
import { WALLET_NETWORKS } from "@/lib/wallet-networks";
import type { WalletInvestigation } from "@/types/wallet";
import type { Assessment } from "@/types";
import SolanaWalletGraveyard from "./solana-wallet-graveyard";

const HISTORY_KEY = "jasnyx.wallet-investigations.v1";
function short(value: string) { return value.length > 18 ? `${value.slice(0, 8)}…${value.slice(-7)}` : value; }
function money(value: number | null | undefined) {
  if (value === null || value === undefined) return "Unavailable";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: value < 1 ? 6 : 2 }).format(value);
}
function date(value: string | null | undefined) {
  return value ? new Date(value).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "Unavailable";
}
async function requestInvestigation(address: string, network: string) {
  const response = await fetch("/api/wallet-intelligence", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ address, network }),
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || "Wallet investigation failed.");
  return payload.investigation as WalletInvestigation;
}

export default function WalletIntelligence({ onInvestigateToken }: { onInvestigateToken: (address: string) => void }) {
  const [address, setAddress] = useState("");
  const [network, setNetwork] = useState("solana");
  const [result, setResult] = useState<WalletInvestigation | null>(null);
  const [history, setHistory] = useState<WalletInvestigation[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [reviewingMint, setReviewingMint] = useState("");
  const [holdingReviews, setHoldingReviews] = useState<Record<string, { assessment: Assessment }>>({});
  const selectedNetwork = useMemo(() => WALLET_NETWORKS.find(x => x.id === network)!, [network]);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(HISTORY_KEY);
      if (raw) setHistory(JSON.parse(raw) as WalletInvestigation[]);
    } catch { setHistory([]); }
  }, []);

  async function investigate(nextAddress = address, nextNetwork = network) {
    setError("");
    setLoading(true);
    try {
      const value = await requestInvestigation(nextAddress.trim(), nextNetwork);
      setResult(value);
      setHoldingReviews({});
      setAddress(value.address);
      setNetwork(value.network.id);
      const next = [value, ...history.filter(x => !(x.address.toLowerCase() === value.address.toLowerCase() && x.network.id === value.network.id))].slice(0, 15);
      setHistory(next);
      try { window.localStorage.setItem(HISTORY_KEY, JSON.stringify(next)); } catch { /* Browser storage may be unavailable. */ }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Wallet investigation failed.");
    } finally { setLoading(false); }
  }

  async function reviewHolding(mint: string) {
    setReviewingMint(mint);
    setError("");
    try {
      const response = await fetch("/api/research", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ mintAddress: mint }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Token assessment failed.");
      setHoldingReviews(current => ({ ...current, [mint]: { assessment: payload.assessment as Assessment } }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Token assessment failed.");
    } finally { setReviewingMint(""); }
  }

  function exportReport() {
    if (!result) return;
    const blob = new Blob([JSON.stringify({ ...result, relatedAssetAssessments: Object.values(holdingReviews).map(x => x.assessment) }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `jasnyx-wallet-passport-${result.network.id}-${result.address.slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return <section className="wallet-intel">
    <div className="wallet-intel-heading">
      <div><div className="eyebrow"><Fingerprint size={13}/> PUBLIC-ADDRESS INVESTIGATION</div><h2>Wallet Intelligence</h2>
        <p>Investigate any public wallet address without connecting a wallet, requesting permission or accessing private keys.</p></div>
      <div className="wallet-readonly"><ShieldAlert size={17}/> READ ONLY</div>
    </div>

    {network === "solana" && <SolanaWalletGraveyard onInvestigateToken={onInvestigateToken} />}

    <div className="wallet-search-card">
      <div className="wallet-search-title"><div className="section-icon"><Wallet size={18}/></div><div><h3>Investigate a wallet</h3><p>Choose the chain where you want to inspect this address.</p></div></div>
      <form className="wallet-search-form" onSubmit={e => { e.preventDefault(); void investigate(); }}>
        <label>Network
          <select value={network} onChange={e => setNetwork(e.target.value)}>
            {WALLET_NETWORKS.map(item => <option value={item.id} key={item.id}>{item.label}{item.family === "evm" ? " · EVM" : " · Solana"}</option>)}
          </select>
        </label>
        <label className="wallet-address-field">Public wallet address
          <input value={address} onChange={e => setAddress(e.target.value)} placeholder={selectedNetwork.family === "evm" ? "0x…" : "Solana public key…"} autoComplete="off" spellCheck={false}/>
        </label>
        <button type="submit" disabled={loading || !address.trim()}>{loading ? <><LoaderCircle className="spin" size={16}/> Investigating</> : <><Search size={16}/> Investigate wallet <ArrowUpRight size={15}/></>}</button>
      </form>
      <div className="wallet-network-note">{selectedNetwork.family === "solana" ? <>
        <span><i/> Solana RPC: SOL, SPL &amp; Token-2022 balances</span>
        <span><i/> Recent signatures and parsed transactions</span>
        <span><i/> USD valuation and PnL unavailable unless a supported source is connected</span>
      </> : <>
        <span><i/> Direct EVM RPC account-state verification when an endpoint is configured</span>
        <span><i/> CoinGecko indexed holdings, trades, transfers &amp; provider-reported PnL</span>
        <span><i/> Historical transaction decoding and approval monitoring require separate indexers</span>
      </>}</div>
      {error && <div className="error-banner"><ShieldAlert size={16}/><span>{error}</span>
        {network === "solana" && /token mint/i.test(error) && <button className="wallet-open-asset" onClick={() => onInvestigateToken(address.trim())}>Open Token Intelligence</button>}
      </div>}
    </div>

    {loading && <div className="loading-panel"><div className="loader-orbit"><LoaderCircle size={28}/></div><h3>Investigating public wallet activity</h3><p>Retrieving portfolio, trading, transfer, PnL and network evidence.</p></div>}

    {!loading && result && <>
      <div className="wallet-result-head">
        <div><div className="eyebrow">WALLET PASSPORT · {result.network.label.toUpperCase()}</div><h3>{short(result.address)}</h3>
          <p><a href={`${result.network.explorer}${encodeURIComponent(result.address)}`} target="_blank" rel="noreferrer">Open in block explorer <ExternalLink size={13}/></a> · Observed {date(result.observedAt)}</p></div>
        <button className="wallet-export" onClick={exportReport}><ArrowDownToLine size={15}/> Export wallet report</button>
      </div>

      <div className="wallet-metrics">
        <div className="wallet-metric"><span>Estimated priced holdings value</span><b>{money(result.portfolio.totalValueUsd)}</b><small>{result.portfolio.holdings.filter(x => x.valueUsd !== null).length} priced · {result.portfolio.holdingsCount ?? "—"} returned holdings</small></div>
        <div className="wallet-metric"><span>{result.network.family === "solana" ? "Parsed swaps / candidates" : "Sampled trades"}</span><b>{result.activity.tradeCount}</b><small>{result.network.family === "solana" ? "Helius decoded swaps where configured; otherwise RPC balance-delta candidates" : `${result.activity.buyCount} buys · ${result.activity.sellCount} sells`}</small></div>
        <div className="wallet-metric"><span>{result.network.family === "solana" ? "Parsed transfer observations" : "Sampled transfers"}</span><b>{result.activity.transferCount}</b><small>{result.network.family === "solana" ? "Helius Parsed Events or parsed RPC instructions" : `${result.activity.transferPagesFetched} pages · up to 300 rows`}</small></div>
        <div className="wallet-metric"><span>Provider endpoint availability</span><b>{result.coverage.successfulEndpoints}/{result.coverage.totalEndpoints}</b><small>{result.coverage.score}% of queried provider endpoints responded; this is not completeness of wallet evidence</small></div>
      </div>

      <div className="wallet-result-grid">
        <section className="data-card">
          <div className="card-heading"><div><h3>Wallet profile</h3><p>Address and activity observations</p></div><span className="source-tag">{result.account.rpcStatus === "checked" ? "SOLANA RPC" : "COINGECKO"}</span></div>
          <div className="data-row"><span>Direct account verification</span><b>{result.account.rpcStatus==="unavailable"?"Unavailable":result.account.rpcStatus==="not_applicable"?"Not configured for this network":result.account.exists===null?"Unavailable":result.account.exists?"Account found":"Account not found at query time"}</b></div>
          <div className="data-row"><span>Direct chain RPC verification</span><b>{result.network.family === "solana" ? (result.account.rpcStatus === "checked" ? "Solana account + signature sample checked" : result.account.rpcStatus === "unavailable" ? "Unavailable" : "Not applicable") : (result.account.evmRpc?.status === "checked" ? "EVM account state checked" : result.account.evmRpc?.status === "not_configured" ? "RPC endpoint not configured" : "Unavailable")}</b></div>
          {result.account.evmRpc && <><div className="data-row"><span>RPC chain / latest block</span><b>{result.account.evmRpc.chainId ?? "Unavailable"} · {result.account.evmRpc.blockNumber ?? "Unavailable"}</b></div><div className="data-row"><span>Native balance (wei)</span><b>{result.account.evmRpc.nativeBalanceWei ?? "Unavailable"}</b></div><div className="data-row"><span>Transaction count / contract code</span><b>{result.account.evmRpc.transactionCount ?? "Unavailable"} · {result.account.evmRpc.contractCodePresent === null ? "Unavailable" : result.account.evmRpc.contractCodePresent ? "Contract" : "No contract code"}</b></div><p className="muted-copy">{result.account.evmRpc.reason ?? "Direct RPC state is queried independently of CoinGecko's indexed wallet data. It does not provide address-wide history or token approval reconstruction."}</p></>}
          <div className="data-row"><span>Unique transaction IDs observed in returned samples</span><b>{result.account.uniqueObservedTransactions ?? "Unavailable"}</b></div>
          <div className="data-row"><span>RPC signatures sampled</span><b>{result.account.rpcStatus === "checked" ? result.account.sampledTransactions : "Not available for this network"}</b></div>
          <div className="data-row"><span>Failed signatures in sample</span><b>{result.account.failedTransactions === null ? "Unavailable" : result.account.failedTransactions}</b></div>
          <div className="data-row"><span>RPC sample success rate</span><b>{result.account.successRatePct === null ? "Unavailable" : `${result.account.successRatePct.toFixed(1)}%`}</b></div>
          <div className="data-row"><span>Oldest observed activity</span><b>{date(result.account.oldestObservedActivityAt)}</b></div>
          <div className="data-row"><span>Newest observed activity</span><b>{date(result.account.newestObservedActivityAt)}</b></div>
        </section>

        <section className="data-card">
          <div className="card-heading"><div><h3>Portfolio intelligence</h3><p>{result.network.family === "solana" ? "Native SOL and SPL / Token-2022 balances from Solana RPC" : "Point-in-time CoinGecko balance snapshot"}</p></div><span className="source-tag">{result.network.family === "solana" ? "SOLANA RPC" : "COINGECKO"}</span></div>
          <div className="data-row"><span>Balance sample</span><b>{result.portfolio.holdings.length} returned · {result.portfolio.pricedHoldingsCount} priced · pagination cap {result.portfolio.sampleCapReached?"reached":"not reached"}</b></div>
          <div className="data-row"><span>Top holding share</span><b>{result.portfolio.topHoldingSharePct === null ? "Unavailable" : `${result.portfolio.topHoldingSharePct.toFixed(1)}%`}</b></div>
          <div className="data-row"><span>Top-five holding share</span><b>{result.portfolio.topFiveSharePct === null ? "Unavailable" : `${result.portfolio.topFiveSharePct.toFixed(1)}%`}</b></div>
          <div className="data-row"><span>Holdings with reported reserves below $50k</span><b>{result.portfolio.lowReserveHoldingsCount}</b></div>
          <div className="data-row"><span>Provider-reported realized PnL</span><b>{money(result.activity.pnl.realizedUsd)}</b></div>
          <div className="data-row"><span>Provider-reported unrealized PnL</span><b>{money(result.activity.pnl.unrealizedUsd)}</b></div>
          <div className="data-row"><span>PnL source status</span><b>{result.activity.pnl.responseStatus === "provider_response" ? "Provider response received" : "Unavailable"}</b></div>
          <p className="muted-copy">Numeric zero is preserved as a provider-reported $0.00. Missing or non-numeric fields remain Unavailable. This is provider-calculated PnL, not an independently reconstructed result.</p>
          <details className="evidence-details"><summary>Inspect raw PnL provenance</summary><pre>{JSON.stringify({source:result.activity.pnl.source,responseStatus:result.activity.pnl.responseStatus,realizedRaw:result.activity.pnl.realizedRaw,unrealizedRaw:result.activity.pnl.unrealizedRaw,raw:result.activity.pnl.raw},null,2)}</pre></details>
        </section>
      </div>

      <section className="data-card">
        <div className="card-heading"><div><h3>Token holdings</h3><p>Select a holding to run the existing Token Intelligence assessment.</p></div><span className="source-tag">{result.portfolio.holdings.length} RETURNED</span></div>
        {result.portfolio.holdings.length ? <div className="wallet-holdings-table">
          <div className="wallet-holding-row wallet-holding-head"><span>Asset</span><span>Balance</span><span>Price</span><span>Value</span><span>Portfolio share</span><span></span></div>
          {result.portfolio.holdings.slice(0, 30).map((holding, i) => <div className="wallet-holding-row" key={`${holding.network}-${holding.address}-${i}`}>
            <span><b>{holding.name ?? holding.symbol ?? short(holding.address)}</b><small>{holding.symbol ?? "Unknown symbol"} · {short(holding.address)}</small>
              {holdingReviews[holding.address] && <small className="wallet-inline-review">Asset assessment: {holdingReviews[holding.address].assessment.riskLevel.toUpperCase()} · {holdingReviews[holding.address].assessment.confidence} confidence · {holdingReviews[holding.address].assessment.summary.slice(0,110)}</small>}
            </span>
            <span>{holding.balance ?? "—"}</span><span>{money(holding.priceUsd)}</span><span>{money(holding.valueUsd)}</span><span>{holding.sharePct === null ? "—" : `${holding.sharePct.toFixed(2)}%`}</span>
            <span>{holding.address && result.network.family === "solana" ? <span className="wallet-holding-actions"><button disabled={reviewingMint === holding.address} onClick={() => void reviewHolding(holding.address)}>{reviewingMint === holding.address ? "Assessing…" : holdingReviews[holding.address] ? "Reassess" : "Assess token"}</button>{holdingReviews[holding.address] && <button className="wallet-open-asset" onClick={() => onInvestigateToken(holding.address)}>Open assessment</button>}</span> : result.network.family === "evm" ? <small>EVM token risk assessment not enabled</small> : "—"}</span>
          </div>)}
        </div> : <p className="muted-copy">No holding rows were returned, or the balances endpoint was unavailable.</p>}
        <p className="muted-copy">{result.network.family === "solana" ? "Solana quantities come from RPC. CoinGecko token-price enrichment supplies USD values and reserve context only for priced/indexed holdings (up to 30 token addresses in this request); realized and unrealized PnL remain unavailable for Solana." : "Low reserve values are liquidity context only. The agent does not infer that a token is fraudulent or unsellable without a separate asset assessment."}</p>
      </section>

      <div className="wallet-result-grid">
        <section className="data-card">
          <div className="card-heading"><div><h3>Trading behaviour</h3><p>{result.network.family === "solana" ? "RPC-derived swap-like token balance changes; not a verified trade feed" : "Provider-indexed, sample-bounded trade activity"}</p></div><span className="source-tag">{result.activity.tradeCount} {result.network.family === "solana" ? "CANDIDATES" : "TRADES"}</span></div>
          {result.network.family === "evm" ? <>
            <div className="data-row"><span>Buy / sell / unknown</span><b>{result.activity.buyCount} / {result.activity.sellCount} / {result.activity.unknownTradeSideCount}</b></div>
            <div className="data-row"><span>Buy USD volume</span><b>{result.activity.buyVolumeUsd === null ? `Incomplete (${result.activity.buyUsdCoverageCount}/${result.activity.buyCount})` : money(result.activity.buyVolumeUsd)}</b></div>
            <div className="data-row"><span>Sell USD volume</span><b>{result.activity.sellVolumeUsd === null ? `Incomplete (${result.activity.sellUsdCoverageCount}/${result.activity.sellCount})` : money(result.activity.sellVolumeUsd)}</b></div>
          </> : <>
            <div className="data-row"><span>RPC swap-like candidates</span><b>{result.activity.tradeCount}</b></div>
            <div className="data-row"><span>Verified buy / sell classification</span><b>Unavailable from this RPC sample</b></div>
            <div className="data-row"><span>USD trade notional</span><b>Unavailable</b></div>
          </>}
          <div className="data-row"><span>Repeated transfer counterparties</span><b>{result.activity.repeatedTransferCounterparties}</b></div>
          <div className="data-row"><span>Largest counterparty share of transfer sample</span><b>{result.activity.largestCounterpartyTransferSharePct === null ? "Unavailable" : `${result.activity.largestCounterpartyTransferSharePct.toFixed(1)}%`}</b></div>
          <div className="data-row"><span>Repeated trade counterparties</span><b>{result.activity.repeatedTradeCounterparties}</b></div>
          <div className="data-row"><span>Repeatedly traded token addresses</span><b>{result.activity.repeatedTradeTokens}</b></div>
          {result.activity.topTradedTokens.slice(0, 8).map(token => <div className="data-row" key={token.address}><span>Token {short(token.address)}</span><b>{token.tradeCount} trades {result.network.family === "solana" ? <button className="wallet-inline-action" onClick={() => void reviewHolding(token.address)}>Assess</button> : ""}</b></div>)}
          <div className="data-row"><span>Median / largest sampled trade</span><b>{money(result.activity.tradeNotionalMedianUsd)} / {money(result.activity.largestTradeUsd)}</b></div>
          <div className="data-row"><span>Trades per observed day</span><b>{result.activity.tradesPerObservedDay === null ? "Unavailable" : result.activity.tradesPerObservedDay.toFixed(2)}</b></div>
          <div className="data-row"><span>Provider-flagged anomalous trades</span><b>{result.activity.anomalousTradeCount}</b></div>
          <p className="muted-copy">{result.network.family === "solana" ? "Solana RPC does not provide provider-classified buys/sells or USD trade notional here. Swap-like candidates are based on token balance deltas and may include other multi-token transactions." : `Trade feed: ${result.activity.tradePagesFetched} pages; pagination cap reached: ${String(result.activity.tradeSampleCapReached)}.`}</p>
        </section>
        <section className="data-card">
          <div className="card-heading"><div><h3>Risk indicators</h3><p>Evidence-led observations, not a fraud verdict</p></div><span className="source-tag">{result.riskIndicators.length} SIGNALS</span></div>
          {result.riskIndicators.map(item => <div className="wallet-risk-item" key={item.id}><span className={`wallet-risk-level ${item.level}`}>{item.level}</span><div><b>{item.title}</b><p>{item.finding}</p>{item.evidence.map((line,i)=><small key={i}>{line}</small>)}</div></div>)}
        </section>
      </div>

      <section className="data-card">
        <div className="card-heading"><div><h3>Counterparty intelligence &amp; relationship graph</h3><p>Observed wallet-to-wallet interactions from sampled transfers and trades</p></div><span className="source-tag">{result.counterparties.length} ADDRESSES</span></div>
        {result.counterparties.length ? <div className="wallet-counterparty-list">
          {result.counterparties.slice(0, 30).map(item => <div className="wallet-counterparty-row" key={item.address}>
            <span><b>{short(item.address)}</b><small>{item.transferCount} transfers · {item.tradeCount} trades · {item.totalObservations} observations · {item.sharedTokenAddresses.length} shared token refs · {item.sharedPoolAddresses.length} shared pool refs</small></span>
            <small>Last seen {date(item.lastSeen)}</small>
            <button onClick={() => void investigate(item.address, result.network.id)}>Investigate wallet <ArrowUpRight size={13}/></button>
          </div>)}
        </div> : <p className="muted-copy">No directly attributable counterparty addresses were found in the returned samples.</p>}
        <p className="muted-copy">Connections describe observed address interactions only. They do not prove common ownership, identity, beneficial control or collusion.</p>
      </section>

      <section className="data-card">
        <div className="card-heading"><div><h3>Connected market integrity graph</h3><p>{result.network.family === "solana" ? "RPC-observed wallet, counterparty, asset and transaction links; no unsupported pool inference" : "Sampled wallet, counterparty, asset, pool and transaction relationships"}</p></div><span className="source-tag">{result.relationshipGraph.nodes.length} NODES · {result.relationshipGraph.edges.length} EDGES</span></div>
        <div className="wallet-graph-counts">
          {(["wallet","counterparty","asset","pool","transaction"] as const).map(type => <div key={type}><b>{result.relationshipGraph.nodes.filter(node=>node.type===type).length}</b><small>{type.replaceAll("_"," ")}</small></div>)}
        </div>
        {result.relationshipGraph.edges.slice(0, 25).map((edge,i) => <div className="data-row" key={`${edge.from}-${edge.to}-${edge.type}-${i}`}>
          <span>{edge.type.replaceAll("_"," ")} · {short(edge.from)} → {short(edge.to)}</span>
          <b>{edge.count} observation{edge.count===1?"":"s"}{holdingReviews[edge.to] ? ` · asset ${holdingReviews[edge.to].assessment.riskLevel}` : ""}</b>
        </div>)}
        <p className="muted-copy">The graph is built from the returned wallet sample. It does not prove common ownership or causal relationships. Asset and pool nodes appear only when those identifiers are present in provider records.</p>
      </section>

      <section className="data-card">
        <div className="card-heading"><div><h3>Recent activity</h3><p>Chronological merge of the returned trades and transfers</p></div><span className="source-tag">{result.activity.feed.length} EVENTS</span></div>
        {result.activity.feed.length ? <div className="wallet-activity-list">{result.activity.feed.slice(0, 40).map((item,i) => <div className="wallet-activity-row" key={`${item.id}-${i}`}>
          <span className={`wallet-activity-kind ${item.kind}`}>{item.kind.replaceAll("_"," ")}</span>
          <span><b>{item.symbol ?? short(item.token ?? "Unknown asset")}</b><small>{item.amount ?? "Amount unavailable"} · {item.transactionHash ? short(item.transactionHash) : "No transaction hash returned"}{item.poolAddress ? ` · pool ${short(item.poolAddress)}` : ""}</small></span>
          <span>{money(item.volumeUsd)}</span><span>{date(item.timestamp)}</span>
        </div>)}</div> : <p className="muted-copy">No activity rows were returned for this wallet and network.</p>}
      </section>

      <section className="data-card">
        <div className="card-heading"><div><h3>Jasnyx Blockchain Intelligence</h3><p>Shared evidence layer · native chain references preserved</p></div><span className="source-tag">{(result.blockchainIntelligence?.family ?? result.network.family).toUpperCase()}</span></div>
        <div className="data-row"><span>Native reference model</span><b>{result.blockchainIntelligence?.nativeReferenceModel ?? "Unavailable in this older saved report"}</b></div>
        <div className="data-row"><span>Preserved on-chain evidence records</span><b>{result.blockchainIntelligence?.evidence?.length ?? 0}</b></div>
        {(result.blockchainIntelligence?.capabilities ?? []).map(capability => <div className="data-row" key={capability.id}><span>{capability.label}</span><b>{capability.status.replaceAll("_", " ")} · {capability.detail}</b></div>)}
        <p className="muted-copy">Explorer references are navigation aids, not evidence sources. Findings are retrieved from RPC or indexed/parsed providers. A standard RPC query does not equal a complete blockchain scan.</p>
      </section>

      <section className="data-card">
        <div className="card-heading"><div><h3>Wallet authorization monitoring</h3><p>Observed delegated permissions and token approval state</p></div><span className="source-tag">READ ONLY</span></div>
        {result.network.family === "evm" && result.account.evmRpc?.authorizationScan && <>
          <div className="data-row"><span>Recent approval scan</span><b>{result.account.evmRpc.authorizationScan.status} · {result.account.evmRpc.authorizationScan.fromBlock ?? "—"} to {result.account.evmRpc.authorizationScan.toBlock ?? "—"}</b></div>
          <div className="data-row"><span>Approval logs / current-state checks</span><b>{result.account.evmRpc.authorizationScan.returnedLogs} logs · {result.account.evmRpc.authorizations.length} records inspected</b></div>
          {result.account.evmRpc.authorizationScan.sampleCapReached && <p className="muted-copy">Approval log display cap reached; additional records may exist in the scanned window.</p>}
          {result.account.evmRpc.authorizationScan.currentStateSampleCapReached && <p className="muted-copy">Current allowance/state checks were bounded to the 20 most recent unique approval records.</p>}
          {result.account.evmRpc.authorizationScan.reason && <p className="muted-copy">{result.account.evmRpc.authorizationScan.reason}</p>}
        </>}
        {result.blockchainIntelligence?.evidence?.filter(item => item.evidenceType.includes("approval") || item.evidenceType === "token_account_delegate").map(item => <div className="data-row" key={item.id}><span>{item.evidenceType.replaceAll("_", " ")}</span><b>{JSON.stringify(item.raw)}</b></div>)}
        {(!result.blockchainIntelligence?.evidence?.some(item => item.evidenceType.includes("approval") || item.evidenceType === "token_account_delegate")) && <p className="muted-copy">No approval or delegate records were returned by the configured bounded query. This does not prove that no older or unindexed authorization exists.</p>}
        <p className="muted-copy">An observed approval/delegate is not automatically malicious. Jasnyx does not revoke permissions, sign transactions or stop funds from moving. EVM checks cover only the configured recent block window; Solana checks reflect current parsed token-account state, not a complete historical timeline.</p>
      </section>

      <section className="data-card">
        <div className="card-heading"><div><h3>Provider endpoint availability &amp; limitations</h3><p>Endpoint responses are not the same as complete wallet evidence</p></div><span className={`source-tag ${result.coverage.label}`}>{result.coverage.successfulEndpoints}/{result.coverage.totalEndpoints} AVAILABLE</span></div>
        {result.endpointChecks.map(check => <div className="data-row" key={check.endpoint}><span>{check.endpoint}</span><b>{check.status}{check.dataStatus ? ` · ${check.dataStatus.replaceAll("_"," ")}` : ""}{check.critical ? " · critical capability" : ""}{check.rows !== undefined ? ` · ${check.rows} rows` : ""}{check.pagesFetched !== undefined ? ` · ${check.pagesFetched} pages` : ""}{check.sampleCapReached ? " · sample cap reached" : ""}{check.reason ? ` · ${check.reason}` : ""}</b></div>)}
        <p className="muted-copy">An available trades or transfers endpoint that returns zero rows means no rows were returned in that provider response; it does not establish that the wallet has never traded or transferred.</p>{result.coverage.notes.map((note,i)=><p className="muted-copy" key={i}>{note}</p>)}
        {result.limitations.map((note,i)=><p className="muted-copy" key={i}>{note}</p>)}
        <p className="wallet-attribution">Market enrichment: <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">CoinGecko</a>. Solana transaction decoding and token metadata: <a href="https://www.helius.dev/" target="_blank" rel="noreferrer">Helius</a> when configured. Holder analytics: <a href="https://bitquery.io/" target="_blank" rel="noreferrer">Bitquery</a> when configured.</p>
      </section>
    </>}

    {!loading && !result && <div className="wallet-empty"><div><Network size={27}/></div><h3>Investigate a public wallet</h3><p>Start with a Solana address for direct RPC account, token-account and signature checks, or choose an EVM network for CoinGecko indexed portfolio/activity evidence plus direct account-state RPC verification when configured.</p></div>}

    <section className="wallet-history">
      <div className="history-heading"><div><h3>Recent wallet investigations</h3><p>Saved locally in this browser only</p></div>{history.length > 0 && <button onClick={() => { setHistory([]); window.localStorage.removeItem(HISTORY_KEY); }}>Clear history</button>}</div>
      {history.length === 0 ? <div className="history-empty">Completed wallet investigations will appear here.</div> : history.slice(0, 8).map(item => <button className="history-row" key={`${item.network.id}-${item.address}`} onClick={() => void investigate(item.address, item.network.id)}>
        <span className="history-token"><Wallet size={16}/></span><span className="history-main"><b>{short(item.address)}</b><small>{item.network.label} · {date(item.observedAt)}</small></span><span className={`history-status ${item.coverage.label}`}>{item.coverage.score}% coverage</span><ArrowUpRight size={15}/>
      </button>)}
    </section>
  </section>;
}
