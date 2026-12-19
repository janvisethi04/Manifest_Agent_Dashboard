import DashboardShell from "../../dashboard-shell";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { currentAdmin, database, hiddenParticipant } from "../../../lib/server";
import { getAdminDashboardData } from "./admin-actions";
import AdminEditPanel from "./admin-edit-panel";
import JourneyTimeline from "./journey-timeline";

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
      "external_id,agent,status,questionnaire,board_url,board_status,coach_url,entered_at,questionnaire_progress,drop_off_stage,drop_off_reason,turn_count,board_png_ready,participant:participants!inner(id,email)",
    )
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error("Could not load session");
  if (!session) notFound();
  const rawParticipant = session.participant as unknown as {
    id: string;
    email: string | null;
  };
  // A participant can now exist with no email (abandoned before ever reaching the email
  // step of the journey) — normalize so downstream display/hiddenParticipant can treat it
  // as a plain string.
  const participant = { ...rawParticipant, email: rawParticipant.email || "" };
  if (participant.email && hiddenParticipant(participant.email)) notFound();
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
  const adminSnapshot = await getAdminDashboardData(session.external_id).catch(() => null);
  const date = new Intl.DateTimeFormat("en-IN", {
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  });
  return (
    <DashboardShell active="sessions">
      <div className="session-detail">
      <Link
        className="back-link"
        href={`/?${new URLSearchParams({ agent: session.agent, user: participant.id })}`}
      >
        ← Session history
      </Link>
      <header className="detail-heading">
        <div>
          <div className="title-line">
            <h1>Session details</h1>
            <span className={"tag " + session.status}>
              {session.status === "active" ? "In progress" : session.status}
            </span>
          </div>
          <p>
            {participant.email} ·{" "}
            {session.agent === "stt-tts"
              ? "STT-TTS Agent"
              : "Speech to Speech Agent"}
          </p>
        </div>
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
      <nav className="jump-links" aria-label="Session sections">
        <a href="#journey">Journey</a>
        <a href="#conversation">Conversation ({messages.length})</a>
        <a href="#admin-edit">Admin edit</a>
      </nav>
      <div id="journey" className="journey-grid">
          <JourneyTimeline
            sessionId={id}
            callId={session.external_id}
            email={participant.email}
            enteredAt={session.entered_at}
            funnelStatus={session.status}
            questionnaireProgress={session.questionnaire_progress as Record<string, string> | null}
            answers={session.questionnaire as Record<string, unknown>}
            voiceStatus={session.status}
            dropOffStage={session.drop_off_stage}
            dropOffReason={session.drop_off_reason}
            turnCount={session.turn_count}
            boardStatus={session.board_status}
            pngReady={session.board_png_ready}
            coachUrl={session.coach_url}
          />
      </div>
        <section id="conversation" className="panel padded">
          <h2>Conversation</h2>
          {messages.length ? (
            <ol className="transcript" tabIndex={0} aria-label="Conversation transcript">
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
        <div id="admin-edit">
          <AdminEditPanel sessionId={id} callId={session.external_id} snapshot={adminSnapshot} />
        </div>
      </div>
    </DashboardShell>
  );
}
