import { timingSafeEqual } from "node:crypto";
import { database } from "../../../../lib/server";

function authorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  const token = Buffer.from(request.headers.get("authorization") || "");
  const expected = Buffer.from(`Bearer ${secret || ""}`);
  return Boolean(secret) && token.length === expected.length && timingSafeEqual(token, expected);
}

// Named campaignWallClock (not usWallClock) because campaign.timezone is per-campaign —
// each campaign's CSV sends within its own local 8 AM-12 PM window, not just US time.
function campaignWallClock(timezone: string, now: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    weekday: "long",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZoneName: "short",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const hour24 = Number(
    new Intl.DateTimeFormat("en-US", { timeZone: timezone, hour: "2-digit", hourCycle: "h23" }).format(now),
  );
  return {
    hour24,
    day: get("weekday"),
    date: `${get("year")}-${get("month")}-${get("day")}`,
    timeUs: `${get("hour")}:${get("minute")} ${get("dayPeriod")} ${get("timeZoneName")}`,
  };
}

export async function POST(request: Request) {
  if (!authorized(request)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const db = database();
  const now = new Date();
  // ?force=<campaignId> bypasses the window/interval gates for that one campaign only — used
  // by the "Send Test Now" button in /outreach so a test campaign can be verified any time of
  // day instead of waiting for its real 8 AM-12 PM-style window.
  const forceCampaignId = new URL(request.url).searchParams.get("force");
  const { data: campaigns, error } = await db
    .from("outreach_campaigns")
    .select("*")
    .eq("status", "active");
  if (error) return Response.json({ error: "Could not load campaigns" }, { status: 503 });

  const results = [];
  for (const campaign of campaigns ?? []) {
    const forced = campaign.id === forceCampaignId;
    const clock = campaignWallClock(campaign.timezone, now);
    if (!forced && campaign.start_date && clock.date < campaign.start_date) {
      results.push({ campaign: campaign.id, skipped: "before_start_date" });
      continue;
    }
    if (!forced && (clock.hour24 < campaign.window_start_hour || clock.hour24 >= campaign.window_end_hour)) {
      results.push({ campaign: campaign.id, skipped: "outside_window" });
      continue;
    }
    if (!forced && campaign.last_batch_at) {
      const elapsedMs = now.getTime() - new Date(campaign.last_batch_at).getTime();
      // Hourly batches, driven by a 5-minute VPS cron: a strict 60-min threshold would let
      // tick-to-tick drift push the next fire past the hour and skip a slot, so the floor is
      // a hair under 60 minutes.
      const thresholdMs = 59 * 60 * 1000;
      if (elapsedMs < thresholdMs) {
        results.push({ campaign: campaign.id, skipped: "interval_not_elapsed" });
        continue;
      }
    }

    const { data: claimed, error: claimError } = await db.rpc("claim_outreach_batch", {
      p_campaign_id: campaign.id,
      p_batch_size: campaign.batch_size,
    });
    if (claimError) {
      results.push({ campaign: campaign.id, error: claimError.code });
      continue;
    }
    if (!claimed?.length) {
      results.push({ campaign: campaign.id, skipped: "no_pending_leads" });
      continue;
    }

    let sent = 0;
    for (const lead of claimed) {
      try {
        // Brevo's authorised-IP allowlist can't be disabled and Vercel's outbound IP changes
        // dynamically, so route through the VPS's one static IP (BREVO_API_BASE) rather than
        // calling api.brevo.com directly whenever that's configured.
        const apiBase = process.env.BREVO_API_BASE || "https://api.brevo.com";
        const usingProxy = Boolean(process.env.BREVO_API_BASE);
        const sendHeaders: Record<string, string> = { "content-type": "application/json", accept: "application/json" };
        if (usingProxy) sendHeaders.authorization = `Bearer ${process.env.CRON_SECRET || ""}`;
        else sendHeaders["api-key"] = process.env.BREVO_API_KEY || "";
        const sendPath = usingProxy ? "/api/brevo-proxy/v3/smtp/email" : "/v3/smtp/email";
        const response = await fetch(`${apiBase}${sendPath}`, {
          method: "POST",
          headers: sendHeaders,
          body: JSON.stringify({
            templateId: campaign.brevo_template_id,
            to: [{ email: lead.email, ...(lead.name ? { name: lead.name } : {}) }],
            params: {
              LEAD_ID: lead.id,
              NAME: lead.name || "",
              CTA_URL: `${process.env.MANIFEST_APP_URL || ""}/?lead=${lead.id}`,
            },
            tags: ["brevo_outreach", campaign.id, lead.id],
          }),
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body?.message || `Brevo ${response.status}`);
        await db
          .from("outreach_leads")
          .update({
            queue_status: "sent",
            sent_at: now.toISOString(),
            brevo_message_id: body?.messageId ?? null,
            batch_date: clock.date,
            batch_day: clock.day,
            batch_time_us: clock.timeUs,
          })
          .eq("id", lead.id);
        await db.from("outreach_events").insert({ lead_id: lead.id, event_type: "sent", payload: body ?? {} });
        sent++;
      } catch (sendError) {
        await db
          .from("outreach_leads")
          .update({
            queue_status: "failed",
            error_message: sendError instanceof Error ? sendError.message : "Send failed",
          })
          .eq("id", lead.id);
      }
    }

    await db.from("outreach_campaigns").update({ last_batch_at: now.toISOString() }).eq("id", campaign.id);
    results.push({ campaign: campaign.id, claimed: claimed.length, sent });
  }

  return Response.json({ results });
}

// Vercel Cron sends GET by default; accept both so manual verification via GET also works.
export const GET = POST;
