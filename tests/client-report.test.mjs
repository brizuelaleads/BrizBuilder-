import test from "node:test";
import assert from "node:assert/strict";
import { dayKey, reportDetails, reportPeriods, reportCsv } from "../lib/client-report.ts";
import { studio, studioData } from "../app/dashboard/demo/studio.ts";

const now = new Date(2026, 11, 19, 12);
const range = reportPeriods("30", now);
const { leads, appointments, insights } = studioData(+now);
const input = {
  leads,
  appointments,
  metaAdInsights: insights,
  websiteDays: [],
  spendEntries: [],
  selectedClientId: studio,
  sharing: true,
  squareLinked: true,
  invoices: null,
};

test("partial periods compare the same weekdays and clamp to previous month length", () => {
  const { current, previous } = reportPeriods("this-week", new Date(2026, 11, 16));
  assert.deepEqual([current.start, current.end, previous.start, previous.end].map(dayKey), [
    "2026-12-14",
    "2026-12-17",
    "2026-12-07",
    "2026-12-10",
  ]);
  const march = reportPeriods("this-month", new Date(2024, 2, 31));
  assert.deepEqual([march.previous.start, march.previous.end].map(dayKey), ["2024-02-01", "2024-03-01"]);
  assert.throws(() => reportPeriods("custom", now, "2026-12-20", "2026-12-18"));
});

test("booking date, tracked clicks and Meta totals remain distinct from paid invoices", () => {
  const d = reportDetails(range.current, input);
  assert.deepEqual([d.count, d.tracked, d.meta, d.booked, d.collected], [6, 3, 4, 86000, null]);
  assert.equal(d.services.length, 6);
  assert.equal(
    d.points.reduce((n, r) => n + r.bookings, 0),
    6,
  );
  assert.equal(
    d.points.reduce((n, r) => n + r.spend, 0),
    d.spend,
  );
  assert.equal(reportDetails(range.previous, input).count, 0);
});

test("a one-day range includes late payments, excludes midnight, and isolates the selected client", () => {
  const { current } = reportPeriods("custom", now, "2026-12-10", "2026-12-10");
  const paid = { status: "paid", paidCents: 3400, currency: "USD", paidAt: "2026-12-10T23:59:59" };
  const d = reportDetails(current, {
    ...input,
    metaAdInsights: [],
    invoices: [paid, { ...paid, currency: "GBP" }, { ...paid, status: "draft" }, { ...paid, paidAt: "2026-12-11T00:00:00" }],
    spendEntries: [
      { clientId: studio, spentOn: "2026-12-10", amountCents: 320 },
      { clientId: "other", spentOn: "2026-12-10", amountCents: 1000 },
    ],
    websiteDays: [{ clientId: "other", date: "2026-12-10", visitors: 7, bookingAttempts: 1 }],
  });
  assert.equal(d.collected, 3400);
  assert.equal(d.otherCurrency, true);
  assert.equal(d.points.length, 1);
  assert.equal(d.points[0].collected, 3400);
  assert.equal(d.spend, 320);
  assert.equal(d.visitors, null);
  assert.equal(d.meta, null);
});

test("unpriced services, missing data and other tenants never inflate report totals", () => {
  const d = reportDetails(range.current, {
    ...input,
    appointments: [
      { ...appointments[0], valueCents: null },
      { ...appointments[1], clientId: "other" },
      { ...appointments[2], status: "CANCELLED" },
    ],
  });
  assert.equal(d.count, 1);
  assert.equal(d.booked, null);
  assert.equal(d.priced, 0);
  const empty = reportDetails(range.current, { ...input, appointments: [], metaAdInsights: [], squareLinked: false });
  assert.deepEqual([empty.count, empty.spend, empty.tracked, empty.collected], [null, null, null, null]);
});

test("CSV quotes labels and neutralizes spreadsheet formulas", () => {
  assert.equal(reportCsv([["=cmd", 'a,"b"', "+4%"]]), '\uFEFF"\'=cmd","a,""b""","+4%"');
});
