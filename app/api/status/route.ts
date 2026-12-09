import { NextResponse } from "next/server";
import { getAdminEmail, getCrmSession } from "@/lib/crm/auth";
import { ensureCrmSchema, isDbConfigured, query } from "@/lib/crm/db";
import { getMailboxStatus, isImapConfigured, isSmtpConfigured } from "@/lib/crm/mail";
import { getVapidPublicKey, isPushConfigured } from "@/lib/crm/push";

const HEADERS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow, noarchive" };

export async function GET() {
  const session = await getCrmSession();
  if (!session) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401, headers: HEADERS });

  const dbConfigured = isDbConfigured();
  let dbConnected = false;
  let dbError: string | null = null;
  let pushDeviceCount = 0;

  if (dbConfigured) {
    try {
      await ensureCrmSchema();
      const countRes = await query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM crm_push_subscriptions`);
      pushDeviceCount = Number(countRes.rows[0]?.count || "0");
      dbConnected = true;
    } catch (err) {
      dbError = err instanceof Error ? err.message : "Database connection failed";
    }
  }

  const mailboxStatus = getMailboxStatus();

  return NextResponse.json(
    {
      ok: true,
      adminEmail: getAdminEmail(),
      mailbox: mailboxStatus[0]?.address ?? "info@magicmotionstudio.com",
      mailboxes: mailboxStatus.map((m) => m.address),
      mailboxStatus,
      dbConfigured,
      dbConnected,
      dbError,
      webhookConfigured: Boolean(process.env.CRM_WEBHOOK_SECRET?.trim()),
      imapConfigured: isImapConfigured(),
      smtpConfigured: isSmtpConfigured(),
      resendConfigured: Boolean(process.env.RESEND_API_KEY?.trim()),
      pushConfigured: isPushConfigured(),
      vapidPublicKey: getVapidPublicKey(),
      pushDeviceCount,
    },
    { status: 200, headers: HEADERS },
  );
}
