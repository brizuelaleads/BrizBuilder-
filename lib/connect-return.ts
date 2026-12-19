// Remembers that a provider sign-in was started from Onboarding, so the person
// lands back on the step they were doing. Only this one fixed destination can
// be asked for; nothing from the request is ever used as an address.
const COOKIE = "bb_connect_return";
const PATH = "/api/integrations";

export function startedFromOnboarding(request: Request) {
  return new URL(request.url).searchParams.get("return") === "onboarding";
}

export function returnsToOnboarding(request: Request) {
  return (request.headers.get("cookie") ?? "")
    .split(";")
    .some((part) => part.trim() === `${COOKIE}=onboarding`);
}

function cookie(request: Request, value: string, maxAge: number) {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${COOKIE}=${value}; Path=${PATH}; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure}`;
}

/** Set on every connect, so an abandoned onboarding attempt cannot leak into a later one. */
export function withReturn(request: Request, response: Response) {
  response.headers.append(
    "Set-Cookie",
    startedFromOnboarding(request) ? cookie(request, "onboarding", 900) : cookie(request, "", 0),
  );
  return response;
}

export function clearReturn(request: Request, response: Response) {
  response.headers.append("Set-Cookie", cookie(request, "", 0));
  return response;
}
