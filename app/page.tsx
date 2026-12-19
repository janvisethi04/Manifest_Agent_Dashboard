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
  Sparkles,
  Users,
  Waypoints,
} from "lucide-react";
import { login, logout } from "./actions";
import SessionDialog from "./session-dialog";
import TabStatus from "./tab-status";
import PasswordField from "./password-field";
import SubmitButton from "./submit-button";
import {
  currentAdmin,
  dashboardAdminEmail,
  database,
  type Agent,
} from "../lib/server";

export const dynamic = "force-dynamic";
type Query = Record<string, string | string[] | undefined>;
const labels: Record<Agent, string> = {
  "speech-to-speech": "Speech to Speech Agent",
  staging: "Staging",
  "stt-tts": "STT-TTS Agent",
};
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
const displayDate = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});
function brand() {
  return (
    <div className="brand">
      <span className="brandmark">
        <Sparkles size={20} />
      </span>
      <span>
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

  const agent: Agent =
    query.agent === "stt-tts" ? "stt-tts" : query.agent === "staging" ? "staging" : "speech-to-speech";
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
            <h1>Agent dashboard</h1>
            <p>Manage participants, conversations, and vision boards.</p>
          </div>
        </div>
        <nav className="agent-tabs" aria-label="Voice agents">
          <Link
            aria-current={agent === "speech-to-speech" ? "page" : undefined}
            href="/?agent=speech-to-speech"
            prefetch
            scroll={false}
          >
            <AudioLines size={18} />
            {labels["speech-to-speech"]}
            <TabStatus />
          </Link>
          <Link
            aria-current={agent === "staging" ? "page" : undefined}
            href="/?agent=staging"
            prefetch
            scroll={false}
          >
            <AudioLines size={18} />
            {labels.staging}
            <TabStatus />
          </Link>
          <Link
            aria-current={agent === "stt-tts" ? "page" : undefined}
            href="/?agent=stt-tts"
            prefetch
            scroll={false}
          >
            <Waypoints size={18} />
            {labels["stt-tts"]}
            <TabStatus />
          </Link>
        </nav>
        <Suspense
          key={agent}
          fallback={
            <p className="panel empty" role="status">
              Loading {labels[agent]}…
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
  const db = database();
  let directory = db
    .from("agent_participant_directory")
    .select("*", { count: "exact" })
    .eq("agent", agent);
  if (q)
    directory = directory.ilike("email", `%${q.replace(/[\\%_]/g, "\\$&")}%`);
  const [
    { data: participants, count, error },
    { data: summaryRows },
    { data: userSessions },
  ] = await Promise.all([
    directory
      .order("updated_at", { ascending: false })
      .order("participant_id")
      .range((page - 1) * pageSize, page * pageSize - 1),
    db.rpc("agent_summary", { source_agent: agent }),
    selectedUser
      ? db
          .from("agent_sessions")
          .select("id,status,updated_at,board_status,board_url,coach_url,participant:participants!inner(email)")
          .eq("agent", agent)
          .eq("participant_id", selectedUser)
          .order("updated_at", { ascending: false })
      : Promise.resolve({ data: null }),
  ]);
  const summary = summaryRows?.[0] || { total: 0, completed: 0, public_boards: 0 };
  const total = { count: summary.total };
  const completed = { count: summary.completed };
  const boards = { count: summary.public_boards };
  function url(values: Record<string, string>) {
    const params = new URLSearchParams({ agent, q, page: String(page), ...values });
    for (const [key, value] of Array.from(params))
      if (!value) params.delete(key);
    return `/?${params}`;
  }

  return (
    <>
      <section className="metrics" aria-label="Agent activity">
        {[
          { label: "Users", value: total.count, icon: Users },
          {
            label: "Completed sessions",
            value: completed.count,
            icon: CircleCheck,
          },
          { label: "Public boards", value: boards.count, icon: LayoutGrid },
        ].map(({ label, value, icon: Icon }) => (
          <article className="metric" key={label}>
            <span className="metric-icon">
              <Icon size={20} />
            </span>
            <div>
              <p>{label}</p>
              <strong>{value ?? "—"}</strong>
            </div>
          </article>
        ))}
      </section>
      {selectedUser && (
        <SessionDialog key={selectedUser} returnTo={url({})}>
          <div className="panel-head">
            <div>
              <h2 id="sessions-title">
                Sessions
                {userSessions?.[0]
                  ? ` for ${(userSessions[0].participant as unknown as { email: string }).email}`
                  : ""}
              </h2>
              <p>{userSessions?.length ?? 0} {userSessions?.length === 1 ? "session" : "sessions"}</p>
            </div>
          </div>
          {userSessions?.length ? (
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
      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Participants</h2>
            <p>{count ?? 0} matching users</p>
          </div>
          <form className="filters">
            <input type="hidden" name="agent" value={agent} />
            <label className="search">
              <Search size={17} />
              <input
                name="q"
                type="search"
                aria-label="Search email"
                placeholder="Search by email"
                defaultValue={q}
              />
            </label>
            <SubmitButton className="primary">Search</SubmitButton>
          </form>
        </div>
        {error ? (
          <p className="empty error">
            The participant directory could not be loaded.
          </p>
        ) : participants?.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Name</th>
                  <th>Sessions</th>
                  <th>Last activity</th>
                  <th>Status</th>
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
                ? "No email matches your search."
                : "No users have been captured for this agent yet."}
            </p>
          </div>
        )}
        {(page > 1 || (count ?? 0) > page * pageSize) && (
          <nav className="pagination" aria-label="Participant pages">
            {page > 1 && (
              <Link href={url({ page: String(page - 1) })}>Previous</Link>
            )}
            <span>Page {page}</span>
            {(count ?? 0) > page * pageSize && (
              <Link href={url({ page: String(page + 1) })}>Next</Link>
            )}
          </nav>
        )}
      </section>
    </>
  );
}
