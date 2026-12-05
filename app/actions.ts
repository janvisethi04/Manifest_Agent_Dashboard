"use server";

import { redirect } from "next/navigation";
import { authClient, dashboardAdminEmail } from "../lib/server";

export async function login(form: FormData) {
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
