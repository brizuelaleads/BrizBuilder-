import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildAdsExample } from "../lib/ads-example.ts";
import { buildBookingFunnel } from "../lib/booking-funnel.ts";
import { buildAdsReport } from "../lib/meta-ads-report.ts";

const now = Date.parse("2026-12-19T07:30:00Z");
const rangeStart = new Date(now - 30 * 86_400_000).toISOString().slice(0, 10);
const example = buildAdsExample(now);

test("the example adds up to one consistent story", () => {
  const funnel = buildBookingFunnel({
    insights: example.insights, spendEntries: [], websiteDays: example.websiteDays,
    appointments: example.appointments, rangeStart, metaAdsConnected: true, metaSharing: true,
  });
  assert.equal(funnel.spend.totalCents, 50_000);
  assert.equal(funnel.visitors.total, 2_400);
  assert.equal(funnel.attempts.total, 186);
  assert.equal(funnel.confirmed.total, 72);
  assert.deepEqual(funnel.verified, { bookings: 32, revenueCents: 320_000, costPerBookingCents: 1_563, roas: 6.4 });

  const report = buildAdsReport({ insights: example.insights, leads: example.leads, connected: true, rangeStart });
  assert.equal(report.setupState, "ready");
  assert.equal(report.backfillAvailable, false);
  assert.equal(report.totals.roas, 6.4);
  assert.equal(report.totals.leads, 41);
  assert.equal(report.totals.won, 32);
});

test("no day in the example runs backwards", () => {
  for (const row of [...example.insights, ...example.websiteDays])
    for (const value of Object.values(row)) if (typeof value === "number") assert.ok(value >= 0);
});

test("the example is marked as made up and can save nothing", () => {
  const view = readFileSync(new URL("../app/crm/AdsView.tsx", import.meta.url), "utf8");
  assert.match(view, /These are made-up numbers, not your results\./);
  assert.match(view, /canManage=\{false\}\s+mutate=\{async \(\) => undefined\}/);
  assert.equal(/fetch\(|supabase/i.test(readFileSync(new URL("../lib/ads-example.ts", import.meta.url), "utf8")), false);
  for (const lead of example.leads) assert.equal(lead.firstName, "Sample");
});
