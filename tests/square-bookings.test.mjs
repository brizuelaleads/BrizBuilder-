import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parseSquareWebhook, SQUARE_SCOPES } from "../lib/square-core.ts";
import {
  bookingCustomer, bookingRange, BOOKING_SCOPES, canReadBookings,
  isBookingOnly, normalizeBooking, requestedSquareScopes, SCAN_WINDOWS,
} from "../lib/square-bookings.ts";

const selection = { locationId: "location1", since: "2026-12-01T12:00:00Z" };
const sample = {
  id: "appt_ID-123", customer_id: "cust", location_id: selection.locationId, version: 0,
  status: "ACCEPTED", source: "FIRST_PARTY_BUYER",
  created_at: "2026-12-01T12:01:00Z", updated_at: "2026-12-01T12:01:00Z",
  start_at: "2026-12-11T16:00:00-06:00",
  appointment_segments: [{ duration_minutes: 45, intermission_minutes: 15 }, { duration_minutes: 30 }],
  seller_note: "Private", customer_note: "Private", transition_time_minutes: 20,
};

test("booking-only authorization asks for reads and adding either feature preserves existing access", () => {
  const booking = requestedSquareScopes(SQUARE_SCOPES, [], "bookings");
  assert.deepEqual(booking, [...BOOKING_SCOPES, "ITEMS_READ"]);
  assert.ok(booking.every(item => item.endsWith("_READ")));
  assert.ok(isBookingOnly(booking));
  assert.equal(canReadBookings(SQUARE_SCOPES), false);
  assert.equal(canReadBookings(["APPOINTMENTS_READ"]), false);
  assert.deepEqual(requestedSquareScopes(SQUARE_SCOPES, [], "invoices"), SQUARE_SCOPES);
  for (const both of [
    requestedSquareScopes(SQUARE_SCOPES, booking, "invoices"),
    requestedSquareScopes(SQUARE_SCOPES, SQUARE_SCOPES, "bookings"),
  ]) {
    assert.equal(isBookingOnly(both), false);
    assert.ok(canReadBookings(both));
    assert.deepEqual(new Set(both), new Set([...booking, ...SQUARE_SCOPES]));
    assert.ok(both.includes("ITEMS_READ"));
    assert.equal(new Set(both).size, both.length);
  }
});

test("notifications use canonical Square IDs and retain no customer input", () => {
  function parse(type, id = sample.id + ":0", booking = sample) {
    return parseSquareWebhook(JSON.stringify({
      event_id: "event", merchant_id: "seller", type, client_id: "spoof",
      data: { id, object: { booking } },
    }));
  }
  for (const type of ["booking.created", "booking.updated"]) {
    const event = parse(type);
    assert.equal(event.bookingId, sample.id);
    assert.equal(event.invoice, null);
    assert.doesNotMatch(JSON.stringify(event), /cust|spoof|Private/);
  }
  assert.equal(parse("payment.updated").bookingId, null);
  assert.throws(() => parse("booking.created","wrong:1"));
  assert.throws(() => parse("booking.created","bad/1",{ id: "bad/1" }));
  assert.throws(() => parse("booking.updated",sample.id,null));
});

test("only new, customer-created Square bookings for the selected location qualify", () => {
  assert.deepEqual(normalizeBooking(sample, selection), {
    bookingId: sample.id, version: 0, status: "CONFIRMED", customerId: "cust",
    startsAt: "2026-12-11T22:00:00.000Z", endsAt: "2026-12-11T23:30:00.000Z",
    createdAt: "2026-12-01T12:01:00.000Z", updatedAt: "2026-12-01T12:01:00.000Z",
  });
  for (const patch of [
    { source: "FIRST_PARTY_MERCHANT" }, { source: "THIRD_PARTY_BUYER" }, { source: undefined },
    { status: "PENDING" }, { status: "DECLINED" }, { status: "COMPLETED" }, { location_id: "other" },
    { created_at: "2026-11-30T12:00:00Z" }, { start_at: "unknown" }, { version: -1 },
    { updated_at: "2025-11-30T12:00:00Z" }, { appointment_segments: [] },
    { appointment_segments: [{ duration_minutes: -10 }] },
  ]) assert.equal(normalizeBooking({ ...sample, ...patch }, selection), null);
  for (const status of ["CANCELLED_BY_CUSTOMER","CANCELLED_BY_SELLER","NO_SHOW"]) {
    assert.equal(normalizeBooking({ ...sample, status }, selection).status, status === "NO_SHOW" ? status : "CANCELED");
  }
  assert.equal(normalizeBooking({ ...sample, customer_id: undefined }, selection).customerId, null);
});

test("only matching customer contact fields reach contact lookup", () => {
  const person = { id: "cust", given_name: " Pat ", family_name: "Smith", email_address: " S@example.ORG ",
    phone_number: "+15555550101", note: "unrelated", address: "private", cards: [{}] };
  assert.equal(bookingCustomer(person,"other"), null);
  assert.deepEqual(bookingCustomer(person,"cust"), { name: "Pat Smith", phone: "+15555550101", email: "s@example.org" });
});

test("the recovery scan has contiguous month-sized windows with fixed cursor boundaries", () => {
  const day = 86400000;
  const anchor = Date.parse(selection.since);
  let previousEnd = anchor - 7 * day;
  for (let i = 0; i < SCAN_WINDOWS; i++) {
    const window = bookingRange(selection.since, i);
    assert.equal(Date.parse(window.start_at_min), previousEnd);
    previousEnd += 30 * day;
    assert.equal(Date.parse(window.start_at_max), previousEnd);
  }
  assert.equal(previousEnd, anchor + 203 * day);
  assert.throws(() => bookingRange(selection.since, SCAN_WINDOWS));
});

test("booking writes stay isolated from ads, billing, messaging and calendar edits", () => {
  const source = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
  const sync = source("db/square-booking-sync.ts");
  assert.doesNotMatch(sync, /meta-conversions|sendEmail|pushNotification|\.from\("(appointments|contacts|leads|square_invoices)"\)/);
  const store = source("db/supabase-square.ts");
  assert.match(store, /function manageSquareBookings[\s\S]*?await authorize\(user, scope, "connect"\)/);
  assert.match(store, /if \(need === "invoice" && clientId\)[\s\S]{0,180}isBookingOnly/);
  assert.match(store, /if \(!isLive\(connection\) \|\| isBookingOnly\(connection.scopes\)/);
  assert.match(source("app/CrmApp.tsx"), /view === "calendar" && data.squareAppointments/);
  assert.match(source("app/crm/OperationsViews.tsx"), /openAppointment.source !== "square"/);
});

test("Square bookings use the regular lead list and read-only Square appointments in lead details", () => {
  const source = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
  const views = source("app/crm/LeadsViews.tsx");
  assert.doesNotMatch(views, /SquareBookingList|squareBookings|No other leads/);
  assert.match(views, /useSquareBookingContact\(/);
  assert.match(views, /appointment=\{managedBySquare \? null : linkedAppointment\}/);
  assert.match(source("db/supabase-crm.ts"), /leadId: nullable\(row\.lead_id\), contactId/);
});
