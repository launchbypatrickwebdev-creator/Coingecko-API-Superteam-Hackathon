import { NextRequest, NextResponse } from "next/server";
import { allowApiRequest } from "@/lib/request-guard";
import {
  indexWalletHistory, inspectSecuritySurface, inspectAuthorizationCoverage,
  buildIdentityEvidence, verifySolanaWalletControl, valueAsset, simulateHolderDump, assessLaunchOrigin,
} from "@/lib/advanced-intelligence";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const gate = await allowApiRequest(request);
  if (!gate.allowed) return NextResponse.json({ error: "Request rate limit reached.", retryAfter: gate.retryAfter }, { status: 429, headers: { "retry-after": String(gate.retryAfter) } });
  try {
    const body = await request.json();
    const action = String(body?.action ?? "");
    if (action === "history") {
      const network = String(body?.network ?? "").toLowerCase();
      const address = String(body?.address ?? "").trim();
      if (!network || !address) return NextResponse.json({ error: "network and public address are required." }, { status: 400 });
      return NextResponse.json({ result: await indexWalletHistory(network, address, Number(body?.limit), typeof body?.cursor === "string" ? body.cursor : undefined) });
    }
    if (action === "security") {
      const network = String(body?.network ?? "").toLowerCase();
      const address = String(body?.address ?? "").trim();
      if (!network || !address) return NextResponse.json({ error: "network and address are required." }, { status: 400 });
      return NextResponse.json({ result: await inspectSecuritySurface(network, address) });
    }
    if (action === "authorizations") {
      const network = String(body?.network ?? "").toLowerCase();
      const address = String(body?.address ?? "").trim();
      if (!network || !address) return NextResponse.json({ error: "network and address are required." }, { status: 400 });
      return NextResponse.json({ result: await inspectAuthorizationCoverage(network, address) });
    }
    if (action === "identity-evidence") {
      return NextResponse.json({ result: buildIdentityEvidence({ links: Array.isArray(body?.links) ? body.links : [] }) });
    }
    if (action === "verify-solana-wallet-control") {
      const address = String(body?.address ?? "").trim();
      const signature = String(body?.signature ?? "").trim();
      const nonce = String(body?.nonce ?? "").trim();
      const issuedAt = String(body?.issuedAt ?? "").trim();
      if (!address || !signature || !nonce || !issuedAt) return NextResponse.json({ error: "address, signature, nonce and issuedAt are required." }, { status: 400 });
      return NextResponse.json({ result: verifySolanaWalletControl({ address, signature, nonce, issuedAt }) });
    }
    if (action === "valuation") {
      const network = String(body?.network ?? "").toLowerCase();
      const address = String(body?.address ?? "").trim();
      if (!network || !address) return NextResponse.json({ error: "network and asset address are required." }, { status: 400 });
      return NextResponse.json({ result: await valueAsset({ network, address, assetType: String(body?.assetType ?? "token") }) });
    }
    if (action === "launch-origin") {
      const mint = String(body?.mint ?? "").trim();
      if (!mint) return NextResponse.json({ error: "mint is required." }, { status: 400 });
      return NextResponse.json({ result: await assessLaunchOrigin(mint) });
    }
    if (action === "holder-dump-simulation") {
      return NextResponse.json({ result: simulateHolderDump(body ?? {}) });
    }
    return NextResponse.json({ error: "Unsupported action. Use history, security, authorizations, identity-evidence, verify-solana-wallet-control, valuation, launch-origin or holder-dump-simulation." }, { status: 400 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Advanced intelligence request failed.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
