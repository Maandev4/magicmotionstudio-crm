import { NextResponse } from "next/server";
import { safeStrEq } from "@/lib/crm/auth";
import { captureLead, isDbConfigured } from "@/lib/crm/db";
import { sendPushAlert } from "@/lib/crm/push";

const HEADERS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow, noarchive" };

const cleanLine = (raw: unknown, max = 300) =>
  String(raw ?? "")
    .replace(/[\r\n\u0000-\u001f\u007f]+/g, " ")
    .trim()
    .slice(0, max);

const cleanMessage = (raw: unknown, max = 2000) =>
  String(raw ?? "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, "")
    .trim()
    .slice(0, max);

/**
 * Receives new quote leads forwarded from magicmotionstudio.com POST /api/contact.
 * Fails closed unless CRM_WEBHOOK_SECRET is configured and matches the x-webhook-secret header.
 */
export async function POST(req: Request) {
  const expectedSecret = process.env.CRM_WEBHOOK_SECRET?.trim();
  if (!expectedSecret) {
    return NextResponse.json({ ok: false, error: "CRM_WEBHOOK_SECRET not configured" }, { status: 503, headers: HEADERS });
  }

  const providedSecret = (req.headers.get("x-webhook-secret") || "").trim();
  if (!providedSecret || !safeStrEq(providedSecret, expectedSecret)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401, headers: HEADERS });
  }

  if (!isDbConfigured()) {
    return NextResponse.json({ ok: false, error: "DATABASE_URL is not configured" }, { status: 503, headers: HEADERS });
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400, headers: HEADERS });
  }

  const name = cleanLine(body.name, 120);
  const email = cleanLine(body.email, 254).toLowerCase();
  if (!name || !email || !email.includes("@")) {
    return NextResponse.json({ ok: false, error: "Name and valid email are required" }, { status: 400, headers: HEADERS });
  }

  const need = cleanLine(body.need, 80) || "Explainer";
  const budget = cleanLine(body.budget, 80) || "Not sure yet";
  const sourceUrl = cleanLine(body.source_url ?? body.source, 160) || "site";
  const heardAbout = cleanLine(body.heard_about ?? body.heard, 120) || "(not given)";
  const message = cleanMessage(body.message, 2000);

  try {
    const saved = await captureLead({
      name,
      email,
      company: body.company ? cleanLine(body.company, 120) : undefined,
      phone: body.phone ? cleanLine(body.phone, 60) : undefined,
      need,
      budget,
      source_url: sourceUrl,
      heard_about: heardAbout,
      message,
    });

    await sendPushAlert({
      title: `New Lead: ${saved.name}`,
      body: `${saved.need} (${saved.budget}) from ${saved.source_url}`,
      url: `/?lead=${saved.id}`,
      tag: `lead-${saved.id}`,
    }).catch(() => {});

    return NextResponse.json({ ok: true, leadId: saved.id }, { status: 201, headers: HEADERS });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to save lead" },
      { status: 500, headers: HEADERS },
    );
  }
}
