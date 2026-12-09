"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  CalendarClock,
  Check,
  Clock,
  Flame,
  Inbox,
  Kanban,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  X,
} from "lucide-react";
import { STAGES, type CrmLead, type LeadStage } from "@/lib/crm/types";
import { addDaysIso, formatMoney, formatRelative, getFollowupBadge, stageMeta } from "@/components/crm/helpers";
import { LeadDrawer } from "@/components/crm/LeadDrawer";
import { InboxView } from "@/components/crm/InboxView";
import { SetupView, StatsView, type CrmStats, type CrmStatus } from "@/components/crm/StatsSetupView";

type TabId = "today" | "pipeline" | "inbox" | "stats" | "setup";

type Props = {
  initialEmail: string;
  loginPath?: string;
};

export function CrmApp({ initialEmail, loginPath = "/login" }: Props) {
  const [tab, setTab] = useState<TabId>("today");
  const [leads, setLeads] = useState<CrmLead[]>([]);
  const [stats, setStats] = useState<CrmStats | null>(null);
  const [status, setStatus] = useState<CrmStatus | null>(null);
  const [dbConfigured, setDbConfigured] = useState(true);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Filters & active UI state
  const [search, setSearch] = useState("");
  const [mobileStage, setMobileStage] = useState<LeadStage | "all">("all");
  const [activeLeadId, setActiveLeadId] = useState<string | null>(null);
  const [dragLeadId, setDragLeadId] = useState<string | null>(null);
  const [newLeadOpen, setNewLeadOpen] = useState(false);

  // Manual New Lead form state
  const [nlName, setNlName] = useState("");
  const [nlEmail, setNlEmail] = useState("");
  const [nlCompany, setNlCompany] = useState("");
  const [nlPhone, setNlPhone] = useState("");
  const [nlNeed, setNlNeed] = useState("Explainer");
  const [nlBudget, setNlBudget] = useState("Launch ($2,500)");
  const [nlValue, setNlValue] = useState("2500");
  const [nlMessage, setNlMessage] = useState("");
  const [creating, setCreating] = useState(false);

  const fetchWorkspaceData = useCallback(async () => {
    const [leadsRes, statusRes] = await Promise.all([
      fetch("/api/leads", { cache: "no-store" }),
      fetch("/api/status", { cache: "no-store" }),
    ]);
    if (leadsRes.status === 401 || statusRes.status === 401) {
      window.location.href = loginPath;
      return;
    }
    const leadsData = (await leadsRes.json()) as {
      ok?: boolean;
      dbConfigured?: boolean;
      leads?: CrmLead[];
      stats?: CrmStats | null;
    };
    const statusData = (await statusRes.json()) as { ok?: boolean } & Partial<CrmStatus>;
    if (leadsData.ok) {
      setDbConfigured(leadsData.dbConfigured !== false);
      setLeads(leadsData.leads ?? []);
      setStats(leadsData.stats ?? null);
    }
    if (statusData.ok) {
      setStatus(statusData as CrmStatus);
    }
    setLoading(false);
    setRefreshing(false);
  }, [loginPath]);

  const loadAll = useCallback(
    async (quiet = false) => {
      if (quiet) setRefreshing(true);
      else setLoading(true);
      await fetchWorkspaceData();
    },
    [fetchWorkspaceData],
  );

  useEffect(() => {
    let active = true;
    void (async () => {
      await fetchWorkspaceData();
      if (!active) return;
      const params = new URLSearchParams(window.location.search);
      const t = params.get("tab") as TabId | null;
      if (t && ["today", "pipeline", "inbox", "stats", "setup"].includes(t)) setTab(t);
      const l = params.get("lead");
      if (l) setActiveLeadId(l);
    })();

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/crm-sw.js", { scope: "/" }).catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [fetchWorkspaceData]);

  async function quickPatchLead(leadId: string, patch: Record<string, unknown>) {
    await fetch(`/api/leads/${leadId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    await loadAll(true);
  }

  async function handleCreateLead(e: React.FormEvent) {
    e.preventDefault();
    if (!nlName.trim() || !nlEmail.trim()) return;
    setCreating(true);
    try {
      const res = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: nlName.trim(),
          email: nlEmail.trim(),
          company: nlCompany.trim(),
          phone: nlPhone.trim(),
          need: nlNeed,
          budget: nlBudget,
          deal_value: Number(nlValue) || 2500,
          source_url: "manual",
          message: nlMessage.trim(),
        }),
      });
      const data = (await res.json()) as { ok?: boolean; lead?: CrmLead };
      if (data.ok && data.lead) {
        setNewLeadOpen(false);
        setNlName("");
        setNlEmail("");
        setNlCompany("");
        setNlPhone("");
        setNlMessage("");
        await loadAll(true);
        setActiveLeadId(data.lead.id);
      }
    } finally {
      setCreating(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = loginPath;
  }

  const filteredLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((l) => {
      if (!q) return true;
      return (
        l.name.toLowerCase().includes(q) ||
        l.email.toLowerCase().includes(q) ||
        (l.company ?? "").toLowerCase().includes(q) ||
        l.need.toLowerCase().includes(q) ||
        l.source_url.toLowerCase().includes(q)
      );
    });
  }, [leads, search]);

  const todayQueue = useMemo(() => {
    const endToday = new Date();
    endToday.setHours(23, 59, 59, 999);
    const cutoff = endToday.getTime();

    return leads
      .filter((l) => {
        if (l.stage === "won" || l.stage === "lost") return false;
        if (l.stage === "new" || l.unread_count > 0) return true;
        if (l.next_followup_at && new Date(l.next_followup_at).getTime() <= cutoff) return true;
        return false;
      })
      .sort((a, b) => {
        const aTime = a.next_followup_at ? new Date(a.next_followup_at).getTime() : Number.MAX_SAFE_INTEGER;
        const bTime = b.next_followup_at ? new Date(b.next_followup_at).getTime() : Number.MAX_SAFE_INTEGER;
        return aTime - bTime;
      });
  }, [leads]);

  const navItems: { id: TabId; label: string; icon: typeof CalendarClock; badge?: number }[] = [
    {
      id: "today",
      label: "Today",
      icon: CalendarClock,
      badge: (stats?.overdueFollowups ?? 0) + (stats?.newCount ?? 0),
    },
    { id: "pipeline", label: "Pipeline", icon: Kanban },
    { id: "inbox", label: "Inbox", icon: Inbox, badge: stats?.unreadMail ?? 0 },
    { id: "stats", label: "Stats", icon: BarChart3 },
    { id: "setup", label: "Setup", icon: Settings },
  ];

  const tabTitle: Record<TabId, string> = {
    today: "Today's Action Queue",
    pipeline: "Lead Pipeline",
    inbox: "info@magicmotionstudio.com Inbox",
    stats: "Revenue & SEO Attribution",
    setup: "Connections & Phone Alerts",
  };

  return (
    <div className="flex min-h-[100dvh] flex-col lg:flex-row">
      {/* Desktop Left Sidebar */}
      <aside className="hidden w-[248px] shrink-0 flex-col border-r border-white/10 bg-[#111126]/95 p-4 lg:flex">
        <div className="mb-6 flex items-center gap-2.5 px-2 pt-1">
          <div className="flex size-9 items-center justify-center rounded-xl bg-[#fff259] font-[family-name:var(--font-dm)] text-sm font-black text-[#0d0d1e]">
            M
          </div>
          <div className="min-w-0">
            <p className="truncate font-[family-name:var(--font-dm)] text-sm font-extrabold text-white">
              Magic Motion CRM
            </p>
            <p className="truncate text-[11px] text-white/50">{initialEmail}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setNewLeadOpen(true)}
          className="mb-4 flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#fff259] font-[family-name:var(--font-dm)] text-xs font-extrabold text-[#0d0d1e] transition hover:bg-[#ffe824]"
        >
          <Plus className="size-4" /> New Lead
        </button>

        <nav className="flex-1 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex min-h-11 w-full cursor-pointer items-center justify-between rounded-xl px-3 text-xs font-bold transition ${
                  active ? "bg-white/12 text-white" : "text-white/60 hover:bg-white/5 hover:text-white"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className={`size-4 ${active ? "text-[#fff259]" : ""}`} />
                  {item.label}
                </span>
                {item.badge ? (
                  <span className="rounded-full bg-[#ff3fac] px-2 py-0.5 text-[10px] font-extrabold text-white">
                    {item.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        <button
          type="button"
          onClick={handleLogout}
          className="mt-4 flex min-h-10 w-full cursor-pointer items-center gap-2 rounded-xl px-3 text-xs font-semibold text-white/50 hover:bg-white/5 hover:text-white"
        >
          <LogOut className="size-4" /> Sign Out
        </button>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-white/10 bg-[#0d0d1e]/90 px-4 py-3 backdrop-blur-md lg:px-7">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex size-8 items-center justify-center rounded-lg bg-[#fff259] font-[family-name:var(--font-dm)] text-xs font-black text-[#0d0d1e] lg:hidden">
              M
            </div>
            <h1 className="truncate font-[family-name:var(--font-dm)] text-base font-extrabold text-white sm:text-lg">
              {tabTitle[tab]}
            </h1>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setNewLeadOpen(true)}
              aria-label="Add lead"
              className="inline-flex size-9 cursor-pointer items-center justify-center rounded-xl bg-[#fff259] text-[#0d0d1e] lg:hidden"
            >
              <Plus className="size-4" />
            </button>
            <button
              type="button"
              onClick={() => loadAll(true)}
              disabled={refreshing}
              aria-label="Refresh CRM data"
              className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-[#15152c] px-3 text-xs font-semibold text-white/80 hover:border-white/25 hover:text-white"
            >
              <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Sign out"
              className="inline-flex size-9 cursor-pointer items-center justify-center rounded-xl border border-white/10 text-white/60 hover:text-white lg:hidden"
            >
              <LogOut className="size-4" />
            </button>
          </div>
        </header>

        {/* Setup Warning Banner if DB not connected yet */}
        {!dbConfigured && (
          <div className="mx-4 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200 lg:mx-7">
            <span>
              <strong>Supabase Postgres not connected yet.</strong> Add{" "}
              <code className="rounded bg-black/30 px-1.5 py-0.5 text-white">DATABASE_URL</code> in Hostinger Environment
              Variables to start storing leads and emails.
            </span>
            <button
              type="button"
              onClick={() => setTab("setup")}
              className="cursor-pointer rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-bold text-[#0d0d1e]"
            >
              Open Setup Guide
            </button>
          </div>
        )}

        {/* Active Tab Body */}
        <div className="flex-1 p-4 pb-24 lg:p-7 lg:pb-10">
          {loading ? (
            <div className="py-20 text-center text-sm text-white/50">Loading studio workspace...</div>
          ) : tab === "today" ? (
            <div className="space-y-6">
              {/* 4 KPI Summary Cards */}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <button
                  type="button"
                  onClick={() => setTab("today")}
                  className="cursor-pointer rounded-2xl border border-rose-400/20 bg-[#15152c] p-4 text-left transition hover:border-rose-400/40"
                >
                  <p className="text-[11px] font-bold uppercase tracking-wider text-white/50">Overdue Follow-ups</p>
                  <p className="mt-1 font-[family-name:var(--font-dm)] text-2xl font-extrabold text-rose-400 tabular-nums">
                    {stats?.overdueFollowups ?? 0}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setTab("pipeline")}
                  className="cursor-pointer rounded-2xl border border-sky-400/20 bg-[#15152c] p-4 text-left transition hover:border-sky-400/40"
                >
                  <p className="text-[11px] font-bold uppercase tracking-wider text-white/50">New Leads</p>
                  <p className="mt-1 font-[family-name:var(--font-dm)] text-2xl font-extrabold text-sky-300 tabular-nums">
                    {stats?.newCount ?? 0}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setTab("inbox")}
                  className="cursor-pointer rounded-2xl border border-[#ff3fac]/25 bg-[#15152c] p-4 text-left transition hover:border-[#ff3fac]/50"
                >
                  <p className="text-[11px] font-bold uppercase tracking-wider text-white/50">Unread Mail</p>
                  <p className="mt-1 font-[family-name:var(--font-dm)] text-2xl font-extrabold text-[#ff3fac] tabular-nums">
                    {stats?.unreadMail ?? 0}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setTab("stats")}
                  className="cursor-pointer rounded-2xl border border-[#fff259]/20 bg-[#15152c] p-4 text-left transition hover:border-[#fff259]/50"
                >
                  <p className="text-[11px] font-bold uppercase tracking-wider text-white/50">Open Pipeline</p>
                  <p className="mt-1 font-[family-name:var(--font-dm)] text-2xl font-extrabold text-[#fff259] tabular-nums">
                    {formatMoney(stats?.openPipelineValue ?? 0)}
                  </p>
                </button>
              </div>

              {/* Actionable Follow-up Cards */}
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-[family-name:var(--font-dm)] text-sm font-extrabold uppercase tracking-wider text-white/70">
                    Needs Your Attention ({todayQueue.length})
                  </h2>
                </div>

                {todayQueue.length === 0 ? (
                  <div className="rounded-2xl border border-white/10 bg-[#15152c] p-10 text-center">
                    <Sparkles className="mx-auto mb-2 size-7 text-[#fff259]" />
                    <p className="font-[family-name:var(--font-dm)] text-base font-extrabold text-white">
                      You&apos;re all caught up!
                    </p>
                    <p className="mt-1 text-xs text-white/55">
                      No overdue follow-ups or unquoted leads right now. New website leads will appear here automatically.
                    </p>
                  </div>
                ) : (
                  <div className="grid gap-3 md:grid-cols-2">
                    {todayQueue.map((lead) => {
                      const st = stageMeta(lead.stage);
                      const fu = getFollowupBadge(lead.next_followup_at, lead.stage);
                      return (
                        <div
                          key={lead.id}
                          className="flex flex-col justify-between gap-3 rounded-2xl border border-white/10 bg-[#15152c] p-4 transition hover:border-white/20"
                        >
                          <div className="cursor-pointer" onClick={() => setActiveLeadId(lead.id)}>
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <p className="truncate font-[family-name:var(--font-dm)] text-sm font-extrabold text-white">
                                    {lead.name}
                                  </p>
                                  {lead.priority === "hot" && <Flame className="size-3.5 shrink-0 text-rose-400" />}
                                </div>
                                <p className="truncate text-xs text-white/55">{lead.email}</p>
                              </div>
                              <span className="shrink-0 font-[family-name:var(--font-dm)] text-sm font-extrabold text-[#fff259] tabular-nums">
                                {formatMoney(lead.deal_value)}
                              </span>
                            </div>

                            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                              <span
                                className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                                style={{ backgroundColor: `${st.color}22`, color: st.color }}
                              >
                                {st.label}
                              </span>
                              <span className="rounded-full bg-white/8 px-2 py-0.5 text-[10px] font-medium text-white/75">
                                {lead.need}
                              </span>
                              {fu.kind !== "none" && (
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                    fu.kind === "overdue"
                                      ? "bg-rose-500/20 text-rose-300"
                                      : "bg-amber-500/20 text-amber-200"
                                  }`}
                                >
                                  {fu.label}
                                </span>
                              )}
                            </div>

                            {lead.message && (
                              <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-white/60">{lead.message}</p>
                            )}
                          </div>

                          <div className="flex items-center gap-2 border-t border-white/8 pt-3">
                            <button
                              type="button"
                              onClick={() => setActiveLeadId(lead.id)}
                              className="min-h-9 flex-1 cursor-pointer rounded-xl bg-[#fff259] px-3 font-[family-name:var(--font-dm)] text-xs font-extrabold text-[#0d0d1e] hover:bg-[#ffe824]"
                            >
                              Open &amp; Reply
                            </button>
                            <button
                              type="button"
                              onClick={() => quickPatchLead(lead.id, { next_followup_at: addDaysIso(2, 9) })}
                              className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-xl border border-white/10 bg-[#0d0d1e] px-3 text-xs font-semibold text-white/80 hover:border-white/25"
                            >
                              <Clock className="size-3.5" /> +2d
                            </button>
                            <button
                              type="button"
                              onClick={() => quickPatchLead(lead.id, { next_followup_at: null })}
                              aria-label="Mark follow-up done"
                              className="inline-flex min-h-9 cursor-pointer items-center justify-center rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-2.5 text-emerald-300 hover:bg-emerald-500/20"
                            >
                              <Check className="size-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          ) : tab === "pipeline" ? (
            <div className="space-y-4">
              {/* Search Bar */}
              <div className="flex flex-wrap items-center gap-3">
                <div className="relative min-w-[220px] flex-1">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-white/40" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search leads by name, email, service, or SEO page..."
                    className="min-h-11 w-full rounded-xl border border-white/12 bg-[#15152c] pl-10 pr-4 text-sm text-white outline-none focus:border-[#fff259]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setNewLeadOpen(true)}
                  className="hidden min-h-11 cursor-pointer items-center gap-1.5 rounded-xl bg-[#fff259] px-4 font-[family-name:var(--font-dm)] text-xs font-extrabold text-[#0d0d1e] sm:inline-flex"
                >
                  <Plus className="size-4" /> Add Lead
                </button>
              </div>

              {/* Mobile Stage Chips + Stacked Cards */}
              <div className="lg:hidden">
                <div className="crm-scroll mb-3 flex gap-1.5 overflow-x-auto pb-1">
                  <button
                    type="button"
                    onClick={() => setMobileStage("all")}
                    className={`min-h-9 shrink-0 cursor-pointer rounded-full px-3 text-xs font-bold ${
                      mobileStage === "all" ? "bg-[#fff259] text-[#0d0d1e]" : "border border-white/10 bg-[#15152c] text-white/70"
                    }`}
                  >
                    All ({filteredLeads.length})
                  </button>
                  {STAGES.map((s) => {
                    const count = filteredLeads.filter((l) => l.stage === s.id).length;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setMobileStage(s.id)}
                        className={`min-h-9 shrink-0 cursor-pointer rounded-full px-3 text-xs font-bold ${
                          mobileStage === s.id
                            ? "text-[#0d0d1e]"
                            : "border border-white/10 bg-[#15152c] text-white/70"
                        }`}
                        style={mobileStage === s.id ? { backgroundColor: s.color } : undefined}
                      >
                        {s.short} ({count})
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-2.5">
                  {filteredLeads
                    .filter((l) => mobileStage === "all" || l.stage === mobileStage)
                    .map((lead) => {
                      const st = stageMeta(lead.stage);
                      const fu = getFollowupBadge(lead.next_followup_at, lead.stage);
                      return (
                        <button
                          key={lead.id}
                          type="button"
                          onClick={() => setActiveLeadId(lead.id)}
                          className="w-full cursor-pointer rounded-2xl border border-white/10 bg-[#15152c] p-4 text-left"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate font-[family-name:var(--font-dm)] text-sm font-extrabold text-white">
                                {lead.name}
                              </p>
                              <p className="truncate text-xs text-white/55">{lead.email}</p>
                            </div>
                            <span className="shrink-0 font-[family-name:var(--font-dm)] text-sm font-extrabold text-[#fff259] tabular-nums">
                              {formatMoney(lead.deal_value)}
                            </span>
                          </div>
                          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                            <span
                              className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                              style={{ backgroundColor: `${st.color}22`, color: st.color }}
                            >
                              {st.short}
                            </span>
                            <span className="rounded-full bg-white/8 px-2 py-0.5 text-[10px] text-white/75">{lead.need}</span>
                            {fu.kind !== "none" && (
                              <span className="text-[10px] font-semibold text-white/55">{fu.label}</span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                </div>
              </div>

              {/* Desktop Drag-and-Drop Kanban Board */}
              <div className="crm-scroll hidden gap-3 overflow-x-auto pb-4 lg:flex">
                {STAGES.map((stage) => {
                  const colLeads = filteredLeads.filter((l) => l.stage === stage.id);
                  const colTotal = colLeads.reduce((sum, l) => sum + (Number(l.deal_value) || 0), 0);
                  return (
                    <div
                      key={stage.id}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (dragLeadId) {
                          quickPatchLead(dragLeadId, { stage: stage.id });
                          setDragLeadId(null);
                        }
                      }}
                      className="flex w-[272px] shrink-0 flex-col rounded-2xl border border-white/10 bg-[#131328] p-3"
                    >
                      <div className="mb-3 flex items-center justify-between gap-2 px-1">
                        <div className="flex items-center gap-2">
                          <span className="size-2.5 rounded-full" style={{ backgroundColor: stage.color }} />
                          <span className="font-[family-name:var(--font-dm)] text-xs font-extrabold text-white">
                            {stage.label}
                          </span>
                          <span className="rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-white/75">
                            {colLeads.length}
                          </span>
                        </div>
                        <span className="text-[11px] font-bold text-white/55 tabular-nums">{formatMoney(colTotal)}</span>
                      </div>

                      <div className="space-y-2.5">
                        {colLeads.map((lead) => {
                          const fu = getFollowupBadge(lead.next_followup_at, lead.stage);
                          return (
                            <div
                              key={lead.id}
                              draggable
                              onDragStart={() => setDragLeadId(lead.id)}
                              onDragEnd={() => setDragLeadId(null)}
                              onClick={() => setActiveLeadId(lead.id)}
                              className="cursor-pointer rounded-xl border border-white/10 bg-[#1a1a36] p-3.5 transition hover:border-[#fff259]/45"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <p className="truncate font-[family-name:var(--font-dm)] text-xs font-extrabold text-white">
                                  {lead.name}
                                </p>
                                <span className="shrink-0 text-xs font-extrabold text-[#fff259] tabular-nums">
                                  {formatMoney(lead.deal_value)}
                                </span>
                              </div>
                              <p className="mt-0.5 truncate text-[11px] text-white/50">
                                {lead.company || lead.email}
                              </p>
                              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1 text-[10px]">
                                <span className="rounded-md bg-white/8 px-1.5 py-0.5 font-medium text-white/75">
                                  {lead.need}
                                </span>
                                <span
                                  className={
                                    fu.kind === "overdue"
                                      ? "font-bold text-rose-300"
                                      : fu.kind === "today"
                                        ? "font-bold text-amber-200"
                                        : "text-white/45"
                                  }
                                >
                                  {fu.kind !== "none" ? fu.label : formatRelative(lead.created_at)}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                        {colLeads.length === 0 && (
                          <div className="rounded-xl border border-dashed border-white/10 py-6 text-center text-[11px] text-white/30">
                            Drop lead here
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : tab === "inbox" ? (
            <InboxView onOpenLead={(id) => setActiveLeadId(id)} onDataChanged={() => loadAll(true)} />
          ) : tab === "stats" ? (
            <StatsView stats={stats} />
          ) : (
            <SetupView status={status} onRefresh={() => loadAll(true)} />
          )}
        </div>
      </div>

      {/* Mobile Fixed Bottom Navigation Bar */}
      <nav
        aria-label="CRM navigation"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-white/10 bg-[#111126]/95 px-1 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-xl lg:hidden"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`relative flex min-h-12 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-bold transition ${
                active ? "text-[#fff259]" : "text-white/55"
              }`}
            >
              <div className="relative">
                <Icon className="size-5" />
                {item.badge ? (
                  <span className="absolute -right-2.5 -top-1.5 flex min-w-4 items-center justify-center rounded-full bg-[#ff3fac] px-1 text-[9px] font-extrabold text-white">
                    {item.badge > 9 ? "9+" : item.badge}
                  </span>
                ) : null}
              </div>
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Lead Detail Drawer */}
      {activeLeadId && (
        <LeadDrawer key={activeLeadId} leadId={activeLeadId} onClose={() => setActiveLeadId(null)} onChanged={() => loadAll(true)} />
      )}

      {/* Manual New Lead Modal */}
      {newLeadOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-[480px] rounded-3xl border border-white/12 bg-[#15152c] p-5 shadow-2xl sm:p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-[family-name:var(--font-dm)] text-base font-extrabold text-white">Add Lead Manually</h2>
              <button
                type="button"
                onClick={() => setNewLeadOpen(false)}
                className="flex size-9 cursor-pointer items-center justify-center rounded-xl text-white/60 hover:bg-white/10 hover:text-white"
              >
                <X className="size-4" />
              </button>
            </div>
            <form onSubmit={handleCreateLead} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  required
                  value={nlName}
                  onChange={(e) => setNlName(e.target.value)}
                  placeholder="Client name *"
                  className="min-h-11 rounded-xl border border-white/12 bg-[#0d0d1e] px-3.5 text-sm text-white outline-none focus:border-[#fff259]"
                />
                <input
                  type="email"
                  required
                  value={nlEmail}
                  onChange={(e) => setNlEmail(e.target.value)}
                  placeholder="Email address *"
                  className="min-h-11 rounded-xl border border-white/12 bg-[#0d0d1e] px-3.5 text-sm text-white outline-none focus:border-[#fff259]"
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  value={nlCompany}
                  onChange={(e) => setNlCompany(e.target.value)}
                  placeholder="Company"
                  className="min-h-11 rounded-xl border border-white/12 bg-[#0d0d1e] px-3.5 text-sm text-white outline-none focus:border-[#fff259]"
                />
                <input
                  type="text"
                  value={nlPhone}
                  onChange={(e) => setNlPhone(e.target.value)}
                  placeholder="Phone / WhatsApp"
                  className="min-h-11 rounded-xl border border-white/12 bg-[#0d0d1e] px-3.5 text-sm text-white outline-none focus:border-[#fff259]"
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <select
                  value={nlNeed}
                  onChange={(e) => setNlNeed(e.target.value)}
                  className="min-h-11 rounded-xl border border-white/12 bg-[#0d0d1e] px-3 text-xs text-white outline-none focus:border-[#fff259]"
                >
                  <option>Explainer</option>
                  <option>2D Animation</option>
                  <option>Anime</option>
                  <option>Motion Graphics</option>
                  <option>3D Animation</option>
                  <option>Corporate Video</option>
                </select>
                <input
                  type="text"
                  value={nlBudget}
                  onChange={(e) => setNlBudget(e.target.value)}
                  placeholder="Budget tier"
                  className="min-h-11 rounded-xl border border-white/12 bg-[#0d0d1e] px-3 text-xs text-white outline-none focus:border-[#fff259]"
                />
                <input
                  type="number"
                  min={0}
                  step={100}
                  value={nlValue}
                  onChange={(e) => setNlValue(e.target.value)}
                  placeholder="Value $"
                  className="min-h-11 rounded-xl border border-white/12 bg-[#0d0d1e] px-3 text-xs font-bold text-[#fff259] outline-none focus:border-[#fff259]"
                />
              </div>
              <textarea
                rows={3}
                value={nlMessage}
                onChange={(e) => setNlMessage(e.target.value)}
                placeholder="Project notes, WhatsApp brief, or timeline..."
                className="w-full rounded-xl border border-white/12 bg-[#0d0d1e] p-3 text-sm text-white outline-none focus:border-[#fff259]"
              />
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setNewLeadOpen(false)}
                  className="min-h-10 cursor-pointer rounded-xl px-4 text-xs font-semibold text-white/60"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="min-h-10 cursor-pointer rounded-xl bg-[#fff259] px-5 font-[family-name:var(--font-dm)] text-xs font-extrabold text-[#0d0d1e] hover:bg-[#ffe824] disabled:opacity-60"
                >
                  {creating ? "Saving..." : "Save Lead"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
