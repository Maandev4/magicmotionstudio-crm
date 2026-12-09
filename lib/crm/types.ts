export type LeadStage = "new" | "quoted" | "follow_up" | "call_booked" | "proposal" | "won" | "lost";
export type LeadPriority = "hot" | "normal" | "low";

export const STAGES: { id: LeadStage; label: string; short: string; color: string }[] = [
  { id: "new", label: "New Lead", short: "New", color: "#60a5f5" },
  { id: "quoted", label: "Quote Sent", short: "Quoted", color: "#fff259" },
  { id: "follow_up", label: "Follow-Up", short: "Follow-Up", color: "#fb923c" },
  { id: "call_booked", label: "Call Booked", short: "Call", color: "#c084fc" },
  { id: "proposal", label: "Script / Proposal", short: "Proposal", color: "#ff3fac" },
  { id: "won", label: "Won", short: "Won", color: "#4ade80" },
  { id: "lost", label: "Lost", short: "Lost", color: "#94a3b8" },
];

export type CrmLead = {
  id: string;
  name: string;
  email: string;
  company: string | null;
  phone: string | null;
  need: string;
  budget: string;
  deal_value: number;
  stage: LeadStage;
  priority: LeadPriority;
  source_url: string;
  heard_about: string;
  message: string;
  next_followup_at: string | null;
  last_contacted_at: string | null;
  last_reply_at: string | null;
  unread_count: number;
  created_at: string;
  updated_at: string;
};

export const CRM_MAILBOXES = ["info@magicmotionstudio.com", "usman@magicmotionstudio.com"] as const;

export function mailboxShortLabel(address: string | null | undefined): string {
  const local = (address || "info@magicmotionstudio.com").split("@")[0];
  return `${local}@`;
}

export type CrmEmail = {
  id: string;
  lead_id: string | null;
  direction: "inbound" | "outbound";
  mailbox: string;
  folder: string;
  message_id: string | null;
  in_reply_to: string | null;
  from_email: string;
  from_name: string;
  to_email: string;
  subject: string;
  body_text: string;
  snippet: string;
  is_read: boolean;
  sent_at: string;
  created_at: string;
};

export type CrmActivity = {
  id: string;
  lead_id: string;
  kind: "note" | "stage_change" | "email_sent" | "email_received" | "followup_done" | "call_booked";
  body: string;
  created_at: string;
};

export type EmailTemplate = {
  id: string;
  label: string;
  subject: (lead: Pick<CrmLead, "name" | "need">) => string;
  body: (lead: Pick<CrmLead, "name" | "need">) => string;
};

const firstName = (name: string) => name.trim().split(/\s+/)[0] || "there";

export const EMAIL_TEMPLATES: EmailTemplate[] = [
  {
    id: "launch-quote",
    label: "Launch Plan ($2,500)",
    subject: (l) => `Your ${l.need} video quote | Magic Motion Studio`,
    body: (l) =>
      `Hi ${firstName(l.name)},\n\nThanks for reaching out about your ${l.need.toLowerCase()} project! We'd love to produce this for you.\n\nFor a 60-second custom animated video, our fixed-price Launch plan is $2,500 USD. That covers everything from start to finish:\n- Scriptwriting & storyboard\n- Custom illustration & 2D animation\n- Professional voiceover & sound design\n- Up to 3 revision rounds per stage\n- Final 16:9 delivery in HD + 4K (full ownership)\n- Turnaround: 3 to 4 weeks\n\nIf you'd like to talk through the concept first, you can grab a quick 30-min slot here:\nhttps://calendly.com/masoodusman04/30min\n\nOr just reply with your website/product link and target launch date and I'll send a tailored creative direction!\n\nBest,\nMagic Motion Studio\nhttps://magicmotionstudio.com`,
  },
  {
    id: "growth-quote",
    label: "Growth Plan ($5,000)",
    subject: (l) => `Growth package quote for your ${l.need} video`,
    body: (l) =>
      `Hi ${firstName(l.name)},\n\nThanks for getting in touch! Based on your brief, our Growth plan ($5,000 USD fixed price) is the best fit if you plan to roll this out across your homepage, ads, and social channels.\n\nWhat's included in Growth:\n- One 90-second custom animated explainer (HD + 4K)\n- 9:16 vertical + 1:1 square ad versions\n- 15s and 30s social cutdowns\n- Script, storyboard, voiceover, licensed music & sound design\n- Up to 3 revision rounds per stage\n- Delivered in 3 to 4 weeks\n\nHappy to jump on a quick 30-min call to map out the script angle:\nhttps://calendly.com/masoodusman04/30min\n\nBest,\nMagic Motion Studio`,
  },
  {
    id: "anime-3d-scope",
    label: "Anime / 3D Custom Quote",
    subject: (l) => `Quick scope questions for your ${l.need} project`,
    body: (l) =>
      `Hi ${firstName(l.name)},\n\nThanks for reaching out about your ${l.need.toLowerCase()} project! Because every ${l.need.toLowerCase()} production is custom-scoped by style complexity and runtime, could you share 3 quick details so I can send an exact fixed quote today?\n\n1. Target length (e.g. 30s, 60s, or 90s)\n2. Any reference link or visual style you love\n3. Your target release date\n\nYou can also book a quick 30-min call here if easier:\nhttps://calendly.com/masoodusman04/30min\n\nBest,\nMagic Motion Studio`,
  },
  {
    id: "followup-day2",
    label: "Day 2 Gentle Check-in",
    subject: (l) => `Re: Your ${l.need} video quote`,
    body: (l) =>
      `Hi ${firstName(l.name)},\n\nJust floating this to the top of your inbox in case it got buried! Did you have any questions about the pricing, process, or our 3 to 4 week timeline?\n\nIf it helps, I can also share 2 recent videos we produced in a similar style or jump on a quick 15-min call here:\nhttps://calendly.com/masoodusman04/30min\n\nBest,\nMagic Motion Studio`,
  },
  {
    id: "followup-day5",
    label: "Day 5 Value Follow-up",
    subject: (l) => `Quick idea for your ${l.need} video`,
    body: (l) =>
      `Hi ${firstName(l.name)},\n\nChecking in one last time this week. If you're still planning your ${l.need.toLowerCase()} video for an upcoming launch, I'd be glad to send over a 3-bullet script hook idea tailored to your brand (no obligation).\n\nJust reply with your URL or book a quick slot when timing makes sense:\nhttps://calendly.com/masoodusman04/30min\n\nBest,\nMagic Motion Studio`,
  },
];

export function estimateDealValue(need: string, budget: string): number {
  const b = budget.toLowerCase();
  const n = need.toLowerCase();
  if (b.includes("20k") || b.includes("20,000")) return 20000;
  if (b.includes("10k") || b.includes("10,000")) return 12000;
  if (b.includes("5k") || b.includes("5,000") || b.includes("growth") || b.includes("90s")) return 5000;
  if (b.includes("4,499") || b.includes("4499")) return 4499;
  if (b.includes("3,450") || b.includes("3450")) return 3450;
  if (b.includes("2,999") || b.includes("2999") || n.includes("2d")) return 2999;
  if (n.includes("anime") || n.includes("3d")) return 5000;
  return 2500;
}
