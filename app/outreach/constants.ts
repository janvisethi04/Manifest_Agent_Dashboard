// Not in actions.ts ("use server") because every export of a "use server" module becomes a
// Server Action reference to Next.js — including plain constants — which breaks client-side
// use of a non-function value like this (CampaignPanel's timezone <select> got a server
// reference object instead of the real array, so `.map()` on it threw at hydration).
export const CAMPAIGN_TIMEZONES = [
  "America/New_York",
  "America/Los_Angeles",
  "Europe/London",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Australia/Sydney",
  "Asia/Singapore",
] as const;

export const BREVO_TEMPLATES = [
  { id: 420, label: "420 — Manifest Original" },
  { id: 423, label: "423 — Manifest ConverseAI Light Theme Design" },
] as const;
