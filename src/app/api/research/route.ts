import { NextRequest, NextResponse } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { runResearchAgent } from "@/lib/agent/orchestrator";
import { resolvePolicy } from "@/lib/intelligence/policy-engine";
import { allowApiRequest } from "@/lib/request-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const cache = new Map<string, { expires: number; body: any }>();
export async function POST(request: NextRequest) {
  const gate = await allowApiRequest(request);
  if (!gate.allowed) return NextResponse.json(
    { error: "Research rate limit reached. Try again shortly." },
    { status: 429, headers: { "retry-after": String(gate.retryAfter) } },
  );
  try {
    const contentLength = Number(request.headers.get("content-length") || 0);
    if (contentLength > 12_000) return NextResponse.json({ error: "Request body is too large." }, { status: 413 });
    const body = await request.json().catch(() => null);
    const mint = typeof body?.mintAddress === "string" ? body.mintAddress.trim() : "";
    if (!mint || mint.length > 64) return NextResponse.json({ error: "Enter a valid Solana token mint address." }, { status: 400 });
    try { if (new PublicKey(mint).toBase58() !== mint) throw new Error(); }
    catch { return NextResponse.json({ error: "The mint address is not a canonical Solana public key." }, { status: 400 }); }

    const policy = resolvePolicy(body?.policy);
    const rawIntent = body?.transactionIntent;
    let transactionIntent: import("@/types").TransactionIntent | undefined;
    if (rawIntent !== undefined && rawIntent !== null) {
      const direction = rawIntent.direction === "buy" || rawIntent.direction === "sell" ? rawIntent.direction : null;
      const amountUsd = Number(rawIntent.amountUsd);
      const poolAddress = typeof rawIntent.poolAddress === "string" ? rawIntent.poolAddress.trim() : "";
      if (!direction || !Number.isFinite(amountUsd) || amountUsd <= 0 || amountUsd > 10_000_000) {
        return NextResponse.json({ error: "Transaction intent requires direction buy/sell and a USD notional between 0 and 10,000,000." }, { status: 400 });
      }
      if (poolAddress && poolAddress.length > 64) return NextResponse.json({ error: "Pool address is too long." }, { status: 400 });
      transactionIntent = { direction, amountUsd, poolAddress: poolAddress || null };
    }
    const cacheKey = `${mint}:${JSON.stringify(policy)}:${JSON.stringify(transactionIntent ?? null)}`;
    const cached = cache.get(cacheKey);
    if (cached && cached.expires > Date.now()) return NextResponse.json(cached.body, { headers: { "x-research-cache": "HIT" } });

    const result = await runResearchAgent(mint, policy, transactionIntent);
    const response = {
      ...result,
      persistence: { saved: false, mode: "browser-local", serverDatabaseConfigured: false },
    };
    cache.set(cacheKey, { expires: Date.now() + Math.max(10_000, Number(process.env.RESEARCH_CACHE_TTL_MS || 60_000)), body: response });
    if (cache.size > 250) {
      for (const [key, value] of cache) if (value.expires <= Date.now()) cache.delete(key);
      while (cache.size > 250) {
        const first = cache.keys().next().value;
        if (first) cache.delete(first); else break;
      }
    }
    return NextResponse.json(response, { headers: { "x-research-cache": "MISS" } });
  } catch (error) {
    console.error("Research failed", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Research failed unexpectedly." }, { status: 500 });
  }
}
