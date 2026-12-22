import Link from "next/link";
import { redirect } from "next/navigation";
import DashboardShell from "../dashboard-shell";
import { currentAdmin, database } from "../../lib/server";
import CampaignPanel from "./campaign-panel";
import OutreachTable, { type OutreachLead } from "./outreach-table";

export const dynamic = "force-dynamic";

type Query = Record<string, string | string[] | undefined>;

const PAGE_SIZE = 25;

function OutreachTabs({ tab }: { tab: "leads" | "campaigns" }) {
  return (
    <nav className="outreach-tabs" aria-label="Outreach sections">
      <Link
        href="/outreach"
        aria-current={tab === "leads" ? "page" : undefined}
        className={tab === "leads" ? "active" : undefined}
      >
        Leads &amp; Performance
      </Link>
      <Link
        href="/outreach?tab=campaigns"
        aria-current={tab === "campaigns" ? "page" : undefined}
        className={tab === "campaigns" ? "active" : undefined}
      >
        Campaigns &amp; Import
      </Link>
    </nav>
  );
}

export default async function OutreachPage({
  searchParams,
}: {
  searchParams: Promise<Query>;
}) {
  if (!(await currentAdmin())) redirect("/");
  const query = await searchParams;
  const db = database();
  const tab = query.tab === "campaigns" ? "campaigns" : "leads";

  const { data: campaigns } = await db
    .from("outreach_campaigns")
    .select("*")
    .order("created_at", { ascending: false });

  // Per-campaign progress counts are only needed on the Campaigns tab — skip the extra
  // round trips per campaign when rendering the Leads tab.
  const progressByCampaign = new Map<string, { sent: number; total: number }>();
  if (tab === "campaigns") {
    for (const campaign of campaigns ?? []) {
      const [{ count: total }, { count: sent }] = await Promise.all([
        db.from("outreach_leads").select("id", { count: "exact", head: true }).eq("campaign_id", campaign.id),
        db.from("outreach_leads").select("id", { count: "exact", head: true }).eq("campaign_id", campaign.id).not("sent_at", "is", null),
      ]);
      progressByCampaign.set(campaign.id, { sent: sent ?? 0, total: total ?? 0 });
    }
  }

  if (tab === "campaigns") {
    return (
      <DashboardShell active="outreach">
        <OutreachTabs tab={tab} />
        <CampaignPanel
          campaigns={campaigns ?? []}
          progress={Object.fromEntries(progressByCampaign)}
        />
      </DashboardShell>
    );
  }

  const batchDate = typeof query.date === "string" ? query.date : "";
  const batchDay = typeof query.day === "string" ? query.day : "";
  const batchTime = typeof query.time === "string" ? query.time : "";
  const stage = typeof query.stage === "string" ? query.stage : "";
  const campaignFilter = typeof query.campaign === "string" ? query.campaign : "";
  const searchQ = typeof query.q === "string" ? query.q.trim() : "";
  const safeSearch = searchQ.replace(/[,()*%]/g, " ").trim();
  const page = Math.max(1, Number.parseInt(typeof query.page === "string" ? query.page : "1", 10) || 1);
  const from = (page - 1) * PAGE_SIZE;
  const to = from + PAGE_SIZE - 1;

  // Send-time slots vary per campaign's own timezone now (not just US Eastern), so the filter
  // options come from whatever batch_time_us values actually exist instead of a hardcoded ET list.
  const { data: timeRows } = await db
    .from("outreach_leads")
    .select("batch_time_us")
    .not("batch_time_us", "is", null)
    .limit(2000);
  const timeOptions = Array.from(new Set((timeRows ?? []).map((r) => r.batch_time_us as string))).sort();

  let leadsQuery = db
    .from("outreach_leads")
    .select(
      "id,campaign_id,email,name,queue_status,batch_date,batch_day,batch_time_us,sent_at,delivered_at,opened_at,clicked_at,unsubscribed_at,page_visited_at,email_submitted_at,session_id",
      { count: "exact" },
    )
    .order("created_at", { ascending: false });
  if (campaignFilter) leadsQuery = leadsQuery.eq("campaign_id", campaignFilter);
  if (batchDate) leadsQuery = leadsQuery.eq("batch_date", batchDate);
  if (batchDay) leadsQuery = leadsQuery.eq("batch_day", batchDay);
  if (batchTime) leadsQuery = leadsQuery.eq("batch_time_us", batchTime);
  if (safeSearch) leadsQuery = leadsQuery.or(`email.ilike.%${safeSearch}%,name.ilike.%${safeSearch}%`);
  if (stage === "sent") leadsQuery = leadsQuery.eq("queue_status", "sent");
  else if (stage === "delivered") leadsQuery = leadsQuery.not("delivered_at", "is", null);
  else if (stage === "opened") leadsQuery = leadsQuery.not("opened_at", "is", null);
  else if (stage === "clicked") leadsQuery = leadsQuery.not("clicked_at", "is", null);
  else if (stage === "visited") leadsQuery = leadsQuery.not("page_visited_at", "is", null);
  else if (stage === "submitted") leadsQuery = leadsQuery.not("email_submitted_at", "is", null);
  else if (stage === "bounced") leadsQuery = leadsQuery.eq("queue_status", "bounced");
  else if (stage === "unsubscribed") leadsQuery = leadsQuery.not("unsubscribed_at", "is", null);

  const { data: leads, count: totalLeads, error } = await leadsQuery.range(from, to);
  if (error) return <p role="alert" className="panel empty error">Could not load outreach leads. Please refresh.</p>;

  const sessionIds = (leads ?? []).map((lead) => lead.session_id).filter((id): id is string => Boolean(id));
  const sessionsById = new Map();
  if (sessionIds.length) {
    const { data: sessions } = await db
      .from("agent_sessions")
      .select("id,status,questionnaire_progress,drop_off_reason,turn_count,board_status,board_png_ready,questionnaire")
      .in("id", sessionIds);
    for (const session of sessions ?? []) sessionsById.set(session.id, session);
  }

  const campaignNameById = new Map((campaigns ?? []).map((c) => [c.id, c.name as string]));
  const rows: OutreachLead[] = (leads ?? []).map((lead) => ({
    ...lead,
    campaign_name: campaignNameById.get(lead.campaign_id) ?? "Unknown campaign",
    session: lead.session_id ? sessionsById.get(lead.session_id) ?? null : null,
  }));

  // KPIs reflect the active campaign/date/day/time filters (ignoring `stage` itself so
  // clicking one KPI card doesn't zero out the other 5 KPI cards you might switch to next).
  function baseFilteredQuery() {
    let q = db.from("outreach_leads").select("id", { count: "exact", head: true });
    if (campaignFilter) q = q.eq("campaign_id", campaignFilter);
    if (batchDate) q = q.eq("batch_date", batchDate);
    if (batchDay) q = q.eq("batch_day", batchDay);
    if (batchTime) q = q.eq("batch_time_us", batchTime);
    if (safeSearch) q = q.or(`email.ilike.%${safeSearch}%,name.ilike.%${safeSearch}%`);
    return q;
  }
  function filteredCount<T>(extra: (q: ReturnType<typeof baseFilteredQuery>) => T): T {
    return extra(baseFilteredQuery());
  }
  const [sentRes, deliveredRes, openedRes, clickedRes, submittedRes, unsubscribedRes, bouncedRes] = await Promise.all([
    filteredCount((q) => q.not("sent_at", "is", null)),
    filteredCount((q) => q.not("delivered_at", "is", null)),
    filteredCount((q) => q.not("opened_at", "is", null)),
    filteredCount((q) => q.not("clicked_at", "is", null)),
    filteredCount((q) => q.not("email_submitted_at", "is", null)),
    filteredCount((q) => q.not("unsubscribed_at", "is", null)),
    filteredCount((q) => q.eq("queue_status", "bounced")),
  ]);
  const sent = sentRes.count ?? 0;
  const delivered = deliveredRes.count ?? 0;
  const opened = openedRes.count ?? 0;
  const clicked = clickedRes.count ?? 0;
  const submitted = submittedRes.count ?? 0;
  const unsubscribed = unsubscribedRes.count ?? 0;
  const bounced = bouncedRes.count ?? 0;
  // Rate denominator prefers delivered (what actually reached an inbox); falls back to sent
  // when nothing's been marked delivered yet (e.g. webhook hasn't landed any events).
  const base = delivered || sent || 1;
  const pct = (n: number) => `${((n / base) * 100).toFixed(1)}%`;
  const kpis = [
    { label: "Delivered", value: delivered, rate: pct(delivered), kpiStage: "delivered" },
    { label: "Opens", value: opened, rate: pct(opened), kpiStage: "opened" },
    { label: "Clicks", value: clicked, rate: pct(clicked), kpiStage: "clicked" },
    { label: "Conversions", value: submitted, rate: pct(submitted), kpiStage: "submitted" },
    { label: "Unsubscribes", value: unsubscribed, rate: pct(unsubscribed), kpiStage: "unsubscribed" },
    { label: "Bounces", value: bounced, rate: pct(bounced), kpiStage: "bounced" },
  ];
  const kpiHref = (kpiStage: string) => {
    const params = new URLSearchParams();
    if (searchQ) params.set("q", searchQ);
    if (campaignFilter) params.set("campaign", campaignFilter);
    if (batchDate) params.set("date", batchDate);
    if (batchDay) params.set("day", batchDay);
    if (batchTime) params.set("time", batchTime);
    if (stage !== kpiStage) params.set("stage", kpiStage);
    const qs = params.toString();
    return qs ? `/outreach?${qs}#results` : "/outreach#results";
  };

  return (
    <DashboardShell active="outreach">
      <div className="headline">
        <div>
          <h1>Email Outreach</h1>
          <p>Isolated Brevo outreach campaign — never mixed with existing agent sessions.</p>
        </div>
      </div>
      <OutreachTabs tab={tab} />
      <section className="metrics" aria-label="Outreach performance">
          {kpis.map(({ label, value, rate, kpiStage }) => {
            const isActive = stage === kpiStage;
            return (
              <Link
                key={label}
                href={kpiHref(kpiStage)}
                className="metric metric-link"
                data-active={isActive ? "true" : undefined}
                aria-current={isActive ? "true" : undefined}
                title={isActive ? `Clear ${label} filter` : `Filter leads by ${label}`}
              >
                <div>
                  <p>{label}</p>
                  <strong>{value}</strong>
                  <p>{rate}</p>
                </div>
              </Link>
            );
          })}
        </section>
        <section className="panel results-panel" id="results">
          <div className="panel-head">
            <div>
              <h2>Outreach leads</h2>
              <p>
                {totalLeads
                  ? `Showing ${Math.min(from + 1, totalLeads)}-${Math.min(to + 1, totalLeads)} of ${totalLeads} leads`
                  : "0 leads"}
              </p>
            </div>
            <form
              key={`${searchQ}|${campaignFilter}|${batchDate}|${batchDay}|${batchTime}|${stage}`}
              className="filters"
              method="get"
              action="/outreach#results"
            >
              <label>
                Search
                <input type="search" name="q" placeholder="Search email or name" defaultValue={searchQ} />
              </label>
              <label>
                Country / Campaign
                <select name="campaign" defaultValue={campaignFilter}>
                  <option value="">Any</option>
                  {(campaigns ?? []).map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </label>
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
                Send time slot
                <select name="time" defaultValue={batchTime}>
                  <option value="">Any</option>
                  {timeOptions.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </label>
              <label>
                Funnel stage
                <select name="stage" defaultValue={stage}>
                  <option value="">Any</option>
                  <option value="sent">Sent</option>
                  <option value="delivered">Delivered</option>
                  <option value="opened">Opened</option>
                  <option value="clicked">Clicked</option>
                  <option value="visited">Page visited</option>
                  <option value="submitted">Email submitted</option>
                  <option value="bounced">Bounced</option>
                  <option value="unsubscribed">Unsubscribed</option>
                </select>
              </label>
              <div className="filter-actions">
                <button type="submit" className="primary">Filter</button>
                {(searchQ || campaignFilter || batchDate || batchDay || batchTime || stage) && (
                  <Link className="quiet-link" href="/outreach#results">Clear</Link>
                )}
              </div>
            </form>
          </div>
          <OutreachTable rows={rows} />
          {(() => {
            const totalPages = Math.max(1, Math.ceil((totalLeads ?? 0) / PAGE_SIZE));
            const linkFor = (p: number) => {
              const params = new URLSearchParams();
              if (searchQ) params.set("q", searchQ);
              if (campaignFilter) params.set("campaign", campaignFilter);
              if (batchDate) params.set("date", batchDate);
              if (batchDay) params.set("day", batchDay);
              if (batchTime) params.set("time", batchTime);
              if (stage) params.set("stage", stage);
              params.set("page", String(p));
              return `/outreach?${params.toString()}#results`;
            };
            return (
              <nav className="filters" aria-label="Outreach leads pagination" style={{ marginTop: "0.75rem" }}>
                {page > 1 ? (
                  <Link className="secondary" href={linkFor(page - 1)}>Previous</Link>
                ) : (
                  <span className="secondary" aria-disabled="true">Previous</span>
                )}
                <span className="modal-sub">Page {page} of {totalPages}</span>
                {page < totalPages ? (
                  <Link className="secondary" href={linkFor(page + 1)}>Next</Link>
                ) : (
                  <span className="secondary" aria-disabled="true">Next</span>
                )}
              </nav>
            );
          })()}
        </section>
    </DashboardShell>
  );
}
