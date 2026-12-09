import "server-only";
import crypto from "node:crypto";
import { ImapFlow } from "imapflow";
import nodemailer from "nodemailer";
import { query } from "@/lib/crm/db";
import { sendPushAlert } from "@/lib/crm/push";
import type { CrmEmail } from "@/lib/crm/types";

export function isImapConfigured(): boolean {
  return Boolean((process.env.IMAP_USER || "info@magicmotionstudio.com") && process.env.IMAP_PASS?.trim());
}

export function isSmtpConfigured(): boolean {
  return Boolean(process.env.SMTP_PASS?.trim() || process.env.IMAP_PASS?.trim());
}

function getMailboxAddress(): string {
  return (process.env.IMAP_USER || "info@magicmotionstudio.com").trim().toLowerCase();
}

function extractPlainText(raw: string): string {
  const splitAt = raw.indexOf("\r\n\r\n") !== -1 ? raw.indexOf("\r\n\r\n") : raw.indexOf("\n\n");
  if (splitAt === -1) return raw.slice(0, 8000);
  const headers = raw.slice(0, splitAt);
  let body = raw.slice(splitAt).trim();

  const bMatch = headers.match(/boundary="?([^"\r\n;]+)"?/i);
  if (bMatch) {
    const parts = body.split(`--${bMatch[1]}`).slice(1);
    const plain = parts.find((p) => /content-type:\s*text\/plain/i.test(p));
    const htmlPart = parts.find((p) => /content-type:\s*text\/html/i.test(p));
    const chosen = plain ?? htmlPart;
    if (chosen) {
      const inner = extractPlainText(chosen.replace(/^\r?\n/, ""));
      if (plain) return inner;
      return stripHtml(inner);
    }
  }

  const encMatch = headers.match(/content-transfer-encoding:\s*([^\r\n;]+)/i);
  const enc = encMatch?.[1]?.trim().toLowerCase() ?? "";
  if (enc === "base64") {
    try {
      body = Buffer.from(body.replace(/\s+/g, ""), "base64").toString("utf8");
    } catch {}
  } else if (enc === "quoted-printable") {
    body = body
      .replace(/=\r?\n/g, "")
      .replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  }

  if (/content-type:\s*text\/html/i.test(headers)) {
    body = stripHtml(body);
  }
  return body.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 12_000);
}

function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function syncHostingerMail(): Promise<{ synced: number; newInbound: number; error?: string }> {
  if (!isImapConfigured()) {
    return { synced: 0, newInbound: 0, error: "IMAP_PASS is not configured yet" };
  }
  const mailbox = getMailboxAddress();
  const client = new ImapFlow({
    host: process.env.IMAP_HOST?.trim() || "imap.hostinger.com",
    port: Number(process.env.IMAP_PORT || "993"),
    secure: true,
    auth: {
      user: mailbox,
      pass: process.env.IMAP_PASS!.trim(),
    },
    logger: false,
  });

  let synced = 0;
  let newInbound = 0;

  try {
    await client.connect();
    const list = await client.list();
    const sentBox =
      list.find((b) => b.specialUse === "\\Sent" || /^sent$/i.test(b.name) || /sent/i.test(b.path))?.path ?? null;

    const folders: { path: string; direction: "inbound" | "outbound"; limit: number }[] = [
      { path: "INBOX", direction: "inbound", limit: 35 },
      ...(sentBox ? [{ path: sentBox, direction: "outbound" as const, limit: 20 }] : []),
    ];

    const leadRows = await query<{ id: string; email: string }>(`SELECT id, LOWER(email) AS email FROM crm_leads`);
    const leadByEmail = new Map(leadRows.rows.map((r) => [r.email, r.id]));

    for (const f of folders) {
      const lock = await client.getMailboxLock(f.path);
      try {
        const total = client.mailbox && typeof client.mailbox === "object" ? client.mailbox.exists : 0;
        if (!total) continue;
        const start = Math.max(1, total - f.limit + 1);
        for await (const msg of client.fetch(`${start}:*`, {
          uid: true,
          envelope: true,
          flags: true,
          source: true,
          internalDate: true,
        })) {
          const env = msg.envelope;
          const fromObj = env?.from?.[0];
          const toObj = env?.to?.[0];
          const fromEmail = (fromObj?.address || "").toLowerCase();
          const fromName = fromObj?.name || fromEmail;
          const toEmail = (toObj?.address || mailbox).toLowerCase();
          if (!fromEmail) continue;

          const counterpart = f.direction === "inbound" ? fromEmail : toEmail;
          const leadId = leadByEmail.get(counterpart) ?? null;
          const rawSource = msg.source ? msg.source.toString("utf8") : "";
          const bodyText = rawSource ? extractPlainText(rawSource) : "";
          const snippet = bodyText.replace(/\s+/g, " ").trim().slice(0, 180);
          const isRead = f.direction === "outbound" || Boolean(msg.flags?.has("\\Seen"));
          const sentAt = new Date(env?.date || msg.internalDate || Date.now()).toISOString();
          const msgId = env?.messageId?.trim() || null;
          const inReplyTo = env?.inReplyTo?.trim() || null;

          const res = await query<{ id: string }>(
            `INSERT INTO crm_emails (
               id, lead_id, direction, imap_uid, folder, message_id, in_reply_to,
               from_email, from_name, to_email, subject, body_text, snippet, is_read, sent_at
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
             ON CONFLICT (folder, imap_uid) WHERE imap_uid IS NOT NULL DO NOTHING
             RETURNING id`,
            [
              crypto.randomUUID(),
              leadId,
              f.direction,
              msg.uid,
              f.path,
              msgId,
              inReplyTo,
              fromEmail,
              fromName,
              toEmail,
              env?.subject?.trim() || "(no subject)",
              bodyText,
              snippet,
              isRead,
              sentAt,
            ],
          );

          if (res.rowCount && res.rowCount > 0) {
            synced++;
            if (f.direction === "inbound") {
              newInbound++;
              if (leadId) {
                await query(
                  `UPDATE crm_leads
                   SET last_reply_at = GREATEST(COALESCE(last_reply_at, $2::timestamptz), $2::timestamptz),
                       unread_count = unread_count + CASE WHEN $3 THEN 0 ELSE 1 END,
                       updated_at = NOW()
                   WHERE id = $1`,
                  [leadId, sentAt, isRead],
                );
              }
            }
          }
        }
      } finally {
        lock.release();
      }
    }

    if (newInbound > 0) {
      await sendPushAlert({
        title: `${newInbound} new email${newInbound > 1 ? "s" : ""} in info@`,
        body: "Tap to read & reply in Magic Motion Studio CRM",
        url: "/?tab=inbox",
        tag: "crm-mail-sync",
      }).catch(() => {});
    }

    return { synced, newInbound };
  } catch (err) {
    return { synced, newInbound, error: err instanceof Error ? err.message : "IMAP sync failed" };
  } finally {
    await client.logout().catch(() => {});
  }
}

export async function sendCrmEmail(params: {
  to: string;
  subject: string;
  text: string;
  leadId?: string | null;
  inReplyTo?: string | null;
  advanceToQuoted?: boolean;
}): Promise<{ ok: boolean; email?: CrmEmail; via?: "smtp" | "resend"; error?: string }> {
  const fromEmail = getMailboxAddress();
  const toEmail = params.to.trim().toLowerCase();
  const subject = params.subject.replace(/[\r\n]+/g, " ").trim().slice(0, 240);
  const text = params.text.trim();
  if (!toEmail || !subject || !text) return { ok: false, error: "To, subject, and message are required" };

  let sentMessageId: string | null = null;
  let via: "smtp" | "resend" = "smtp";

  if (isSmtpConfigured()) {
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST?.trim() || "smtp.hostinger.com",
      port: Number(process.env.SMTP_PORT || "465"),
      secure: Number(process.env.SMTP_PORT || "465") === 465,
      auth: {
        user: (process.env.SMTP_USER || fromEmail).trim(),
        pass: (process.env.SMTP_PASS || process.env.IMAP_PASS)!.trim(),
      },
    });
    const info = await transporter.sendMail({
      from: `Magic Motion Studio <${fromEmail}>`,
      to: toEmail,
      subject,
      text,
      ...(params.inReplyTo ? { inReplyTo: params.inReplyTo, references: params.inReplyTo } : {}),
    });
    sentMessageId = info.messageId || null;
  } else if (process.env.RESEND_API_KEY?.trim()) {
    via = "resend";
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY.trim()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: process.env.CONTACT_FROM || "Magic Motion Studio <quotes@magicmotionstudio.com>",
        to: toEmail,
        reply_to: fromEmail,
        subject,
        text,
        ...(params.inReplyTo ? { headers: { "In-Reply-To": params.inReplyTo, References: params.inReplyTo } } : {}),
      }),
    });
    if (!res.ok) return { ok: false, error: `Resend failed (${res.status})` };
    const data = (await res.json().catch(() => ({}))) as { id?: string };
    sentMessageId = data.id ? `<${data.id}@resend.dev>` : null;
  } else {
    return { ok: false, error: "Set SMTP_PASS / IMAP_PASS (Hostinger) or RESEND_API_KEY to send emails" };
  }

  let leadId = params.leadId ?? null;
  if (!leadId) {
    const found = await query<{ id: string }>(`SELECT id FROM crm_leads WHERE LOWER(email) = $1 LIMIT 1`, [toEmail]);
    leadId = found.rows[0]?.id ?? null;
  }

  const saved = await query<CrmEmail>(
    `INSERT INTO crm_emails (
       id, lead_id, direction, folder, message_id, in_reply_to,
       from_email, from_name, to_email, subject, body_text, snippet, is_read, sent_at
     ) VALUES ($1,$2,'outbound','Sent',$3,$4,$5,'Magic Motion Studio',$6,$7,$8,$9,TRUE,NOW())
     RETURNING *`,
    [
      crypto.randomUUID(),
      leadId,
      sentMessageId,
      params.inReplyTo || null,
      fromEmail,
      toEmail,
      subject,
      text,
      text.replace(/\s+/g, " ").slice(0, 180),
    ],
  );

  if (leadId) {
    const nextFollowup = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();
    await query(
      `UPDATE crm_leads
       SET last_contacted_at = NOW(),
           unread_count = 0,
           stage = CASE WHEN $2 AND stage = 'new' THEN 'quoted' ELSE stage END,
           next_followup_at = $3,
           updated_at = NOW()
       WHERE id = $1`,
      [leadId, Boolean(params.advanceToQuoted), nextFollowup],
    );
    await query(
      `INSERT INTO crm_activities (id, lead_id, kind, body) VALUES ($1, $2, 'email_sent', $3)`,
      [crypto.randomUUID(), leadId, `Sent email "${subject}" via ${via.toUpperCase()}`],
    );
  }

  return { ok: true, email: saved.rows[0], via };
}
