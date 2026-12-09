import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getCrmSession } from "@/lib/crm/auth";
import { isDbConfigured, query } from "@/lib/crm/db";
import { isPushConfigured, sendPushAlert } from "@/lib/crm/push";

const HEADERS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow, noarchive" };

export async function POST(req: Request) {
  const session = await getCrmSession();
  if (!session) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401, headers: HEADERS });
  if (!isDbConfigured()) return NextResponse.json({ ok: false, error: "DATABASE_URL is not configured" }, { status: 503, headers: HEADERS });

  let body: { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400, headers: HEADERS });
  }

  const endpoint = String(body.endpoint ?? "").trim();
  const p256dh = String(body.keys?.p256dh ?? "").trim();
  const auth = String(body.keys?.auth ?? "").trim();
  if (!endpoint || !p256dh || !auth) {
    return NextResponse.json({ ok: false, error: "Invalid push subscription" }, { status: 400, headers: HEADERS });
  }

  const ua = (req.headers.get("user-agent") || "").slice(0, 240);
  await query(
    `INSERT INTO crm_push_subscriptions (id, endpoint, p256dh, auth, user_agent)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (endpoint) DO UPDATE SET p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, user_agent = EXCLUDED.user_agent`,
    [crypto.randomUUID(), endpoint, p256dh, auth, ua],
  );

  return NextResponse.json({ ok: true }, { status: 201, headers: HEADERS });
}

export async function DELETE(req: Request) {
  const session = await getCrmSession();
  if (!session) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401, headers: HEADERS });
  if (!isDbConfigured()) return NextResponse.json({ ok: false, error: "DB not configured" }, { status: 503, headers: HEADERS });

  const body = (await req.json().catch(() => ({}))) as { endpoint?: string };
  if (body.endpoint) {
    await query(`DELETE FROM crm_push_subscriptions WHERE endpoint = $1`, [body.endpoint]);
  }
  return NextResponse.json({ ok: true }, { status: 200, headers: HEADERS });
}

export async function PUT() {
  const session = await getCrmSession();
  if (!session) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401, headers: HEADERS });
  if (!isPushConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY in Environment Variables first." },
      { status: 503, headers: HEADERS },
    );
  }
  const result = await sendPushAlert({
    title: "Magic Motion Studio CRM",
    body: "Phone notifications are live! New website leads and replies will alert you right here.",
    url: "/",
    tag: "mms-crm-test",
  });
  return NextResponse.json({ ok: true, ...result }, { status: 200, headers: HEADERS });
}
