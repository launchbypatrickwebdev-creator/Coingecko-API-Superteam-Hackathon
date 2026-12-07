import { NextRequest, NextResponse } from "next/server";
import type { Assessment } from "@/types";
import { toJasnyxAttachment } from "@/lib/jasnyx/integration-contract";
export const runtime = "nodejs";

function isAssessment(value: any): value is Assessment {
  return Boolean(value && typeof value === "object"
    && typeof value.id === "string" && value.id.length <= 128
    && typeof value.mintAddress === "string" && value.mintAddress.length <= 64
    && typeof value.assessedAt === "string"
    && ["PROCEED WITH CAUTION", "REQUEST MORE EVIDENCE", "HIGH RISK SIGNALS", "INSUFFICIENT DATA"].includes(value.recommendation)
    && ["low", "moderate", "elevated", "high", "unknown"].includes(value.riskLevel)
    && Array.isArray(value.evidence) && value.evidence.length <= 500
    && value.evidence.every((item: any) => item && typeof item.title === "string" && typeof item.source === "string")
    && value.dataQuality && typeof value.dataQuality === "object"
    && Number.isFinite(value.dataQuality.marketEvidenceCount));
}
export async function POST(request: NextRequest) {
  const secret = process.env.JASNYX_INTEGRATION_SECRET;
  if (!secret) return NextResponse.json({ error: "Jasnyx integration is disabled until JASNYX_INTEGRATION_SECRET is configured." }, { status: 503 });
  if (request.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  if (Number(request.headers.get("content-length") || 0) > 2_000_000) {
    return NextResponse.json({ error: "Assessment attachment is too large." }, { status: 413 });
  }
  try {
    const body = await request.json();
    const assessment = body?.assessment;
    const dealId = typeof body?.dealId === "string" ? body.dealId.trim() : "";
    if (!isAssessment(assessment) || !dealId || dealId.length > 128) {
      return NextResponse.json({ error: "A valid assessment payload and dealId are required." }, { status: 400 });
    }
    return NextResponse.json({
      attachment: toJasnyxAttachment(assessment, dealId),
      note: "Read-only attachment contract only. This endpoint does not mutate a Jasnyx deal, authorize a wallet, change deal state, or trigger settlement.",
    });
  } catch {
    return NextResponse.json({ error: "Invalid integration request." }, { status: 400 });
  }
}
