import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getCrmSession } from "@/lib/crm/auth";
import { isDbConfigured, query } from "@/lib/crm/db";
import type { CrmActivity } from "@/lib/crm/types";

const HEADERS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow, noarchive" };

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const session = await getCrmSession();
  if (!session) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401, headers: HEADERS });
  if (!isDbConfigured()) return NextResponse.json({ ok: false, error: "DB not configured" }, { status: 503, headers: HEADERS });

  const { id } = await context.params;
  let body: { note?: string };
  try {
    body = (await req.json()) as { note?: string };
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400, headers: HEADERS });
  }

  const note = String(body.note ?? "").trim().slice(0, 4000);
  if (!note) return NextResponse.json({ ok: false, error: "Note cannot be empty" }, { status: 400, headers: HEADERS });

  const res = await query<CrmActivity>(
    `INSERT INTO crm_activities (id, lead_id, kind, body) VALUES ($1, $2, 'note', $3) RETURNING *`,
    [crypto.randomUUID(), id, note],
  );
  await query(`UPDATE crm_leads SET updated_at = NOW() WHERE id = $1`, [id]);

  return NextResponse.json({ ok: true, activity: res.rows[0] }, { status: 201, headers: HEADERS });
}
