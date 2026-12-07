import { cgGet } from "./client";
export async function discoverToken(mint: string) {
  const endpoint = `/onchain/networks/solana/tokens/${encodeURIComponent(mint)}`;
  const payload = await cgGet(endpoint, { include: "top_pools" });
  return { payload, endpoint };
}
export async function getTokenInfo(mint: string) {
  const endpoint = `/onchain/networks/solana/tokens/${encodeURIComponent(mint)}/info`;
  const payload = await cgGet(endpoint);
  return { payload, endpoint };
}
export async function getCategoryBenchmark(coingeckoId: string, tokenChange: number | null) {
  const detailEndpoint = `/coins/${encodeURIComponent(coingeckoId)}`;
  const detail = await cgGet(detailEndpoint, { localization: "false", tickers: "false", market_data: "true", community_data: "false", developer_data: "false" });
  const categories: string[] = Array.isArray(detail?.categories) ? detail.categories.filter((x: unknown) => typeof x === "string" && x.trim()) : [];
  const category = categories[0];
  if (!category) return { endpoint: detailEndpoint, comparison: null };
  const marketEndpoint = "/coins/markets";
  const peers = await cgGet(marketEndpoint, { vs_currency: "usd", category, order: "market_cap_desc", per_page: "100", page: "1", sparkline: "false", price_change_percentage: "24h" });
  const changes = (Array.isArray(peers) ? peers : [])
    .map((x: any) => Number(x?.price_change_percentage_24h))
    .filter((x: number) => Number.isFinite(x));
  changes.sort((a: number, b: number) => a - b);
  const mid = Math.floor(changes.length / 2);
  const median = changes.length ? (changes.length % 2 ? changes[mid] : (changes[mid - 1] + changes[mid]) / 2) : null;
  return {
    endpoint: `${detailEndpoint} + ${marketEndpoint}?category=${encodeURIComponent(category)}`,
    comparison: changes.length >= 5 ? {
      category,
      peerCount: changes.length,
      median24hChangePct: median,
      token24hChangePct: tokenChange,
      relative24hPerformancePct: tokenChange !== null && median !== null ? tokenChange - median : null,
    } : null,
  };
}
