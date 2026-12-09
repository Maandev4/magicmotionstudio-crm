"use client";

import { useState } from "react";
import {
  Bell,
  BellRing,
  CheckCircle2,
  Database,
  Globe,
  Mail,
  Send,
  Smartphone,
  TrendingUp,
  XCircle,
} from "lucide-react";
import { formatMoney, urlBase64ToUint8Array } from "@/components/crm/helpers";
import { CRM_MAILBOXES } from "@/lib/crm/types";

export type CrmStats = {
  totalLeads: number;
  newCount: number;
  overdueFollowups: number;
  dueTodayFollowups: number;
  unreadMail: number;
  openPipelineValue: number;
  wonRevenue: number;
  wonCount: number;
  winRate: number;
  avgDealValue: number;
  topSources: { source: string; leads: number; won: number; value: number }[];
  byNeed: { need: string; leads: number; value: number }[];
};

export type CrmStatus = {
  adminEmail: string;
  mailbox: string;
  mailboxes?: string[];
  mailboxStatus?: { address: string; imapConfigured: boolean; smtpConfigured: boolean }[];
  dbConfigured: boolean;
  dbConnected: boolean;
  dbError: string | null;
  webhookConfigured?: boolean;
  imapConfigured: boolean;
  smtpConfigured: boolean;
  resendConfigured: boolean;
  pushConfigured: boolean;
  vapidPublicKey: string;
  pushDeviceCount: number;
};

export function StatsView({ stats }: { stats: CrmStats | null }) {
  if (!stats) {
    return (
      <div className="rounded-2xl border border-white/10 bg-[#15152c] p-8 text-center text-sm text-white/60">
        Connect Supabase Postgres in Setup to view revenue &amp; SEO attribution analytics.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Revenue KPIs */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-emerald-400/20 bg-[#15152c] p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-white/50">Won Revenue</p>
          <p className="mt-1.5 font-[family-name:var(--font-dm)] text-2xl font-extrabold text-emerald-400 tabular-nums">
            {formatMoney(stats.wonRevenue)}
          </p>
          <p className="mt-0.5 text-[11px] text-white/50">{stats.wonCount} closed deals</p>
        </div>
        <div className="rounded-2xl border border-[#fff259]/20 bg-[#15152c] p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-white/50">Open Pipeline</p>
          <p className="mt-1.5 font-[family-name:var(--font-dm)] text-2xl font-extrabold text-[#fff259] tabular-nums">
            {formatMoney(stats.openPipelineValue)}
          </p>
          <p className="mt-0.5 text-[11px] text-white/50">{stats.totalLeads} total leads</p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#15152c] p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-white/50">Win Rate</p>
          <p className="mt-1.5 font-[family-name:var(--font-dm)] text-2xl font-extrabold text-white tabular-nums">
            {stats.winRate}%
          </p>
          <p className="mt-0.5 text-[11px] text-white/50">Won vs closed deals</p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#15152c] p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-white/50">Avg Deal Size</p>
          <p className="mt-1.5 font-[family-name:var(--font-dm)] text-2xl font-extrabold text-sky-300 tabular-nums">
            {formatMoney(stats.avgDealValue)}
          </p>
          <p className="mt-0.5 text-[11px] text-white/50">Per active/won deal</p>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Top Converting SEO Pages */}
        <section className="rounded-2xl border border-white/10 bg-[#15152c] p-5">
          <div className="mb-3.5 flex items-center gap-2">
            <Globe className="size-4 text-[#ff3fac]" />
            <h3 className="font-[family-name:var(--font-dm)] text-sm font-extrabold text-white">
              Top Converting SEO Pages &amp; Sources
            </h3>
          </div>
          {stats.topSources.length === 0 ? (
            <p className="text-xs text-white/50">Lead sources will appear as quotes come in.</p>
          ) : (
            <div className="space-y-2.5">
              {stats.topSources.map((s) => (
                <div key={s.source} className="flex items-center justify-between gap-3 rounded-xl bg-[#0d0d1e] px-3.5 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-white">{s.source}</p>
                    <p className="text-[11px] text-white/45">
                      {s.leads} lead{s.leads !== 1 ? "s" : ""} · {s.won} won
                    </p>
                  </div>
                  <span className="shrink-0 font-[family-name:var(--font-dm)] text-xs font-extrabold text-[#fff259] tabular-nums">
                    {formatMoney(s.value)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Leads by Service */}
        <section className="rounded-2xl border border-white/10 bg-[#15152c] p-5">
          <div className="mb-3.5 flex items-center gap-2">
            <TrendingUp className="size-4 text-[#fff259]" />
            <h3 className="font-[family-name:var(--font-dm)] text-sm font-extrabold text-white">
              Pipeline by Service Type
            </h3>
          </div>
          {stats.byNeed.length === 0 ? (
            <p className="text-xs text-white/50">Service breakdown will appear once leads arrive.</p>
          ) : (
            <div className="space-y-2.5">
              {stats.byNeed.map((n) => (
                <div key={n.need} className="flex items-center justify-between gap-3 rounded-xl bg-[#0d0d1e] px-3.5 py-2.5">
                  <div>
                    <p className="text-xs font-semibold text-white">{n.need}</p>
                    <p className="text-[11px] text-white/45">{n.leads} inquiries</p>
                  </div>
                  <span className="font-[family-name:var(--font-dm)] text-xs font-extrabold text-emerald-300 tabular-nums">
                    {formatMoney(n.value)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export function SetupView({ status, onRefresh }: { status: CrmStatus | null; onRefresh: () => void }) {
  const [pushMsg, setPushMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function enablePhonePush() {
    setPushMsg(null);
    if (!status?.pushConfigured || !status.vapidPublicKey) {
      setPushMsg("Add VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY to Vercel Environment Variables first.");
      return;
    }
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
      setPushMsg("Push notifications require Chrome/Android or Safari on iPhone after tapping Add to Home Screen.");
      return;
    }
    setBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setPushMsg("Notification permission was blocked. Allow notifications in browser/phone settings.");
        return;
      }
      const reg = await navigator.serviceWorker.register("/crm-sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(status.vapidPublicKey),
        });
      }
      const json = sub.toJSON();
      const res = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys }),
      });
      if (!res.ok) {
        setPushMsg("Could not save push subscription. Make sure DATABASE_URL is connected.");
        return;
      }
      setPushMsg("Phone push alerts enabled on this device! Tap Send Test Alert to verify.");
      onRefresh();
    } catch (err) {
      setPushMsg(err instanceof Error ? err.message : "Failed to enable push notifications.");
    } finally {
      setBusy(false);
    }
  }

  async function sendTestAlert() {
    setBusy(true);
    setPushMsg(null);
    try {
      const res = await fetch("/api/push/subscribe", { method: "PUT" });
      const data = (await res.json()) as { ok?: boolean; sent?: number; error?: string };
      if (!data.ok) {
        setPushMsg(data.error || "Test alert failed.");
      } else {
        setPushMsg(`Sent test alert to ${data.sent ?? 0} device${data.sent === 1 ? "" : "s"}!`);
      }
    } finally {
      setBusy(false);
    }
  }

  const checks = [
    {
      label: "Supabase Postgres Database",
      ok: Boolean(status?.dbConnected),
      detail: status?.dbConnected
        ? "Connected & schema ready"
        : status?.dbError || "Add DATABASE_URL in Vercel Environment Variables",
      icon: Database,
    },
    {
      label: "Website Lead Webhook (magicmotionstudio.com)",
      ok: Boolean(status?.webhookConfigured),
      detail: status?.webhookConfigured
        ? "POST /api/webhooks/lead armed with x-webhook-secret"
        : "Add CRM_WEBHOOK_SECRET in both projects",
      icon: Globe,
    },
    ...CRM_MAILBOXES.map((address, i) => {
      const box = status?.mailboxStatus?.find((m) => m.address === address);
      const suffix = i === 0 ? "" : "_2";
      return {
        label: `Hostinger Mailbox (${address})`,
        ok: Boolean(box?.imapConfigured && box?.smtpConfigured),
        detail: !box
          ? `Add IMAP_USER${suffix}=${address} & IMAP_PASS${suffix} in Vercel Environment Variables`
          : box.imapConfigured && box.smtpConfigured
            ? "IMAP sync + SMTP sending ready"
            : box.imapConfigured
              ? `IMAP ready · add SMTP_PASS${suffix} (or IMAP_PASS${suffix}) to send`
              : `Add IMAP_PASS${suffix} to sync this mailbox`,
        icon: Mail,
      };
    }),
    {
      label: "Outbound Reply (Hostinger SMTP / Resend)",
      ok: Boolean(status?.smtpConfigured || status?.resendConfigured),
      detail: status?.smtpConfigured
        ? "Hostinger SMTP connected"
        : status?.resendConfigured
          ? "Using Resend fallback"
          : "Add SMTP_PASS or RESEND_API_KEY",
      icon: Send,
    },
    {
      label: "Mobile Web Push Alerts",
      ok: Boolean(status?.pushConfigured),
      detail: status?.pushConfigured
        ? `Configured · ${status.pushDeviceCount} subscribed device${status.pushDeviceCount === 1 ? "" : "s"}`
        : "Add VAPID_PUBLIC_KEY & VAPID_PRIVATE_KEY",
      icon: Bell,
    },
  ];

  return (
    <div className="space-y-5">
      {/* Health Cards */}
      <section className="rounded-2xl border border-white/10 bg-[#15152c] p-5">
        <h3 className="mb-3.5 font-[family-name:var(--font-dm)] text-sm font-extrabold text-white">
          Live Connection Health
        </h3>
        <div className="grid gap-3 sm:grid-cols-2">
          {checks.map((c) => {
            const Icon = c.icon;
            return (
              <div key={c.label} className="flex items-start gap-3 rounded-xl border border-white/8 bg-[#0d0d1e] p-3.5">
                <Icon className={`mt-0.5 size-4 shrink-0 ${c.ok ? "text-emerald-400" : "text-amber-300"}`} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <p className="text-xs font-bold text-white">{c.label}</p>
                    {c.ok ? (
                      <CheckCircle2 className="size-3.5 shrink-0 text-emerald-400" />
                    ) : (
                      <XCircle className="size-3.5 shrink-0 text-amber-300" />
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] text-white/55">{c.detail}</p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Mobile App + Push Alerts */}
      <section className="rounded-2xl border border-[#fff259]/20 bg-[#15152c] p-5">
        <div className="mb-2 flex items-center gap-2">
          <Smartphone className="size-4 text-[#fff259]" />
          <h3 className="font-[family-name:var(--font-dm)] text-sm font-extrabold text-white">
            Phone App &amp; Lock-Screen Lead Alerts
          </h3>
        </div>
        <p className="text-xs leading-relaxed text-white/65">
          Install <strong className="text-white">crm.magicmotionstudio.com</strong> on your phone home screen (iPhone Safari:
          Share -&gt; Add to Home Screen; Android Chrome: Menu -&gt; Install App). Then open the installed app and tap below to
          receive instant lock-screen alerts whenever a website lead or Calendly booking arrives.
        </p>

        <div className="mt-4 flex flex-wrap gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={enablePhonePush}
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-[#fff259] px-4 font-[family-name:var(--font-dm)] text-xs font-extrabold text-[#0d0d1e] hover:bg-[#ffe824] disabled:opacity-60"
          >
            <BellRing className="size-4" /> Enable Phone Push Alerts
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={sendTestAlert}
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-white/15 bg-[#0d0d1e] px-4 text-xs font-bold text-white hover:border-[#fff259]"
          >
            Send Test Alert
          </button>
        </div>

        {pushMsg && (
          <div className="mt-3 rounded-xl border border-white/12 bg-[#0d0d1e] px-3.5 py-2.5 text-xs text-white/85">
            {pushMsg}
          </div>
        )}
      </section>

      {/* Hostinger Env Vars Checklist */}
      <section className="rounded-2xl border border-white/10 bg-[#15152c] p-5">
        <h3 className="mb-2 font-[family-name:var(--font-dm)] text-sm font-extrabold text-white">
          Vercel Environment Variables Checklist
        </h3>
        <p className="mb-3 text-xs text-white/60">
          Set these in Vercel Environment Variables -&gt; Node.js Web App -&gt; Environment Variables:
        </p>
        <div className="grid gap-1.5 font-mono text-[11px] text-white/80 sm:grid-cols-2">
          {[
            "DATABASE_URL (Supabase Session Pooler)",
            "CRM_ADMIN_EMAIL=info@magicmotionstudio.com",
            "CRM_ADMIN_PASSWORD=(your strong password)",
            "CRM_SESSION_SECRET=(random 32+ chars)",
            "IMAP_HOST=imap.hostinger.com",
            "IMAP_USER=info@magicmotionstudio.com",
            "IMAP_PASS=(Hostinger mailbox password)",
            "SMTP_HOST=smtp.hostinger.com",
            "SMTP_PASS=(Hostinger mailbox password)",
            "IMAP_USER_2=usman@magicmotionstudio.com",
            "IMAP_PASS_2=(usman@ mailbox password)",
            "IMAP_SYNC_LIMIT=250 (per folder, per sync)",
            "CRM_WEBHOOK_SECRET (shared with magicmotionstudio.com)",
            "VAPID_PUBLIC_KEY & VAPID_PRIVATE_KEY",
          ].map((item) => (
            <div key={item} className="rounded-lg bg-[#0d0d1e] px-3 py-2">
              {item}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
