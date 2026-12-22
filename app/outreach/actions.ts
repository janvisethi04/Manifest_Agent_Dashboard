"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { currentAdmin, database } from "../../lib/server";
import { CAMPAIGN_TIMEZONES } from "./constants";

async function requireAdmin() {
  if (!(await currentAdmin())) throw new Error("Unauthorized");
}

const rowSchema = z.object({
  email: z.email().max(254).transform((value) => value.toLowerCase().trim()),
  name: z.string().max(200).optional(),
  csv_row_data: z.record(z.string(), z.string()).default({}),
});

export async function createCampaign(formData: FormData) {
  await requireAdmin();
  const name = String(formData.get("name") || "").trim().slice(0, 200);
  const templateId = Number.parseInt(String(formData.get("templateId") || ""), 10);
  const timezone = String(formData.get("timezone") || "");
  const windowStartHour = Number.parseInt(String(formData.get("windowStartHour") || "8"), 10);
  const windowEndHour = Number.parseInt(String(formData.get("windowEndHour") || "12"), 10);
  const startDateRaw = String(formData.get("startDate") || "").trim();
  const startDate = startDateRaw ? startDateRaw : null;
  if (startDate && !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    throw new Error("Start date must be YYYY-MM-DD");
  }
  if (!name || !Number.isFinite(templateId)) throw new Error("Name and Brevo template ID are required");
  if (!CAMPAIGN_TIMEZONES.includes(timezone as (typeof CAMPAIGN_TIMEZONES)[number])) {
    throw new Error("Choose a valid timezone");
  }
  if (
    !Number.isInteger(windowStartHour) || !Number.isInteger(windowEndHour) ||
    windowStartHour < 0 || windowStartHour > 23 || windowEndHour < 1 || windowEndHour > 24 ||
    windowStartHour >= windowEndHour
  ) {
    throw new Error("Send window must be two hours (0-24) with start before end");
  }
  const { error } = await database()
    .from("outreach_campaigns")
    .insert({
      name, brevo_template_id: templateId, timezone,
      window_start_hour: windowStartHour, window_end_hour: windowEndHour,
      ...(startDate ? { start_date: startDate } : {}),
    });
  if (error) throw new Error("Could not create campaign");
  revalidatePath("/outreach");
}

// Bypasses the window/interval gates for this one campaign via tick's ?force= param, so a
// freshly-created test campaign can be verified immediately instead of waiting for its real
// send window. Calls the route in-process (same origin, server-side) rather than duplicating
// its claim+send logic here.
export async function sendTestNow(campaignId: string) {
  await requireAdmin();
  if (!z.uuid().safeParse(campaignId).success) throw new Error("Invalid campaign");
  const base = process.env.MANIFEST_DASHBOARD_URL || process.env.VERCEL_URL
    ? `https://${process.env.MANIFEST_DASHBOARD_URL || process.env.VERCEL_URL}`
    : "http://localhost:3000";
  const response = await fetch(`${base}/api/outreach/tick?force=${campaignId}`, {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.CRON_SECRET || ""}` },
    cache: "no-store",
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body?.error || `Tick failed (${response.status})`);
  revalidatePath("/outreach");
  const result = body?.results?.find((r: { campaign: string }) => r.campaign === campaignId);
  return result ?? { campaign: campaignId, skipped: "no_pending_leads" };
}

export async function setCampaignStatus(campaignId: string, status: "active" | "paused") {
  await requireAdmin();
  if (!z.uuid().safeParse(campaignId).success) throw new Error("Invalid campaign");
  const { error } = await database()
    .from("outreach_campaigns")
    .update({ status })
    .eq("id", campaignId);
  if (error) throw new Error("Could not update campaign");
  revalidatePath("/outreach");
}

export async function importLeads(campaignId: string, rows: { email: string; name?: string; csv_row_data?: Record<string, string> }[]) {
  await requireAdmin();
  if (!z.uuid().safeParse(campaignId).success) throw new Error("Invalid campaign");
  const parsed = rows
    .map((row) => rowSchema.safeParse(row))
    .filter((result) => result.success)
    .map((result) => result.data);
  const seen = new Set<string>();
  const deduped = parsed.filter((row) => {
    const key = row.email.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (!deduped.length) return { imported: 0, skipped: rows.length };

  const { error, count } = await database()
    .from("outreach_leads")
    .upsert(
      deduped.map((row) => ({
        campaign_id: campaignId,
        email: row.email,
        name: row.name || null,
        csv_row_data: row.csv_row_data,
      })),
      { onConflict: "campaign_id,email", ignoreDuplicates: true, count: "exact" },
      // Relies on the plain unique(campaign_id, email) constraint added in migration 010.
    );
  if (error) throw new Error("Could not import leads");
  revalidatePath("/outreach");
  return { imported: count ?? deduped.length, skipped: rows.length - deduped.length };
}
