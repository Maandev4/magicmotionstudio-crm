import { NextResponse } from "next/server";
import {
  checkLoginRateLimit,
  clearLoginFailures,
  createSessionToken,
  isAuthConfigured,
  recordLoginFailure,
  sessionCookieOptions,
  verifyCredentials,
} from "@/lib/crm/auth";

function getClientIp(req: Request): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim().slice(0, 64);
  return (req.headers.get("x-real-ip") || "unknown").trim().slice(0, 64);
}

const NO_STORE = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow, noarchive" };

export async function POST(req: Request) {
  if (!isAuthConfigured()) {
    return NextResponse.json(
      { ok: false, error: "CRM_ADMIN_PASSWORD is not configured in Environment Variables yet." },
      { status: 503, headers: NO_STORE },
    );
  }

  const ip = getClientIp(req);
  const limit = checkLoginRateLimit(ip);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: `Too many failed attempts. Try again in ${Math.ceil(limit.retryAfterSec / 60)} min.` },
      { status: 429, headers: { ...NO_STORE, "Retry-After": String(limit.retryAfterSec) } },
    );
  }

  let body: { email?: string; password?: string };
  try {
    body = (await req.json()) as { email?: string; password?: string };
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request" }, { status: 400, headers: NO_STORE });
  }

  const email = String(body.email ?? "").trim();
  const password = String(body.password ?? "");

  if (!verifyCredentials(email, password)) {
    recordLoginFailure(ip);
    return NextResponse.json({ ok: false, error: "Invalid email or password" }, { status: 401, headers: NO_STORE });
  }

  clearLoginFailures(ip);
  const token = createSessionToken(email);
  const res = NextResponse.json({ ok: true, email: email.toLowerCase() }, { status: 200, headers: NO_STORE });
  res.cookies.set({ ...sessionCookieOptions(), value: token });
  return res;
}
