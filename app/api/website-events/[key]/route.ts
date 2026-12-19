import { getBackendProvider } from "../../../../db/backend";
import { getSupabaseAdminClient } from "../../../../lib/supabase/server";
import { parseWebsiteEvent } from "../../../../lib/website-events";

export const dynamic = "force-dynamic";

// Visits and Book clicks from the BrizBuilder snippet on a client's website.
// Public by nature, so it accepts only a tiny fixed vocabulary, stores no IP,
// user agent or page content, and answers the same way whether or not the
// event was kept.

type RouteContext = { params: Promise<{ key: string }> };

function headersFor(origin: string | null) {
  return {
    "Access-Control-Allow-Origin": origin ?? "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Cache-Control": "no-store",
    Vary: "Origin",
  };
}

function host(value: string) {
  return value.toLowerCase().replace(/^www\./, "");
}

async function siteFor(key: string, origin: string | null) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key)) return null;
  // A browser always names its origin on a cross-site POST. Without one, or
  // without a domain on file to compare it to, the event cannot be tied to
  // the business's own site.
  if (!origin) return null;
  if (getBackendProvider() !== "supabase") return null;
  const { data, error } = await getSupabaseAdminClient()
    .from("websites")
    .select("id,organization_id,client_id,domain,status")
    .eq("id", key)
    .maybeSingle();
  if (error || !data || data.status !== "connected" || !data.domain) return null;
  try {
    if (host(new URL(origin).hostname) !== host(String(data.domain))) return null;
  } catch {
    return null;
  }
  return data as { id: string; organization_id: string; client_id: string };
}

export async function OPTIONS(request: Request, context: RouteContext) {
  const origin = request.headers.get("origin");
  const { key } = await context.params;
  const site = await siteFor(key, origin).catch(() => null);
  return new Response(null, { status: site ? 204 : 403, headers: headersFor(origin) });
}

export async function POST(request: Request, context: RouteContext) {
  const origin = request.headers.get("origin");
  const headers = headersFor(origin);
  if (Number(request.headers.get("content-length") ?? 0) > 1024)
    return new Response(null, { status: 413, headers });
  try {
    const { key } = await context.params;
    const site = await siteFor(key, origin);
    if (!site) return new Response(null, { status: 403, headers });
    // navigator.sendBeacon posts text/plain, which needs no preflight.
    const body = (await request.text()).slice(0, 1024);
    let raw: unknown = null;
    try {
      raw = JSON.parse(body);
    } catch {
      return new Response(null, { status: 400, headers });
    }
    const event = parseWebsiteEvent(raw);
    if (!event) return new Response(null, { status: 400, headers });
    const { error } = await getSupabaseAdminClient().from("website_events").insert({
      organization_id: site.organization_id,
      client_id: site.client_id,
      website_id: site.id,
      event_type: event.type,
      visitor_id: event.visitorId,
      ad_platform: event.adPlatform,
    });
    if (error) return new Response(null, { status: 503, headers });
    return new Response(null, { status: 204, headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
