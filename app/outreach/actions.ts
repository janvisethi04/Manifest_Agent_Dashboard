"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { currentAdmin, database } from "../../lib/server";

async function requireAdmin() {
  if (!(await currentAdmin())) throw new Error("Unauthorized");
}

// Matches the options in CampaignPanel's timezone <select> — each campaign's CSV sends
// within its own local 8 AM-12 PM window, so this is intentionally not just US zones.
export const CAMPAIGN_TIMEZONES = [
  "America/New_York",
  "America/Los_Angeles",
  "Europe/London",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Australia/Sydney",
  "Asia/Singapore",
] as const;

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
  if (!name || !Number.isFinite(templateId)) throw new Error("Name and Brevo template ID are required");
  if (!CAMPAIGN_TIMEZONES.includes(timezone as (typeof CAMPAIGN_TIMEZONES)[number])) {
    throw new Error("Choose a valid timezone");
  }
  const { error } = await database()
    .from("outreach_campaigns")
    .insert({ name, brevo_template_id: templateId, timezone });
  if (error) throw new Error("Could not create campaign");
  revalidatePath("/outreach");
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
