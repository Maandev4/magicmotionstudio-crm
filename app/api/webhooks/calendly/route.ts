import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { safeStrEq } from "@/lib/crm/auth";
import { captureLead, isDbConfigured, query } from "@/lib/crm/db";
import { sendPushAlert } from "@/lib/crm/push";

const HEADERS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow, noarchive" };

export async function POST(req: Request) {
  const secret = process.env.CALENDLY_WEBHOOK_SECRET?.trim();
  if (secret) {
    const url = new URL(req.url);
    const token = (url.searchParams.get("token") || req.headers.get("x-webhook-secret") || "").trim();
    if (!token || !safeStrEq(token, secret)) {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401, headers: HEADERS });
    }
  }

  if (!isDbConfigured()) {
    return NextResponse.json({ ok: false, error: "DATABASE_URL is not configured" }, { status: 503, headers: HEADERS });
  }

  let body: {
    event?: string;
    payload?: {
      name?: string;
      email?: string;
      scheduled_event?: { name?: string; start_time?: string };
      questions_and_answers?: { question?: string; answer?: string }[];
    };
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400, headers: HEADERS });
  }

  const inv = body.payload;
  const email = String(inv?.email ?? "").trim();
  const name = String(inv?.name ?? "").trim() || email.split("@")[0] || "Calendly Lead";
  if (!email || !email.includes("@")) {
    return NextResponse.json({ ok: false, error: "Missing invitee email" }, { status: 400, headers: HEADERS });
  }

  const qa = (inv?.questions_and_answers ?? [])
    .map((q) => `${q.question || "Note"}: ${q.answer || ""}`)
    .join("\n");
  const startTime = inv?.scheduled_event?.start_time;
  const eventName = inv?.scheduled_event?.name || "30-min Discovery Call";

  const lead = await captureLead({
    name,
    email,
    need: "Explainer",
    budget: "Call Booked",
    stage: "call_booked",
    source_url: "calendly",
    message: `${eventName}${startTime ? ` on ${new Date(startTime).toUTCString()}` : ""}${qa ? `\n\n${qa}` : ""}`,
  });

  await query(`INSERT INTO crm_activities (id, lead_id, kind, body) VALUES ($1, $2, 'call_booked', $3)`, [
    crypto.randomUUID(),
    lead.id,
    `Calendly call booked: ${eventName}${startTime ? ` (${new Date(startTime).toLocaleString("en-US")})` : ""}`,
  ]);

  await sendPushAlert({
    title: `Call Booked: ${lead.name}`,
    body: `${eventName} (${lead.email})`,
    url: `/?lead=${lead.id}`,
    tag: `calendly-${lead.id}`,
  }).catch(() => {});

  return NextResponse.json({ ok: true, leadId: lead.id }, { status: 200, headers: HEADERS });
}
