"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { authClient, database, dashboardAdminEmail } from "../lib/server";

const LOGIN_RATE_LIMIT_WINDOW_SECONDS = 15 * 60;
const LOGIN_RATE_LIMIT_MAX_ATTEMPTS = 5;

async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0].trim() || h.get("x-real-ip") || "unknown").slice(0, 64);
}

/** Login attempts are recorded in Supabase (not in-memory) because Vercel serverless functions
 * don't share process memory across invocations — an in-memory counter would reset on every
 * cold start and never actually cap anything in production. */
async function loginRateLimited(ip: string): Promise<boolean> {
  const db = database();
  const cutoffIso = new Date(Date.now() - LOGIN_RATE_LIMIT_WINDOW_SECONDS * 1000).toISOString();
  await db.from("admin_login_attempts").insert({ ip });
  await db.from("admin_login_attempts").delete().lt("created_at", cutoffIso);
  const { count } = await db
    .from("admin_login_attempts")
    .select("*", { count: "exact", head: true })
    .eq("ip", ip)
    .gte("created_at", cutoffIso);
  return (count ?? 0) > LOGIN_RATE_LIMIT_MAX_ATTEMPTS;
}

export async function login(form: FormData) {
  const ip = await clientIp();
  if (await loginRateLimited(ip)) redirect("/?error=ratelimited");
  const email = dashboardAdminEmail();
  const password = String(form.get("password") || "");
  if (!email || !password || password.length > 1024) redirect("/?error=signin");
  const { error } = await (
    await authClient()
  ).auth.signInWithPassword({ email, password });
  if (error) redirect("/?error=signin");
  redirect("/");
}

export async function logout() {
  await (await authClient()).auth.signOut();
  redirect("/");
}
