import { NextRequest, NextResponse } from "next/server";
import { allowApiRequest } from "@/lib/request-guard";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const gate = await allowApiRequest(request);
  if (!gate.allowed) return NextResponse.json({ error: "Request rate limit reached." }, { status: 429 });
  try {
    const url = new URL("https://api.jup.ag/tokens/v2/recent");
    const headers: Record<string,string> = { accept: "application/json" };
    if (process.env.JUPITER_API_KEY) headers["x-api-key"] = process.env.JUPITER_API_KEY;
    const response = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(12_000) });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !Array.isArray(payload)) return NextResponse.json({ error: `Jupiter recent-token feed unavailable (HTTP ${response.status}).` }, { status: 502 });
    return NextResponse.json({
      source: "Jupiter Tokens API v2 /recent", observedAt: new Date().toISOString(),
      records: payload.slice(0, 50).map((token: any) => ({
        mint: token.id ?? null, name: token.name ?? null, symbol: token.symbol ?? null,
        decimals: token.decimals ?? null, tokenProgram: token.tokenProgram ?? null,
        isVerified: typeof token.isVerified === "boolean" ? token.isVerified : null,
        organicScore: Number.isFinite(Number(token.organicScore)) ? Number(token.organicScore) : null,
        organicScoreLabel: token.organicScoreLabel ?? null,
        holderCount: token.holderCount ?? null, liquidityUsd: token.liquidity ?? null,
        firstPool: token.firstPool ?? null, stats24h: token.stats24h ?? null,
        audit: token.audit ?? null, updatedAt: token.updatedAt ?? null,
        providerRaw: token,
      })),
      limitation: "This feed orders tokens by first-pool creation time. It does not establish launchpad origin, current pool health, or complete Solana token coverage."
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Recent launch feed unavailable." }, { status: 502 });
  }
}
