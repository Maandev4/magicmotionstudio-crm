import { NextResponse } from "next/server";
import { getCrmSession } from "@/lib/crm/auth";
import { captureLead, isDbConfigured, query } from "@/lib/crm/db";
import type { CrmEmail } from "@/lib/crm/types";

const HEADERS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow, noarchive" };

export async function POST(_req: Request, context: { params: Promise<{ id: string }> }) {
  const session = await getCrmSession();
  if (!session) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401, headers: HEADERS });
  if (!isDbConfigured()) return NextResponse.json({ ok: false, error: "DB not configured" }, { status: 503, headers: HEADERS });

  const { id } = await context.params;
  const mailRes = await query<CrmEmail>(`SELECT * FROM crm_emails WHERE id = $1`, [id]);
  const email = mailRes.rows[0];
  if (!email) return NextResponse.json({ ok: false, error: "Email not found" }, { status: 404, headers: HEADERS });

  const leadEmail = email.direction === "inbound" ? email.from_email : email.to_email;
  const leadName =
    (email.direction === "inbound" && email.from_name && email.from_name !== email.from_email ? email.from_name : "") ||
    leadEmail.split("@")[0].replace(/[._-]+/g, " ");

  const lead = await captureLead({
    name: leadName,
    email: leadEmail,
    need: /anime/i.test(email.subject + email.body_text)
      ? "Anime"
      : /3d/i.test(email.subject + email.body_text)
        ? "3D Animation"
        : /2d/i.test(email.subject + email.body_text)
          ? "2D Animation"
          : "Explainer",
    budget: "Not sure yet",
    source_url: "email:info@",
    message: `${email.subject}\n\n${email.body_text.slice(0, 1200)}`,
  });

  await query(
    `UPDATE crm_emails SET lead_id = $1, is_read = TRUE WHERE id = $2 OR LOWER(from_email) = LOWER($3) OR LOWER(to_email) = LOWER($3)`,
    [lead.id, email.id, leadEmail],
  );

  return NextResponse.json({ ok: true, lead }, { status: 201, headers: HEADERS });
}
