import { currentAdmin } from "../../../../lib/server";

/** Server-side proxy to Manifest_Agent's bearer-key-protected board-image endpoint, so
 * MANIFEST_ADMIN_API_KEY never reaches the browser — the admin session page's <img> just
 * points at this route with profile_id/call_id as query params. */
export async function GET(request: Request) {
  if (!(await currentAdmin())) return new Response("Unauthorized", { status: 401 });
  const { searchParams } = new URL(request.url);
  const profileId = searchParams.get("profile_id");
  const callId = searchParams.get("call_id");
  if (!profileId) return new Response("Missing profile_id", { status: 400 });

  const base = (process.env.MANIFEST_AGENT_BASE_URL || "").replace(/\/$/, "");
  const key = process.env.MANIFEST_ADMIN_API_KEY;
  if (!base || !key) return new Response("Admin API is not configured.", { status: 503 });

  const upstreamUrl = new URL(`${base}/api/admin/board-image/${encodeURIComponent(profileId)}`);
  if (callId) upstreamUrl.searchParams.set("call_id", callId);

  const upstream = await fetch(upstreamUrl, {
    headers: { Authorization: `Bearer ${key}` },
    cache: "no-store",
  });
  if (!upstream.ok) {
    const detail = await upstream.text().catch(() => "");
    return new Response(detail || "Board is not available.", { status: upstream.status });
  }
  return new Response(upstream.body, {
    status: 200,
    headers: { "Content-Type": "image/png", "Cache-Control": "no-store" },
  });
}
