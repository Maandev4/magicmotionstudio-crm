import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getCrmSession } from "@/lib/crm/auth";
import { isDbConfigured, query } from "@/lib/crm/db";
import { STAGES, type CrmActivity, type CrmEmail, type CrmLead } from "@/lib/crm/types";

const HEADERS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow, noarchive" };
const VALID_STAGES = new Set<string>(STAGES.map((s) => s.id));
const VALID_PRIORITIES = new Set(["hot", "normal", "low"]);

export async function GET(_req: Request, context: { params: Promise<{ id: string }> }) {
  const session = await getCrmSession();
  if (!session) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401, headers: HEADERS });
  if (!isDbConfigured()) return NextResponse.json({ ok: false, error: "DB not configured" }, { status: 503, headers: HEADERS });

  const { id } = await context.params;
  const leadRes = await query<CrmLead>(`SELECT * FROM crm_leads WHERE id = $1`, [id]);
  const lead = leadRes.rows[0];
  if (!lead) return NextResponse.json({ ok: false, error: "Lead not found" }, { status: 404, headers: HEADERS });

  await query(`UPDATE crm_emails SET is_read = TRUE WHERE lead_id = $1 AND is_read = FALSE`, [id]);
  if (lead.unread_count > 0) {
    await query(`UPDATE crm_leads SET unread_count = 0 WHERE id = $1`, [id]);
    lead.unread_count = 0;
  }

  const [emailsRes, activitiesRes] = await Promise.all([
    query<CrmEmail>(
      `SELECT * FROM crm_emails WHERE lead_id = $1 OR LOWER(from_email) = LOWER($2) OR LOWER(to_email) = LOWER($2) ORDER BY sent_at DESC LIMIT 60`,
      [id, lead.email],
    ),
    query<CrmActivity>(`SELECT * FROM crm_activities WHERE lead_id = $1 ORDER BY created_at DESC LIMIT 60`, [id]),
  ]);

  return NextResponse.json(
    { ok: true, lead, emails: emailsRes.rows, activities: activitiesRes.rows },
    { status: 200, headers: HEADERS },
  );
}

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  const session = await getCrmSession();
  if (!session) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401, headers: HEADERS });
  if (!isDbConfigured()) return NextResponse.json({ ok: false, error: "DB not configured" }, { status: 503, headers: HEADERS });

  const { id } = await context.params;
  const existing = await query<CrmLead>(`SELECT * FROM crm_leads WHERE id = $1`, [id]);
  const prev = existing.rows[0];
  if (!prev) return NextResponse.json({ ok: false, error: "Lead not found" }, { status: 404, headers: HEADERS });

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400, headers: HEADERS });
  }

  const sets: string[] = ["updated_at = NOW()"];
  const params: unknown[] = [id];
  const logs: { kind: CrmActivity["kind"]; body: string }[] = [];

  if (typeof body.stage === "string" && VALID_STAGES.has(body.stage) && body.stage !== prev.stage) {
    params.push(body.stage);
    sets.push(`stage = $${params.length}`);
    const label = STAGES.find((s) => s.id === body.stage)?.label ?? body.stage;
    logs.push({ kind: "stage_change", body: `Moved stage to ${label}` });
    if (body.stage === "won" || body.stage === "lost") {
      sets.push(`next_followup_at = NULL`);
    }
  }

  if (typeof body.priority === "string" && VALID_PRIORITIES.has(body.priority)) {
    params.push(body.priority);
    sets.push(`priority = $${params.length}`);
  }

  if (body.deal_value !== undefined) {
    const val = Math.max(0, Math.round(Number(body.deal_value) || 0));
    params.push(val);
    sets.push(`deal_value = $${params.length}`);
  }

  if (body.company !== undefined) {
    params.push(body.company ? String(body.company).trim() : null);
    sets.push(`company = $${params.length}`);
  }

  if (body.phone !== undefined) {
    params.push(body.phone ? String(body.phone).trim() : null);
    sets.push(`phone = $${params.length}`);
  }

  if (body.need !== undefined && String(body.need).trim()) {
    params.push(String(body.need).trim());
    sets.push(`need = $${params.length}`);
  }

  if (body.budget !== undefined && String(body.budget).trim()) {
    params.push(String(body.budget).trim());
    sets.push(`budget = $${params.length}`);
  }

  if (body.next_followup_at !== undefined) {
    if (body.next_followup_at === null || body.next_followup_at === "") {
      sets.push(`next_followup_at = NULL`);
      logs.push({ kind: "followup_done", body: "Marked follow-up complete" });
    } else {
      const dt = new Date(String(body.next_followup_at));
      if (!Number.isNaN(dt.getTime())) {
        params.push(dt.toISOString());
        sets.push(`next_followup_at = $${params.length}`);
        logs.push({
          kind: "followup_done",
          body: `Scheduled follow-up for ${dt.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`,
        });
      }
    }
  }

  const updated = await query<CrmLead>(`UPDATE crm_leads SET ${sets.join(", ")} WHERE id = $1 RETURNING *`, params);
  for (const log of logs) {
    await query(`INSERT INTO crm_activities (id, lead_id, kind, body) VALUES ($1, $2, $3, $4)`, [
      crypto.randomUUID(),
      id,
      log.kind,
      log.body,
    ]);
  }

  return NextResponse.json({ ok: true, lead: updated.rows[0] }, { status: 200, headers: HEADERS });
}

export async function DELETE(_req: Request, context: { params: Promise<{ id: string }> }) {
  const session = await getCrmSession();
  if (!session) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401, headers: HEADERS });
  if (!isDbConfigured()) return NextResponse.json({ ok: false, error: "DB not configured" }, { status: 503, headers: HEADERS });

  const { id } = await context.params;
  await query(`DELETE FROM crm_leads WHERE id = $1`, [id]);
  return NextResponse.json({ ok: true }, { status: 200, headers: HEADERS });
}
