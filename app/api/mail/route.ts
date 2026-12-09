import { NextResponse } from "next/server";
import { getCrmSession } from "@/lib/crm/auth";
import { isDbConfigured, query } from "@/lib/crm/db";
import { sendCrmEmail } from "@/lib/crm/mail";
import type { CrmEmail } from "@/lib/crm/types";

const HEADERS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow, noarchive" };
type EmailWithLead = CrmEmail & { lead_name?: string | null; lead_stage?: string | null };

export async function GET(req: Request) {
  const session = await getCrmSession();
  if (!session) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401, headers: HEADERS });
  if (!isDbConfigured()) return NextResponse.json({ ok: true, dbConfigured: false, emails: [] }, { status: 200, headers: HEADERS });

  const url = new URL(req.url);
  const filter = url.searchParams.get("filter") || "all";

  const mailbox = (url.searchParams.get("mailbox") || "all").trim().toLowerCase();

  const conditions: string[] = [];
  const params: unknown[] = [];
  if (filter === "unread") conditions.push("e.direction = 'inbound' AND e.is_read = FALSE");
  else if (filter === "leads") conditions.push("e.lead_id IS NOT NULL");
  else if (filter === "sent") conditions.push("e.direction = 'outbound'");
  if (mailbox !== "all") {
    params.push(mailbox);
    conditions.push(`e.mailbox = $${params.length}`);
  }
  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

  try {
    const res = await query<EmailWithLead>(
      `SELECT e.*, l.name AS lead_name, l.stage AS lead_stage
       FROM crm_emails e
       LEFT JOIN crm_leads l ON l.id = e.lead_id
       ${where}
       ORDER BY e.sent_at DESC
       LIMIT 300`,
      params,
    );
    return NextResponse.json({ ok: true, dbConfigured: true, emails: res.rows }, { status: 200, headers: HEADERS });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to load inbox" },
      { status: 500, headers: HEADERS },
    );
  }
}

export async function POST(req: Request) {
  const session = await getCrmSession();
  if (!session) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401, headers: HEADERS });
  if (!isDbConfigured()) return NextResponse.json({ ok: false, error: "DATABASE_URL is not configured" }, { status: 503, headers: HEADERS });

  let body: { to?: string; subject?: string; text?: string; leadId?: string | null; inReplyTo?: string | null; advanceToQuoted?: boolean; fromMailbox?: string | null };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400, headers: HEADERS });
  }

  try {
    const result = await sendCrmEmail({
      to: String(body.to ?? ""),
      subject: String(body.subject ?? ""),
      text: String(body.text ?? ""),
      leadId: body.leadId ?? null,
      inReplyTo: body.inReplyTo ?? null,
      advanceToQuoted: body.advanceToQuoted !== false,
      fromMailbox: body.fromMailbox ? String(body.fromMailbox) : null,
    });
    if (!result.ok) {
      return NextResponse.json({ ok: false, error: result.error }, { status: 400, headers: HEADERS });
    }
    return NextResponse.json(result, { status: 200, headers: HEADERS });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to send email" },
      { status: 500, headers: HEADERS },
    );
  }
}

export async function PATCH(req: Request) {
  const session = await getCrmSession();
  if (!session) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401, headers: HEADERS });
  if (!isDbConfigured()) return NextResponse.json({ ok: false, error: "DB not configured" }, { status: 503, headers: HEADERS });

  let body: { id?: string; is_read?: boolean };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400, headers: HEADERS });
  }
  if (!body.id) return NextResponse.json({ ok: false, error: "Missing email id" }, { status: 400, headers: HEADERS });

  await query(`UPDATE crm_emails SET is_read = $2 WHERE id = $1`, [body.id, body.is_read !== false]);
  return NextResponse.json({ ok: true }, { status: 200, headers: HEADERS });
}
