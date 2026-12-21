import { Fragment } from "react";
import Link from "next/link";
import { boardBadge, emailLifecycle, engagementSignal, leadDisplayName, questionnaireBadge, siteStage, voiceBadge, type OutreachLead } from "./lead-status";

export type { OutreachLead };

const WEEKDAY_ORDER = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

function groupKey(lead: OutreachLead) {
  // Leads that haven't been batched yet (no day/country/time assigned) collect into one
  // trailing "Not sent yet" group instead of each forming their own single-row group.
  if (!lead.batch_day) return { day: "~Not sent yet", country: "", time: "", label: "Not sent yet" };
  const country = lead.campaign_name || "Unknown campaign";
  const time = lead.batch_time_us || "—";
  return { day: lead.batch_day, country, time, label: `${lead.batch_day} · ${country} · ${time}` };
}

function sortedRows(rows: OutreachLead[]) {
  return [...rows].sort((a, b) => {
    const ka = groupKey(a);
    const kb = groupKey(b);
    const dayA = ka.day === "~Not sent yet" ? 999 : WEEKDAY_ORDER.indexOf(ka.day);
    const dayB = kb.day === "~Not sent yet" ? 999 : WEEKDAY_ORDER.indexOf(kb.day);
    if (dayA !== dayB) return dayA - dayB;
    if (ka.country !== kb.country) return ka.country.localeCompare(kb.country);
    if (ka.time !== kb.time) return ka.time.localeCompare(kb.time);
    return a.email.localeCompare(b.email);
  });
}

export default function OutreachTable({ rows }: { rows: OutreachLead[] }) {
  if (!rows.length) return <p className="empty">No outreach leads match this filter yet.</p>;
  const ordered = sortedRows(rows);
  let lastLabel: string | null = null;

  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>Email</th>
            <th>Name</th>
            <th>Email Lifecycle</th>
            <th>Signal</th>
            <th>Site</th>
            <th>Questionnaire</th>
            <th>Voice Call</th>
            <th>Vision Board PNG</th>
            <th>Session</th>
            <th><span className="sr-only">Journey</span></th>
          </tr>
        </thead>
        <tbody>
          {ordered.map((lead) => {
            const key = groupKey(lead);
            const showHeader = key.label !== lastLabel;
            lastLabel = key.label;
            return (
              <Fragment key={lead.id}>
                {showHeader && (
                  <tr key={`${key.label}-header`} className="group-header-row">
                    <td colSpan={10} className="group-header">
                      {key.day === "~Not sent yet" ? "Not sent yet" : `${key.day} · ${key.country} · ${key.time}`}
                    </td>
                  </tr>
                )}
                <tr>
                  <td>{lead.email}</td>
                  <td>{leadDisplayName(lead)}</td>
                  <td><span className={`tag ${lead.queue_status === "bounced" ? "interrupted" : lead.opened_at ? "completed" : "pending"}`}>{emailLifecycle(lead)}</span></td>
                  <td>{(() => {
                    const signal = engagementSignal(lead);
                    return signal ? <span className={`tag ${signal.tone}`}>{signal.label}</span> : "—";
                  })()}</td>
                  <td>{siteStage(lead)}</td>
                  <td>{lead.session ? questionnaireBadge(lead.session.questionnaire_progress) : "Not reached"}</td>
                  <td>{voiceBadge(lead)}</td>
                  <td><span className={`tag ${boardBadge(lead) === "PNG Ready" ? "completed" : "pending"}`}>{boardBadge(lead)}</span></td>
                  <td>
                    {lead.session_id ? (
                      <Link className="quiet-link" href={`/session/${lead.session_id}`}>Open session</Link>
                    ) : "—"}
                  </td>
                  <td>
                    <Link className="quiet-link" href={`/outreach/journey/${lead.id}`}>View 9-step journey</Link>
                  </td>
                </tr>
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
