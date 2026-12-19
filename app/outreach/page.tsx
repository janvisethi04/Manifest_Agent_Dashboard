import Link from "next/link";
import { redirect } from "next/navigation";
import DashboardShell from "../dashboard-shell";
import { currentAdmin, database } from "../../lib/server";
import CampaignPanel from "./campaign-panel";
import OutreachTable, { type OutreachLead } from "./outreach-table";

export const dynamic = "force-dynamic";

type Query = Record<string, string | string[] | undefined>;

export default async function OutreachPage({
  searchParams,
}: {
  searchParams: Promise<Query>;
}) {
  if (!(await currentAdmin())) redirect("/");
  const query = await searchParams;
  const db = database();

  const { data: campaigns } = await db
    .from("outreach_campaigns")
    .select("*")
    .order("created_at", { ascending: false });

  const progressByCampaign = new Map<string, { sent: number; total: number }>();
  for (const campaign of campaigns ?? []) {
    const [{ count: total }, { count: sent }] = await Promise.all([
      db.from("outreach_leads").select("id", { count: "exact", head: true }).eq("campaign_id", campaign.id),
      db.from("outreach_leads").select("id", { count: "exact", head: true }).eq("campaign_id", campaign.id).not("sent_at", "is", null),
    ]);
    progressByCampaign.set(campaign.id, { sent: sent ?? 0, total: total ?? 0 });
  }

  const batchDate = typeof query.date === "string" ? query.date : "";
  const batchDay = typeof query.day === "string" ? query.day : "";
  const batchTime = typeof query.time === "string" ? query.time : "";
  const stage = typeof query.stage === "string" ? query.stage : "";

  let leadsQuery = db
    .from("outreach_leads")
    .select(
      "id,campaign_id,email,name,queue_status,batch_date,batch_day,batch_time_us,sent_at,delivered_at,opened_at,clicked_at,unsubscribed_at,page_visited_at,email_submitted_at,session_id",
    )
    .order("created_at", { ascending: false })
    .limit(500);
  if (batchDate) leadsQuery = leadsQuery.eq("batch_date", batchDate);
  if (batchDay) leadsQuery = leadsQuery.eq("batch_day", batchDay);
  if (batchTime) leadsQuery = leadsQuery.eq("batch_time_us", batchTime);
  if (stage === "sent") leadsQuery = leadsQuery.not("sent_at", "is", null).is("opened_at", null);
  else if (stage === "opened") leadsQuery = leadsQuery.not("opened_at", "is", null).is("clicked_at", null);
  else if (stage === "clicked") leadsQuery = leadsQuery.not("clicked_at", "is", null).is("page_visited_at", null);
  else if (stage === "visited") leadsQuery = leadsQuery.not("page_visited_at", "is", null).is("email_submitted_at", null);
  else if (stage === "submitted") leadsQuery = leadsQuery.not("email_submitted_at", "is", null);
  else if (stage === "bounced") leadsQuery = leadsQuery.eq("queue_status", "bounced");
  else if (stage === "unsubscribed") leadsQuery = leadsQuery.not("unsubscribed_at", "is", null);

  const { data: leads, error } = await leadsQuery;
  if (error) return <p role="alert" className="panel empty error">Could not load outreach leads. Please refresh.</p>;

  const sessionIds = (leads ?? []).map((lead) => lead.session_id).filter((id): id is string => Boolean(id));
  const sessionsById = new Map();
  if (sessionIds.length) {
    const { data: sessions } = await db
      .from("agent_sessions")
      .select("id,status,questionnaire_progress,drop_off_reason,turn_count,board_status,board_png_ready")
      .in("id", sessionIds);
    for (const session of sessions ?? []) sessionsById.set(session.id, session);
  }

  const rows: OutreachLead[] = (leads ?? []).map((lead) => ({
    ...lead,
    session: lead.session_id ? sessionsById.get(lead.session_id) ?? null : null,
  }));

  const sent = rows.filter((r) => r.sent_at).length;
  const delivered = rows.filter((r) => r.delivered_at).length;
  const opened = rows.filter((r) => r.opened_at).length;
  const clicked = rows.filter((r) => r.clicked_at).length;
  const submitted = rows.filter((r) => r.email_submitted_at).length;
  const unsubscribed = rows.filter((r) => r.unsubscribed_at).length;
  const bounced = rows.filter((r) => r.queue_status === "bounced").length;
  // Rate denominator prefers delivered (what actually reached an inbox); falls back to sent
  // when nothing's been marked delivered yet (e.g. webhook hasn't landed any events).
  const base = delivered || sent || 1;
  const pct = (n: number) => `${((n / base) * 100).toFixed(1)}%`;
  const kpis = [
    { label: "Delivered", value: delivered, rate: pct(delivered) },
    { label: "Opens", value: opened, rate: pct(opened) },
    { label: "Clicks", value: clicked, rate: pct(clicked) },
    { label: "Conversions", value: submitted, rate: pct(submitted) },
    { label: "Unsubscribes", value: unsubscribed, rate: pct(unsubscribed) },
    { label: "Bounces", value: bounced, rate: pct(bounced) },
  ];

  return (
    <DashboardShell active="outreach">
      <div className="headline">
        <div>
          <h1>Email Outreach</h1>
          <p>Isolated Brevo outreach campaign — never mixed with existing agent sessions.</p>
        </div>
      </div>
      <section className="metrics" aria-label="Outreach performance">
          {kpis.map(({ label, value, rate }) => (
            <div key={label} className="metric">
              <div>
                <p>{label}</p>
                <strong>{value}</strong>
                <p>{rate}</p>
              </div>
            </div>
          ))}
        </section>
        <CampaignPanel
          campaigns={campaigns ?? []}
          progress={Object.fromEntries(progressByCampaign)}
        />
        <section className="panel results-panel" id="results">
          <div className="panel-head">
            <div>
              <h2>Outreach leads</h2>
              <p>{rows.length} leads</p>
            </div>
            <form className="filters" method="get" action="/outreach#results">
              <label>
                Date
                <input type="date" name="date" defaultValue={batchDate} />
              </label>
              <label>
                Day
                <select name="day" defaultValue={batchDay}>
                  <option value="">Any</option>
                  {["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </label>
              <label>
                US time slot
                <select name="time" defaultValue={batchTime}>
                  <option value="">Any</option>
                  {["08:00 AM ET", "08:45 AM ET", "09:30 AM ET", "10:15 AM ET", "11:00 AM ET", "11:45 AM ET"].map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </label>
              <label>
                Funnel stage
                <select name="stage" defaultValue={stage}>
                  <option value="">Any</option>
                  <option value="sent">Sent</option>
                  <option value="opened">Opened</option>
                  <option value="clicked">Clicked</option>
                  <option value="visited">Page visited</option>
                  <option value="submitted">Email submitted</option>
                  <option value="bounced">Bounced</option>
                  <option value="unsubscribed">Unsubscribed</option>
                </select>
              </label>
              <button type="submit" className="primary">Filter</button>
              {(batchDate || batchDay || batchTime || stage) && (
                <Link className="quiet-link" href="/outreach#results">Clear</Link>
              )}
            </form>
          </div>
          <OutreachTable rows={rows} />
        </section>
    </DashboardShell>
  );
}
