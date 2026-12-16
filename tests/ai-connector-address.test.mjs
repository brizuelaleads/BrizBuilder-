import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// Runs the real connector config the way the production Worker does: built in
// production mode, with no origin overrides configured.
process.env.NODE_ENV = "production";
delete process.env.BRIZBUILDER_PUBLIC_ORIGIN;
delete process.env.BRIZBUILDER_AI_CONNECTOR_ORIGIN;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "cloudflare:workers") {
      return {
        url: "data:text/javascript,export const env = {};",
        shortCircuit: true,
      };
    }
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (!specifier.startsWith(".")) throw error;
      return nextResolve(`${specifier}.ts`, context);
    }
  },
});

const config = await import("../lib/ai-connector/config.ts");
const { default: gateway, gatewayConfig } = await import(
  "../ai-gateway/src/index.ts"
);

test("the AI tab hands out the live brizbuilder.com connector address", () => {
  assert.equal(
    config.getAiConnectorRuntime().endpoint,
    "https://brizbuilder.com/mcp",
  );
});

test("the address people paste is the exact resource sign-in is bound to", () => {
  // OAuth clients compare these literally. If they drift apart, connecting
  // fails even though the address itself responds.
  assert.equal(config.AI_CONNECTOR_ENDPOINT, config.AI_CONNECTOR_RESOURCE);
  assert.equal(config.AI_CONNECTOR_ISSUER, "https://brizbuilder.com");
});

test("the older workers.dev address still signs in against the live app", async () => {
  const source = new URL(`${gatewayConfig.publicOrigin}/oauth/authorize`);
  source.searchParams.set("resource", gatewayConfig.publicResource);
  const response = await gateway.fetch(new Request(source), {});
  const location = new URL(response.headers.get("location"));
  assert.equal(
    location.searchParams.get("resource"),
    config.AI_CONNECTOR_RESOURCE,
  );
});
