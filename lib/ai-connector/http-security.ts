import { isAllowedOAuthRedirectUri } from "./oauth-policy.ts";

export const AI_CONSENT_SECURITY_HEADERS = Object.freeze({
  "Cache-Control": "no-store",
  "Content-Security-Policy":
    "frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
});

// Browsers apply form-action to the redirect that follows a form submit, so
// the approve button can only return to the AI app if its origin is listed.
function approvalReturnOrigin(redirectUri: unknown): string | null {
  if (!isAllowedOAuthRedirectUri(redirectUri)) return null;
  const { hostname, origin } = new URL(redirectUri);
  return /^[a-z0-9.-]+$/.test(hostname) ? origin : null;
}

export function applyAiConsentSecurityHeaders<T extends Response>(
  response: T,
  redirectUri?: string | null,
): T {
  for (const [name, value] of Object.entries(AI_CONSENT_SECURITY_HEADERS)) {
    response.headers.set(name, value);
  }
  const returnOrigin = approvalReturnOrigin(redirectUri);
  if (returnOrigin) {
    response.headers.set(
      "Content-Security-Policy",
      `${AI_CONSENT_SECURITY_HEADERS["Content-Security-Policy"]} ${returnOrigin}`,
    );
  }
  return response;
}
