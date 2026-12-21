import { createHash } from "node:crypto";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

export const agents = ["speech-to-speech", "stt-tts", "staging"] as const;
export type Agent = (typeof agents)[number];

// Fixed display order for the 11 priming questionnaire prompts. journey.py's `PROMPTS` is an
// unordered set (membership checks only) — this is the one place the funnel-display order lives.
export const QUESTION_ORDER = [
  "name", "start_2026", "role_or_context", "q_2026_highlight",
  "thankful_before_july", "ritual_2026", "gift_2026", "q_2027_goal",
  "q_2027_blocker", "q_priority", "roar_2027",
] as const;

export type QuestionStatus = "answered" | "skipped" | "not_reached";

export function questionStatus(
  progress: Record<string, string> | null | undefined,
  key: string,
  // questionnaire_progress is only ever written by the live per-question capture call, at the
  // moment each question is answered — a returning user whose profile already had answers
  // before that capture logic fired (or before it existed at all) has real data in the older
  // `questionnaire` jsonb column but nothing in questionnaire_progress. Without this fallback,
  // every one of their questions shows "Left Here / Not Reached" despite genuinely being answered.
  answers?: Record<string, unknown> | null,
  answersKey: string = key,
): QuestionStatus {
  const value = progress?.[key];
  if (value === "answered" || value === "skipped") return value;
  const fallbackValue = answers?.[answersKey];
  if (typeof fallbackValue === "string" && fallbackValue.trim()) return "answered";
  return "not_reached";
}

export function database() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      auth: { persistSession: false, autoRefreshToken: false },
    },
  );
}

export async function authClient() {
  const jar = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => jar.getAll(),
        setAll(items) {
          try {
            for (const { name, value, options } of items)
              jar.set(name, value, options);
          } catch {
            // Server Components cannot mutate cookies. Server Actions can.
          }
        },
      },
    },
  );
}

export function dashboardAdminEmail() {
  const email =
    process.env.DASHBOARD_ADMIN_EMAIL ||
    process.env.ADMIN_EMAILS?.split(",").find((item) => item.trim());
  return email?.trim().toLowerCase();
}

export async function currentAdmin() {
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  )
    return null;
  const { data } = await (await authClient()).auth.getUser();
  const email = dashboardAdminEmail();
  return email && data.user?.email?.toLowerCase() === email ? data.user : null;
}

// Display exclusions only. Keep participant data and agent ingestion intact.
const hiddenEmailDigests = new Set<string>();

export function hiddenParticipant(email: string) {
  const digest = createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
  return hiddenEmailDigests.has(digest);
}
