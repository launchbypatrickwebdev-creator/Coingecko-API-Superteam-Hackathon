import { PublicKey } from "@solana/web3.js";

const HELIUS_BASE = "https://mainnet.helius-rpc.com";

function apiKey(): string | null {
  const value = process.env.HELIUS_API_KEY?.trim();
  return value || null;
}

async function post<T>(method: string, params: unknown): Promise<T> {
  const key = apiKey();
  if (!key) throw new Error("HELIUS_API_KEY is not configured.");
  const response = await fetch(`${HELIUS_BASE}/?api-key=${encodeURIComponent(key)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: "jasnyx", method, params }),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  const payload = await response.json().catch(() => null) as any;
  if (!response.ok || payload?.error) {
    throw new Error(payload?.error?.message || `Helius ${method} returned HTTP ${response.status}.`);
  }
  return payload?.result as T;
}

export interface HeliusAssetMetadata {
  name: string | null;
  symbol: string | null;
  priceUsd: number | null;
}

export async function getHeliusAssetMetadata(mints: string[]): Promise<Map<string, HeliusAssetMetadata>> {
  const valid = [...new Set(mints)].filter((mint) => {
    try { return new PublicKey(mint).toBase58() === mint; } catch { return false; }
  }).slice(0, 100);
  const output = new Map<string, HeliusAssetMetadata>();
  if (!valid.length || !apiKey()) return output;
  for (let i = 0; i < valid.length; i += 8) {
    const batch = valid.slice(i, i + 8);
    const rows = await Promise.all(batch.map(async (mint) => {
      try {
        const asset = await post<any>("getAsset", { id: mint });
        const tokenInfo = asset?.token_info ?? asset?.tokenInfo ?? {};
        const priceInfo = tokenInfo?.price_info ?? tokenInfo?.priceInfo ?? {};
        const priceRaw = priceInfo?.price_per_token ?? priceInfo?.pricePerToken;
        return [mint, {
          name: typeof asset?.content?.metadata?.name === "string" ? asset.content.metadata.name : null,
          symbol: typeof asset?.content?.metadata?.symbol === "string" ? asset.content.metadata.symbol : null,
          priceUsd: priceRaw !== null && priceRaw !== undefined && Number.isFinite(Number(priceRaw))
            ? Number(priceRaw) : null,
        }] as const;
      } catch { return null; }
    }));
    for (const row of rows) if (row) output.set(row[0], row[1]);
  }
  return output;
}

export async function parseTransactionSignatures(signatures: string[]): Promise<any[]> {
  const key = apiKey();
  if (!key) throw new Error("HELIUS_API_KEY is not configured.");
  const unique = [...new Set(signatures)].slice(0, 100);
  if (!unique.length) return [];
  const response = await fetch(`${HELIUS_BASE}/v1/parsed-events/transactions?api-key=${encodeURIComponent(key)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ transactions: unique }),
    cache: "no-store",
    signal: AbortSignal.timeout(25_000),
  });
  const payload = await response.json().catch(() => null) as any;
  if (!response.ok) throw new Error(payload?.error || `Helius Parsed Events returned HTTP ${response.status}.`);
  const rows = Array.isArray(payload) ? payload
    : Array.isArray(payload?.data) ? payload.data
    : Array.isArray(payload?.transactions) ? payload.transactions : null;
  if (!rows) throw new Error("Helius Parsed Events returned an unrecognised transaction response shape.");
  return rows;
}

export interface HeliusParsedPage {
  data?: any[];
  paginationToken?: string | null;
  scan?: { stoppedOn?: string; scannedTransactions?: number; matchedTransactions?: number; creditsCharged?: number };
}

export async function scanParsedWalletHistory(address: string, limit = 50): Promise<HeliusParsedPage> {
  if (!apiKey()) throw new Error("HELIUS_API_KEY is not configured.");
  const key = new PublicKey(address);
  if (key.toBase58() !== address) throw new Error("Invalid Solana address.");
  const response = await fetch(`${HELIUS_BASE}/v1/parsed-events/scan?api-key=${encodeURIComponent(apiKey()!)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ address, match: {}, limit: Math.min(100, Math.max(1, limit)), budget: { maxScannedTransactions: 5_000 } }),
    cache: "no-store",
    signal: AbortSignal.timeout(25_000),
  });
  const payload = await response.json().catch(() => null) as any;
  if (!response.ok) throw new Error(payload?.error || `Helius Parsed Events Scan returned HTTP ${response.status}.`);
  return {
    data: Array.isArray(payload?.data) ? payload.data : [],
    paginationToken: typeof payload?.paginationToken === "string" ? payload.paginationToken : null,
    scan: payload?.scan,
  };
}

export function heliusConfigured(): boolean { return Boolean(apiKey()); }
