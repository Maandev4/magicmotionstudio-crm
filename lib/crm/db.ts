import "server-only";
import crypto from "node:crypto";
import { Pool, type QueryResult, type QueryResultRow } from "pg";
import { estimateDealValue, type CrmLead, type LeadStage } from "@/lib/crm/types";

let pool: Pool | null = null;
let schemaPromise: Promise<void> | null = null;

export function isDbConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}

function getPool(): Pool {
  if (!pool) {
    const url = process.env.DATABASE_URL?.trim();
    if (!url) throw new Error("DATABASE_URL is not configured");
    const isLocal = /localhost|127\.0\.0\.1/.test(url);
    pool = new Pool({
      connectionString: url,
      max: 5,
      idleTimeoutMillis: 20_000,
      connectionTimeoutMillis: 10_000,
      ssl: isLocal ? undefined : { rejectUnauthorized: false },
    });
  }
  return pool;
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS crm_leads (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  company TEXT,
  phone TEXT,
  need TEXT NOT NULL DEFAULT 'Explainer',
  budget TEXT NOT NULL DEFAULT 'Not sure yet',
  deal_value INTEGER NOT NULL DEFAULT 2500,
  stage TEXT NOT NULL DEFAULT 'new',
  priority TEXT NOT NULL DEFAULT 'normal',
  source_url TEXT NOT NULL DEFAULT 'site',
  heard_about TEXT NOT NULL DEFAULT '(not given)',
  message TEXT NOT NULL DEFAULT '',
  next_followup_at TIMESTAMPTZ,
  last_contacted_at TIMESTAMPTZ,
  last_reply_at TIMESTAMPTZ,
  unread_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_crm_leads_email ON crm_leads (LOWER(email));
CREATE INDEX IF NOT EXISTS idx_crm_leads_stage ON crm_leads (stage);
CREATE INDEX IF NOT EXISTS idx_crm_leads_followup ON crm_leads (next_followup_at);

CREATE TABLE IF NOT EXISTS crm_emails (
  id TEXT PRIMARY KEY,
  lead_id TEXT REFERENCES crm_leads(id) ON DELETE SET NULL,
  direction TEXT NOT NULL,
  imap_uid BIGINT,
  folder TEXT NOT NULL DEFAULT 'INBOX',
  message_id TEXT,
  in_reply_to TEXT,
  from_email TEXT NOT NULL,
  from_name TEXT NOT NULL DEFAULT '',
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '(no subject)',
  body_text TEXT NOT NULL DEFAULT '',
  snippet TEXT NOT NULL DEFAULT '',
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE crm_emails ADD COLUMN IF NOT EXISTS mailbox TEXT NOT NULL DEFAULT 'info@magicmotionstudio.com';
DROP INDEX IF EXISTS idx_crm_emails_folder_uid;
CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_emails_mailbox_folder_uid ON crm_emails (mailbox, folder, imap_uid) WHERE imap_uid IS NOT NULL;
DROP INDEX IF EXISTS idx_crm_emails_msgid;
CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_emails_mailbox_folder_msgid ON crm_emails (mailbox, folder, message_id) WHERE message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_crm_emails_mailbox_sent ON crm_emails (mailbox, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_crm_emails_lead ON crm_emails (lead_id, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_crm_emails_sent ON crm_emails (sent_at DESC);

CREATE TABLE IF NOT EXISTS crm_activities (
  id TEXT PRIMARY KEY,
  lead_id TEXT NOT NULL REFERENCES crm_leads(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_crm_activities_lead ON crm_activities (lead_id, created_at DESC);

CREATE TABLE IF NOT EXISTS crm_push_subscriptions (
  id TEXT PRIMARY KEY,
  endpoint TEXT UNIQUE NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`;

export async function ensureCrmSchema(): Promise<void> {
  if (!schemaPromise) {
    schemaPromise = getPool()
      .query(SCHEMA_SQL)
      .then(() => undefined)
      .catch((err) => {
        schemaPromise = null;
        throw err;
      });
  }
  return schemaPromise;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  sql: string,
  params: unknown[] = [],
): Promise<QueryResult<T>> {
  await ensureCrmSchema();
  return getPool().query<T>(sql, params);
}

export type CaptureLeadInput = {
  name: string;
  email: string;
  company?: string;
  phone?: string;
  need?: string;
  budget?: string;
  deal_value?: number;
  stage?: LeadStage;
  source_url?: string;
  heard_about?: string;
  message?: string;
};

export async function captureLead(input: CaptureLeadInput): Promise<CrmLead> {
  const email = input.email.trim().toLowerCase();
  const need = input.need?.trim() || "Explainer";
  const budget = input.budget?.trim() || "Not sure yet";
  const dealValue =
    typeof input.deal_value === "number" && input.deal_value > 0 ? Math.round(input.deal_value) : estimateDealValue(need, budget);
  const nextFollowup = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

  const existing = await query<CrmLead>(
    `SELECT * FROM crm_leads WHERE LOWER(email) = $1 ORDER BY created_at DESC LIMIT 1`,
    [email],
  );

  if (existing.rows[0]) {
    const prev = existing.rows[0];
    const nextStage = input.stage ?? (prev.stage === "lost" ? "new" : prev.stage);
    const updated = await query<CrmLead>(
      `UPDATE crm_leads
       SET name = COALESCE(NULLIF($2, ''), name),
           company = COALESCE(NULLIF($3, ''), company),
           phone = COALESCE(NULLIF($4, ''), phone),
           need = $5,
           budget = $6,
           deal_value = GREATEST(deal_value, $7),
           stage = $8,
           source_url = CASE WHEN $9 <> '' AND $9 <> 'site' THEN $9 ELSE source_url END,
           message = CASE WHEN $10 <> '' THEN $10 ELSE message END,
           next_followup_at = COALESCE(next_followup_at, $11),
           unread_count = unread_count + 1,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        prev.id,
        input.name.trim(),
        input.company?.trim() ?? "",
        input.phone?.trim() ?? "",
        need,
        budget,
        dealValue,
        nextStage,
        input.source_url?.trim() ?? "",
        input.message?.trim() ?? "",
        nextFollowup,
      ],
    );
    await query(
      `INSERT INTO crm_activities (id, lead_id, kind, body) VALUES ($1, $2, 'note', $3)`,
      [
        crypto.randomUUID(),
        prev.id,
        `New inquiry submitted (${need} · ${budget}${input.source_url ? ` · from ${input.source_url}` : ""}): ${input.message?.slice(0, 300) || "(no note)"}`,
      ],
    );
    return updated.rows[0];
  }

  const id = crypto.randomUUID();
  const inserted = await query<CrmLead>(
    `INSERT INTO crm_leads (
       id, name, email, company, phone, need, budget, deal_value, stage, priority,
       source_url, heard_about, message, next_followup_at, unread_count
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,1)
     RETURNING *`,
    [
      id,
      input.name.trim(),
      email,
      input.company?.trim() || null,
      input.phone?.trim() || null,
      need,
      budget,
      dealValue,
      input.stage ?? "new",
      dealValue >= 5000 ? "hot" : "normal",
      input.source_url?.trim() || "site",
      input.heard_about?.trim() || "(not given)",
      input.message?.trim() || "",
      nextFollowup,
    ],
  );
  await query(
    `INSERT INTO crm_activities (id, lead_id, kind, body) VALUES ($1, $2, 'note', $3)`,
    [
      crypto.randomUUID(),
      id,
      `Lead captured (${need} · ${budget}${input.source_url ? ` · source: ${input.source_url}` : ""})`,
    ],
  );
  await query(`UPDATE crm_emails SET lead_id = $1 WHERE lead_id IS NULL AND (LOWER(from_email) = $2 OR LOWER(to_email) = $2)`, [id, email]);
  return inserted.rows[0];
}
