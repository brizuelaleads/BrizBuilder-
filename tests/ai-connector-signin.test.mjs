import assert from "node:assert/strict";
import test from "node:test";

import { applyAiConsentSecurityHeaders } from "../lib/ai-connector/http-security.ts";
import { isAllowedOAuthRedirectUri } from "../lib/ai-connector/oauth-policy.ts";

const formAction = (redirectUri) =>
  applyAiConsentSecurityHeaders(new Response(), redirectUri)
    .headers.get("content-security-policy")
    .match(/form-action ([^;]+)/)[1];

test("web and desktop AI apps can register their return address", () => {
  for (const uri of [
    "https://claude.ai/api/mcp/auth_callback",
    "https://chatgpt.com/connector/oauth/callback",
    "http://localhost:3118/callback",
    "http://127.0.0.1:54545/callback",
  ]) {
    assert.equal(isAllowedOAuthRedirectUri(uri), true, uri);
  }
});

test("return addresses that could leak an approval are refused", () => {
  for (const uri of [
    "http://example.com/callback",
    "http://localhost.evil.example/callback",
    "http://127.0.0.1.evil.example/callback",
    "http://localhost@evil.example/callback",
    "https://user:pass@example.com/callback",
    "https://example.com/callback#fragment",
    "javascript:alert(1)",
    "myapp://callback",
    " https://example.com/callback",
    `https://example.com/${"a".repeat(2_048)}`,
    "not a url",
    undefined,
  ]) {
    assert.equal(isAllowedOAuthRedirectUri(uri), false, String(uri));
  }
});

test("the approve button may return only to the requesting AI app", () => {
  // Chrome applies form-action to the redirect that follows the submit, so
  // 'self' alone silently stops every approval.
  assert.equal(
    formAction("https://claude.ai/api/mcp/auth_callback"),
    "'self' https://claude.ai",
  );
  assert.equal(
    formAction("http://localhost:3118/callback"),
    "'self' http://localhost:3118",
  );
});

test("an unusable return address never widens the approval page policy", () => {
  for (const uri of [
    undefined,
    null,
    "http://example.com/cb",
    "https://example.com;script-src *",
    "https://*/cb",
  ]) {
    assert.equal(formAction(uri), "'self'", String(uri));
  }
});
