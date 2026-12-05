"use server";

import { redirect } from "next/navigation";
import { allowedAdmin, authClient } from "../lib/server";

export async function login(form: FormData) {
  const email = String(form.get("email") || "").trim();
  const password = String(form.get("password") || "");
  if (!allowedAdmin(email) || !password) redirect("/?error=signin");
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
