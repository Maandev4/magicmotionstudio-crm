"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CalendarClock,
  Check,
  Clock,
  Flame,
  Globe,
  Mail,
  MessageSquarePlus,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  EMAIL_TEMPLATES,
  STAGES,
  type CrmActivity,
  CRM_MAILBOXES,
  type CrmEmail,
  type CrmLead,
  type LeadPriority,
  type LeadStage,
} from "@/lib/crm/types";
import { addDaysIso, formatMoney, formatRelative, getFollowupBadge, stageMeta } from "@/components/crm/helpers";

type Props = {
  leadId: string | null;
  onClose: () => void;
  onChanged: () => void;
};

export function LeadDrawer({ leadId, onClose, onChanged }: Props) {
  const [lead, setLead] = useState<CrmLead | null>(null);
  const [emails, setEmails] = useState<CrmEmail[]>([]);
  const [activities, setActivities] = useState<CrmActivity[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Editable detail fields
  const [dealValue, setDealValue] = useState("");
  const [company, setCompany] = useState("");
  const [phone, setPhone] = useState("");
  const [customDate, setCustomDate] = useState("");

  // Note + Reply composers
  const [noteText, setNoteText] = useState("");
  const [replyOpen, setReplyOpen] = useState(false);
  const [replySubject, setReplySubject] = useState("");
  const [replyBody, setReplyBody] = useState("");
  const [replyFrom, setReplyFrom] = useState<string>(CRM_MAILBOXES[0]);
  const [sendingReply, setSendingReply] = useState(false);

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  };

  const fetchLeadData = useCallback(async (id: string) => {
    const res = await fetch(`/api/leads/${id}`, { cache: "no-store" });
    const data = (await res.json()) as {
      ok?: boolean;
      lead?: CrmLead;
      emails?: CrmEmail[];
      activities?: CrmActivity[];
    };
    if (data.ok && data.lead) {
      setLead(data.lead);
      setEmails(data.emails ?? []);
      setActivities(data.activities ?? []);
      setDealValue(String(data.lead.deal_value ?? 2500));
      setCompany(data.lead.company ?? "");
      setPhone(data.lead.phone ?? "");
      setCustomDate(data.lead.next_followup_at ? data.lead.next_followup_at.slice(0, 10) : "");
      const latestEmail = (data.emails ?? [])[0];
      if (latestEmail?.mailbox) setReplyFrom(latestEmail.mailbox);
      setReplySubject(
        latestEmail
          ? latestEmail.subject.toLowerCase().startsWith("re:")
            ? latestEmail.subject
            : `Re: ${latestEmail.subject}`
          : `Your ${data.lead.need} video quote | Magic Motion Studio`,
      );
    }
    setLoading(false);
  }, []);

  const loadLead = useCallback(
    async (id: string) => {
      setLoading(true);
      await fetchLeadData(id);
    },
    [fetchLeadData],
  );

  useEffect(() => {
    if (!leadId) return;
    let active = true;
    void (async () => {
      const res = await fetch(`/api/leads/${leadId}`, { cache: "no-store" });
      const data = (await res.json()) as {
        ok?: boolean;
        lead?: CrmLead;
        emails?: CrmEmail[];
        activities?: CrmActivity[];
      };
      if (!active) return;
      if (data.ok && data.lead) {
        setLead(data.lead);
        setEmails(data.emails ?? []);
        setActivities(data.activities ?? []);
        setDealValue(String(data.lead.deal_value ?? 2500));
        setCompany(data.lead.company ?? "");
        setPhone(data.lead.phone ?? "");
        setCustomDate(data.lead.next_followup_at ? data.lead.next_followup_at.slice(0, 10) : "");
        const latestEmail = (data.emails ?? [])[0];
        if (latestEmail?.mailbox) setReplyFrom(latestEmail.mailbox);
        setReplySubject(
          latestEmail
            ? latestEmail.subject.toLowerCase().startsWith("re:")
              ? latestEmail.subject
              : `Re: ${latestEmail.subject}`
            : `Your ${data.lead.need} video quote | Magic Motion Studio`,
        );
      }
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [leadId]);

  if (!leadId) return null;

  async function patchLead(patch: Record<string, unknown>, message?: string) {
    if (!lead) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/leads/${lead.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = (await res.json()) as { ok?: boolean; lead?: CrmLead };
      if (data.ok && data.lead) {
        setLead(data.lead);
        if (message) flash(message);
        onChanged();
        loadLead(lead.id);
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleAddNote(e: React.FormEvent) {
    e.preventDefault();
    if (!lead || !noteText.trim()) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/leads/${lead.id}/notes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: noteText.trim() }),
      });
      if (res.ok) {
        setNoteText("");
        flash("Note saved");
        loadLead(lead.id);
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleSendReply(e: React.FormEvent) {
    e.preventDefault();
    if (!lead || !replySubject.trim() || !replyBody.trim()) return;
    setSendingReply(true);
    try {
      const latestInbound = emails.find((m) => m.direction === "inbound" && m.message_id);
      const res = await fetch("/api/mail", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          to: lead.email,
          subject: replySubject.trim(),
          text: replyBody.trim(),
          leadId: lead.id,
          inReplyTo: latestInbound?.message_id ?? null,
          advanceToQuoted: true,
          fromMailbox: replyFrom,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; via?: string; error?: string };
      if (!res.ok || !data.ok) {
        flash(data.error || "Could not send email");
        return;
      }
      setReplyBody("");
      setReplyOpen(false);
      flash(`Email sent via ${(data.via || "SMTP").toUpperCase()} & follow-up set (+2d)`);
      onChanged();
      loadLead(lead.id);
    } finally {
      setSendingReply(false);
    }
  }

  async function handleDelete() {
    if (!lead) return;
    if (!window.confirm(`Delete lead "${lead.name}" permanently?`)) return;
    await fetch(`/api/leads/${lead.id}`, { method: "DELETE" });
    onChanged();
    onClose();
  }

  const applyTemplate = (tplId: string) => {
    if (!lead) return;
    const tpl = EMAIL_TEMPLATES.find((t) => t.id === tplId);
    if (!tpl) return;
    setReplyOpen(true);
    setReplySubject(tpl.subject(lead));
    setReplyBody(tpl.body(lead));
  };

  const badge = lead ? getFollowupBadge(lead.next_followup_at, lead.stage) : null;
  const st = lead ? stageMeta(lead.stage) : STAGES[0];

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm">
      <div className="fixed inset-0" onClick={onClose} aria-hidden />
      <aside className="crm-scroll relative z-10 flex h-full w-full max-w-[640px] flex-col overflow-y-auto border-l border-white/10 bg-[#111126] shadow-2xl">
        {/* Sticky Header */}
        <div className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-white/10 bg-[#111126]/95 px-4 py-3.5 backdrop-blur-md sm:px-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="truncate font-[family-name:var(--font-dm)] text-lg font-extrabold text-white">
                {lead?.name ?? "Loading lead..."}
              </h2>
              {lead?.priority === "hot" && (
                <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/20 px-2 py-0.5 text-[11px] font-bold text-rose-300">
                  <Flame className="size-3" /> Hot
                </span>
              )}
            </div>
            {lead && <p className="truncate text-xs text-white/60">{lead.email}</p>}
          </div>
          <div className="flex items-center gap-2">
            {lead && (
              <button
                type="button"
                onClick={() => setReplyOpen((o) => !o)}
                className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl bg-[#fff259] px-3.5 font-[family-name:var(--font-dm)] text-xs font-extrabold text-[#0d0d1e] transition hover:bg-[#ffe824]"
              >
                <Mail className="size-3.5" /> Reply
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close lead drawer"
              className="flex size-10 cursor-pointer items-center justify-center rounded-xl border border-white/10 text-white/70 hover:bg-white/10 hover:text-white"
            >
              <X className="size-5" />
            </button>
          </div>
        </div>

        {toast && (
          <div className="mx-4 mt-3 rounded-xl border border-emerald-400/30 bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-200 sm:mx-6">
            {toast}
          </div>
        )}

        {loading && !lead ? (
          <div className="p-8 text-center text-sm text-white/50">Loading lead details...</div>
        ) : lead ? (
          <div className="space-y-5 p-4 pb-24 sm:p-6">
            {/* Stage Pills */}
            <section className="rounded-2xl border border-white/10 bg-[#171732] p-4">
              <div className="mb-2.5 flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-white/50">Pipeline Stage</span>
                <span
                  className="rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                  style={{ backgroundColor: `${st.color}22`, color: st.color }}
                >
                  {st.label}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {STAGES.map((s) => {
                  const active = lead.stage === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      disabled={saving}
                      onClick={() => patchLead({ stage: s.id as LeadStage }, `Stage updated to ${s.label}`)}
                      className={`min-h-9 cursor-pointer rounded-lg border px-2.5 text-xs font-semibold transition ${
                        active
                          ? "border-transparent text-[#0d0d1e] font-bold"
                          : "border-white/10 bg-[#0d0d1e] text-white/70 hover:border-white/25 hover:text-white"
                      }`}
                      style={active ? { backgroundColor: s.color } : undefined}
                    >
                      {s.short}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Follow-up Scheduler */}
            <section className="rounded-2xl border border-white/10 bg-[#171732] p-4">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-white/50">
                  <CalendarClock className="size-3.5" /> Next Follow-Up
                </span>
                {badge && badge.kind !== "none" && (
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      badge.kind === "overdue"
                        ? "bg-rose-500/20 text-rose-300"
                        : badge.kind === "today"
                          ? "bg-amber-500/20 text-amber-200"
                          : "bg-sky-500/20 text-sky-200"
                    }`}
                  >
                    {badge.label}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => patchLead({ next_followup_at: addDaysIso(1, 9) }, "Follow-up set for tomorrow 9am")}
                  className="min-h-9 cursor-pointer rounded-lg border border-white/10 bg-[#0d0d1e] px-3 text-xs font-semibold text-white/80 hover:border-[#fff259]/50 hover:text-white"
                >
                  Tomorrow 9am
                </button>
                <button
                  type="button"
                  onClick={() => patchLead({ next_followup_at: addDaysIso(2, 9) }, "Follow-up snoozed +2 days")}
                  className="min-h-9 cursor-pointer rounded-lg border border-white/10 bg-[#0d0d1e] px-3 text-xs font-semibold text-white/80 hover:border-[#fff259]/50 hover:text-white"
                >
                  +2 days
                </button>
                <button
                  type="button"
                  onClick={() => patchLead({ next_followup_at: addDaysIso(5, 9) }, "Follow-up snoozed +5 days")}
                  className="min-h-9 cursor-pointer rounded-lg border border-white/10 bg-[#0d0d1e] px-3 text-xs font-semibold text-white/80 hover:border-[#fff259]/50 hover:text-white"
                >
                  +5 days
                </button>
                <button
                  type="button"
                  onClick={() => patchLead({ next_followup_at: null }, "Follow-up marked done")}
                  className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-lg border border-emerald-400/25 bg-emerald-500/10 px-3 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
                >
                  <Check className="size-3.5" /> Done
                </button>
                <input
                  type="date"
                  value={customDate}
                  onChange={(e) => {
                    setCustomDate(e.target.value);
                    if (e.target.value) {
                      patchLead({ next_followup_at: new Date(`${e.target.value}T09:00:00`).toISOString() }, "Follow-up date updated");
                    }
                  }}
                  aria-label="Custom follow-up date"
                  className="min-h-9 rounded-lg border border-white/10 bg-[#0d0d1e] px-2.5 text-xs text-white/85 outline-none focus:border-[#fff259]"
                />
              </div>
            </section>

            {/* Quick Reply Composer with 1-Tap Studio Templates */}
            <section className="rounded-2xl border border-white/10 bg-[#171732] p-4">
              <div className="mb-2.5 flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-white/50">
                  <Sparkles className="size-3.5 text-[#fff259]" /> 1-Tap Quote &amp; Follow-up Templates
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {EMAIL_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => applyTemplate(tpl.id)}
                    className="min-h-9 cursor-pointer rounded-lg border border-white/12 bg-[#0d0d1e] px-2.5 text-xs font-medium text-white/85 transition hover:border-[#fff259] hover:text-[#fff259]"
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>

              {replyOpen && (
                <form onSubmit={handleSendReply} className="mt-4 space-y-2.5 border-t border-white/10 pt-4">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-white/55">
                    <label htmlFor="lead-reply-from">Sending from</label>
                    <select
                      id="lead-reply-from"
                      value={replyFrom}
                      onChange={(e) => setReplyFrom(e.target.value)}
                      className="min-h-8 cursor-pointer rounded-lg border border-white/12 bg-[#0d0d1e] px-2 text-[11px] font-bold text-white outline-none focus:border-[#fff259]"
                    >
                      {CRM_MAILBOXES.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                    to <strong className="text-white">{lead.email}</strong>
                  </div>
                  <input
                    type="text"
                    required
                    value={replySubject}
                    onChange={(e) => setReplySubject(e.target.value)}
                    placeholder="Subject"
                    className="min-h-10 w-full rounded-xl border border-white/12 bg-[#0d0d1e] px-3 text-sm text-white outline-none focus:border-[#fff259]"
                  />
                  <textarea
                    required
                    rows={7}
                    value={replyBody}
                    onChange={(e) => setReplyBody(e.target.value)}
                    placeholder="Write your reply..."
                    className="w-full rounded-xl border border-white/12 bg-[#0d0d1e] p-3 text-sm leading-relaxed text-white outline-none focus:border-[#fff259]"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setReplyOpen(false)}
                      className="min-h-10 cursor-pointer rounded-xl px-3.5 text-xs font-semibold text-white/60 hover:text-white"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={sendingReply}
                      className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl bg-[#fff259] px-4 font-[family-name:var(--font-dm)] text-xs font-extrabold text-[#0d0d1e] hover:bg-[#ffe824] disabled:opacity-60"
                    >
                      <Send className="size-3.5" /> {sendingReply ? "Sending..." : "Send Email"}
                    </button>
                  </div>
                </form>
              )}
            </section>

            {/* Deal Details & SEO Source */}
            <section className="rounded-2xl border border-white/10 bg-[#171732] p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-white/50">Lead Details</span>
                <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-[#0d0d1e] px-2.5 py-0.5 text-[11px] text-white/70">
                  <Globe className="size-3 text-[#ff3fac]" /> {lead.source_url}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] text-white/50">Deal Value ($)</label>
                  <input
                    type="number"
                    min={0}
                    step={100}
                    value={dealValue}
                    onChange={(e) => setDealValue(e.target.value)}
                    onBlur={() => {
                      const v = Number(dealValue);
                      if (Number.isFinite(v) && v !== lead.deal_value) patchLead({ deal_value: v }, `Value set to ${formatMoney(v)}`);
                    }}
                    className="min-h-10 w-full rounded-xl border border-white/10 bg-[#0d0d1e] px-3 text-sm font-bold text-[#fff259] outline-none focus:border-[#fff259]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-white/50">Priority</label>
                  <select
                    value={lead.priority}
                    onChange={(e) => patchLead({ priority: e.target.value as LeadPriority }, "Priority updated")}
                    className="min-h-10 w-full rounded-xl border border-white/10 bg-[#0d0d1e] px-3 text-sm text-white outline-none focus:border-[#fff259]"
                  >
                    <option value="hot">Hot</option>
                    <option value="normal">Normal</option>
                    <option value="low">Low</option>
                  </select>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label className="mb-1 block text-[11px] text-white/50">Service / Budget</label>
                  <div className="flex min-h-10 items-center rounded-xl border border-white/10 bg-[#0d0d1e] px-3 text-xs text-white/85">
                    {lead.need} ({lead.budget})
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-white/50">Company</label>
                  <input
                    type="text"
                    value={company}
                    onChange={(e) => setCompany(e.target.value)}
                    onBlur={() => {
                      if (company !== (lead.company ?? "")) patchLead({ company }, "Company saved");
                    }}
                    placeholder="Add company"
                    className="min-h-10 w-full rounded-xl border border-white/10 bg-[#0d0d1e] px-3 text-sm text-white outline-none focus:border-[#fff259]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-white/50">Phone / WhatsApp</label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    onBlur={() => {
                      if (phone !== (lead.phone ?? "")) patchLead({ phone }, "Phone saved");
                    }}
                    placeholder="Add phone"
                    className="min-h-10 w-full rounded-xl border border-white/10 bg-[#0d0d1e] px-3 text-sm text-white outline-none focus:border-[#fff259]"
                  />
                </div>
              </div>

              {lead.message && (
                <div className="mt-3 rounded-xl border border-white/10 bg-[#0d0d1e] p-3 text-xs leading-relaxed text-white/80 whitespace-pre-wrap">
                  <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-white/40">
                    Original Inquiry Brief
                  </span>
                  {lead.message}
                </div>
              )}
            </section>

            {/* Internal Note Input */}
            <form onSubmit={handleAddNote} className="rounded-2xl border border-white/10 bg-[#171732] p-4">
              <label className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-white/50">
                <MessageSquarePlus className="size-3.5" /> Add Internal Note
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  placeholder="Call notes, custom pricing agreed, script feedback..."
                  className="min-h-10 flex-1 rounded-xl border border-white/10 bg-[#0d0d1e] px-3 text-sm text-white outline-none focus:border-[#fff259]"
                />
                <button
                  type="submit"
                  disabled={saving || !noteText.trim()}
                  className="min-h-10 cursor-pointer rounded-xl bg-white/10 px-4 text-xs font-bold text-white hover:bg-white/20 disabled:opacity-40"
                >
                  Save
                </button>
              </div>
            </form>

            {/* Email Thread */}
            {emails.length > 0 && (
              <section className="space-y-2.5">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-white/50">
                  Email Thread ({emails.length})
                </h3>
                {emails.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-2xl border p-4 ${
                      m.direction === "outbound"
                        ? "border-[#fff259]/20 bg-[#fff259]/5"
                        : "border-white/10 bg-[#171732]"
                    }`}
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-white">
                        {m.direction === "outbound" ? "You (info@magicmotionstudio.com)" : m.from_name || m.from_email}
                      </span>
                      <span className="text-[11px] text-white/50">{formatRelative(m.sent_at)}</span>
                    </div>
                    <p className="mb-2 text-xs font-semibold text-white/80">{m.subject}</p>
                    <p className="max-h-56 overflow-y-auto whitespace-pre-wrap text-xs leading-relaxed text-white/70">
                      {m.body_text || m.snippet}
                    </p>
                  </div>
                ))}
              </section>
            )}

            {/* Activity Timeline */}
            <section className="space-y-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-white/50">Activity Timeline</h3>
              <div className="space-y-2">
                {activities.map((a) => (
                  <div key={a.id} className="flex items-start gap-2.5 rounded-xl border border-white/5 bg-[#15152c] px-3.5 py-2.5">
                    <Clock className="mt-0.5 size-3.5 shrink-0 text-white/40" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs leading-relaxed text-white/80">{a.body}</p>
                      <p className="mt-0.5 text-[10px] text-white/40">{formatRelative(a.created_at)}</p>
                    </div>
                  </div>
                ))}
                {activities.length === 0 && <p className="text-xs text-white/45">No activity logged yet.</p>}
              </div>
            </section>

            {/* Delete Spam / Test */}
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={handleDelete}
                className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-rose-500/25 px-3 text-xs font-semibold text-rose-300 hover:bg-rose-500/15"
              >
                <Trash2 className="size-3.5" /> Delete Lead
              </button>
            </div>
          </div>
        ) : null}
      </aside>
    </div>
  );
}
