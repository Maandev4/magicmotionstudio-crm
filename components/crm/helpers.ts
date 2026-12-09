import { STAGES, type LeadStage } from "@/lib/crm/types";

export function formatMoney(n: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(n || 0);
}

export function formatRelative(iso: string | null | undefined): string {
  if (!iso) return "Never";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const diffMs = Date.now() - d.getTime();
  const abs = Math.abs(diffMs);
  const mins = Math.round(abs / 60_000);
  const hours = Math.round(abs / 3_600_000);
  const days = Math.round(abs / 86_400_000);

  if (diffMs >= 0) {
    if (mins < 2) return "Just now";
    if (mins < 60) return `${mins}m ago`;
    if (hours < 24) return `${hours}h ago`;
    if (days < 7) return `${days}d ago`;
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  } else {
    if (mins < 60) return `In ${mins}m`;
    if (hours < 24) return `In ${hours}h`;
    if (days === 1) return "Tomorrow";
    if (days < 7) return `In ${days}d`;
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  }
}

export function getFollowupBadge(iso: string | null | undefined, stage: LeadStage): {
  kind: "overdue" | "today" | "upcoming" | "none";
  label: string;
} {
  if (!iso || stage === "won" || stage === "lost") return { kind: "none", label: "No follow-up" };
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return { kind: "none", label: "No follow-up" };
  const now = Date.now();
  const endToday = new Date();
  endToday.setHours(23, 59, 59, 999);
  if (ts < now) return { kind: "overdue", label: `Overdue (${formatRelative(iso)})` };
  if (ts <= endToday.getTime()) return { kind: "today", label: "Due today" };
  return { kind: "upcoming", label: `Due ${formatRelative(iso)}` };
}

export function stageMeta(stage: LeadStage) {
  return STAGES.find((s) => s.id === stage) ?? STAGES[0];
}

export function addDaysIso(days: number, hour = 9): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}
