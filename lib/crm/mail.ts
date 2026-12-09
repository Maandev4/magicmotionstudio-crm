import "server-only";
import crypto from "node:crypto";
import { ImapFlow } from "imapflow";
import nodemailer from "nodemailer";
import { query } from "@/lib/crm/db";
import { sendPushAlert } from "@/lib/crm/push";
import type { CrmEmail } from "@/lib/crm/types";

const PRIMARY_MAILBOX = "info@magicmotionstudio.com";

export type MailboxConfig = {
  address: string;
  displayName: string;
  imapPass: string;
  smtpUser: string;
  smtpPass: string;
};

export type MailboxSyncResult = {
  mailbox: string;
  synced: number;
  newInbound: number;
  remaining: number;
  error?: string;
};

function env(name: string): string {
  return process.env[name]?.trim() ?? "";
}

/** All Hostinger mailboxes defined in env (mailbox 1 = info@, mailbox 2 = usman@). */
export function getConfiguredMailboxes(): MailboxConfig[] {
  const boxes: MailboxConfig[] = [];
  const primary = (env("IMAP_USER") || PRIMARY_MAILBOX).toLowerCase();
  boxes.push({
    address: primary,
    displayName: "Magic Motion Studio",
    imapPass: env("IMAP_PASS"),
    smtpUser: env("SMTP_USER") || primary,
    smtpPass: env("SMTP_PASS") || env("IMAP_PASS"),
  });
  const second = env("IMAP_USER_2").toLowerCase();
  if (second && second !== primary) {
    const local = second.split("@")[0];
    boxes.push({
      address: second,
      displayName: `${local.charAt(0).toUpperCase()}${local.slice(1)} | Magic Motion Studio`,
      imapPass: env("IMAP_PASS_2"),
      smtpUser: env("SMTP_USER_2") || second,
      smtpPass: env("SMTP_PASS_2") || env("IMAP_PASS_2"),
    });
  }
  return boxes;
}

export function getMailboxStatus(): { address: string; imapConfigured: boolean; smtpConfigured: boolean }[] {
  return getConfiguredMailboxes().map((b) => ({
    address: b.address,
    imapConfigured: Boolean(b.imapPass),
    smtpConfigured: Boolean(b.smtpPass),
  }));
}

export function isImapConfigured(): boolean {
  return getConfiguredMailboxes().some((b) => b.imapPass);
}

export function isSmtpConfigured(): boolean {
  return getConfiguredMailboxes().some((b) => b.smtpPass);
}

function getSyncLimit(): number {
  const n = Number(env("IMAP_SYNC_LIMIT") || "250");
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 250;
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

// Vercel serverless budget: stop fetching before the function times out; the next sync resumes.
const SYNC_TIME_BUDGET_MS = 50_000;
const FETCH_CHUNK = 25;

async function syncOneMailbox(
  box: MailboxConfig,
  leadByEmail: Map<string, string>,
  deadline: number,
  recentInboundCutoff: number,
): Promise<MailboxSyncResult & { recentInbound: number }> {
  const result = { mailbox: box.address, synced: 0, newInbound: 0, remaining: 0, recentInbound: 0 };
  if (!box.imapPass) return { ...result, error: `IMAP password not set for ${box.address}` };

  const client = new ImapFlow({
    host: env("IMAP_HOST") || "imap.hostinger.com",
    port: Number(env("IMAP_PORT") || "993"),
    secure: true,
    auth: { user: box.address, pass: box.imapPass },
    logger: false,
  });
  const limit = getSyncLimit();

  try {
    await client.connect();
    const list = await client.list();
    const sentBox =
      list.find((b) => b.specialUse === "\\Sent" || /^sent$/i.test(b.name) || /sent/i.test(b.path))?.path ?? null;

    const folders: { path: string; direction: "inbound" | "outbound" }[] = [
      { path: "INBOX", direction: "inbound" },
      ...(sentBox ? [{ path: sentBox, direction: "outbound" as const }] : []),
    ];

    for (const f of folders) {
      if (Date.now() > deadline) break;
      const lock = await client.getMailboxLock(f.path);
      try {
        const allUids = (await client.search({ all: true }, { uid: true })) || [];
        if (allUids.length === 0) continue;

        // Skip UIDs we already stored BEFORE downloading any message source.
        const existing = await query<{ imap_uid: string }>(
          `SELECT imap_uid::text AS imap_uid FROM crm_emails
           WHERE mailbox = $1 AND folder = $2 AND imap_uid IS NOT NULL`,
          [box.address, f.path],
        );
        const have = new Set(existing.rows.map((r) => Number(r.imap_uid)));
        const missing = allUids.filter((u) => !have.has(u)).sort((a, b) => b - a); // newest first
        const batch = missing.slice(0, limit);
        result.remaining += missing.length - batch.length;

        for (let i = 0; i < batch.length; i += FETCH_CHUNK) {
          if (Date.now() > deadline) {
            result.remaining += batch.length - i;
            break;
          }
          const chunk = batch.slice(i, i + FETCH_CHUNK);
          for await (const msg of client.fetch(
            chunk.join(","),
            { uid: true, envelope: true, flags: true, source: true, internalDate: true },
            { uid: true },
          )) {
            const env = msg.envelope;
            const fromObj = env?.from?.[0];
            const fromEmail = (fromObj?.address || "").toLowerCase();
            const fromName = fromObj?.name || fromEmail;
            const toList = (env?.to ?? []).map((t) => (t.address || "").toLowerCase()).filter(Boolean);
            const toEmail = toList[0] || box.address;
            if (!fromEmail) continue;

            const counterparts = f.direction === "inbound" ? [fromEmail] : toList.length ? toList : [toEmail];
            const leadId = counterparts.map((c) => leadByEmail.get(c)).find(Boolean) ?? null;
            const sentAt = new Date(env?.date || msg.internalDate || Date.now()).toISOString();
            const msgId = env?.messageId?.trim() || null;
            const inReplyTo = env?.inReplyTo?.trim() || null;

            // A reply sent from the CRM is stored without a UID; claim it instead of duplicating it.
            if (f.direction === "outbound" && msgId) {
              const claimed = await query(
                `UPDATE crm_emails SET imap_uid = $1, folder = $2
                 WHERE mailbox = $3 AND message_id = $4 AND imap_uid IS NULL AND direction = 'outbound'`,
                [msg.uid, f.path, box.address, msgId],
              );
              if (claimed.rowCount && claimed.rowCount > 0) continue;
            }

            const rawSource = msg.source ? msg.source.toString("utf8") : "";
            const bodyText = rawSource ? extractPlainText(rawSource) : "";
            const snippet = bodyText.replace(/\s+/g, " ").trim().slice(0, 180);
            const isRead = f.direction === "outbound" || Boolean(msg.flags?.has("\\Seen"));

            // Untargeted DO NOTHING also absorbs (mailbox, folder, message_id) duplicates instead of aborting the sync.
            const res = await query<{ id: string }>(
              `INSERT INTO crm_emails (
                 id, lead_id, direction, mailbox, imap_uid, folder, message_id, in_reply_to,
                 from_email, from_name, to_email, subject, body_text, snippet, is_read, sent_at
               ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
               ON CONFLICT DO NOTHING
               RETURNING id`,
              [
                crypto.randomUUID(),
                leadId,
                f.direction,
                box.address,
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
              result.synced++;
              if (f.direction === "inbound") {
                result.newInbound++;
                if (!isRead && new Date(sentAt).getTime() >= recentInboundCutoff) result.recentInbound++;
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
        }
      } finally {
        lock.release();
      }
    }
    return result;
  } catch (err) {
    return { ...result, error: err instanceof Error ? err.message : "IMAP sync failed" };
  } finally {
    await client.logout().catch(() => {});
  }
}

export async function syncHostingerMail(): Promise<{
  synced: number;
  newInbound: number;
  remaining: number;
  mailboxes: MailboxSyncResult[];
  error?: string;
}> {
  const boxes = getConfiguredMailboxes();
  if (!boxes.some((b) => b.imapPass)) {
    return { synced: 0, newInbound: 0, remaining: 0, mailboxes: [], error: "IMAP_PASS is not configured yet" };
  }

  const leadRows = await query<{ id: string; email: string }>(`SELECT id, LOWER(email) AS email FROM crm_leads`);
  const leadByEmail = new Map(leadRows.rows.map((r) => [r.email, r.id]));
  const deadline = Date.now() + SYNC_TIME_BUDGET_MS;
  // Only alert the phone about genuinely new mail, not a history backfill.
  const recentInboundCutoff = Date.now() - 3 * 24 * 60 * 60 * 1000;

  const perBox: (MailboxSyncResult & { recentInbound: number })[] = [];
  for (const box of boxes) {
    perBox.push(await syncOneMailbox(box, leadByEmail, deadline, recentInboundCutoff));
  }

  const synced = perBox.reduce((n, r) => n + r.synced, 0);
  const newInbound = perBox.reduce((n, r) => n + r.newInbound, 0);
  const remaining = perBox.reduce((n, r) => n + r.remaining, 0);
  const recent = perBox.filter((r) => r.recentInbound > 0);
  const recentTotal = recent.reduce((n, r) => n + r.recentInbound, 0);

  if (recentTotal > 0) {
    const where = recent.map((r) => r.mailbox.split("@")[0] + "@").join(" & ");
    await sendPushAlert({
      title: `${recentTotal} new email${recentTotal > 1 ? "s" : ""} in ${where}`,
      body: "Tap to read & reply in Magic Motion Studio CRM",
      url: "/?tab=inbox",
      tag: "crm-mail-sync",
    }).catch(() => {});
  }

  const errors = perBox.filter((r) => r.error).map((r) => `${r.mailbox}: ${r.error}`);
  // Only fail the whole sync if every mailbox failed.
  const error = errors.length > 0 && errors.length === perBox.length ? errors.join("; ") : undefined;
  return {
    synced,
    newInbound,
    remaining,
    mailboxes: perBox.map((r) => ({
      mailbox: r.mailbox,
      synced: r.synced,
      newInbound: r.newInbound,
      remaining: r.remaining,
      ...(r.error ? { error: r.error } : {}),
    })),
    ...(error ? { error } : {}),
  };
}

export async function sendCrmEmail(params: {
  to: string;
  subject: string;
  text: string;
  leadId?: string | null;
  inReplyTo?: string | null;
  advanceToQuoted?: boolean;
  fromMailbox?: string | null;
}): Promise<{ ok: boolean; email?: CrmEmail; via?: "smtp" | "resend"; error?: string }> {
  const boxes = getConfiguredMailboxes();
  const wanted = params.fromMailbox?.trim().toLowerCase();
  const box = wanted ? boxes.find((b) => b.address === wanted) : boxes[0];
  if (!box) return { ok: false, error: `${wanted} is not configured (set IMAP_USER_2 / IMAP_PASS_2)` };
  const fromEmail = box.address;
  const fromHeader = `${box.displayName} <${fromEmail}>`;
  const toEmail = params.to.trim().toLowerCase();
  const subject = params.subject.replace(/[\r\n]+/g, " ").trim().slice(0, 240);
  const text = params.text.trim();
  if (!toEmail || !subject || !text) return { ok: false, error: "To, subject, and message are required" };

  let sentMessageId: string | null = null;
  let via: "smtp" | "resend" = "smtp";

  if (box.smtpPass) {
    const port = Number(env("SMTP_PORT") || "465");
    const transporter = nodemailer.createTransport({
      host: env("SMTP_HOST") || "smtp.hostinger.com",
      port,
      secure: port === 465,
      auth: { user: box.smtpUser, pass: box.smtpPass },
    });
    const info = await transporter.sendMail({
      from: fromHeader,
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
    return { ok: false, error: `Set the Hostinger SMTP/IMAP password for ${fromEmail} or RESEND_API_KEY to send emails` };
  }

  let leadId = params.leadId ?? null;
  if (!leadId) {
    const found = await query<{ id: string }>(`SELECT id FROM crm_leads WHERE LOWER(email) = $1 LIMIT 1`, [toEmail]);
    leadId = found.rows[0]?.id ?? null;
  }

  const saved = await query<CrmEmail>(
    `INSERT INTO crm_emails (
       id, lead_id, direction, mailbox, folder, message_id, in_reply_to,
       from_email, from_name, to_email, subject, body_text, snippet, is_read, sent_at
     ) VALUES ($1,$2,'outbound',$10,'Sent',$3,$4,$5,$11,$6,$7,$8,$9,TRUE,NOW())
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
      fromEmail,
      box.displayName,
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
      [crypto.randomUUID(), leadId, `Sent email "${subject}" from ${fromEmail} via ${via.toUpperCase()}`],
    );
  }

  return { ok: true, email: saved.rows[0], via };
}
