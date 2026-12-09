import { NextResponse } from "next/server";
import { getCrmSession } from "@/lib/crm/auth";
import { captureLead, isDbConfigured, query } from "@/lib/crm/db";
import { STAGES, type CrmLead, type LeadStage } from "@/lib/crm/types";

const HEADERS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow, noarchive" };
const VALID_STAGES = new Set<string>(STAGES.map((s) => s.id));

export async function GET(req: Request) {
  const session = await getCrmSession();
  if (!session) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401, headers: HEADERS });
  if (!isDbConfigured()) {
    return NextResponse.json({ ok: true, dbConfigured: false, leads: [], stats: null }, { status: 200, headers: HEADERS });
  }

  const url = new URL(req.url);
  const stage = url.searchParams.get("stage")?.trim();
  const q = url.searchParams.get("q")?.trim();

  const where: string[] = [];
  const params: unknown[] = [];

  if (stage && VALID_STAGES.has(stage)) {
    params.push(stage);
    where.push(`stage = $${params.length}`);
  }
  if (q) {
    params.push(`%${q.toLowerCase()}%`);
    where.push(
      `(LOWER(name) LIKE $${params.length} OR LOWER(email) LIKE $${params.length} OR LOWER(COALESCE(company,'')) LIKE $${params.length} OR LOWER(need) LIKE $${params.length})`,
    );
  }

  try {
    const leadsRes = await query<CrmLead>(
      `SELECT * FROM crm_leads ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
       ORDER BY
         CASE WHEN stage IN ('won','lost') THEN 1 ELSE 0 END ASC,
         COALESCE(next_followup_at, created_at) ASC,
         created_at DESC
       LIMIT 300`,
      params,
    );

    const allRes = await query<Pick<CrmLead, "stage" | "deal_value" | "need" | "source_url" | "next_followup_at" | "unread_count">>(
      `SELECT stage, deal_value, need, source_url, next_followup_at, unread_count FROM crm_leads`,
    );

    const unreadMailRes = await query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM crm_emails WHERE direction = 'inbound' AND is_read = FALSE`,
    );

    const now = Date.now();
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);
    const todayCutoff = endOfToday.getTime();

    let openPipelineValue = 0;
    let wonRevenue = 0;
    let wonCount = 0;
    let lostCount = 0;
    let newCount = 0;
    let overdueFollowups = 0;
    let dueTodayFollowups = 0;
    const bySource = new Map<string, { source: string; leads: number; won: number; value: number }>();
    const byNeed = new Map<string, { need: string; leads: number; value: number }>();

    for (const r of allRes.rows) {
      const val = Number(r.deal_value) || 0;
      if (r.stage === "won") {
        wonRevenue += val;
        wonCount++;
      } else if (r.stage === "lost") {
        lostCount++;
      } else {
        openPipelineValue += val;
        if (r.stage === "new") newCount++;
        if (r.next_followup_at) {
          const ts = new Date(r.next_followup_at).getTime();
          if (ts < now) overdueFollowups++;
          else if (ts <= todayCutoff) dueTodayFollowups++;
        }
      }

      const src = (r.source_url || "direct").trim();
      const sEntry = bySource.get(src) ?? { source: src, leads: 0, won: 0, value: 0 };
      sEntry.leads++;
      if (r.stage === "won") sEntry.won++;
      if (r.stage !== "lost") sEntry.value += val;
      bySource.set(src, sEntry);

      const needKey = (r.need || "Explainer").trim();
      const nEntry = byNeed.get(needKey) ?? { need: needKey, leads: 0, value: 0 };
      nEntry.leads++;
      if (r.stage !== "lost") nEntry.value += val;
      byNeed.set(needKey, nEntry);
    }

    const closed = wonCount + lostCount;
    const stats = {
      totalLeads: allRes.rows.length,
      newCount,
      overdueFollowups,
      dueTodayFollowups,
      unreadMail: Number(unreadMailRes.rows[0]?.count || "0"),
      openPipelineValue,
      wonRevenue,
      wonCount,
      winRate: closed > 0 ? Math.round((wonCount / closed) * 100) : 0,
      avgDealValue:
        wonCount > 0
          ? Math.round(wonRevenue / wonCount)
          : allRes.rows.length > 0
            ? Math.round((openPipelineValue + wonRevenue) / Math.max(1, allRes.rows.length - lostCount))
            : 0,
      topSources: [...bySource.values()].sort((a, b) => b.leads - a.leads).slice(0, 8),
      byNeed: [...byNeed.values()].sort((a, b) => b.leads - a.leads).slice(0, 8),
    };

    return NextResponse.json({ ok: true, dbConfigured: true, leads: leadsRes.rows, stats }, { status: 200, headers: HEADERS });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to load leads" },
      { status: 500, headers: HEADERS },
    );
  }
}

export async function POST(req: Request) {
  const session = await getCrmSession();
  if (!session) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401, headers: HEADERS });
  if (!isDbConfigured()) {
    return NextResponse.json({ ok: false, error: "DATABASE_URL is not configured" }, { status: 503, headers: HEADERS });
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400, headers: HEADERS });
  }

  const name = String(body.name ?? "").trim();
  const email = String(body.email ?? "").trim();
  if (!name || !email || !email.includes("@")) {
    return NextResponse.json({ ok: false, error: "Name and valid email are required" }, { status: 400, headers: HEADERS });
  }

  const stageRaw = String(body.stage ?? "new");
  const stage: LeadStage = VALID_STAGES.has(stageRaw) ? (stageRaw as LeadStage) : "new";
  const dealValue = body.deal_value !== undefined ? Number(body.deal_value) : undefined;

  try {
    const lead = await captureLead({
      name,
      email,
      company: body.company ? String(body.company) : undefined,
      phone: body.phone ? String(body.phone) : undefined,
      need: body.need ? String(body.need) : "Explainer",
      budget: body.budget ? String(body.budget) : "Not sure yet",
      deal_value: Number.isFinite(dealValue) ? dealValue : undefined,
      stage,
      source_url: body.source_url ? String(body.source_url) : "manual",
      message: body.message ? String(body.message) : "",
    });
    return NextResponse.json({ ok: true, lead }, { status: 201, headers: HEADERS });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to create lead" },
      { status: 500, headers: HEADERS },
    );
  }
}
