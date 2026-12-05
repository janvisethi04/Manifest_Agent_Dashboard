import Link from "next/link";
import { Suspense } from "react";
import {
  Activity,
  AudioLines,
  CircleCheck,
  LayoutGrid,
  LogOut,
  Search,
  Sparkles,
  Users,
  Waypoints,
} from "lucide-react";
import { z } from "zod";
import { login, logout } from "./actions";
import TabStatus from "./tab-status";
import {
  currentAdmin,
  dashboardAdminEmail,
  database,
  type Agent,
} from "../lib/server";

export const dynamic = "force-dynamic";
type Query = Record<string, string | string[] | undefined>;
type Participant = { id: string; email: string };
type Session = {
  id: string;
  status: string;
  board_status: string;
  updated_at: string;
  participant: Participant;
};
const labels: Record<Agent, string> = {
  "speech-to-speech": "Speech to Speech Agent",
  "stt-tts": "STT-TTS Agent",
};
const statuses = {
  active: "In progress",
  interrupted: "Interrupted",
  completed: "Completed",
};
const boardStatuses = {
  pending: "Pending",
  public: "Public",
  blocked: "Sharing blocked",
  failed: "Failed",
};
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
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                required
              />
            </label>
            {query.error && (
              <p className="error" role="alert">
                Sign-in failed. Check your password and try again.
              </p>
            )}
            <button className="primary">Sign in</button>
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
    query.agent === "stt-tts" ? "stt-tts" : "speech-to-speech";
  return (
    <>
      <header className="topbar">
        <div className="frame bar-inner">
          {brand()}
          <form action={logout} className="account">
            <span>{admin.email}</span>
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
  const since =
    typeof query.since === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(query.since) &&
    Number.isFinite(Date.parse(query.since))
      ? query.since
      : "";
  const status =
    typeof query.status === "string" && Object.hasOwn(statuses, query.status)
      ? query.status
      : "";
  const page = Math.max(
    1,
    Math.min(100000, Number.parseInt(String(query.page), 10) || 1),
  );
  const sessionPage = Math.max(
    1,
    Math.min(100000, Number.parseInt(String(query.sessionPage), 10) || 1),
  );
  const pageSize = 20;
  const db = database();
  let directory = db
    .from("agent_participant_directory")
    .select("*", { count: "exact" })
    .eq("agent", agent);
  if (q)
    directory = directory.ilike("email", `%${q.replace(/[\\%_]/g, "\\$&")}%`);
  const userId = z.uuid().safeParse(query.user).data;
  let listing = db
    .from("agent_sessions")
    .select(
      "id,status,board_status,updated_at,participant:participants!inner(id,email)",
      { count: "exact" },
    )
    .eq("agent", agent)
    .eq("participant_id", userId ?? "00000000-0000-0000-0000-000000000000");
  if (since) listing = listing.gte("created_at", `${since}T00:00:00+05:30`);
  if (status) listing = listing.eq("status", status);
  const [
    { data: participants, count, error },
    total,
    completed,
    boards,
    sessions,
  ] = await Promise.all([
    directory
      .order("updated_at", { ascending: false })
      .order("participant_id")
      .range((page - 1) * pageSize, page * pageSize - 1),
    db
      .from("agent_participant_directory")
      .select("*", { count: "exact", head: true })
      .eq("agent", agent),
    db
      .from("agent_sessions")
      .select("id", { count: "exact", head: true })
      .eq("agent", agent)
      .eq("status", "completed"),
    db
      .from("agent_sessions")
      .select("id", { count: "exact", head: true })
      .eq("agent", agent)
      .eq("board_status", "public"),
    userId
      ? listing
          .order("updated_at", { ascending: false })
          .order("id")
          .range((sessionPage - 1) * pageSize, sessionPage * pageSize - 1)
      : { data: [], count: 0, error: null },
  ]);
  const rows = (sessions.data || []) as unknown as Session[];
  const selected = participants?.find(
    (person) => person.participant_id === query.user,
  );
  function url(values: Record<string, string>) {
    const params = new URLSearchParams({
      agent,
      q,
      since,
      status,
      page: String(page),
      ...(selected ? { user: selected.participant_id } : {}),
      ...values,
    });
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
            <button className="primary">Search</button>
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
                  <th>Sessions</th>
                  <th>Last activity</th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {participants.map((person) => (
                  <tr
                    key={person.participant_id}
                    data-selected={
                      selected?.participant_id === person.participant_id
                    }
                  >
                    <td>
                      <span className="person">
                        <span className="avatar">
                          {person.email.slice(0, 2).toUpperCase()}
                        </span>
                        {person.email}
                      </span>
                    </td>
                    <td>{person.session_count}</td>
                    <td>{displayDate.format(new Date(person.updated_at))}</td>
                    <td>
                      <Link
                        className="quiet-link"
                        href={
                          url({ user: person.participant_id }) + "#sessions"
                        }
                      >
                        View sessions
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
              <Link href={url({ page: String(page - 1), user: "" })}>
                Previous
              </Link>
            )}
            <span>Page {page}</span>
            {(count ?? 0) > page * pageSize && (
              <Link href={url({ page: String(page + 1), user: "" })}>Next</Link>
            )}
          </nav>
        )}
      </section>
      {selected && (
        <section className="panel" id="sessions">
          <div className="panel-head">
            <div>
              <h2>Session history</h2>
              <p>{selected.email}</p>
            </div>
            <form className="filters">
              <input type="hidden" name="agent" value={agent} />
              <input type="hidden" name="q" value={q} />
              <input type="hidden" name="page" value={page} />
              <input
                type="hidden"
                name="user"
                value={selected.participant_id}
              />
              <label>
                From
                <input type="date" name="since" defaultValue={since} />
              </label>
              <label>
                Status
                <select name="status" defaultValue={status}>
                  <option value="">All statuses</option>
                  {Object.entries(statuses).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <button className="primary">Filter</button>
            </form>
          </div>
          {sessions.error ? (
            <p className="empty error">Sessions could not be loaded.</p>
          ) : rows.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Last activity</th>
                    <th>Session status</th>
                    <th>Miro board</th>
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td>{displayDate.format(new Date(row.updated_at))}</td>
                      <td>{tag(row.status, statuses)}</td>
                      <td>{tag(row.board_status, boardStatuses)}</td>
                      <td>
                        <Link
                          className="quiet-link"
                          href={`/session/${row.id}`}
                        >
                          Open details
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="empty">No sessions match these filters.</p>
          )}
          {(sessionPage > 1 ||
            (sessions.count ?? 0) > sessionPage * pageSize) && (
            <nav className="pagination" aria-label="Session pages">
              {sessionPage > 1 && (
                <Link
                  href={
                    url({ sessionPage: String(sessionPage - 1) }) + "#sessions"
                  }
                >
                  Previous
                </Link>
              )}
              <span>Page {sessionPage}</span>
              {(sessions.count ?? 0) > sessionPage * pageSize && (
                <Link
                  href={
                    url({ sessionPage: String(sessionPage + 1) }) + "#sessions"
                  }
                >
                  Next
                </Link>
              )}
            </nav>
          )}
        </section>
      )}
    </>
  );
}
