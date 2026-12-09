"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Inbox,
  MailPlus,
  RefreshCw,
  Send,
  UserPlus,
  X,
} from "lucide-react";
import { CRM_MAILBOXES, EMAIL_TEMPLATES, mailboxShortLabel, type CrmEmail } from "@/lib/crm/types";
import { formatRelative } from "@/components/crm/helpers";

export type InboxEmail = CrmEmail & {
  lead_name?: string | null;
  lead_stage?: string | null;
};

type MailboxFilter = "all" | (typeof CRM_MAILBOXES)[number];
type ListFilter = "all" | "unread" | "leads" | "sent";

function mailUrl(filter: ListFilter, mailbox: MailboxFilter): string {
  return `/api/mail?filter=${filter}&mailbox=${encodeURIComponent(mailbox)}`;
}

function MailboxSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex items-center gap-2 text-xs font-semibold text-white/65">
      From
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-9 cursor-pointer rounded-lg border border-white/12 bg-[#0d0d1e] px-2.5 text-xs text-white outline-none focus:border-[#fff259]"
      >
        {CRM_MAILBOXES.map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
      </select>
    </label>
  );
}

type Props = {
  onOpenLead: (leadId: string) => void;
  onDataChanged: () => void;
};

export function InboxView({ onOpenLead, onDataChanged }: Props) {
  const [filter, setFilter] = useState<ListFilter>("all");
  const [mailboxFilter, setMailboxFilter] = useState<MailboxFilter>("all");
  const [emails, setEmails] = useState<InboxEmail[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Reply state
  const [replyText, setReplyText] = useState("");
  const [replyFrom, setReplyFrom] = useState<string>(CRM_MAILBOXES[0]);
  const [sending, setSending] = useState(false);

  // New Email modal
  const [composeOpen, setComposeOpen] = useState(false);
  const [newTo, setNewTo] = useState("");
  const [newSubject, setNewSubject] = useState("");
  const [newBody, setNewBody] = useState("");
  const [composeFrom, setComposeFrom] = useState<string>(CRM_MAILBOXES[0]);

  const flash = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 4000);
  };

  const fetchEmails = useCallback(async (activeFilter: ListFilter, activeMailbox: MailboxFilter) => {
    const res = await fetch(mailUrl(activeFilter, activeMailbox), { cache: "no-store" });
    const data = (await res.json()) as { ok?: boolean; emails?: InboxEmail[] };
    if (data.ok && data.emails) {
      setEmails(data.emails);
    }
    setLoading(false);
  }, []);

  const loadEmails = useCallback(async () => {
    setLoading(true);
    await fetchEmails(filter, mailboxFilter);
  }, [fetchEmails, filter, mailboxFilter]);

  useEffect(() => {
    let active = true;
    void (async () => {
      const res = await fetch(mailUrl(filter, mailboxFilter), { cache: "no-store" });
      const data = (await res.json()) as { ok?: boolean; emails?: InboxEmail[] };
      if (!active) return;
      if (data.ok && data.emails) setEmails(data.emails);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [filter, mailboxFilter]);

  const selected = emails.find((e) => e.id === selectedId) ?? null;

  async function selectEmail(email: InboxEmail) {
    setSelectedId(email.id);
    setReplyText("");
    setReplyFrom(email.mailbox || CRM_MAILBOXES[0]);
    if (!email.is_read) {
      setEmails((prev) => prev.map((m) => (m.id === email.id ? { ...m, is_read: true } : m)));
      await fetch("/api/mail", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: email.id, is_read: true }),
      });
      onDataChanged();
    }
  }

  async function handleSync() {
    setSyncing(true);
    try {
      const res = await fetch("/api/mail/sync", { method: "POST" });
      const data = (await res.json()) as {
        ok?: boolean;
        synced?: number;
        newInbound?: number;
        remaining?: number;
        mailboxes?: { mailbox: string; synced: number; error?: string }[];
        error?: string;
      };
      if (!data.ok) {
        flash(data.error || "IMAP sync failed. Check IMAP_PASS / IMAP_PASS_2 in Vercel Env Vars.");
      } else {
        const parts = (data.mailboxes ?? []).map((m) =>
          m.error ? `${mailboxShortLabel(m.mailbox)} failed` : `${mailboxShortLabel(m.mailbox)} +${m.synced}`,
        );
        const more = data.remaining ? ` · ${data.remaining} older left, tap Sync again` : "";
        flash(
          data.synced
            ? `Synced ${data.synced} new message${data.synced > 1 ? "s" : ""} (${parts.join(", ")})${more}`
            : `Inbox is already up to date${parts.length ? ` (${parts.join(", ")})` : ""}${more}`,
        );
        await loadEmails();
        onDataChanged();
      }
    } finally {
      setSyncing(false);
    }
  }

  async function handleConvert(email: InboxEmail) {
    const res = await fetch(`/api/mail/${email.id}/convert`, { method: "POST" });
    const data = (await res.json()) as { ok?: boolean; lead?: { id: string; name: string } };
    if (data.ok && data.lead) {
      flash(`Converted ${data.lead.name} to a pipeline lead`);
      await loadEmails();
      onDataChanged();
      onOpenLead(data.lead.id);
    }
  }

  async function handleSendReply(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || !replyText.trim()) return;
    setSending(true);
    try {
      const to = selected.direction === "inbound" ? selected.from_email : selected.to_email;
      const subject = selected.subject.toLowerCase().startsWith("re:") ? selected.subject : `Re: ${selected.subject}`;
      const res = await fetch("/api/mail", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          to,
          subject,
          text: replyText.trim(),
          leadId: selected.lead_id,
          inReplyTo: selected.message_id,
          advanceToQuoted: true,
          fromMailbox: replyFrom,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; via?: string };
      if (!data.ok) {
        flash(data.error || "Failed to send reply");
        return;
      }
      setReplyText("");
      flash(`Reply sent via ${(data.via || "SMTP").toUpperCase()}`);
      await loadEmails();
      onDataChanged();
    } finally {
      setSending(false);
    }
  }

  async function handleComposeSend(e: React.FormEvent) {
    e.preventDefault();
    if (!newTo.trim() || !newSubject.trim() || !newBody.trim()) return;
    setSending(true);
    try {
      const res = await fetch("/api/mail", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          to: newTo.trim(),
          subject: newSubject.trim(),
          text: newBody.trim(),
          fromMailbox: composeFrom,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!data.ok) {
        flash(data.error || "Could not send email");
        return;
      }
      setComposeOpen(false);
      setNewTo("");
      setNewSubject("");
      setNewBody("");
      flash(`Email sent from ${composeFrom}`);
      await loadEmails();
      onDataChanged();
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: "all", label: "All Mail" },
              { id: "unread", label: "Unread" },
              { id: "leads", label: "Linked Leads" },
              { id: "sent", label: "Sent" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setLoading(true);
                setFilter(tab.id);
              }}
              className={`min-h-9 cursor-pointer rounded-xl px-3 text-xs font-bold transition ${
                filter === tab.id ? "bg-[#fff259] text-[#0d0d1e]" : "border border-white/10 bg-[#15152c] text-white/70 hover:text-white"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setComposeOpen(true)}
            className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-white/12 bg-[#15152c] px-3.5 text-xs font-bold text-white hover:border-[#fff259]/50"
          >
            <MailPlus className="size-4 text-[#fff259]" /> Compose
          </button>
          <button
            type="button"
            onClick={handleSync}
            disabled={syncing}
            className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl bg-[#fff259] px-3.5 font-[family-name:var(--font-dm)] text-xs font-extrabold text-[#0d0d1e] hover:bg-[#ffe824] disabled:opacity-60"
          >
            <RefreshCw className={`size-3.5 ${syncing ? "animate-spin" : ""}`} />
            {syncing ? "Syncing..." : "Sync All Mail"}
          </button>
        </div>
      </div>

      {/* Mailbox filter */}
      <div className="flex flex-wrap gap-1.5">
        {(["all", ...CRM_MAILBOXES] as const).map((box) => (
          <button
            key={box}
            type="button"
            onClick={() => {
              setLoading(true);
              setSelectedId(null);
              setMailboxFilter(box);
            }}
            className={`min-h-8 cursor-pointer rounded-full px-3 text-[11px] font-bold transition ${
              mailboxFilter === box
                ? "bg-[#ff3fac] text-white"
                : "border border-white/10 bg-[#15152c] text-white/65 hover:text-white"
            }`}
          >
            {box === "all" ? "All Mailboxes" : mailboxShortLabel(box)}
          </button>
        ))}
      </div>

      {notice && (
        <div className="rounded-xl border border-[#fff259]/30 bg-[#fff259]/10 px-4 py-2.5 text-xs font-semibold text-[#fff259]">
          {notice}
        </div>
      )}

      {/* Split Pane */}
      <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
        {/* Message List */}
        <div
          className={`crm-scroll max-h-[70dvh] overflow-y-auto rounded-2xl border border-white/10 bg-[#15152c] ${
            selected ? "hidden lg:block" : "block"
          }`}
        >
          {loading ? (
            <div className="p-8 text-center text-xs text-white/50">Loading mailbox...</div>
          ) : emails.length === 0 ? (
            <div className="p-8 text-center">
              <Inbox className="mx-auto mb-2 size-8 text-white/25" />
              <p className="text-sm font-bold text-white">No emails synced yet</p>
              <p className="mt-1 text-xs text-white/55">
                Tap &ldquo;Sync All Mail&rdquo; to pull your Hostinger inboxes &amp; sent messages.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-white/8">
              {emails.map((m) => {
                const active = m.id === selectedId;
                return (
                  <li key={m.id}>
                    <button
                      type="button"
                      onClick={() => selectEmail(m)}
                      className={`w-full cursor-pointer px-4 py-3.5 text-left transition ${
                        active ? "bg-white/10" : "hover:bg-white/5"
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-2">
                          {!m.is_read && m.direction === "inbound" && (
                            <span className="size-2 shrink-0 rounded-full bg-[#ff3fac]" />
                          )}
                          <span className="truncate text-xs font-bold text-white">
                            {m.direction === "outbound" ? `To: ${m.to_email}` : m.from_name || m.from_email}
                          </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-1.5">
                          <span className="rounded-full bg-white/8 px-1.5 py-0.5 text-[10px] font-bold text-white/60">
                            {mailboxShortLabel(m.mailbox)}
                          </span>
                          <span className="text-[11px] text-white/45">{formatRelative(m.sent_at)}</span>
                        </span>
                      </div>
                      <p className="truncate text-xs font-semibold text-white/85">{m.subject}</p>
                      <p className="mt-0.5 truncate text-[11px] text-white/50">{m.snippet}</p>
                      {m.lead_name && (
                        <span className="mt-1.5 inline-block rounded-md bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                          Lead: {m.lead_name}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Message Reader + Inline Reply */}
        <div
          className={`rounded-2xl border border-white/10 bg-[#15152c] p-4 sm:p-6 ${
            selected ? "block" : "hidden lg:flex lg:items-center lg:justify-center"
          }`}
        >
          {!selected ? (
            <p className="text-sm text-white/45">Select an email to read or reply.</p>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3.5">
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-lg border border-white/10 px-2.5 text-xs font-semibold text-white/75 lg:hidden"
                >
                  <ArrowLeft className="size-3.5" /> Back
                </button>
                <div className="flex flex-wrap items-center gap-2 ml-auto">
                  {selected.lead_id ? (
                    <button
                      type="button"
                      onClick={() => onOpenLead(selected.lead_id!)}
                      className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-xl bg-emerald-500/15 px-3 text-xs font-bold text-emerald-300 hover:bg-emerald-500/25"
                    >
                      Open Lead Card <ArrowUpRight className="size-3.5" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleConvert(selected)}
                      className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-xl bg-[#ff3fac] px-3 text-xs font-bold text-white hover:bg-[#e82f99]"
                    >
                      <UserPlus className="size-3.5" /> Convert to Lead
                    </button>
                  )}
                </div>
              </div>

              <div>
                <h3 className="font-[family-name:var(--font-dm)] text-base font-extrabold text-white">{selected.subject}</h3>
                <p className="mt-1 text-xs text-white/55">
                  From <strong className="text-white/85">{selected.from_name || selected.from_email}</strong> ({selected.from_email})
                  {" -> "}
                  {selected.to_email} · {new Date(selected.sent_at).toLocaleString("en-US")}
                </p>
              </div>

              <div className="crm-scroll max-h-[36dvh] overflow-y-auto whitespace-pre-wrap rounded-xl border border-white/10 bg-[#0d0d1e] p-4 text-sm leading-relaxed text-white/85">
                {selected.body_text || selected.snippet || "(Empty body)"}
              </div>

              {/* 1-tap Templates */}
              <div className="flex flex-wrap gap-1.5">
                {EMAIL_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() =>
                      setReplyText(
                        tpl.body({
                          name: selected.lead_name || selected.from_name || "there",
                          need: "Explainer",
                        }),
                      )
                    }
                    className="min-h-8 cursor-pointer rounded-lg border border-white/10 bg-[#0d0d1e] px-2.5 text-[11px] font-medium text-white/75 hover:border-[#fff259] hover:text-[#fff259]"
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>

              <form onSubmit={handleSendReply} className="space-y-2.5">
                <textarea
                  rows={5}
                  required
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder={`Reply to ${selected.direction === "inbound" ? selected.from_email : selected.to_email}...`}
                  className="w-full rounded-xl border border-white/12 bg-[#0d0d1e] p-3 text-sm text-white outline-none focus:border-[#fff259]"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <MailboxSelect value={replyFrom} onChange={setReplyFrom} />
                  <button
                    type="submit"
                    disabled={sending}
                    className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl bg-[#fff259] px-5 font-[family-name:var(--font-dm)] text-xs font-extrabold text-[#0d0d1e] hover:bg-[#ffe824] disabled:opacity-60"
                  >
                    <Send className="size-3.5" /> {sending ? "Sending..." : "Send Reply"}
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>

      {/* Compose New Email Modal */}
      {composeOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-[520px] rounded-3xl border border-white/12 bg-[#15152c] p-5 shadow-2xl sm:p-6">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="font-[family-name:var(--font-dm)] text-base font-extrabold text-white">
                New Email
              </h3>
              <button
                type="button"
                onClick={() => setComposeOpen(false)}
                className="flex size-9 cursor-pointer items-center justify-center rounded-xl text-white/60 hover:bg-white/10 hover:text-white"
              >
                <X className="size-4" />
              </button>
            </div>
            <form onSubmit={handleComposeSend} className="space-y-3">
              <MailboxSelect value={composeFrom} onChange={setComposeFrom} />
              <input
                type="email"
                required
                value={newTo}
                onChange={(e) => setNewTo(e.target.value)}
                placeholder="Client email"
                className="min-h-11 w-full rounded-xl border border-white/12 bg-[#0d0d1e] px-3.5 text-sm text-white outline-none focus:border-[#fff259]"
              />
              <input
                type="text"
                required
                value={newSubject}
                onChange={(e) => setNewSubject(e.target.value)}
                placeholder="Subject"
                className="min-h-11 w-full rounded-xl border border-white/12 bg-[#0d0d1e] px-3.5 text-sm text-white outline-none focus:border-[#fff259]"
              />
              <textarea
                rows={6}
                required
                value={newBody}
                onChange={(e) => setNewBody(e.target.value)}
                placeholder="Write your message..."
                className="w-full rounded-xl border border-white/12 bg-[#0d0d1e] p-3.5 text-sm text-white outline-none focus:border-[#fff259]"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setComposeOpen(false)}
                  className="min-h-10 cursor-pointer rounded-xl px-4 text-xs font-semibold text-white/65"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={sending}
                  className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl bg-[#fff259] px-5 font-[family-name:var(--font-dm)] text-xs font-extrabold text-[#0d0d1e]"
                >
                  <Send className="size-3.5" /> {sending ? "Sending..." : "Send"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
