import { NextResponse } from "next/server";
import { sessionCookieOptions } from "@/lib/crm/auth";

export async function POST() {
  const res = NextResponse.json(
    { ok: true },
    { status: 200, headers: { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow, noarchive" } },
  );
  res.cookies.set({ ...sessionCookieOptions(), value: "", maxAge: 0 });
  return res;
}
