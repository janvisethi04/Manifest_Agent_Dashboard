import { timingSafeEqual } from "node:crypto";
import { database } from "../../../../lib/server";

// Brevo's transactional webhook can miss automated/MPP (mail-privacy-proxy) opens that
// never hit the real recipient's client. The aggregatedReport endpoint reports Brevo's own
// server-side totals for everything tagged "brevo_outreach", so this keeps campaign-level
// KPI tiles accurate even when the webhook under-counts. It's tag/account-level, not
// per-message, so results are stored on outreach_campaigns, not attributed to individual leads.

function authorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  const token = Buffer.from(request.headers.get("authorization") || "");
  const expected = Buffer.from(`Bearer ${secret || ""}`);
  return Boolean(secret) && token.length === expected.length && timingSafeEqual(token, expected);
}

export async function POST(request: Request) {
  if (!authorized(request)) return Response.json({ error: "Unauthorized" }, { status: 401 });

  // Brevo's authorised-IP allowlist can't be disabled and Vercel's outbound IP changes
  // dynamically, so route through the VPS's one static IP (BREVO_API_BASE) rather than
  // calling api.brevo.com directly whenever that's configured.
  const apiBase = process.env.BREVO_API_BASE || "https://api.brevo.com";
  const usingProxy = Boolean(process.env.BREVO_API_BASE);
  const headers: Record<string, string> = { accept: "application/json" };
  if (usingProxy) headers.authorization = `Bearer ${process.env.CRON_SECRET || ""}`;
  else headers["api-key"] = process.env.BREVO_API_KEY || "";
  const path = usingProxy ? "/api/brevo-proxy/v3/smtp/statistics/aggregatedReport" : "/v3/smtp/statistics/aggregatedReport";
  const response = await fetch(`${apiBase}${path}?tag=brevo_outreach`, { headers });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    return Response.json({ error: body?.message || `Brevo ${response.status}` }, { status: 502 });
  }

  const db = database();
  const now = new Date().toISOString();
  // aggregatedReport is global per the tag filter (not per-campaign), so every active/paused
  // campaign using this tag gets the same synced totals — there's no per-campaign breakdown
  // available from this endpoint.
  const { error } = await db
    .from("outreach_campaigns")
    .update({
      brevo_synced_delivered: body?.delivered ?? null,
      brevo_synced_opens: body?.uniqueOpens ?? body?.opens ?? null,
      brevo_synced_clicks: body?.uniqueClicks ?? body?.clicks ?? null,
      brevo_synced_at: now,
    })
    .not("id", "is", null);
  if (error) return Response.json({ error: "Could not store synced stats" }, { status: 503 });

  return Response.json({ ok: true, stats: body });
}

// Vercel Cron sends GET by default; accept both so manual verification via GET also works.
export const GET = POST;
