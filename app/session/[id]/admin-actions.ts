"use server";

import { revalidatePath } from "next/cache";
import { currentAdmin } from "../../../lib/server";

function agentBase() {
  return (process.env.MANIFEST_AGENT_BASE_URL || "").replace(/\/$/, "");
}

async function callAdminApi(path: string, init: RequestInit = {}) {
  if (!(await currentAdmin())) throw new Error("Not authorized");
  const base = agentBase();
  const key = process.env.MANIFEST_ADMIN_API_KEY;
  if (!base || !key) throw new Error("Admin API is not configured (missing env vars).");
  const response = await fetch(base + path, {
    ...init,
    headers: { ...init.headers, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    cache: "no-store",
  });
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`Admin API ${path} failed (${response.status}): ${body.slice(0, 300)}`);
  }
  return response.json().catch(() => ({}));
}

/** The Admin Dashboard only knows a user by email + the voice call's UUID (sessionId).
 * Manifest_Agent's real internal profile_id is derived from a browser cookie token
 * ("visit_" + sha256(token)) — a completely different id, so email can never be used
 * directly as profile_id. This always resolves the real one via the call_id instead. */
async function resolveProfileId(sessionId: string): Promise<string> {
  const data = (await callAdminApi(`/api/admin/resolve/${encodeURIComponent(sessionId)}`)) as {
    profile_id?: string;
  };
  if (!data.profile_id) throw new Error("Could not resolve this session to a profile.");
  return data.profile_id;
}

export async function overrideBoardAffirmation(sessionId: string, affirmation: string) {
  const profileId = await resolveProfileId(sessionId);
  const current = (await callAdminApi(
    `/api/admin/dashboard-data/${encodeURIComponent(profileId)}?call_id=${encodeURIComponent(sessionId)}`,
  )) as { board_data?: Record<string, unknown> };
  const board_data = { ...(current.board_data || {}), affirmation };
  await callAdminApi(`/api/admin/board/${encodeURIComponent(profileId)}`, {
    method: "PUT",
    body: JSON.stringify({ call_id: sessionId, board_data }),
  });
  revalidatePath(`/session/${sessionId}`);
}

export type BoardContentPatch = {
  characterName: string;
  movieScene: string;
  groundingStory: string;
  mantra: string;
  ritual: string;
  gift: string;
  iamLines: string[];
  lettingGo: string[];
  dynamicSections: { heading: string; content: string }[];
};

/** Most of the board's visible text does NOT live at the top level of board_data — the live
 * renderer (miro_board.py's _poster_payload) reads mantra/ritual/gift/iam_lines/letting_go from
 * board_data.editorial.*, while character_name/grounding_story/movie_scene/affirmation are
 * top-level. Getting this split wrong means a saved override silently never shows on the board.
 * character_name only renders at all when editorial.identity_confirmed is true, so this sets
 * that flag based on whether a name was actually given. */
export async function overrideBoardContent(sessionId: string, patch: BoardContentPatch) {
  const profileId = await resolveProfileId(sessionId);
  const current = (await callAdminApi(
    `/api/admin/dashboard-data/${encodeURIComponent(profileId)}?call_id=${encodeURIComponent(sessionId)}`,
  )) as { board_data?: Record<string, unknown> };
  const board_data: Record<string, unknown> = { ...(current.board_data || {}) };
  const editorial = { ...((board_data.editorial as Record<string, unknown>) || {}) };
  board_data.character_name = patch.characterName;
  editorial.identity_confirmed = Boolean(patch.characterName.trim());
  board_data.movie_scene = patch.movieScene;
  board_data.grounding_story = patch.groundingStory;
  editorial.mantra = patch.mantra;
  editorial.ritual = patch.ritual;
  editorial.gift = patch.gift;
  editorial.iam_lines = patch.iamLines.filter((line) => line.trim());
  editorial.letting_go = patch.lettingGo.filter((item) => item.trim());
  board_data.dynamic_sections = patch.dynamicSections.filter(
    (section) => section.heading.trim() && section.content.trim(),
  );
  board_data.editorial = editorial;
  await callAdminApi(`/api/admin/board/${encodeURIComponent(profileId)}`, {
    method: "PUT",
    body: JSON.stringify({ call_id: sessionId, board_data }),
  });
  revalidatePath(`/session/${sessionId}`);
}

export async function overrideBoardPng(sessionId: string, file: File) {
  if (file.size > 6_000_000) throw new Error("Image is too large (max 6MB).");
  const profileId = await resolveProfileId(sessionId);
  const base64 = Buffer.from(await file.arrayBuffer()).toString("base64");
  await callAdminApi(`/api/admin/board/${encodeURIComponent(profileId)}`, {
    method: "PUT",
    body: JSON.stringify({ call_id: sessionId, png_base64: base64 }),
  });
  revalidatePath(`/session/${sessionId}`);
}

export async function clearBoardOverride(sessionId: string) {
  const profileId = await resolveProfileId(sessionId);
  await callAdminApi(
    `/api/admin/board/${encodeURIComponent(profileId)}?call_id=${encodeURIComponent(sessionId)}`,
    { method: "DELETE" },
  );
  revalidatePath(`/session/${sessionId}`);
}

export async function addAdminPractice(sessionId: string, title: string, duration: string) {
  const profileId = await resolveProfileId(sessionId);
  await callAdminApi(`/api/admin/practice/${encodeURIComponent(profileId)}`, {
    method: "POST",
    body: JSON.stringify({ title, duration }),
  });
  revalidatePath(`/session/${sessionId}`);
}

export async function addAdminRecommendation(
  sessionId: string,
  title: string,
  url: string,
  whyItFits: string,
) {
  const profileId = await resolveProfileId(sessionId);
  await callAdminApi(`/api/admin/recommendations/${encodeURIComponent(profileId)}`, {
    method: "POST",
    body: JSON.stringify({ title, url, why_it_fits: whyItFits }),
  });
  revalidatePath(`/session/${sessionId}`);
}

export async function deleteAdminPractice(sessionId: string, itemId: string) {
  const profileId = await resolveProfileId(sessionId);
  await callAdminApi(
    `/api/admin/practice/${encodeURIComponent(profileId)}/${encodeURIComponent(itemId)}`,
    { method: "DELETE" },
  );
  revalidatePath(`/session/${sessionId}`);
}

export async function deleteAdminRecommendation(sessionId: string, recoKey: string) {
  const profileId = await resolveProfileId(sessionId);
  await callAdminApi(
    `/api/admin/recommendations/${encodeURIComponent(profileId)}/${encodeURIComponent(recoKey)}`,
    { method: "DELETE" },
  );
  revalidatePath(`/session/${sessionId}`);
}

export type AdminDashboardSnapshot = {
  board_data: {
    affirmation?: string;
    character_name?: string;
    movie_scene?: string;
    grounding_story?: string;
    editorial?: {
      mantra?: string;
      ritual?: string;
      gift?: string;
      iam_lines?: string[];
      letting_go?: string[];
      identity_confirmed?: boolean;
    };
    dynamic_sections?: { heading: string; content: string }[];
    recommendations?: { id: string; reco_key: string; title: string; url: string; why_it_fits: string }[];
  };
  daily_practice: { id: string; title: string; detail?: string; kind?: string }[];
  has_affirmation_override: boolean;
  has_image_override: boolean;
};

/** Snapshot of what currently exists for this session, loaded before showing any edit form —
 * without this the panel is just a blind "add" box with no sense of current state. */
export async function getAdminDashboardData(sessionId: string): Promise<AdminDashboardSnapshot> {
  const profileId = await resolveProfileId(sessionId);
  return (await callAdminApi(
    `/api/admin/dashboard-data/${encodeURIComponent(profileId)}?call_id=${encodeURIComponent(sessionId)}`,
  )) as AdminDashboardSnapshot;
}
