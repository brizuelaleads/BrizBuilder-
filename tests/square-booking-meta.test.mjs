import { registerHooks } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";

// Runs the real send logic against an in-memory record. Only the database,
// Square's catalog and Meta are replaced.
const stub = source => ({ shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(source) });
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "../lib/supabase/server") return stub("export const getSupabaseAdminClient = () => globalThis.fakeDb");
    if (specifier === "../lib/square") return stub("export const readCatalogObjects = async () => globalThis.catalog");
    if (specifier === "../lib/meta-conversions-store") return stub("export const dispatchMetaConversion = async input => globalThis.dispatch(input)");
    return next(specifier.startsWith(".") && !/\.[a-z]+$/.test(specifier) ? specifier + ".ts" : specifier, context);
  },
});
const { afterBookingConfirmed } = await import("../db/square-booking-meta.ts");

const bookedAt = new Date(Date.now() - 60_000).toISOString();
const since = new Date(Date.now() - 3_600_000).toISOString();
const booking = { bookingId: "appt1", status: "CONFIRMED" };
const raw = { appointment_segments: [{ service_variation_id: "VAR" }] };
const customer = { name: "Pat Example", email: "pat@example.org", phone: "+15555550101" };
const connection = { id: "conn", client_id: "biz", organization_id: "org", scopes: ["ITEMS_READ"] };

function setup({ sharing = true, status = "ok" } = {}) {
  const tables = {
    square_booking_records: { id: "r1", value_cents: null, value_currency: null, meta_status: null, booked_at: bookedAt },
    meta_conversion_credentials: { share_square_bookings: sharing, share_square_bookings_since: sharing ? since : null },
  };
  const sent = [];
  globalThis.catalog = [{ id: "VAR", type: "ITEM_VARIATION", item_variation_data: { pricing_type: "FIXED_PRICING", price_money: { amount: 9500, currency: "USD" } } }];
  globalThis.dispatch = async input => { sent.push(input); return { attempted: true, ok: status === "ok", status, detail: null }; };
  globalThis.fakeDb = { from: name => {
    const row = tables[name];
    let patch = null;
    const guards = [];
    const run = () => {
      const match = guards.every(([column, value]) => !(column in row) || column === "id" || row[column] === value);
      if (patch && match) Object.assign(row, patch);
      return { data: match ? [{ id: row.id }] : [], error: null };
    };
    const builder = {
      select: () => builder, update: value => { patch = value; return builder; }, not: () => builder,
      eq: (column, value) => { guards.push([column, value]); return builder; },
      is: (column, value) => { guards.push([column, value]); return builder; },
      maybeSingle: async () => ({ data: { ...row }, error: null }),
      then: (resolve, reject) => Promise.resolve(run()).then(resolve, reject),
    };
    return builder;
  } };
  return { record: tables.square_booking_records, sent };
}
const run = () => afterBookingConfirmed(connection, raw, booking, customer, "token");

test("a confirmed booking is priced and sent once, with email and phone only", async () => {
  const { record, sent } = setup();
  assert.equal(await run(), false);
  assert.equal(await run(), false);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].eventName, "Schedule");
  assert.deepEqual(sent[0].identity, { email: customer.email, phone: customer.phone });
  assert.deepEqual(sent[0].customData, { value: 95, currency: "USD" });
  assert.equal(record.value_cents, 9500);
  assert.equal(record.meta_status, "sent");
});

test("with sharing off the booking is priced and nothing reaches Meta", async () => {
  const { record, sent } = setup({ sharing: false });
  assert.equal(await run(), false);
  assert.equal(sent.length, 0);
  assert.equal(record.value_cents, 9500);
  assert.equal(record.meta_status, null);
});

test("an outage is retried with the same event id; a refusal is final", async () => {
  const outage = setup({ status: "error" });
  assert.equal(await run(), true);
  assert.equal(outage.record.meta_status, null);
  assert.equal(await run(), true);
  assert.equal(outage.sent[0].eventId, outage.sent[1].eventId);
  const refused = setup({ status: "rejected" });
  assert.equal(await run(), false);
  assert.equal(refused.record.meta_status, "failed");
  await run();
  assert.equal(refused.sent.length, 1);
});
