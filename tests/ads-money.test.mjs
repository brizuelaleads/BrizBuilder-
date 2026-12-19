import test from "node:test";
import assert from "node:assert/strict";
import { buildAdsMoney } from "../lib/ads-money.ts";

const now = Date.parse("2026-12-19T12:00:00Z");
const base = { leads: [], appointments: [], spend: [], spendKnown: false, rangeStart: "2026-11-19", now };
const won = (over = {}) => ({ id: "a", status: "WON", finalRevenueCents: 20_000, createdAt: "2026-12-10T15:00:00Z", ...over });
const booking = (over = {}) => ({ source: "square", leadId: null, status: "CONFIRMED", bookedAt: "2026-12-11T15:00:00Z", valueCents: 9_000, ...over });

test("revenue is won jobs plus priced online bookings, less ad spend", () => {
  const money = buildAdsMoney({
    ...base, leads: [won()], appointments: [booking()], spend: [{ date: "2026-12-10", cents: 5_000 }], spendKnown: true,
  });
  assert.equal(money.revenueCents, 29_000);
  assert.equal(money.spendCents, 5_000);
  assert.equal(money.leftCents, 24_000);
  assert.equal(money.points.length, 31);
  // The chart adds up to the headline.
  assert.equal(money.points.reduce((sum, p) => sum + p.wonCents + p.bookedCents, 0), 29_000);
  assert.equal(money.points.reduce((sum, p) => sum + p.spendCents, 0), 5_000);
});

test("a booking whose lead is already a won job is not counted twice", () => {
  const money = buildAdsMoney({ ...base, leads: [won()], appointments: [booking({ leadId: "a" }), booking({ leadId: "b" })] });
  assert.equal(money.revenueCents, 29_000);
  assert.equal(money.bookings, 1);
});

test("canceled, no-show, hand-entered, open and out-of-range sales stay out", () => {
  const money = buildAdsMoney({
    ...base,
    leads: [won({ status: "CONTACTED" }), won({ createdAt: "2026-10-01T00:00:00Z" })],
    appointments: [
      booking({ status: "CANCELED" }), booking({ status: "NO_SHOW" }), booking({ source: undefined }),
      booking({ bookedAt: "2026-10-01T00:00:00Z" }),
    ],
  });
  assert.equal(money.revenueCents, null);
});

test("with nothing to add up a figure is unknown, not zero", () => {
  const empty = buildAdsMoney({ ...base, appointments: [booking({ valueCents: null })] });
  assert.equal(empty.revenueCents, null);
  assert.equal(empty.spendCents, null);
  assert.equal(empty.leftCents, null);
  assert.equal(empty.unpricedBookings, 1);
  // Revenue alone does not say what was left after ads nobody recorded.
  assert.equal(buildAdsMoney({ ...base, leads: [won()] }).leftCents, null);
});

test("long ranges group into weeks without losing a day", () => {
  const money = buildAdsMoney({
    ...base, rangeStart: "2026-09-20", leads: [won({ createdAt: "2026-09-20T01:00:00Z" }), won({ id: "b", createdAt: "2026-12-19T11:00:00Z" })],
  });
  assert.equal(money.byWeek, true);
  assert.equal(money.points[0].from, "2026-09-20");
  assert.equal(money.points.at(-1).to, "2026-12-19");
  assert.equal(money.points.reduce((sum, p) => sum + p.wonCents, 0), 40_000);
});

const invoice = (over = {}) => ({ recipientId: "c1", status: "paid", paidCents: 20_000, paidAt: "2026-12-15T15:00:00Z", createdAt: "2026-12-12T15:00:00Z", ...over });

test("a paid invoice replaces the won job it was for, and is dated when it was paid", () => {
  const money = buildAdsMoney({ ...base, leads: [won({ contactId: "c1" })], invoices: [invoice()] });
  assert.equal(money.revenueCents, 20_000);
  assert.equal(money.invoicedCents, 20_000);
  assert.equal(money.wonJobs, 0);
  assert.equal(money.points.find((p) => p.invoicedCents)?.from, "2026-12-15");
});

test("a deposit by invoice leaves the rest of the job counted, not all of it twice", () => {
  const money = buildAdsMoney({ ...base, leads: [won({ contactId: "c1" })], invoices: [invoice({ paidCents: 5_000 })] });
  assert.equal(money.invoicedCents, 5_000);
  assert.equal(money.wonCents, 15_000);
  assert.equal(money.revenueCents, 20_000);
});

test("invoices to someone else, or from before the job, do not touch it", () => {
  const money = buildAdsMoney({
    ...base,
    leads: [won({ contactId: "c1" })],
    invoices: [invoice({ recipientId: "c2" }), invoice({ createdAt: "2026-12-01T15:00:00Z", paidAt: "2026-12-02T15:00:00Z" })],
  });
  assert.equal(money.revenueCents, 60_000);
  assert.equal(money.paidInvoices, 2);
});

test("a booking paid by invoice counts once, and one payment covers one sale", () => {
  const money = buildAdsMoney({
    ...base,
    appointments: [booking({ contactId: "c1" }), booking({ contactId: "c1", bookedAt: "2026-12-11T16:00:00Z" })],
    invoices: [invoice({ paidCents: 9_000 })],
  });
  assert.equal(money.bookings, 1);
  assert.equal(money.revenueCents, 18_000);
});

test("unpaid, canceled and out-of-range invoices are not revenue", () => {
  const money = buildAdsMoney({
    ...base,
    invoices: [
      invoice({ status: "unpaid", paidCents: 0, paidAt: null }),
      invoice({ status: "canceled" }),
      invoice({ paidAt: "2026-10-01T15:00:00Z", createdAt: "2026-09-20T15:00:00Z" }),
    ],
  });
  assert.equal(money.revenueCents, null);
});
