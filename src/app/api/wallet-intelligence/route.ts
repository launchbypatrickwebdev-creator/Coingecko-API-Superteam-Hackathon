
import { NextRequest, NextResponse } from "next/server";
import { allowApiRequest } from "@/lib/request-guard";
import { investigateWallet } from "@/lib/wallet-intelligence";

export const runtime = "nodejs";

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
    const address = typeof body?.address === "string" ? body.address.trim() : "";
    const network = typeof body?.network === "string" ? body.network.trim() : "";
    if (!address || address.length > 128) {
      return NextResponse.json({ error: "A public wallet address is required." }, { status: 400 });
    }
    if (!network) {
      return NextResponse.json({ error: "Select a supported network." }, { status: 400 });
    }
    const investigation = await investigateWallet(address, network);
    return NextResponse.json({ investigation });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Wallet investigation failed." },
      { status: 400 },
    );
  }
}
