import { NextResponse } from "next/server";
export const runtime = "nodejs";
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return NextResponse.json({
    error: "Assessment history is stored in the browser and is not available through server-side ID lookup.",
    assessmentId: id,
    storageMode: "browser-local",
  }, { status: 404 });
}
