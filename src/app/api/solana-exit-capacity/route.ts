import { NextRequest, NextResponse } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { getMint } from "@solana/spl-token";
import { getSolanaConnection } from "@/lib/solana/connection";
import { allowApiRequest } from "@/lib/request-guard";

export const runtime = "nodejs";
export const maxDuration = 60;
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const SAMPLE_PCTS = [20, 40, 70, 100];
function toRawUnits(value: string, decimals: number): string {
  if (!/^\d+(?:\.\d+)?$/.test(value)) throw new Error("Enter a positive maximum token amount using ordinary decimal notation.");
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
    const maxAmountUi = String(body?.maxAmount || "");
    const publicKey = new PublicKey(mint);
    const mintInfo = await getMint(getSolanaConnection(), publicKey, "confirmed");
    const maxRaw = toRawUnits(maxAmountUi, mintInfo.decimals);
    const apiKey = process.env.JUPITER_API_KEY?.trim();
    if (!apiKey) return NextResponse.json({ error: "JUPITER_API_KEY is required for multi-size price-impact sampling. A keyless quote is still available in the single-quote tool." }, { status: 503 });
    const quotes: Array<{ samplePct: number; amountRaw: string; impactPct: number | null; outAmount: string | null; status: string }> = [];
    for (const samplePct of SAMPLE_PCTS) {
      const amount = (BigInt(maxRaw) * BigInt(samplePct) / 100n).toString();
      if (amount === "0") continue;
      const url = new URL("https://api.jup.ag/swap/v1/quote");
      url.searchParams.set("inputMint", mint);
      url.searchParams.set("outputMint", USDC);
      url.searchParams.set("amount", amount);
      url.searchParams.set("slippageBps", "100");
      url.searchParams.set("instructionVersion", "V2");
      const headers: Record<string,string> = { accept: "application/json" };
      headers["x-api-key"] = apiKey;
      const response = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(12_000) });
      const payload: any = await response.json().catch(() => ({}));
      if (!response.ok) {
        quotes.push({ samplePct, amountRaw: amount, impactPct: null, outAmount: null, status: `HTTP ${response.status}` });
        if ([401, 402, 403, 429].includes(response.status)) break;
        continue;
      }
      const rawImpact = payload.priceImpactPct === null || payload.priceImpactPct === undefined || payload.priceImpactPct === "" ? NaN : Number(payload.priceImpactPct);
      quotes.push({
        samplePct, amountRaw: amount,
        impactPct: Number.isFinite(rawImpact) ? rawImpact * 100 : null,
        outAmount: typeof payload.outAmount === "string" ? payload.outAmount : null,
        status: "quoted",
      });
    }
    const thresholds = [1, 5, 10].map(threshold => {
      const eligible = quotes.filter(q => q.status === "quoted" && q.impactPct !== null && q.impactPct <= threshold).sort((a,b)=>BigInt(a.amountRaw)>BigInt(b.amountRaw)?-1:1);
      const best = eligible[0] || null;
      return { thresholdPct: threshold, largestTestedAmountRaw: best?.amountRaw ?? null, samplePctOfEnteredMaximum: best?.samplePct ?? null, estimatedUsdcOut: best?.outAmount ? Number(best.outAmount)/1e6 : null, method: "largest of four tested sizes; not a continuous maximum" };
    });
    // Adaptive binary-search quote estimation. This narrows the largest tested
    // amount under each impact threshold; it is not an exact or executable guarantee.
    const continuousEstimates = await Promise.all([1, 5, 10].map(async thresholdPct => {
      let low = 0n;
      let high = BigInt(maxRaw);
      let best: { amountRaw: string; outAmount: string; impactPct: number } | null = null;
      const cache = new Map<string, { ok: boolean; outAmount: string | null; impactPct: number | null }>();
      const quoteAt = async (amount: bigint) => {
        const key = amount.toString();
        const cached = cache.get(key);
        if (cached) return cached;
        const url = new URL("https://api.jup.ag/swap/v1/quote");
        url.searchParams.set("inputMint", mint);
        url.searchParams.set("outputMint", USDC);
        url.searchParams.set("amount", key);
        url.searchParams.set("slippageBps", "100");
        url.searchParams.set("instructionVersion", "V2");
        const response = await fetch(url, { headers: { accept: "application/json", "x-api-key": apiKey }, cache: "no-store", signal: AbortSignal.timeout(12_000) });
        const payload: any = await response.json().catch(() => ({}));
        const impact = Number(payload?.priceImpactPct);
        const result = { ok: response.ok, outAmount: typeof payload?.outAmount === "string" ? payload.outAmount : null, impactPct: Number.isFinite(impact) ? impact * 100 : null };
        cache.set(key, result);
        return result;
      };
      for (let iteration = 0; iteration < 8 && low < high; iteration++) {
        const mid = (low + high + 1n) / 2n;
        const quote = await quoteAt(mid);
        if (quote.ok && quote.outAmount && quote.impactPct !== null && quote.impactPct <= thresholdPct) {
          low = mid;
          best = { amountRaw: mid.toString(), outAmount: quote.outAmount, impactPct: quote.impactPct };
        } else {
          high = mid - 1n;
        }
      }
      if (low > 0n && !best) {
        const quote = await quoteAt(low);
        if (quote.ok && quote.outAmount && quote.impactPct !== null && quote.impactPct <= thresholdPct) best = { amountRaw: low.toString(), outAmount: quote.outAmount, impactPct: quote.impactPct };
      }
      return {
        thresholdPct, estimatedMaximumRaw: best?.amountRaw ?? null,
        estimatedMaximumUi: best ? Number(best.amountRaw) / (10 ** mintInfo.decimals) : null,
        estimatedUsdcOut: best ? Number(best.outAmount) / 1e6 : null,
        observedImpactPct: best?.impactPct ?? null,
        quoteCount: cache.size, iterations: 8,
        method: "adaptive binary search over live Jupiter quotes",
        status: best ? "estimated" : "no_qualifying_quote",
      };
    }));
    return NextResponse.json({
      source: "Jupiter Swap API v1 quote endpoint", observedAt: new Date().toISOString(),
      mint, decimals: mintInfo.decimals, maximumTestedRaw: maxRaw, maximumTestedUi: maxAmountUi,
      samples: quotes.map(q=>({...q, tokenUiAmount: Number(q.amountRaw)/(10**mintInfo.decimals)})),
      thresholds,
      continuousEstimates,
      limitations: ["The adaptive binary-search result is still an estimate from discrete live quotes, not a mathematically exact continuous maximum.", "Jupiter priceImpactPct is converted from its fractional representation to percent.", "Quotes are indicative and do not guarantee execution; liquidity and routing can change.", "This tests the current route only and does not simulate future holder dumps or coordinated sell pressure."]
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Exit capacity estimate failed.";
    return NextResponse.json({ error: message }, { status: /Invalid public key|token amount|decimal places/i.test(message) ? 400 : 502 });
  }
}
