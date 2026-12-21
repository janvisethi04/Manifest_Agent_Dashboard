import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { database } from "../../../../lib/server";

const brevoEvent = z.object({
  event: z.string(),
  email: z.string().optional(),
  "message-id": z.string().optional(),
  tags: z.array(z.string()).optional(),
  link: z.string().optional(),
});

const DELIVERED = new Set(["delivered"]);
const OPENED = new Set(["opened", "unique_opened"]);
const CLICKED = new Set(["click"]);
const BOUNCED = new Set(["soft_bounce", "hard_bounce", "blocked"]);
const UNSUBSCRIBED = new Set(["unsubscribed", "spam"]);

function authorized(request: Request) {
  const secret = process.env.BREVO_WEBHOOK_SECRET;
  const url = new URL(request.url);
  const provided = request.headers.get("x-webhook-secret") || url.searchParams.get("secret") || "";
  const token = Buffer.from(provided);
  const expected = Buffer.from(secret || "");
  return Boolean(secret) && token.length === expected.length && timingSafeEqual(token, expected);
}

// tags are always sent (see tick/route.ts) as ["brevo_outreach", campaign.id, lead.id] — both
// the campaign id and lead id are valid UUIDs, so picking the *first* UUID-shaped tag (as this
// used to) matched the campaign id instead and silently failed to find any lead. The lead id is
// always last, so take the last UUID-shaped tag instead.
function leadIdFromTags(tags: string[] | undefined) {
  return [...(tags ?? [])].reverse().find((tag) => z.uuid().safeParse(tag).success);
}

export async function POST(request: Request) {
  if (!authorized(request)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const body = await request.json().catch(() => null);
  if (!body) return Response.json({ error: "Invalid JSON" }, { status: 400 });
  const events = (Array.isArray(body) ? body : [body])
    .map((item) => brevoEvent.safeParse(item))
    .filter((result) => result.success)
    .map((result) => result.data);

  const db = database();
  for (const event of events) {
    const leadId = leadIdFromTags(event.tags);
    const messageId = event["message-id"];
    const email = event.email?.toLowerCase().trim();

    let query = db.from("outreach_leads").select("id").limit(1);
    if (leadId) query = query.eq("id", leadId);
    else if (messageId) query = query.eq("brevo_message_id", messageId);
    else if (email) query = query.eq("email", email).not("sent_at", "is", null).order("sent_at", { ascending: false });
    else continue;
    const { data: matches } = await query;
    const lead = matches?.[0];
    if (!lead) continue;

    const { data: current } = await db
      .from("outreach_leads")
      .select("delivered_at, opened_at, clicked_at")
      .eq("id", lead.id)
      .maybeSingle();
    const alreadyEngaged = Boolean(
      (current as { delivered_at?: unknown; opened_at?: unknown; clicked_at?: unknown } | null)?.delivered_at ||
        (current as { opened_at?: unknown } | null)?.opened_at ||
        (current as { clicked_at?: unknown } | null)?.clicked_at,
    );

    const update: Record<string, unknown> = {};
    let eventType: string | null = null;
    if (DELIVERED.has(event.event)) { eventType = "delivered"; update.delivered_at = new Date().toISOString(); }
    else if (OPENED.has(event.event)) { eventType = "opened"; update.opened_at = new Date().toISOString(); }
    else if (CLICKED.has(event.event)) {
      eventType = "click";
      const occurredAt = new Date().toISOString();
      update.clicked_at = occurredAt;
      // A click implies an open happened even if Brevo's own open ping was missed (MPP etc).
      update.opened_at = occurredAt;
      // Clicking through to the site counts as a visit, so Template #420 works without edits.
      const clickedLink = typeof event.link === "string" ? event.link : "";
      if (clickedLink.includes("manifest2027.theconverseai.com")) {
        update.page_visited_at = occurredAt;
      }
    }
    else if (BOUNCED.has(event.event)) {
      eventType = "bounce";
      // A bounce that arrives after the message was already delivered/opened/clicked is stale —
      // e.g. a late soft_bounce retry notice — and must not regress a lead that genuinely arrived.
      if (!alreadyEngaged) update.queue_status = "bounced";
    }
    else if (UNSUBSCRIBED.has(event.event)) { eventType = "unsubscribed"; update.unsubscribed_at = new Date().toISOString(); }
    if (!eventType) continue;

    // Only set each timestamp once — a later duplicate webhook delivery shouldn't move it forward.
    for (const [column, value] of Object.entries(update)) {
      if (column.endsWith("_at")) {
        const { data: existing } = await db.from("outreach_leads").select(column).eq("id", lead.id).maybeSingle();
        if (existing && (existing as unknown as Record<string, unknown>)[column]) delete update[column];
        else update[column] = value;
      }
    }
    if (Object.keys(update).length) await db.from("outreach_leads").update(update).eq("id", lead.id);
    await db.from("outreach_events").insert({ lead_id: lead.id, event_type: eventType, payload: event });
  }

  return Response.json({ ok: true });
}
