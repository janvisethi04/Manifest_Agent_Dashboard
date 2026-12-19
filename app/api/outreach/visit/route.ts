import { z } from "zod";
import { database } from "../../../../lib/server";

const bodySchema = z.object({ leadId: z.uuid() });

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const result = bodySchema.safeParse(body);
  if (!result.success) return Response.json({ error: "Invalid request" }, { status: 400 });

  const db = database();
  const { data: lead } = await db
    .from("outreach_leads")
    .select("id, page_visited_at")
    .eq("id", result.data.leadId)
    .maybeSingle();
  if (!lead) return Response.json({ error: "Unknown lead" }, { status: 404 });

  if (!lead.page_visited_at) {
    await db
      .from("outreach_leads")
      .update({ page_visited_at: new Date().toISOString() })
      .eq("id", lead.id);
  }
  await db.from("outreach_events").insert({ lead_id: lead.id, event_type: "page_visit" });
  return Response.json({ ok: true });
}
