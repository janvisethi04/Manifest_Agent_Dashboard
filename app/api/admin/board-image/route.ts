import { currentAdmin } from "../../../../lib/server";

/** Server-side proxy to Manifest_Agent's bearer-key-protected board-image endpoint, so
 * MANIFEST_ADMIN_API_KEY never reaches the browser — the admin session page's <img> just
 * points at this route with call_id (the voice call's UUID, the one id both systems share).
 * profile_id is resolved server-side via /api/admin/resolve/{call_id} rather than trusted
 * from the client, since the real profile_id is a different id space than the participant's
 * email and must always come from Manifest_Agent itself. */
export async function GET(request: Request) {
  if (!(await currentAdmin())) return new Response("Unauthorized", { status: 401 });
  const { searchParams } = new URL(request.url);
  const callId = searchParams.get("call_id");
  if (!callId) return new Response("Missing call_id", { status: 400 });

  const base = (process.env.MANIFEST_AGENT_BASE_URL || "").replace(/\/$/, "");
  const key = process.env.MANIFEST_ADMIN_API_KEY;
  if (!base || !key) return new Response("Admin API is not configured.", { status: 503 });

  const resolveResponse = await fetch(`${base}/api/admin/resolve/${encodeURIComponent(callId)}`, {
    headers: { Authorization: `Bearer ${key}` },
    cache: "no-store",
  });
  if (!resolveResponse.ok) {
    return new Response("Could not resolve this session to a profile.", { status: resolveResponse.status });
  }
  const { profile_id: profileId } = (await resolveResponse.json()) as { profile_id: string };

  const upstreamUrl = new URL(`${base}/api/admin/board-image/${encodeURIComponent(profileId)}`);
  upstreamUrl.searchParams.set("call_id", callId);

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
