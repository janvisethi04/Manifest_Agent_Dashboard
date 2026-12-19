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
