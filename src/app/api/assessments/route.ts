import { NextResponse } from "next/server";
export const runtime = "nodejs";
export async function GET() {
  return NextResponse.json({
    assessments: [],
    persistence: { mode: "browser-local", serverDatabaseConfigured: false },
    note: "Assessment history is stored in the user's browser. This endpoint intentionally does not require PostgreSQL or Supabase.",
  });
}
