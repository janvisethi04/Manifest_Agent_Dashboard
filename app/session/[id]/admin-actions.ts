"use server";

import { revalidatePath } from "next/cache";
import { currentAdmin } from "../../../lib/server";

function agentBase() {
  return (process.env.MANIFEST_AGENT_BASE_URL || "").replace(/\/$/, "");
}

async function callAdminApi(path: string, init: RequestInit) {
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

export async function overrideBoardAffirmation(
  sessionId: string,
  profileId: string,
  affirmation: string,
) {
  const current = (await callAdminApi(
    `/api/admin/dashboard-data/${encodeURIComponent(profileId)}?call_id=${encodeURIComponent(sessionId)}`,
    { method: "GET" },
  )) as { board_data?: Record<string, unknown> };
  const board_data = { ...(current.board_data || {}), affirmation };
  await callAdminApi(`/api/admin/board/${encodeURIComponent(profileId)}`, {
    method: "PUT",
    body: JSON.stringify({ call_id: sessionId, board_data }),
  });
  revalidatePath(`/session/${sessionId}`);
}

export async function overrideBoardPng(sessionId: string, profileId: string, file: File) {
  if (file.size > 6_000_000) throw new Error("Image is too large (max 6MB).");
  const base64 = Buffer.from(await file.arrayBuffer()).toString("base64");
  await callAdminApi(`/api/admin/board/${encodeURIComponent(profileId)}`, {
    method: "PUT",
    body: JSON.stringify({ call_id: sessionId, png_base64: base64 }),
  });
  revalidatePath(`/session/${sessionId}`);
}

export async function clearBoardOverride(sessionId: string, profileId: string) {
  await callAdminApi(
    `/api/admin/board/${encodeURIComponent(profileId)}?call_id=${encodeURIComponent(sessionId)}`,
    { method: "DELETE" },
  );
  revalidatePath(`/session/${sessionId}`);
}

export async function addAdminPractice(
  sessionId: string,
  profileId: string,
  title: string,
  duration: string,
) {
  await callAdminApi(`/api/admin/practice/${encodeURIComponent(profileId)}`, {
    method: "POST",
    body: JSON.stringify({ title, duration }),
  });
  revalidatePath(`/session/${sessionId}`);
}

export async function addAdminRecommendation(
  sessionId: string,
  profileId: string,
  title: string,
  url: string,
  whyItFits: string,
) {
  await callAdminApi(`/api/admin/recommendations/${encodeURIComponent(profileId)}`, {
    method: "POST",
    body: JSON.stringify({ title, url, why_it_fits: whyItFits }),
  });
  revalidatePath(`/session/${sessionId}`);
}
