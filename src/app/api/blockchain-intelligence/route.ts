import { NextRequest, NextResponse } from "next/server";
import { allowApiRequest } from "@/lib/request-guard";
import { inspectAdditionalChainWallet, type AdditionalNetworkId } from "@/lib/blockchain/adapters/additional";
import { BLOCKCHAIN_NETWORK_CATALOG, getNetworkCapabilityStatus } from "@/lib/blockchain/registry";

export const runtime = "nodejs";

export async function GET() {
  const networks = BLOCKCHAIN_NETWORK_CATALOG.map(network => ({
    ...network,
    capability: getNetworkCapabilityStatus(network.id),
  }));
  return NextResponse.json({
    name: "Jasnyx Blockchain Intelligence",
    schemaVersion: "1.0",
    observedAt: new Date().toISOString(),
    purpose: "Shared multi-chain evidence and investigation infrastructure for Token, Wallet, Transaction and Market Integrity Intelligence.",
    pipeline: ["fetch", "decode", "verify", "correlate", "preserve"],
    evidenceModel: {
      preserveNativeReferences: true,
      examples: { solana: "signature + slot", evm: "transaction hash + block number", bitcoin: "transaction ID + height", xrpl: "transaction ID + ledger index", ton: "transaction hash + logical time", sui: "digest + checkpoint", aptos: "transaction hash + version" },
      verificationLevels: ["rpc_observed", "provider_reported", "cross_checked", "unverified"],
    },
    networks,
    limitations: [
      "A network being listed does not mean every capability is available or live-provider connectivity has been verified.",
      "Phase 2 and Phase 3 have read-only wallet investigation adapters; token-specific contract analysis, full historical indexing and authorization monitoring remain capability-limited.",
      "Explorer links are references only; research evidence comes from RPC and indexed/parsed providers.",
      "A standard RPC endpoint does not provide complete address-wide history; indexers are required for comprehensive historical research.",
    ],
  });
}


const ADDITIONAL_NETWORKS = new Set<AdditionalNetworkId>(["bitcoin", "xrpl", "tron", "ton", "sui", "aptos", "near", "cosmos"]);

export async function POST(request: NextRequest) {
  const gate = await allowApiRequest(request);
  if (!gate.allowed) {
    return NextResponse.json(
      { error: "Request rate limit reached. Try again shortly." },
      { status: 429, headers: { "retry-after": String(gate.retryAfter) } },
    );
  }
  try {
    const body = await request.json();
    const network = typeof body?.network === "string" ? body.network.trim() : "";
    const address = typeof body?.address === "string" ? body.address.trim() : "";
    if (!ADDITIONAL_NETWORKS.has(network as AdditionalNetworkId)) {
      return NextResponse.json({ error: "Select a Phase 2 or Phase 3 network with an implemented adapter." }, { status: 400 });
    }
    if (!address || address.length > 128) {
      return NextResponse.json({ error: "A public wallet address is required." }, { status: 400 });
    }
    const investigation = await inspectAdditionalChainWallet(network as AdditionalNetworkId, address);
    return NextResponse.json({ investigation });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Blockchain investigation failed.";
    const status = /valid .* public address/i.test(message) ? 400 : 502;
    return NextResponse.json({ error: message }, { status });
  }
}
