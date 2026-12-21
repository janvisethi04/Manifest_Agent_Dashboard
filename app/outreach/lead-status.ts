import { QUESTION_ORDER } from "../../lib/server";

export type OutreachLead = {
  id: string;
  campaign_id: string;
  campaign_name: string;
  email: string;
  name: string | null;
  queue_status: string;
  batch_date: string | null;
  batch_day: string | null;
  batch_time_us: string | null;
  sent_at: string | null;
  delivered_at: string | null;
  opened_at: string | null;
  clicked_at: string | null;
  unsubscribed_at: string | null;
  page_visited_at: string | null;
  email_submitted_at: string | null;
  session_id: string | null;
  session: {
    status: string;
    questionnaire_progress: Record<string, string> | null;
    drop_off_reason: string | null;
    turn_count: number | null;
    board_status: string | null;
    board_png_ready: boolean | null;
    questionnaire: Record<string, unknown> | null;
  } | null;
};

export function leadDisplayName(lead: OutreachLead): string {
  if (lead.name) return lead.name;
  const sessionName = lead.session?.questionnaire?.user_name;
  return typeof sessionName === "string" && sessionName.trim() ? sessionName : "—";
}

const dateTag = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
export function fmt(iso: string | null) {
  return iso ? dateTag.format(new Date(iso)) : "—";
}

export function emailLifecycle(lead: OutreachLead) {
  if (!lead.sent_at) return lead.queue_status === "failed" ? "Not sent (failed)" : "Pending";
  if (lead.queue_status === "bounced") return "Bounced";
  if (lead.unsubscribed_at) return "Unsubscribed";
  if (lead.clicked_at) return "Sent → Opened → Clicked";
  if (lead.opened_at) return "Sent → Opened";
  return "Sent";
}

export function engagementSignal(lead: OutreachLead): { label: "Human" | "Likely Bot"; tone: "completed" | "pending" } | null {
  if (lead.email_submitted_at || lead.session_id) {
    return { label: "Human", tone: "completed" };
  }
  const eventIso = lead.clicked_at || lead.opened_at;
  if (!eventIso) return null;
  const baselineIso = lead.delivered_at || lead.sent_at;
  if (baselineIso) {
    const deltaMs = new Date(eventIso).getTime() - new Date(baselineIso).getTime();
    // Corporate email-security gateways auto-scan links within seconds of delivery without starting a session.
    if (deltaMs <= 20_000) {
      return { label: "Likely Bot", tone: "pending" };
    }
  }
  return { label: "Human", tone: "completed" };
}

export function siteStage(lead: OutreachLead) {
  if (lead.email_submitted_at) return "Page Visited → Email Submitted";
  if (lead.page_visited_at) return "Page Visited → Not Submitted";
  return "—";
}

export function questionnaireBadge(progress: Record<string, string> | null | undefined) {
  const p = progress || {};
  const lastKey = QUESTION_ORDER.find((k) => !(k in p));
  if (lastKey) return `Left at ${lastKey}`;
  const values = Object.values(p);
  const answered = values.filter((v) => v === "answered").length;
  const skipped = values.filter((v) => v === "skipped").length;
  return `${answered} answered · ${skipped} skipped`;
}

export function voiceBadge(lead: OutreachLead) {
  const session = lead.session;
  if (!session) return "Not started";
  if (session.status === "completed") return "Completed";
  if (session.status === "interrupted") {
    // A session row exists (the user reached the voice-call page) but never produced a
    // single turn and wasn't a mid-call disconnect/auto-end — they left before talking.
    if (!session.turn_count) return "Left before talking";
    return session.drop_off_reason === "ws_disconnect" || session.drop_off_reason === "tab_closed" ? "Cut mid-call" : "Auto-ended";
  }
  return session.status === "active" ? "In progress" : "Not started";
}

export function boardBadge(lead: OutreachLead) {
  const session = lead.session;
  if (!session) return "Not Generated";
  if (session.board_png_ready || session.board_status === "public") return "PNG Ready";
  if (session.board_status === "failed") return "Failed";
  return "Not Generated";
}

export function journeySteps(lead: OutreachLead) {
  const session = lead.session;
  return [
    { label: "Email Sent", done: Boolean(lead.sent_at), at: lead.sent_at },
    { label: "Delivered", done: Boolean(lead.delivered_at), at: lead.delivered_at },
    { label: "Opened", done: Boolean(lead.opened_at), at: lead.opened_at },
    { label: "Clicked", done: Boolean(lead.clicked_at), at: lead.clicked_at },
    { label: "Page Visited", done: Boolean(lead.page_visited_at), at: lead.page_visited_at },
    { label: "Email Submitted", done: Boolean(lead.email_submitted_at), at: lead.email_submitted_at },
    { label: "Questionnaire", done: Boolean(session), at: null, detail: session ? questionnaireBadge(session.questionnaire_progress) : "Not reached" },
    { label: "Voice Call", done: Boolean(session), at: null, detail: voiceBadge(lead) },
    { label: "Vision Board PNG", done: Boolean(session), at: null, detail: boardBadge(lead) },
  ];
}
