import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { currentAdmin, database, hiddenParticipant } from "../../../lib/server";
import { getAdminDashboardData } from "./admin-actions";
import AdminEditPanel from "./admin-edit-panel";
import BoardImage from "./board-image";

export const dynamic = "force-dynamic";
export default async function SessionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  if (!(await currentAdmin())) redirect("/");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const db = database();
  const { data: session, error } = await db
    .from("agent_sessions")
    .select(
      "agent,status,questionnaire,board_url,board_status,coach_url,participant:participants!inner(id,email)",
    )
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error("Could not load session");
  if (!session) notFound();
  const participant = session.participant as unknown as {
    id: string;
    email: string;
  };
  if (hiddenParticipant(participant.email)) notFound();
  const messages = [];
  for (let offset = 0; ; offset += 500) {
    const result = await db
      .from("session_messages")
      .select("id,speaker,body,created_at")
      .eq("session_id", id)
      .order("id")
      .range(offset, offset + 499);
    if (result.error) throw new Error("Could not load transcript");
    messages.push(...result.data);
    if (result.data.length < 500) break;
  }
  const adminSnapshot = await getAdminDashboardData(id).catch(() => null);
  const answers = Object.entries(
    session.questionnaire as Record<string, unknown>,
  );
  const date = new Intl.DateTimeFormat("en-IN", {
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  });
  return (
    <main className="frame workspace detail">
      <Link
        className="quiet-link"
        href={`/?${new URLSearchParams({ agent: session.agent, q: participant.email, user: participant.id })}#sessions`}
      >
        Back to sessions
      </Link>
      <header className="headline">
        <div>
          <h1>Session details</h1>
          <p>
            {participant.email} ·{" "}
            {session.agent === "stt-tts"
              ? "STT-TTS Agent"
              : "Speech to Speech Agent"}
          </p>
        </div>
        <span className={`tag ${session.status}`}>
          {session.status === "active" ? "In progress" : session.status}
        </span>
        {session.coach_url && (
          <a
            className="primary"
            href={session.coach_url}
            target="_blank"
            rel="noreferrer"
          >
            Open User Dashboard
          </a>
        )}
      </header>
      <div className="detail-grid">
        <div className="detail-stack">
          <section className="panel padded">
            <h2>Questionnaire</h2>
            {answers.length ? (
              <dl>
                {answers.map(([question, value]) => (
                  <div key={question}>
                    <dt>{question.replace(/_/g, " ")}</dt>
                    <dd>
                      {typeof value === "string"
                        ? value || "Skipped"
                        : JSON.stringify(value)}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p>No answers saved.</p>
            )}
          </section>
          <section className="panel padded">
            <h2>Board</h2>
            <p>
              {
                (
                  {
                    public: "Ready",
                    blocked: "Sharing blocked",
                    failed: "Board creation failed",
                    pending: "Pending",
                  } as Record<string, string>
                )[session.board_status]
              }
            </p>
            {session.board_status === "public" && (
              <>
                <BoardImage sessionId={id} />
                {session.coach_url && (
                  <div className="board-actions">
                    <a
                      className="primary"
                      href={session.coach_url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      View board on User Dashboard
                    </a>
                  </div>
                )}
              </>
            )}
          </section>
          <AdminEditPanel sessionId={id} snapshot={adminSnapshot} />
        </div>
        <section className="panel padded">
          <h2>Conversation</h2>
          {messages.length ? (
            <ol className="transcript">
              {messages.map((message) => (
                <li key={message.id} className={message.speaker}>
                  <header>
                    <strong>
                      {message.speaker === "user" ? "User" : "Agent"}
                    </strong>
                    <time dateTime={message.created_at}>
                      {date.format(new Date(message.created_at))}
                    </time>
                  </header>
                  <p>{message.body}</p>
                </li>
              ))}
            </ol>
          ) : (
            <p>No transcript saved yet.</p>
          )}
        </section>
      </div>
    </main>
  );
}
