import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { database } from "../../../lib/server";

const sessionId = z.uuid();
const email = z.email().max(254);
const text = z.string().trim().min(1).max(20000);
const miroUrl = z.url().refine((value) => {
  try {
    const url = new URL(value);
    return (
      url.origin === "https://miro.com" &&
      url.pathname.startsWith("/app/board/") &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
});
const coachUrl = z.url().max(2048).refine((value) => {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.pathname.startsWith("/coach/") &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
});
const questionKey = z.enum([
  "name", "start_2026", "role_or_context", "q_2026_highlight", "thankful_before_july",
  "ritual_2026", "gift_2026", "q_2027_goal", "q_2027_blocker", "q_priority", "roar_2027",
]);
const eventSchema = z
  .discriminatedUnion("type", [
    z.object({
      type: z.literal("start"),
      sessionId,
      email,
      answers: z.record(z.string().max(200), z.json()),
      leadId: z.uuid().optional(),
    }),
    z.object({
      type: z.literal("journey"),
      sessionId,
      email: email.optional(),
      // offset:true because Python's datetime.now(timezone.utc).isoformat() always emits
      // "+00:00", never the literal "Z" that z.iso.datetime() requires by default -- this was
      // silently 400-rejecting every single enteredAt-bearing event sent by journey.py/server.py,
      // which is why "Entered at" showed Unknown far more often than any other single bug today.
      enteredAt: z.iso.datetime({ offset: true }).optional(),
      // z.record() in zod v4 models a mapped type over the FULL key domain, so it requires every
      // enum key present — a real answer/skip always reports just the one prompt that changed,
      // which z.record would silently 400-reject as "Invalid event" on every single call.
      // z.partialRecord() is zod's actual "some/all keys optional" primitive for this.
      progress: z.partialRecord(questionKey, z.enum(["answered", "skipped"])).optional(),
      leadId: z.uuid().optional(),
    }),
    z.object({
      type: z.literal("messages"),
      sessionId,
      email: email.optional(),
      messages: z
        .array(
          z.object({
            id: z.string().min(1).max(100),
            speaker: z.enum(["user", "agent"]),
            text,
          }),
        )
        .min(1)
        .max(100),
    }),
    z.object({
      type: z.literal("status"),
      sessionId,
      email: email.optional(),
      status: z.enum(["active", "interrupted", "completed"]),
      dropOffStage: z.string().max(80).optional(),
      dropOffReason: z.string().max(60).optional(),
      turnCount: z.number().int().min(0).max(100_000).optional(),
    }),
    z.object({
      type: z.literal("board"),
      sessionId,
      email: email.optional(),
      boardId: z.string().max(200).optional(),
      url: miroUrl.optional(),
      coachUrl: coachUrl.nullable().optional(),
      status: z.enum(["public", "blocked", "failed"]),
      pngReady: z.boolean().optional(),
    }),
  ])
  .refine(
    // boardId/url were Miro board artifacts; Miro publishing was removed, so a "public" board
    // now just means Sanctuary board generation succeeded — it no longer implies a Miro board
    // exists. Still require boardId whenever a url IS sent (legacy/future Miro-style events),
    // so those two stay internally consistent with each other.
    (event) => event.type !== "board" || !event.url || Boolean(event.boardId),
  );

export async function POST(request: Request) {
  const agent = request.headers.get("x-manifest-agent");
  const secret =
    agent === "speech-to-speech"
      ? process.env.SPEECH_TO_SPEECH_INGEST_KEY
      : agent === "stt-tts"
        ? process.env.STT_TTS_INGEST_KEY
        : undefined;
  const token = Buffer.from(request.headers.get("authorization") || "");
  const expected = Buffer.from(`Bearer ${secret || ""}`);
  if (
    !secret ||
    token.length !== expected.length ||
    !timingSafeEqual(token, expected)
  ) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  if (reader) {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 512_000) {
        await reader.cancel();
        return Response.json({ error: "Payload too large" }, { status: 413 });
      }
      chunks.push(value);
    }
  }
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const result = eventSchema.safeParse(body);
  if (!result.success)
    return Response.json({ error: "Invalid event" }, { status: 400 });

  const { data, error } = await database().rpc("ingest_agent_event", {
    source_agent: agent,
    event: result.data,
  });
  if (error) {
    console.error("Ingestion database error", error.code);
    return Response.json({ error: "Could not save event" }, { status: 503 });
  }
  if (!data)
    return Response.json({ error: "Session not available" }, { status: 409 });
  const submittedEmail = "email" in result.data ? result.data.email : undefined;
  const submittedLeadId = "leadId" in result.data ? result.data.leadId : undefined;
  if (submittedEmail || submittedLeadId) {
    // Best-effort: link this session to a matching outreach lead, preferring a direct
    // leadId match (set as soon as the voice agent knows it, e.g. from a ?lead= URL param)
    // over the email-match fallback. Never affects the response returned to Manifest_Agent,
    // whether it succeeds, no-ops, or errors.
    database()
      .rpc("link_outreach_session", {
        p_session_id: data,
        p_email: submittedEmail ?? null,
        p_event_type: result.data.type,
        p_lead_id: submittedLeadId ?? null,
      })
      .then(({ error: linkError }) => {
        if (linkError) console.error("Outreach link error", linkError.code);
      });
  }
  return Response.json({ id: data });
}
