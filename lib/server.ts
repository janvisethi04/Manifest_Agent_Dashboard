import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

export const agents = ["speech-to-speech", "stt-tts"] as const;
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

export function allowedAdmin(email?: string) {
  return Boolean(
    email &&
    process.env.ADMIN_EMAILS?.split(",").some(
      (item) => item.trim().toLowerCase() === email.toLowerCase(),
    ),
  );
}

export async function currentAdmin() {
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  )
    return null;
  const { data } = await (await authClient()).auth.getUser();
  return allowedAdmin(data.user?.email) ? data.user : null;
}
