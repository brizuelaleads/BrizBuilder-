import { registerHooks } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { BOOKING_SCOPES } from "../lib/square-bookings.ts";

// Use the production Supabase query builder and Square HTTP adapter. Only the
// two network boundaries are replaced. Never read a developer's environment.
const stub = source => ({ shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(source) });
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "../lib/supabase/server")
      return stub("export const getSupabaseAdminClient = () => globalThis.bookingTestClient");
    if (specifier === "./supabase/env")
      return stub("export const readRuntimeValue = key => key === 'SQUARE_ENVIRONMENT' ? 'sandbox' : 'test'");
    try { return nextResolve(specifier, context); } catch (error) {
      if (!specifier.startsWith(".")) throw error;
      return nextResolve(specifier + ".ts", context);
    }
  },
});
const { checkSquareGrant, buildSquareAuthorizationUrl } = await import("../lib/square.ts");
const { configureBookings, drainBookingQueue, scanBookingWindows } = await import("../db/square-booking-sync.ts");

const token = async () => "test-token";
const location = { id: "shop", name: "Test studio" };
const c = {
  id: "conn", environment: "sandbox", client_id: "business", organization_id: "org",
  merchant_id: "seller", connected_at: "2026-01-01T00:00:00Z", booking_since: null,
  booking_paused: true, scopes: BOOKING_SCOPES,
};
const active = {
  ...c, booking_location_id: "shop", booking_since: c.connected_at, booking_paused: false,
  booking_anchor: c.connected_at, booking_window: 0, booking_next_scan: c.connected_at,
};
const booking = {
  id: "appt", source: "FIRST_PARTY_BUYER", status: "ACCEPTED", location_id: "shop", customer_id: "buyer",
  created_at: "2026-01-02T10:00:00Z", updated_at: "2026-01-02T10:01:00Z", start_at: "2026-01-04T10:00:00Z",
  version: 1, appointment_segments: [{ duration_minutes: 20 }], seller_note: "private",
};

function setup(t, { jobs = [], customerStatus = 200, record = booking, connection = active, cursor = null } = {}) {
  const writes = [];
  const calls = [];
  globalThis.bookingTestClient = createClient("https://bookings.test", "test-key", {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { fetch: async (url, init) => {
      const { pathname, searchParams } = new URL(url);
      const path = pathname.replace("/rest/v1/", "");
      if (init.method === "GET" && path === "square_connections") return Response.json([connection]);
      if (path === "rpc/claim_square_bookings") return Response.json(jobs);
      if (init.method === "PATCH" || init.method === "POST") {
        writes.push({ path, searchParams, body: JSON.parse(init.body) });
        return Response.json(path.startsWith("rpc/") ? true : { id: c.id });
      }
      throw new Error("Unexpected database call");
    } },
  });
  t.after(() => { delete globalThis.bookingTestClient; });
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const url = new URL(input);
    assert.equal(url.hostname, "connect.squareupsandbox.com");
    assert.equal(init.headers.Authorization, "Bearer test-token");
    calls.push(url);
    if (url.pathname === "/oauth2/token/status" && init.method === "POST")
      return Response.json({ merchant_id: "seller", scopes: BOOKING_SCOPES });
    assert.equal(init.method, "GET");
    switch (url.pathname) {
      case "/v2/locations": return Response.json({ locations: [
        { ...location, status: "ACTIVE" }, { id: "closed", status: "INACTIVE" },
      ] });
      case "/v2/bookings": return Response.json({ bookings: [record, { ...record, source: "FIRST_PARTY_MERCHANT" }], cursor });
      case "/v2/bookings/appt": return Response.json({ booking: record });
      case "/v2/customers/buyer": return Response.json({ customer: {
        id: "buyer", given_name: "Pat", email_address: "pat@example.org", note: "private",
      } }, { status: customerStatus });
      default: throw new Error("Unexpected Square call");
    }
  });
  return { writes, calls };
}

test("Square connection, location preview and activation are read-only and require approval", async t => {
  const { writes, calls } = setup(t);
  const url = new URL(buildSquareAuthorizationUrl("test", BOOKING_SCOPES));
  assert.deepEqual(url.searchParams.get("scope").split(" "), BOOKING_SCOPES);
  await checkSquareGrant("test-token","seller",[...BOOKING_SCOPES]);
  await assert.rejects(checkSquareGrant("test-token","other",[...BOOKING_SCOPES]));
  await assert.rejects(checkSquareGrant("test-token","seller",["INVOICES_WRITE"]));
  assert.deepEqual(await configureBookings(c, { action: "booking_locations" }, token), { locations: [location] });
  const preview = await configureBookings(c, { action: "booking_preview", locationId: location.id }, token);
  assert.deepEqual(preview, { preview: { location, exampleCount: 1, more: false } });
  assert.equal(calls.at(-1).searchParams.get("location_id"), "shop");
  const action = "booking_activate";
  await assert.rejects(configureBookings(c, { action, locationId: "closed", approved: true }, token));
  await assert.rejects(configureBookings(c, { action, locationId: "shop" }, token));
  assert.equal(writes.length, 0);
  await configureBookings(c, { action, locationId: "shop", approved: true }, token);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].body.booking_location_id, "shop");
  assert.equal(writes[0].body.booking_paused, false);
  assert.equal(writes[0].searchParams.get("client_id"), "eq.business");
  assert.equal(writes[0].searchParams.get("booking_since"), "is.null");
  assert.doesNotMatch(JSON.stringify(writes), /buyer|private|test-token/);
});

const jobs = [{ event_id: "event", connection_id: c.id, booking_id: "appt", lease: "lease", attempts: 1 }];

test("the worker reads the current booking, saves only the projection and finishes the leased receipt", async t => {
  const { writes, calls } = setup(t, { jobs });
  await drainBookingQueue(token);
  assert.deepEqual(calls.map(u => u.pathname), ["/v2/bookings/appt","/v2/customers/buyer"]);
  assert.deepEqual(writes.map(w => w.path), ["rpc/save_square_booking","square_booking_jobs"]);
  assert.equal(writes[0].body.p_customer.name,"Pat");
  assert.equal(writes[0].body.p_booking.bookingId, "appt");
  assert.equal(writes[1].searchParams.get("lease"), "eq.lease");
  assert.ok(writes[1].body.finished_at);
  assert.doesNotMatch(JSON.stringify(writes), /private|test-token/);
});

test("the worker saves a confirmation and schedules retry when Square customer lookup is down", async t => {
  const { writes } = setup(t, { jobs, customerStatus: 503 });
  await drainBookingQueue(token);
  assert.equal(writes[0].body.p_customer, null);
  assert.equal(writes[0].body.p_booking.status, "CONFIRMED");
  assert.ok(writes[1].body.due_at);
  assert.equal(writes[1].body.finished_at, undefined);
});

test("the worker does not read customer data or store appointments at another location", async t => {
  const { writes, calls } = setup(t, { jobs, record: { ...booking, location_id: "elsewhere" } });
  await drainBookingQueue(token);
  assert.equal(calls.length, 1);
  assert.deepEqual(writes.map(w => w.path), ["square_booking_jobs"]);
  assert.ok(writes[0].body.finished_at);
});

test("recovery scans pin the dates across pages and enqueue only eligible IDs and versions", async t => {
  const { writes, calls } = setup(t, { cursor: "next", connection: { ...active, booking_cursor: "previous" } });
  await scanBookingWindows(token);
  assert.equal(calls[0].searchParams.get("cursor"), "previous");
  assert.equal(calls[0].searchParams.get("start_at_min"), "2025-12-25T00:00:00.000Z");
  assert.deepEqual(writes[0].body.p_page, [{ id: "appt", version: 1 }]);
  assert.equal(writes[1].body.booking_cursor, "next");
  assert.equal(writes[1].body.booking_window, 0);
  assert.equal(writes[1].body.booking_anchor, active.booking_anchor);
});
