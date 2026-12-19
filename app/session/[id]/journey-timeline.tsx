import { QUESTION_ORDER, questionStatus } from "../../../lib/server";
import BoardZoom from "./board-zoom";

const QUESTION_LABELS: Record<string, string> = {
  name: "Name",
  start_2026: "Start of 2026",
  role_or_context: "Role / context",
  q_2026_highlight: "2026 highlight",
  thankful_before_july: "Thankful before July",
  ritual_2026: "2026 ritual",
  gift_2026: "2026 gift",
  q_2027_goal: "2027 goal",
  q_2027_blocker: "2027 blocker",
  q_priority: "Priority",
  roar_2027: "2027 roar",
};

const VOICE_OUTCOME_LABELS: Record<string, string> = {
  completed: "Completed full conversation",
  user_ended_early: "Cut / ended mid-conversation by user",
  ws_disconnect: "Disconnected mid-call",
  idle_timeout: "Auto-ended (idle timeout)",
  mic_error: "Microphone error",
  provider_error: "Voice provider error",
  tab_closed: "Tab closed",
};

const BOARD_STATUS_LABELS: Record<string, string> = {
  public: "Ready",
  blocked: "Privacy hold",
  failed: "Generation failed",
  pending: "Pending",
};

function dateTag(iso: string | null) {
  if (!iso) return "Unknown";
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata",
  }).format(new Date(iso));
}

export default function JourneyTimeline({
  sessionId,
  callId,
  email,
  enteredAt,
  funnelStatus,
  questionnaireProgress,
  answers,
  voiceStatus,
  dropOffStage,
  dropOffReason,
  turnCount,
  boardStatus,
  pngReady,
  coachUrl,
}: {
  sessionId: string;
  callId: string;
  email: string;
  enteredAt: string | null;
  funnelStatus: string;
  questionnaireProgress: Record<string, string> | null;
  answers: Record<string, unknown>;
  voiceStatus: string;
  dropOffStage: string | null;
  dropOffReason: string | null;
  turnCount: number | null;
  boardStatus: string;
  pngReady: boolean | null;
  coachUrl: string | null;
}) {
  const pngIsReady = Boolean(pngReady) || boardStatus === "public";

  return (
    <>
      <section className="panel padded stage">
        <h2>Stage 1 — Entry</h2>
        <dl>
          <div>
            <dt>Email</dt>
            <dd>{email}</dd>
          </div>
          <div>
            <dt>Session ID</dt>
            <dd>{sessionId}</dd>
          </div>
          <div>
            <dt>Entered at</dt>
            <dd>{dateTag(enteredAt)}</dd>
          </div>
        </dl>
      </section>

      <section className="panel padded stage">
        <h2>Stage 2 — Questionnaire</h2>
        <ol className="stage-questions">
          {QUESTION_ORDER.map((key) => {
            // The "name" answer is stored under questionnaire.user_name, not questionnaire.name
            // (see server.py's `answers["user_name"] = effective_name`) — remap just for the
            // fallback/display lookup, questionnaire_progress itself still uses "name".
            const fallbackKey = key === "name" ? "user_name" : key;
            const status = questionStatus(questionnaireProgress, key, answers, fallbackKey);
            const tagClass = status === "answered" ? "completed" : status === "skipped" ? "interrupted" : "pending";
            const label = status === "answered" ? "Answered" : status === "skipped" ? "Skipped" : "Left Here / Not Reached";
            const value = answers[fallbackKey] ?? answers[key];
            return (
              <li key={key}>
                <strong>{QUESTION_LABELS[key] || key}</strong>
                <span className={`tag ${tagClass}`}>{label}</span>
                {status === "answered" && typeof value === "string" && value && (
                  <p className="modal-sub">{value}</p>
                )}
              </li>
            );
          })}
        </ol>
      </section>

      <section className="panel padded stage">
        <h2>Stage 3 — Voice Agent Conversation</h2>
        <dl>
          <div>
            <dt>Outcome</dt>
            <dd>
              <span className={`tag ${voiceStatus === "completed" ? "completed" : voiceStatus === "interrupted" ? "interrupted" : "pending"}`}>
                {dropOffReason ? VOICE_OUTCOME_LABELS[dropOffReason] || dropOffReason : voiceStatus === "completed" ? "Completed" : voiceStatus === "interrupted" ? "Interrupted" : funnelStatus === "active" ? "In progress" : "Not started"}
              </span>
            </dd>
          </div>
          <div>
            <dt>Turns</dt>
            <dd>{turnCount ?? "—"}</dd>
          </div>
          <div>
            <dt>Drop-off stage</dt>
            <dd>{dropOffStage || "—"}</dd>
          </div>
        </dl>
      </section>

      <section className="panel padded stage">
        <h2>Stage 4 — Vision Board</h2>
        <p>
          <span className={`tag ${pngIsReady ? "completed" : boardStatus === "failed" ? "failed" : boardStatus === "blocked" ? "blocked" : "pending"}`}>
            {pngIsReady ? "PNG Ready" : boardStatus === "blocked" ? "Privacy Hold" : BOARD_STATUS_LABELS[boardStatus] || "Not Generated"}
          </span>
        </p>
        {pngIsReady ? (
          <BoardZoom sessionId={callId} />
        ) : (
          <p className="modal-sub">No Vision Board PNG available for this session yet.</p>
        )}
        {coachUrl && (
          <div className="board-actions">
            <a className="primary" href={coachUrl} target="_blank" rel="noreferrer">
              View board on User Dashboard
            </a>
          </div>
        )}
      </section>
    </>
  );
}
