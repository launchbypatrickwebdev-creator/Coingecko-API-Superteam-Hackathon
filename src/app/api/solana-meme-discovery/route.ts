import { NextRequest, NextResponse } from "next/server";
import { allowApiRequest } from "@/lib/request-guard";
import { cgGet } from "@/lib/coingecko/client";

export const runtime = "nodejs";

const DEX_IDS = new Set(["pumpswap", "raydium", "orca", "meteora"]);
const num = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};
const text = (value: unknown): string | null => typeof value === "string" && value.trim() ? value.trim() : null;

export async function GET(request: NextRequest) {
  const gate = await allowApiRequest(request);
  if (!gate.allowed) return NextResponse.json({ error: "Request rate limit reached.", retryAfter: gate.retryAfter }, { status: 429 });
  const params = request.nextUrl.searchParams;
  const dexes = (params.get("dexes") || "").split(",").map(x => x.trim().toLowerCase()).filter(x => DEX_IDS.has(x));
  const ageHours = Math.min(720, Math.max(0, Number(params.get("ageHours") || 0)));
  const minLiquidity = Math.min(100_000_000, Math.max(0, Number(params.get("minLiquidity") ?? 100)));
  const minVolume = Math.min(100_000_000, Math.max(0, Number(params.get("minVolume") || 0)));
  const minTransactions = Math.min(1_000_000, Math.max(0, Number(params.get("minTransactions") || 0)));
  const minTraders = Math.min(1_000_000, Math.max(0, Number(params.get("minTraders") || 0)));
  const page = Math.min(10, Math.max(1, Number(params.get("page") || 1)));
  const requestedSort = params.get("sort") || "h24_volume_usd_desc";
  const sort = new Set(["m5_trending", "h24_trending", "h24_tx_count_desc", "h24_volume_usd_desc", "pool_created_at_desc"]).has(requestedSort) ? requestedSort : "h24_volume_usd_desc";
  const endpoint = "/onchain/pools/megafilter";
  const query: Record<string, string> = {
    page: String(page), networks: "solana", include: "base_token,quote_token,dex",
    sort,
  };
  if (dexes.length) query.dexes = dexes.join(",");
  if (ageHours > 0) query.pool_created_hour_max = String(ageHours);
  if (minLiquidity > 0) query.reserve_in_usd_min = String(minLiquidity);
  if (minVolume > 0) query.h24_volume_usd_min = String(minVolume);
  if (minTransactions > 0) { query.tx_count_min = String(minTransactions); query.tx_count_duration = "24h"; }
  try {
    const coingeckoStartedAt = Date.now();
    const payload: any = await cgGet(endpoint, query);
    const coingeckoLatencyMs = Date.now() - coingeckoStartedAt;
    const rows = Array.isArray(payload?.data) ? payload.data : [];
    const included = Array.isArray(payload?.included) ? payload.included : [];
    const dexById = new Map(included.filter((x: any) => x?.type === "dex").map((x: any) => [String(x.id).toLowerCase(), x.attributes?.name || x.id]));
    const tokenById = new Map<string, Record<string, unknown>>(included.filter((x: any) => x?.type === "token").map((x: any) => [String(x.id), (x.attributes && typeof x.attributes === "object" ? x.attributes : {}) as Record<string, unknown>] as const));
    const normalized = rows.map((row: any) => {
      const a = row?.attributes || {};
      const dexId = text(row?.relationships?.dex?.data?.id) || text(a.dex_id) || "unknown";
      const dexName = String(dexById.get(dexId.toLowerCase()) || dexId);
      const volume = num(a.volume_usd?.h24);
      const reserve = num(a.reserve_in_usd);
      const createdAt = text(a.pool_created_at);
      const ageMs = createdAt ? Math.max(0, Date.now() - Date.parse(createdAt)) : null;
      const tx = a.transactions?.h24 || {};
      const buys = num(tx.buys), sells = num(tx.sells);
      const txCount = buys !== null && sells !== null ? buys + sells : null;
      const base = row?.relationships?.base_token?.data?.id || a.base_token_address || null;
      const quote = row?.relationships?.quote_token?.data?.id || a.quote_token_address || null;
      const baseAttrs = tokenById.get(String(base)) || {};
      const quoteAttrs = tokenById.get(String(quote)) || {};
      const turnover = volume !== null && reserve !== null && reserve > 0 ? volume / reserve : null;
      const mint = text(a.base_token_address) || (typeof base === "string" ? base.replace(/^solana_/, "") : null);
      const liquidityUsd = reserve;
      let lifecycle: "active" | "declining" | "inactive" | "uncertain" = "uncertain";
      const hasFreshActivity = txCount !== null && txCount >= 10 && volume !== null && volume > 0;
      if (hasFreshActivity && liquidityUsd !== null && liquidityUsd >= 100) lifecycle = "active";
      else if (txCount === 0 && liquidityUsd !== null && liquidityUsd < 100) lifecycle = "inactive";
      return {
        poolAddress: text(a.address) || (typeof row?.id === "string" ? row.id.split("_").slice(1).join("_") : null),
        poolId: text(row?.id), dexId, dexName, createdAt,
        ageHours: ageMs === null || !Number.isFinite(ageMs) ? null : ageMs / 3_600_000,
        name: text(baseAttrs.name) || text(a.name) || "Unknown token",
        symbol: text(baseAttrs.symbol) || null,
        mint,
        quoteMint: typeof quote === "string" ? quote.replace(/^solana_/, "") : null,
        priceUsd: num(a.base_token_price_usd),
        liquidityUsd, volume24hUsd: volume, buys24h: buys, sells24h: sells,
        transactions24h: txCount, turnover24h: turnover,
        priceChange24hPct: num(a.price_change_percentage?.h24),
        coingeckoGtScore: num(a.gt_score),
        lifecycle,
        metadataStatus: baseAttrs.name || baseAttrs.symbol ? "provider_metadata_available" : "mint_available_metadata_missing",
        source: "CoinGecko Onchain",
      };
    });
    const mintList = [...new Set(normalized.map((item: any) => item.mint).filter((mint: unknown): mint is string => typeof mint === "string"))].slice(0, 100);
    let jupiterStatus: "completed" | "unavailable" = "unavailable";
    let jupiterLatencyMs: number | null = null;
    const jupiterByMint = new Map<string, any>();
    if (mintList.length) {
      try {
        const jupiterStartedAt = Date.now();
        const jupiterUrl = new URL("https://api.jup.ag/tokens/v2/search");
        jupiterUrl.searchParams.set("query", mintList.join(","));
        const headers: Record<string,string> = { accept: "application/json" };
        if (process.env.JUPITER_API_KEY) headers["x-api-key"] = process.env.JUPITER_API_KEY;
        const jupiterResponse = await fetch(jupiterUrl, { headers, cache: "no-store", signal: AbortSignal.timeout(12_000) });
        jupiterLatencyMs = Date.now() - jupiterStartedAt;
        if (jupiterResponse.ok) {
          const jupiterRows = await jupiterResponse.json();
          if (Array.isArray(jupiterRows)) {
            for (const profile of jupiterRows) if (typeof profile?.id === "string") jupiterByMint.set(profile.id, profile);
            jupiterStatus = "completed";
          }
        }
      } catch { /* Jupiter enrichment is optional; preserve CoinGecko results. */ }
    }
    const enriched = normalized.map((item: any) => {
      const profile = item.mint ? jupiterByMint.get(item.mint) : null;
      const stats = profile?.stats24h ?? {};
      return {
        ...item,
        jupiter: profile ? {
          status: "provider_record_returned",
          isVerified: typeof profile.isVerified === "boolean" ? profile.isVerified : null,
          organicScore: num(profile.organicScore),
          organicScoreLabel: text(profile.organicScoreLabel),
          holderCount: num(profile.holderCount),
          numTraders24h: num(stats.numTraders),
          numOrganicBuyers24h: num(stats.numOrganicBuyers),
          numBuys24h: num(stats.numBuys),
          numSells24h: num(stats.numSells),
          topHoldersPercentage: num(profile.audit?.topHoldersPercentage),
          mintAuthorityDisabled: typeof profile.audit?.mintAuthorityDisabled === "boolean" ? profile.audit.mintAuthorityDisabled : null,
          freezeAuthorityDisabled: typeof profile.audit?.freezeAuthorityDisabled === "boolean" ? profile.audit.freezeAuthorityDisabled : null,
          suspiciousFlag: profile.audit?.isSus === true,
          tokenProgram: text(profile.tokenProgram),
          firstPoolCreatedAt: text(profile.firstPool?.createdAt),
          raw: profile,
        } : { status: "not_returned_by_jupiter", isVerified: null, organicScore: null, organicScoreLabel: null, holderCount: null, numTraders24h: null, numOrganicBuyers24h: null, numBuys24h: null, numSells24h: null, topHoldersPercentage: null, mintAuthorityDisabled: null, freezeAuthorityDisabled: null, suspiciousFlag: null, tokenProgram: null, firstPoolCreatedAt: null, raw: null },
        jupiterSource: "Jupiter Tokens API v2",
      };
    }).filter((item: any) => {
      if (minLiquidity > 0 && (item.liquidityUsd === null || item.liquidityUsd < minLiquidity)) return false;
      if (minVolume > 0 && (item.volume24hUsd === null || item.volume24hUsd < minVolume)) return false;
      if (minTraders > 0 && (item.jupiter?.numTraders24h === null || item.jupiter?.numTraders24h === undefined || item.jupiter.numTraders24h < minTraders)) return false;
      if (dexes.length && !dexes.some(d => item.dexId.toLowerCase().includes(d) || item.dexName.toLowerCase().includes(d))) return false;
      if (ageHours && (item.ageHours === null || item.ageHours > ageHours)) return false;
      return true;
    });
    return NextResponse.json({
      observedAt: new Date().toISOString(), network: "solana", source: "CoinGecko Onchain API",
      providerStatus: { coingecko: "completed", jupiter: jupiterStatus },
      trace: [
        { provider: "CoinGecko Onchain", endpoint, status: "completed", latencyMs: coingeckoLatencyMs, returned: rows.length },
        { provider: "Jupiter Tokens API v2", endpoint: "/tokens/v2/search?query=<mint-addresses>", status: jupiterStatus, latencyMs: jupiterLatencyMs, returned: jupiterByMint.size },
      ],
      endpoint, filters: { dexes, ageHours, minLiquidityUsd: minLiquidity, minVolume24hUsd: minVolume, minTransactions24h: minTransactions, minDistinctTraders24h: minTraders, sort, page },
      records: enriched, returned: enriched.length,
      limitations: [
        "CoinGecko pool discovery is an indexed provider sample, not a complete Solana token census.",
        "Trader count is not inferred from transaction count; distinct trader addresses require transaction-level wallet data.",
        "Lifecycle labels are provisional screening heuristics based on this response, not proof of abandonment or provider delisting.",
        "Historical 7/30/90-day trend and provider-status change require stored observations across time.",
        "Missing liquidity, timestamps or transaction counts remain unknown and are not treated as zero."
      ]
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Pool discovery failed.";
    const status = /not configured/i.test(message) ? 503 : 502;
    return NextResponse.json({ error: message, endpoint }, { status });
  }
}
