import Image from "next/image";
import converseLogo from "./logo.png";
import Link from "next/link";
import { Suspense } from "react";
import { z } from "zod";
import { ArrowLeft, ChevronRight, ExternalLink, Search } from "lucide-react";
import { login } from "./actions";
import DashboardShell, { sections } from "./dashboard-shell";
import PasswordField from "./password-field";
import SubmitButton from "./submit-button";
import {
  currentAdmin,
  hiddenParticipant,
  dashboardAdminEmail,
  database,
  QUESTION_ORDER,
  type Agent,
} from "../lib/server";

export const dynamic = "force-dynamic";
type Query = Record<string, string | string[] | undefined>;
const participantStatuses = {
  not_started: "Not Started",
  pending: "Pending",
  left: "Left",
  completed: "Completed",
};
function participantStatus(latestStatus: string, hasMessages: boolean) {
  if (latestStatus === "completed") return "completed";
  if (latestStatus === "interrupted") return "left";
  return hasMessages ? "pending" : "not_started";
}
const boardStatusLabels: Record<string, string> = {
  pending: "Not generated yet",
  public: "Board ready",
  blocked: "Held for privacy",
  failed: "Generation failed",
};
function boardCell(status: string | null) {
  // Miro publishing was removed — boards are now PNG-only, viewed via the User Dashboard link,
  // so this just reflects generation status rather than linking out to a Miro board.
  return <span className={`tag ${status || "pending"}`}>{boardStatusLabels[status || "pending"] || "—"}</span>;
}
function coachCell(coachUrl: string | null | undefined) {
  if (!coachUrl) return <span className="unavailable">Unavailable</span>;
  return (
    <a className="quiet-link board-link" href={coachUrl} target="_blank" rel="noreferrer">
      <ExternalLink size={14} /> Dashboard
    </a>
  );
}
function formBadge(progress: Record<string, string> | null | undefined) {
  const p = progress || {};
  const lastKey = QUESTION_ORDER.find((k) => !(k in p));
  if (lastKey) return `Left at ${lastKey.replaceAll("_", " ")}`;
  const values = Object.values(p);
  const answered = values.filter((v) => v === "answered").length;
  const skipped = values.filter((v) => v === "skipped").length;
  return `${answered} answered · ${skipped} skipped`;
}
function voiceBadge(status: string, dropOffReason: string | null | undefined) {
  if (status === "completed") return "Completed";
  if (status === "interrupted")
    return dropOffReason === "ws_disconnect" || dropOffReason === "tab_closed" ? "Cut mid-call" : "Auto-ended";
  return "Not started";
}
const displayDate = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});
function brand() {
  return (
    <div className="brand">
      {/* Center the original square PNG on its visible wordmark. */}
      <span style={{ width: "clamp(100px, 32vw, 150px)", aspectRatio: "300 / 82", overflow: "hidden", display: "flex", alignItems: "center", flexShrink: 0 }}>
        <Image
          src={converseLogo}
          alt="Converse AI"
          unoptimized
          loading="eager"
          style={{ width: "100%", height: "auto" }}
        />
      </span>
      <span style={{ borderLeft: "1px solid var(--line)", paddingLeft: "0.75rem" }}>
        Manifest <em>2027</em>
        <small>Agent dashboard</small>
      </span>
    </div>
  );
}

function tag(value: string, names: Record<string, string>) {
  return <span className={`tag ${value}`}>{names[value] || value}</span>;
}

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Query>;
}) {
  const query = await searchParams;
  const admin = await currentAdmin();
  if (!admin) {
    const configured = Boolean(
      process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY &&
      dashboardAdminEmail(),
    );
    return (
      <main className="login">
        {brand()}
        <h1>Admin sign in</h1>
        <p>Access user sessions and vision boards.</p>
        {configured ? (
          <form action={login}>
            <label>
              Password
              <PasswordField />
            </label>
            {query.error && (
              <p className="error" role="alert">
                Sign-in failed. Check your password and try again.
              </p>
            )}
            <SubmitButton className="primary">Sign in</SubmitButton>
          </form>
        ) : (
          <p className="error" role="status">
            Connect a Supabase project to enable sign-in.
          </p>
        )}
      </main>
    );
  }

  const agent: Agent = "speech-to-speech";
  const view = sections.find((item) => item.id === query.view)?.id ?? "users";
  return (
    <DashboardShell active={query.user ? "sessions" : view}>
      <Suspense key={JSON.stringify([view, query.q, query.page, query.user])}
        fallback={<p className="panel empty" role="status">Loading dashboard…</p>}>
        <AgentContent agent={agent} query={query} />
      </Suspense>
    </DashboardShell>
  );
}

async function AgentContent({ agent, query }: { agent: Agent; query: Query }) {
  const q = typeof query.q === "string" ? query.q.trim().slice(0, 254) : "";
  const page = Math.max(
    1,
    Math.min(100000, Number.parseInt(String(query.page), 10) || 1),
  );
  const pageSize = 20;
  const selectedUser =
    typeof query.user === "string" && z.uuid().safeParse(query.user).success
      ? query.user
      : null;
  const current = sections.find((item) => item.id === query.view) ?? sections[0];
  const { id: view, label: title } = current;
  const db = database();
  // Brevo outreach leads/sessions live exclusively in /outreach — never mix them into this
  // tab. Collect the participant_ids behind any outreach-linked session and exclude them
  // below exactly like hiddenParticipant, without touching agent_participant_directory.
  const outreachParticipantIds = new Set<string>();
  for (let offset = 0; ; offset += 500) {
    const { data } = await db.from("agent_sessions")
      .select("participant_id")
      .eq("agent", agent)
      .not("outreach_lead_id", "is", null)
      .range(offset, offset + 499);
    for (const row of data ?? []) outreachParticipantIds.add(row.participant_id);
    if (!data || data.length < 500) break;
  }
  // Filter before paging so hidden accounts never affect totals or page boundaries.
  const directory = [];
  const excluded: string[] = [];
  const batch = 500;
  for (let offset = 0; ; offset += batch) {
    const { data, error } = await db.from("agent_participant_directory")
      .select("participant_id,email,user_name,session_count,updated_at,latest_session_id,latest_status,has_messages,public_board_count,latest_board_status,latest_coach_url,latest_questionnaire_progress,latest_drop_off_reason")
      .eq("agent", agent)
      .order("updated_at", { ascending: false })
      .order("participant_id")
      .range(offset, offset + batch - 1);
    if (error) return <p role="alert" className="panel empty error">Could not load participants. Please refresh.</p>;
    for (const row of data) {
      // A participant can now exist with no email (abandoned before ever reaching the
      // email step of the journey) — normalize to "" here so every downstream use
      // (search, hiddenParticipant, display) can treat email as a plain string.
      const person = { ...row, email: row.email || "" };
      if ((person.email && hiddenParticipant(person.email)) || outreachParticipantIds.has(person.participant_id)) excluded.push(person.participant_id);
      else directory.push(person);
    }
    if (data.length < batch) break;
  }
  const normalize = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ");
  const term = normalize(q);
  const matches = directory.filter((person) =>
    normalize(person.email).includes(term) || normalize(person.user_name || "").includes(term),
  );
  const byId = new Map(matches.map((person) => [person.participant_id, person] as const));
  const selected = view === "users" && selectedUser ? byId.get(selectedUser) : undefined;
  const start = (page - 1) * pageSize;
  // Participants (view=users) excludes anyone with no email yet (abandoned before the email
  // step) — they're not a contactable person yet. byId/matches stay inclusive of them though,
  // since "All sessions"/Completed/Boards still need to show and look up their sessions for
  // mid-form drop-off tracking.
  const visibleParticipants = matches.filter((person) => person.email);
  const participants = visibleParticipants.slice(start, start + pageSize);
  let completedQuery = db.from("agent_sessions").select("id", { head: true, count: "exact" })
    .eq("agent", agent).eq("status", "completed").is("outreach_lead_id", null);
  if (excluded.length) completedQuery = completedQuery.not("participant_id", "in", "(" + excluded.join(",") + ")");
  const [completed, history] = await Promise.all([
    completedQuery,
    selected ? db.from("agent_sessions")
      .select("id,status,updated_at,board_status,coach_url")
      .eq("agent", agent).eq("participant_id", selected.participant_id).is("outreach_lead_id", null)
      .order("updated_at", { ascending: false }) : Promise.resolve({ data: [], error: null }),
  ]);
  const userSessions = history.data;
  const boardCount = directory.reduce((sum, person) => sum + Number(person.public_board_count), 0);
  const activity: Array<{
    id: string;
    person: { user_name: string | null; email: string };
    updated_at: string;
    status: string;
    board_status: string | null;
    coach_url: string | null;
  }> = [];
  let count = visibleParticipants.length;
  // Fetch the requested page directly. Very broad searches are intersected in
  // batches to keep participant IDs out of oversized PostgREST URLs.
  if (view !== "users" && matches.length) {
    const broadSearch = !!term && matches.length > 60;
    count = 0;
    for (let offset = broadSearch ? 0 : start; ; offset += batch) {
      let request = db.from("agent_sessions")
        .select("id,participant_id,status,updated_at,board_status,coach_url", { count: "exact" })
        .eq("agent", agent).is("outreach_lead_id", null)
        .order("updated_at", { ascending: false }).order("id");
      if (view === "boards") request = request.eq("board_status", "public");
      if (view === "completed") request = request.eq("status", "completed");
      if (term && !broadSearch) request = request.in("participant_id", [...byId.keys()]);
      else if (excluded.length) request = request.not("participant_id", "in", "(" + excluded.join(",") + ")");
      const result = await request.range(offset, offset + (broadSearch ? batch : pageSize) - 1);
      if (result.error) return <p role="alert" className="panel empty error">Could not load activity. Please refresh.</p>;
      for (const session of result.data) {
        const person = byId.get(session.participant_id);
        if (!person) continue;
        if (!broadSearch || (count >= start && count < start + pageSize)) activity.push({ ...session, person });
        count++;
      }
      if (!broadSearch) {
        count = result.count ?? count;
        break;
      }
      if (result.data.length < batch) break;
    }
  }
  function url(values: Record<string, string>) {
    const params = new URLSearchParams({ agent, q, view, page: String(page), ...values });
    for (const [key, value] of Array.from(params))
      if (!value) params.delete(key);
    return `/?${params}`;
  }

  function sessionStatus(status: string) {
    return <span className={"tag " + status}>{status === "active" ? "In progress" : status}</span>;
  }
  function timestamp(value: string) {
    const date = new Date(value);
    return <time dateTime={value}>{displayDate.format(date)}</time>;
  }
  const totalSessions = directory.reduce((sum, person) => sum + Number(person.session_count), 0);
  const totals = { users: directory.filter((p) => p.email).length, sessions: totalSessions, completed: completed.count, boards: boardCount };
  const sessions = selected ? (userSessions ?? []).map((s) => ({ ...s, person: selected })) : activity;
  const back = url({}) + "#results";
  const showHistory = Boolean(selected);
  return (
    <>
      {selected ? (
        <header className="page-heading">
          <Link className="back-link" href={back}><ArrowLeft size={16} /> Participants</Link>
          <h1>{selected.user_name || selected.email}</h1>
          {selected.user_name && <p>{selected.email}</p>}
        </header>
      ) : (
        <>
          <header className="page-heading overview">
            <p>Speech to Speech Agent</p>
            <h1>Agent dashboard</h1>
          </header>
          <nav className="overview-cards" aria-label="All-time totals">
            {sections.map(({ id, label, icon: Icon }) => (
              <Link key={id} className={"stat stat-" + id} href={url({ view: id, page: "1" })}
                aria-current={view === id ? "page" : undefined} prefetch={false}>
                <span><Icon size={18} />{label}</span>
                <strong>{totals[id]?.toLocaleString("en-IN") ?? "—"}</strong>
                <ChevronRight size={16} />
              </Link>
            ))}
          </nav>
        </>
      )}
      <section className="panel directory" id="results">
        <div className="panel-head">
          <div>
            <h2>{showHistory ? "Session history" : title}</h2>
            <p>{showHistory ? sessions.length : count} {showHistory ? "sessions" : "results"}{q && !showHistory && <> matching “{q}”</>} · Times in IST</p>
          </div>
          {!showHistory && (
            <form className="filters" method="get" action="/" key={q}>
              <input type="hidden" name="view" value={view} />
              <label className="search">
                <Search size={17} />
                <input name="q" type="search" aria-label="Search by name or email" placeholder="Search name or email" defaultValue={q} />
              </label>
              <button type="submit" className="primary">Search</button>
              {q && <Link className="quiet-link" href={url({ q: "", page: "1" })}>Clear</Link>}
            </form>
          )}
        </div>
        {history.error ? <p className="empty error">Could not load sessions.</p> : showHistory || view !== "users" ? (
          sessions.length ? (
            <table className="records activity-table">
              <thead><tr><th>{showHistory ? "Session" : "Participant"}</th>{!showHistory && <th>Name</th>}<th>Last activity</th><th>Status</th><th>Board</th><th>User dashboard</th></tr></thead>
              <tbody>{sessions.map((s) => (
                <tr key={s.id}>
                  <td><Link className="record-link" href={"/session/" + s.id}>
                    {showHistory ? "Session · " + s.id.slice(0, 8) : s.person.email || "No email yet"}
                    <span>Open session ›</span>
                  </Link></td>
                  {!showHistory && <td data-label="Name">{s.person.user_name || "—"}</td>}
                  <td data-label="Last activity">{timestamp(s.updated_at)}</td>
                  <td data-label="Status">{sessionStatus(s.status)}</td>
                  <td data-label="Board">{boardCell(s.board_status)}</td>
                  <td data-label="User dashboard">{coachCell(s.coach_url)}</td>
                </tr>
              ))}</tbody>
            </table>
          ) : <p className="empty">{q ? "No matching sessions." : "No sessions found."}</p>
        ) : participants.length ? (
          <table className="records people-table">
            <thead><tr><th>Participant</th><th>Name</th><th>Sessions</th><th>Last activity</th><th>Status</th><th>Form &amp; voice</th><th>Board</th><th>User dashboard</th></tr></thead>
            <tbody>{participants.map((person) => {
              const historyUrl = url({ user: person.participant_id });
              const destination = person.session_count > 1 ? historyUrl : "/session/" + person.latest_session_id;
              return (
                <tr key={person.participant_id}>
                  <td><Link className="record-link identity" href={destination}>
                    <b aria-hidden="true">{(person.user_name || person.email || "?").slice(0, 2).toUpperCase()}</b>
                    <span>{person.email}</span>
                  </Link></td>
                  <td data-label="Name">{person.user_name || "—"}</td>
                  <td data-label="Sessions"><Link className="count-link" aria-label={"Open sessions for " + person.email} href={destination}>{person.session_count}<ChevronRight size={14} /></Link></td>
                  <td data-label="Last activity">{timestamp(person.updated_at)}</td>
                  <td data-label="Status">{tag(participantStatus(person.latest_status, person.has_messages), participantStatuses)}</td>
                  <td data-label="Form & voice"><div className="progress-pair">
                    <span>Form · {formBadge(person.latest_questionnaire_progress as Record<string, string> | null)}</span>
                    <span>Voice · {voiceBadge(person.latest_status, person.latest_drop_off_reason)}</span>
                  </div></td>
                  <td data-label="Board">{person.public_board_count > 1 || (person.public_board_count === 1 && person.latest_board_status !== "public")
                    ? <Link className="quiet-link" href={historyUrl}>{person.public_board_count} {person.public_board_count === 1 ? "board" : "boards"}</Link>
                    : boardCell(person.latest_board_status)}</td>
                  <td data-label="User dashboard">{coachCell(person.latest_coach_url)}</td>
                </tr>
              );
            })}</tbody>
          </table>
        ) : <p className="empty">{q ? "No name or email matches your search." : "No participants yet."}</p>}
        {!showHistory && (page > 1 || count > page * pageSize) && (
          <nav className="pagination" aria-label="Results pages">
            {page > 1 && <Link href={url({ page: String(page - 1) })}>Previous</Link>}
            <span>Page {page} of {Math.max(1, Math.ceil(count / pageSize))}</span>
            {count > page * pageSize && <Link href={url({ page: String(page + 1) })}>Next</Link>}
          </nav>
        )}
      </section>
    </>
  );
}
