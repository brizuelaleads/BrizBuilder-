import { getChatGPTUser } from "../../chatgpt-auth";
import { changeOnboarding, getOnboarding } from "../../../db/supabase-onboarding";
import { OnboardingError } from "../../../lib/onboarding-core";

export const dynamic = "force-dynamic";

const MAX_BODY = 96_000;

function json(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

function errorResponse(error: unknown) {
  if (error instanceof OnboardingError) return json({ error: error.message }, error.status);
  if (error instanceof Error && ["Forbidden", "Client not found."].includes(error.message))
    return json({ error: "Forbidden" }, 403);
  console.error("Onboarding request failed.", error);
  return json({ error: "Onboarding is temporarily unavailable. Try again." }, 503);
}

export async function GET() {
  const user = await getChatGPTUser();
  if (!user) return json({ error: "Unauthorized" }, 401);
  try {
    return json({ data: await getOnboarding(user) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return json({ error: "Unauthorized" }, 401);
  const origin = request.headers.get("origin");
  const sameOrigin = origin === null
    ? request.headers.get("sec-fetch-site") === "same-origin"
    : origin === new URL(request.url).origin;
  if (!sameOrigin) return json({ error: "Invalid request origin." }, 403);
  if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json")
    return json({ error: "Send a JSON request." }, 415);
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY)
    return json({ error: "This request is too large." }, 413);
  try {
    const body = await request.text();
    if (body.length > MAX_BODY) throw new OnboardingError("This request is too large.", 413);
    let input: unknown;
    try {
      input = JSON.parse(body);
    } catch {
      throw new OnboardingError("Send a valid request.");
    }
    if (!input || typeof input !== "object" || Array.isArray(input))
      throw new OnboardingError("Send a valid request.");
    return json({ data: await changeOnboarding(user, input as Record<string, unknown>) });
  } catch (error) {
    return errorResponse(error);
  }
}
