import Image from "next/image";
import converseLogo from "./logo.png";
import Link from "next/link";
import { Suspense } from "react";
import { z } from "zod";
import {
  Activity,
  AudioLines,
  CircleCheck,
  ExternalLink,
  LayoutGrid,
  LogOut,
  Search,
  Users,
} from "lucide-react";
import { login, logout } from "./actions";
import SessionDialog from "./session-dialog";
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
  if (!coachUrl) return <span className="tag pending">Not available</span>;
  return (
    <a className="quiet-link board-link" href={coachUrl} target="_blank" rel="noreferrer">
      <ExternalLink size={14} /> Open User Dashboard
    </a>
  );
}
function formBadge(progress: Record<string, string> | null | undefined) {
  const p = progress || {};
  const lastKey = QUESTION_ORDER.find((k) => !(k in p));
  if (lastKey) return `Left at ${lastKey}`;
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
function pngBadge(boardStatus: string | null | undefined, pngReady: boolean | null | undefined) {
  if (pngReady || boardStatus === "public") return "PNG Ready";
  if (boardStatus === "failed") return "Failed";
  return "Not Generated";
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
  return (
    <>
      <header className="topbar">
        <div className="frame bar-inner">
          {brand()}
          <form action={logout} className="account">
            <button title="Sign out" aria-label="Sign out">
              <LogOut size={17} />
            </button>
          </form>
        </div>
      </header>
      <main className="frame workspace">
        <div className="headline">
          <div>
            <span className="agent-caption"><AudioLines size={16} /> Speech to Speech Agent</span>
            <h1>Agent dashboard</h1>
            <p>Manage participants, conversations, and vision boards.</p>
          </div>
        </div>
        <Suspense
          key={JSON.stringify([query.view, query.q, query.page])}
          fallback={
            <p className="panel empty" role="status">
              Loading dashboard…
            </p>
          }
        >
          <AgentContent agent={agent} query={query} />
        </Suspense>
      </main>
    </>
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
  const view = query.view === "completed" || query.view === "boards" ? query.view : "users";
  const title = view === "completed" ? "Completed sessions" : view === "boards" ? "Public boards" : "Participants";
  const db = database();
  // Filter before paging so hidden accounts never affect totals or page boundaries.
  const directory = [];
  const excluded: string[] = [];
  const batch = 500;
  for (let offset = 0; ; offset += batch) {
    const { data, error } = await db.from("agent_participant_directory")
      .select("participant_id,email,user_name,session_count,updated_at,latest_session_id,latest_status,has_messages,public_board_count,latest_board_status,latest_coach_url,latest_questionnaire_progress,latest_drop_off_reason,latest_board_png_ready")
      .eq("agent", agent)
      .order("updated_at", { ascending: false })
      .order("participant_id")
      .range(offset, offset + batch - 1);
    if (error) return <p role="alert" className="panel empty error">Could not load participants. Please refresh.</p>;
    for (const person of data) {
      if (hiddenParticipant(person.email)) excluded.push(person.participant_id);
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
  const participants = matches.slice(start, start + pageSize);
  let completedQuery = db.from("agent_sessions").select("id", { head: true, count: "exact" })
    .eq("agent", agent).eq("status", "completed");
  if (excluded.length) completedQuery = completedQuery.not("participant_id", "in", "(" + excluded.join(",") + ")");
  const [completed, history] = await Promise.all([
    completedQuery,
    selected ? db.from("agent_sessions")
      .select("id,status,updated_at,board_status,coach_url")
      .eq("agent", agent).eq("participant_id", selected.participant_id)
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
  let count = matches.length;
  // Fetch the requested page directly. Very broad searches are intersected in
  // batches to keep participant IDs out of oversized PostgREST URLs.
  if (view !== "users" && matches.length) {
    const broadSearch = !!term && matches.length > 60;
    count = 0;
    for (let offset = broadSearch ? 0 : start; ; offset += batch) {
      let request = db.from("agent_sessions")
        .select("id,participant_id,status,updated_at,board_status,coach_url", { count: "exact" })
        .eq("agent", agent)
        .order("updated_at", { ascending: false }).order("id");
      request = view === "boards" ? request.eq("board_status", "public") : request.eq("status", "completed");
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

  return (
    <>
      <section className="metrics" aria-label="Agent activity">
        {[
          { id: "users", label: "Users", value: directory.length, icon: Users },
          {
            id: "completed",
            label: "Completed sessions",
            value: completed.count,
            icon: CircleCheck,
          },
          { id: "boards", label: "Public boards", value: boardCount, icon: LayoutGrid },
        ].map(({ id, label, value, icon: Icon }) => (
          <Link key={id} className="metric" href={url({ view: id, page: "1" }) + "#results"}
            aria-current={view === id ? "page" : undefined} prefetch={false}>
            <span className="metric-icon">
              <Icon size={20} />
            </span>
            <div>
              <p>{label}</p>
              <strong>{value ?? "—"}</strong>
            </div>
          </Link>
        ))}
      </section>
      {selected && (
        <SessionDialog key={selected.participant_id} returnTo={url({})}>
          <div className="panel-head">
            <div>
              <h2 id="sessions-title">
                Sessions
                {" for " + selected.email}
              </h2>
              <p>{userSessions?.length ?? 0} {userSessions?.length === 1 ? "session" : "sessions"}</p>
            </div>
          </div>
          {history.error ? <p className="empty error">Could not load sessions.</p> : userSessions?.length ? (
            <ul className="session-list">
              {userSessions.map((s) => (
                <li key={s.id} className="session-row">
                  <Link className="session-date" href={`/session/${s.id}`}>
                    {displayDate.format(new Date(s.updated_at))}
                    <span>{s.status === "active" ? "In progress" : s.status}</span>
                  </Link>
                  {boardCell(s.board_status)}
                  {coachCell(s.coach_url)}
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">No sessions found for this user.</p>
          )}
        </SessionDialog>
      )}
      <section className="panel results-panel" id="results">
        <div className="panel-head">
          <div>
            <h2>{title}</h2>
            <p>{count} {view === "users" ? "users" : view === "boards" ? "boards" : "sessions"}{q && <> matching “{q}”</>}</p>
          </div>
          <form className="filters" method="get" action="/#results" key={q}>
            <input type="hidden" name="view" value={view} />
            <input type="hidden" name="agent" value={agent} />
            <label className="search">
              <Search size={17} />
              <input
                name="q"
                type="search"
                aria-label="Search by name or email"
                placeholder="Search by name or email"
                defaultValue={q}
              />
            </label>
            <button type="submit" className="primary">Search</button>
            {q && <Link className="quiet-link" href={url({ q: "", page: "1" }) + "#results"}>Clear</Link>}
          </form>
        </div>
        {view !== "users" ? (
          activity.length ? (
            <ul className="session-list">
              {activity.map((s) => (
                <li key={s.id} className="session-row">
                  <Link className="session-date" href={`/session/${s.id}`}>
                    {s.person.user_name || s.person.email}
                    {s.person.user_name && <span>{s.person.email}</span>}
                    <span>{displayDate.format(new Date(s.updated_at))} · {s.status}</span>
                  </Link>
                  {boardCell(s.board_status)}
                  {coachCell(s.coach_url)}
                </li>
              ))}
            </ul>
          ) : <p className="empty">{q ? "No matches for this search." : "No activity yet."}</p>
        ) : participants.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Name</th>
                  <th>Sessions</th>
                  <th>Last activity</th>
                  <th>Status</th>
                  <th>Form</th>
                  <th>Voice Call</th>
                  <th>Vision Board PNG</th>
                  <th>Board</th>
                  <th>User Dashboard</th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {participants.map((person) => (
                  <tr key={person.participant_id}>
                    <td>
                      <span className="person">
                        <span className="avatar">
                          {person.email.slice(0, 2).toUpperCase()}
                        </span>
                        <span>{person.email}</span>
                      </span>
                    </td>
                    <td>{person.user_name || "—"}</td>
                    <td>
                      <Link
                        className="session-count"
                        aria-label={`Open sessions for ${person.email}`}
                        scroll={false}
                        href={person.session_count > 1
                          ? url({ user: person.participant_id })
                          : `/session/${person.latest_session_id}`}
                      >
                        {person.session_count}
                      </Link>
                    </td>
                    <td>{displayDate.format(new Date(person.updated_at))}</td>
                    <td>
                      {tag(
                        participantStatus(
                          person.latest_status,
                          person.has_messages,
                        ),
                        participantStatuses,
                      )}
                    </td>
                    <td>{formBadge(person.latest_questionnaire_progress as Record<string, string> | null)}</td>
                    <td>{voiceBadge(person.latest_status, person.latest_drop_off_reason)}</td>
                    <td>{pngBadge(person.latest_board_status, person.latest_board_png_ready)}</td>
                    <td>
                      {person.public_board_count > 1 ||
                      (person.public_board_count === 1 && person.latest_board_status !== "public") ? (
                        <Link
                          className="quiet-link"
                          scroll={false}
                          href={url({ user: person.participant_id })}
                        >
                          {person.public_board_count} board
                          {person.public_board_count > 1 ? "s" : ""}
                        </Link>
                      ) : (
                        boardCell(person.latest_board_status)
                      )}
                    </td>
                    <td>{coachCell(person.latest_coach_url)}</td>
                    <td>
                      <Link
                        className="quiet-link"
                        scroll={person.session_count <= 1}
                        href={
                          person.session_count > 1
                            ? url({ user: person.participant_id })
                            : `/session/${person.latest_session_id}`
                        }
                      >
                        {person.session_count > 1 ? "View sessions" : "Open session"}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty">
            <Activity size={23} />
            <p>
              {q
                ? "No name or email matches your search."
                : "No users have been captured for this agent yet."}
            </p>
          </div>
        )}
        {(page > 1 || (count ?? 0) > page * pageSize) && (
          <nav className="pagination" aria-label="Results pages">
            {page > 1 && (
              <Link href={url({ page: String(page - 1) }) + "#results"}>Previous</Link>
            )}
            <span>Page {page}</span>
            {(count ?? 0) > page * pageSize && (
              <Link href={url({ page: String(page + 1) }) + "#results"}>Next</Link>
            )}
          </nav>
        )}
      </section>
    </>
  );
}
