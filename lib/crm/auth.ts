import "server-only";
import crypto from "node:crypto";
import { cookies } from "next/headers";

export const CRM_COOKIE = "mms_crm_session";
const SESSION_TTL_SEC = 60 * 60 * 24 * 30; // 30 days
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILS = 5;
const failedLogins = new Map<string, number[]>();

export function isAuthConfigured(): boolean {
  return Boolean(process.env.CRM_ADMIN_PASSWORD?.trim());
}

export function getAdminEmail(): string {
  return (process.env.CRM_ADMIN_EMAIL || "info@magicmotionstudio.com").trim().toLowerCase();
}

function getSigningKey(): Buffer {
  const secret = process.env.CRM_SESSION_SECRET?.trim() || process.env.CRM_ADMIN_PASSWORD?.trim();
  if (!secret) throw new Error("CRM_ADMIN_PASSWORD is not configured");
  return crypto.scryptSync(secret, "mms-crm-session-v1", 32);
}

export function safeStrEq(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

export function checkLoginRateLimit(ip: string): { ok: boolean; retryAfterSec: number } {
  const now = Date.now();
  const recent = (failedLogins.get(ip) ?? []).filter((t) => t > now - LOGIN_WINDOW_MS);
  if (recent.length >= LOGIN_MAX_FAILS) {
    return { ok: false, retryAfterSec: Math.max(1, Math.ceil((recent[0] + LOGIN_WINDOW_MS - now) / 1000)) };
  }
  return { ok: true, retryAfterSec: 0 };
}

export function recordLoginFailure(ip: string): void {
  const now = Date.now();
  const recent = (failedLogins.get(ip) ?? []).filter((t) => t > now - LOGIN_WINDOW_MS);
  recent.push(now);
  if (failedLogins.size > 2000) failedLogins.clear();
  failedLogins.set(ip, recent);
}

export function clearLoginFailures(ip: string): void {
  failedLogins.delete(ip);
}

export function verifyCredentials(email: string, password: string): boolean {
  const expectedPass = process.env.CRM_ADMIN_PASSWORD?.trim();
  if (!expectedPass) return false;
  return safeStrEq(email.trim().toLowerCase(), getAdminEmail()) && safeStrEq(password, expectedPass);
}

export function createSessionToken(email: string): string {
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SEC;
  const payload = Buffer.from(JSON.stringify({ sub: email.toLowerCase(), exp })).toString("base64url");
  const sig = crypto.createHmac("sha256", getSigningKey()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): { email: string; exp: number } | null {
  if (!token || !isAuthConfigured()) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  try {
    const expected = crypto.createHmac("sha256", getSigningKey()).update(payload).digest("base64url");
    if (!safeStrEq(sig, expected)) return null;
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { sub?: string; exp?: number };
    if (!parsed.sub || !parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return { email: parsed.sub, exp: parsed.exp };
  } catch {
    return null;
  }
}

export async function getCrmSession(): Promise<{ email: string } | null> {
  const store = await cookies();
  const token = store.get(CRM_COOKIE)?.value;
  const session = verifySessionToken(token);
  return session ? { email: session.email } : null;
}

export function sessionCookieOptions() {
  return {
    name: CRM_COOKIE,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: SESSION_TTL_SEC,
  };
}
