import { NextRequest, NextResponse } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { getMint } from "@solana/spl-token";
import { getSolanaConnection } from "@/lib/solana/connection";
import { allowApiRequest } from "@/lib/request-guard";

export const runtime = "nodejs";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
function toRawUnits(value: string, decimals: number): string {
  if (!/^\d+(?:\.\d+)?$/.test(value)) throw new Error("Enter a positive token amount using ordinary decimal notation.");
  const [whole, fraction = ""] = value.split(".");
  if (fraction.length > decimals) throw new Error(`This mint supports at most ${decimals} decimal places.`);
  const raw = BigInt(whole) * (10n ** BigInt(decimals)) + BigInt((fraction + "0".repeat(decimals)).slice(0, decimals) || "0");
  if (raw <= 0n) throw new Error("Token amount must be greater than zero.");
  return raw.toString();
}

export async function POST(request: NextRequest) {
  const gate = await allowApiRequest(request);
  if (!gate.allowed) return NextResponse.json({ error: "Request rate limit reached." }, { status: 429 });
  try {
    const body = await request.json();
    const mint = String(body?.mint || "");
    const amountUi = String(body?.amount || "");
    const publicKey = new PublicKey(mint);
    const connection = getSolanaConnection();
    const mintInfo = await getMint(connection, publicKey, "confirmed");
    const amount = toRawUnits(amountUi, mintInfo.decimals);
    const hasApiKey = Boolean(process.env.JUPITER_API_KEY?.trim());
    const url = new URL(hasApiKey ? "https://api.jup.ag/swap/v1/quote" : "https://api.jup.ag/swap/v2/order");
    url.searchParams.set("inputMint", mint);
    url.searchParams.set("outputMint", USDC);
    url.searchParams.set("amount", amount);
    if (hasApiKey) {
      url.searchParams.set("slippageBps", "100");
      url.searchParams.set("instructionVersion", "V2");
    }
    const headers: Record<string,string> = { accept: "application/json" };
    if (hasApiKey) headers["x-api-key"] = process.env.JUPITER_API_KEY!;
    const response = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(12_000) });
    const payload: any = await response.json().catch(() => ({}));
    if (!response.ok) return NextResponse.json({ error: `Jupiter quote unavailable (HTTP ${response.status}).`, providerMessage: payload?.error || payload?.message || null }, { status: 502 });
    if (payload?.outAmount === null || payload?.outAmount === undefined || payload?.outAmount === "") return NextResponse.json({ error: "Jupiter returned no output amount for this sell quote.", providerMessage: payload?.error || payload?.message || null }, { status: 502 });
    const decimals = mintInfo.decimals;
    const outputRaw = String(payload.outAmount ?? payload.outputAmount ?? "");
    const outputDecimals = 6;
    return NextResponse.json({
      source: hasApiKey ? "Jupiter Swap API v1 quote endpoint (V2 instruction version)" : "Jupiter Swap API v2 order (quote-only; no API key)", observedAt: new Date().toISOString(),
      input: { mint, amountRaw: amount, decimals, uiAmount: Number(amount) / (10 ** decimals), enteredAmount: amountUi },
      output: { mint: USDC, amountRaw: outputRaw, decimals: outputDecimals, uiAmount: Number(outputRaw) / 1e6 },
      priceImpactPct: payload.priceImpactPct === null || payload.priceImpactPct === undefined ? null : Number(payload.priceImpactPct) * 100,
      routePlan: Array.isArray(payload.routePlan) ? payload.routePlan : [],
      quoteId: payload.requestId ?? null,
      execution: "quote_only_no_transaction_built_or_signed",
      limitations: ["A quote is indicative and not a guaranteed execution price.", "Price impact is included only when returned by the provider; slippage and execution failure remain possible.", "Maximum sell size at 1%, 5% and 10% requires multiple fresh size-specific quotes and is not inferred from this single quote."]
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Exit quote failed.";
    return NextResponse.json({ error: message }, { status: /Invalid public key|token amount|decimal places/i.test(message) ? 400 : 502 });
  }
}
