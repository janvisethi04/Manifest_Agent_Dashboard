import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import DashboardShell from "../../../dashboard-shell";
import { currentAdmin, database } from "../../../../lib/server";
import { fmt, journeySteps, type OutreachLead } from "../../lead-status";

export const dynamic = "force-dynamic";

export default async function OutreachJourneyPage({
  params,
}: {
  params: Promise<{ leadId: string }>;
}) {
  if (!(await currentAdmin())) redirect("/");
  const { leadId } = await params;
  const db = database();

  const { data: lead } = await db
    .from("outreach_leads")
    .select(
      "id,campaign_id,email,name,queue_status,batch_date,batch_day,batch_time_us,sent_at,delivered_at,opened_at,clicked_at,unsubscribed_at,page_visited_at,email_submitted_at,session_id,outreach_campaigns(name)",
    )
    .eq("id", leadId)
    .maybeSingle();
  if (!lead) return notFound();

  let session = null;
  if (lead.session_id) {
    const { data } = await db
      .from("agent_sessions")
      .select("id,status,questionnaire_progress,drop_off_reason,turn_count,board_status,board_png_ready,questionnaire")
      .eq("id", lead.session_id)
      .maybeSingle();
    session = data;
  }

  const campaignName = (lead.outreach_campaigns as unknown as { name: string } | null)?.name ?? "Unknown campaign";
  const row: OutreachLead = { ...lead, campaign_name: campaignName, session };
  const steps = journeySteps(row);

  return (
    <DashboardShell active="outreach">
      <div className="headline">
        <div>
          <h1>{lead.email}</h1>
          <p>
            {campaignName}
            {lead.batch_day ? ` · ${lead.batch_day} · ${lead.batch_time_us}` : ""}
          </p>
        </div>
      </div>
      <section className="panel padded">
        <p className="modal-sub" style={{ marginBottom: "0.75rem" }}>
          <Link className="quiet-link" href="/outreach#results">← Back to Email Outreach</Link>
        </p>
        <ol className="stage-questions">
          {steps.map((step) => (
            <li key={step.label}>
              <strong>{step.label}</strong>
              <span className={`tag ${step.done ? "completed" : "pending"}`}>
                {step.detail ?? (step.done ? fmt(step.at) : "Not reached")}
              </span>
            </li>
          ))}
        </ol>
        {lead.session_id && (
          <p style={{ marginTop: "1rem" }}>
            <Link className="quiet-link" href={`/session/${lead.session_id}`}>Open full session transcript</Link>
          </p>
        )}
      </section>
    </DashboardShell>
  );
}
