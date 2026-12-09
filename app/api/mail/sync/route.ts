import { NextResponse } from "next/server";
import { getCrmSession } from "@/lib/crm/auth";
import { isDbConfigured } from "@/lib/crm/db";
import { syncHostingerMail } from "@/lib/crm/mail";

// Full-history IMAP backfill runs in batches within this window (see SYNC_TIME_BUDGET_MS).
export const maxDuration = 60;

const HEADERS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow, noarchive" };

export async function POST() {
  const session = await getCrmSession();
  if (!session) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401, headers: HEADERS });
  if (!isDbConfigured()) {
    return NextResponse.json({ ok: false, error: "DATABASE_URL is not configured" }, { status: 503, headers: HEADERS });
  }

  const result = await syncHostingerMail();
  return NextResponse.json({ ok: !result.error, ...result }, { status: result.error ? 502 : 200, headers: HEADERS });
}
