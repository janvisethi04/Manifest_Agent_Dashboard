import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

export const agents = ["speech-to-speech", "stt-tts", "staging"] as const;
export type Agent = (typeof agents)[number];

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
