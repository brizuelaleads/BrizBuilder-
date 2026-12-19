import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { buildBookingFunnel } from "../lib/booking-funnel.ts";
import { parseWebsiteEvent, visitTrackingSnippet } from "../lib/website-events.ts";
import {
  bookedVariations, bookingValue, canReadPrices, decideMetaBooking, metaBookingEventId,
} from "../lib/square-booking-value.ts";
import { readMetaAction } from "../lib/meta-actions.ts";

const root = path.resolve(fileURLToPath(new URL("../", import.meta.url)));
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8").replaceAll("\r\n", "\n");

const day = (over = {}) => ({ date: "2026-12-10", spendCents: 0, landingPageViews: 0, schedules: 0, scheduleValueCents: 0, ...over });
const base = {
  insights: [], spendEntries: [], websiteDays: [], appointments: [],
  rangeStart: "2026-12-01", metaAdsConnected: true, metaSharing: true,
};

test("the user's example adds up: $500 spend, 32 verified bookings, $3,200 back", () => {
  const funnel = buildBookingFunnel({
    ...base,
    insights: [day({ spendCents: 30_000, schedules: 20, scheduleValueCents: 200_000, landingPageViews: 900 }),
      day({ date: "2026-12-11", spendCents: 20_000, schedules: 12, scheduleValueCents: 120_000 })],
    websiteDays: [
      { date: "2026-12-10", adPlatform: "none", visitors: 1400, bookingAttempts: 100 },
      { date: "2026-12-10", adPlatform: "meta", visitors: 1000, bookingAttempts: 86 },
    ],
    appointments: Array.from({ length: 72 }, () => ({ status: "CONFIRMED", startsAt: "2026-12-20T15:00:00Z", bookedAt: "2026-12-10T15:00:00Z", source: "square", valueCents: 9500 })),
  });
  assert.equal(funnel.spend.totalCents, 50_000);
  assert.equal(funnel.visitors.total, 2400);
  assert.equal(funnel.visitors.fromAds, 1000);
  assert.equal(funnel.attempts.total, 186);
  assert.equal(funnel.confirmed.total, 72);
  assert.equal(funnel.verified.bookings, 32);
  assert.equal(funnel.verified.costPerBookingCents, 1563);
  assert.equal(funnel.verified.revenueCents, 320_000);
  assert.equal(funnel.verified.roas, 6.4);
  assert.equal(funnel.metaLandingPageViews, 900);
});

test("missing sources are null with a reason, never zero", () => {
  const noMeta = buildBookingFunnel({ ...base, metaAdsConnected: false, metaSharing: false });
  assert.equal(noMeta.visitors, null);
  assert.equal(noMeta.attempts, null);
  assert.equal(noMeta.verified, null);
  assert.equal(noMeta.verifiedMissing, "meta_not_connected");
  const sharingOff = buildBookingFunnel({ ...base, metaSharing: false, insights: [day({ spendCents: 100 })] });
  assert.equal(sharingOff.verified, null);
  assert.equal(sharingOff.verifiedMissing, "sharing_off");
  // Meta credited bookings but got no prices: revenue and return are unknown.
  const noValue = buildBookingFunnel({ ...base, insights: [day({ spendCents: 5000, schedules: 2 })] });
  assert.equal(noValue.verified.revenueCents, null);
  assert.equal(noValue.verified.roas, null);
  assert.equal(noValue.verified.costPerBookingCents, 2500);
  const none = buildBookingFunnel({ ...base, insights: [day({ spendCents: 5000 })] });
  assert.equal(none.verified.costPerBookingCents, null);
});

test("range, cancellations, other platforms' spend and unknown values", () => {
  const funnel = buildBookingFunnel({
    ...base,
    insights: [day({ date: "2026-11-20", spendCents: 99_999, schedules: 9 }), day({ spendCents: 1000, schedules: 1, scheduleValueCents: 9000 })],
    spendEntries: [{ spentOn: "2026-12-05", platform: "google", amountCents: 2500 }, { spentOn: "2026-11-01", platform: "google", amountCents: 7 }],
    appointments: [
      { status: "CONFIRMED", startsAt: "2026-12-20T00:00:00Z", bookedAt: "2026-12-02T00:00:00Z", source: "square", valueCents: null },
      { status: "CANCELED", startsAt: "2026-12-20T00:00:00Z", bookedAt: "2026-12-02T00:00:00Z", source: "square" },
      { status: "NO_SHOW", startsAt: "2026-12-20T00:00:00Z", bookedAt: "2026-12-02T00:00:00Z", source: "square" },
      { status: "CONFIRMED", startsAt: "2026-12-20T00:00:00Z", bookedAt: "2026-11-02T00:00:00Z", source: "square", valueCents: 100 },
      { status: "SCHEDULED", startsAt: "2026-12-09T00:00:00Z" },
    ],
  });
  assert.equal(funnel.spend.metaCents, 1000);
  assert.deepEqual(funnel.spend.other, [{ platform: "google", cents: 2500 }]);
  assert.equal(funnel.spend.totalCents, 3500);
  // Cost per verified booking pairs Meta spend with Meta-verified bookings.
  assert.equal(funnel.verified.costPerBookingCents, 1000);
  assert.equal(funnel.confirmed.total, 2);
  assert.equal(funnel.confirmed.online, 1);
  assert.equal(funnel.confirmed.canceled, 1);
  assert.equal(funnel.confirmed.noShows, 1);
  assert.equal(funnel.confirmed.withoutValue, 1);
});

test("Meta action parsing prefers the roll-up and never adds overlapping variants", () => {
  const count = (v) => Math.trunc(Number(v) || 0);
  const family = /(^|[._])schedule($|[._])/i;
  assert.equal(readMetaAction([{ action_type: "schedule_website", value: "3" }, { action_type: "schedule_total", value: "5" }], "schedule_total", family, count), 5);
  assert.equal(readMetaAction([{ action_type: "schedule_website", value: "3" }, { action_type: "offline_conversion.schedule", value: "2" }], "schedule_total", family, count), 3);
  assert.equal(readMetaAction([{ action_type: "link_click", value: "40" }], "schedule_total", family, count), 0);
  assert.equal(readMetaAction([{ action_type: "landing_page_view", value: "12" }], "landing_page_view", null, count), 12);
  assert.equal(readMetaAction(null, "schedule_total", family, count), 0);
  const meta = read("lib/meta-ads.ts");
  assert.match(meta, /actions,action_values/);
});

test("website events accept only the fixed vocabulary", () => {
  const v = "3f2b8c1e-5d4a-4b6c-9e8f-0a1b2c3d4e5f";
  assert.deepEqual(parseWebsiteEvent({ t: "page_view", v, p: "meta" }), { type: "page_view", visitorId: v, adPlatform: "meta" });
  assert.deepEqual(parseWebsiteEvent({ t: "booking_click", v, p: null }), { type: "booking_click", visitorId: v, adPlatform: null });
  for (const bad of [null, [], { t: "purchase", v }, { t: "page_view", v: "not-a-uuid" }, { t: "page_view", v, p: "myspace" }, { t: "page_view", v: "3f2b8c1e-5d4a-1b6c-9e8f-0a1b2c3d4e5f" }])
    assert.equal(parseWebsiteEvent(bad), null);
  const tag = visitTrackingSnippet("https://brizbuilder.com", "abc");
  assert.match(tag, /src="https:\/\/brizbuilder\.com\/bb-visits\.js"/);
  assert.match(tag, /data-endpoint="https:\/\/brizbuilder\.com\/api\/website-events\/abc"/);
});

test("the public endpoint stores no IP, user agent or page details and checks the site's domain", () => {
  const route = read("app/api/website-events/[key]/route.ts");
  assert.doesNotMatch(route, /cf-connecting-ip|x-forwarded-for|user-agent/i);
  assert.match(route, /if \(!origin\) return null/);
  assert.match(route, /status !== "connected" \|\| !data\.domain/);
  const insert = route.slice(route.indexOf('.from("website_events").insert('));
  assert.doesNotMatch(insert.slice(0, insert.indexOf("});")), /url|referrer|path|ip/i);
  const script = read("public/bb-visits.js");
  assert.doesNotMatch(script, /document\.cookie/);
  // Facebook adds fbclid to organic links too, so it never marks an ad visit.
  assert.doesNotMatch(script, /get\("fbclid"\)/);
  assert.doesNotMatch(script, /location\.href\s*[,}]/);
});

test("booking value adds fixed catalog prices and refuses partial totals", () => {
  const raw = { appointment_segments: [{ service_variation_id: "VAR1" }, { service_variation_id: "VAR2" }] };
  const ids = bookedVariations(raw);
  assert.deepEqual(ids, ["VAR1", "VAR2"]);
  const item = (id, amount, extra = {}) => ({ id, type: "ITEM_VARIATION", item_variation_data: { pricing_type: "FIXED_PRICING", price_money: { amount, currency: "USD" }, ...extra } });
  assert.deepEqual(bookingValue(ids, [item("VAR1", 9500), item("VAR2", 2000)]), { cents: 11500, currency: "USD" });
  assert.equal(bookingValue(ids, [item("VAR1", 9500)]), null);
  assert.equal(bookingValue(ids, [item("VAR1", 9500), item("VAR2", 0, { pricing_type: "VARIABLE_PRICING" })]), null);
  assert.equal(bookedVariations({ appointment_segments: [] }), null);
  assert.equal(canReadPrices(["APPOINTMENTS_READ"]), false);
  assert.equal(canReadPrices(["ITEMS_READ"]), true);
});

test("a booking goes to Meta only after sharing is on, while Meta accepts it, with a contact", () => {
  const now = Date.parse("2026-12-18T12:00:00Z");
  const ok = { sharingSince: "2026-12-10T00:00:00Z", bookedAt: "2026-12-18T10:00:00Z", now, email: "a@b.co", phone: null };
  assert.deepEqual(decideMetaBooking(ok), { send: true });
  assert.equal(decideMetaBooking({ ...ok, sharingSince: null }).reason, "sharing_off");
  assert.equal(decideMetaBooking({ ...ok, bookedAt: "2026-12-09T00:00:00Z" }).reason, "before_sharing");
  assert.equal(decideMetaBooking({ ...ok, sharingSince: "2026-11-01T00:00:00Z", bookedAt: "2026-12-11T00:00:00Z" }).reason, "too_old");
  assert.equal(decideMetaBooking({ ...ok, email: null }).reason, "no_contact");
  assert.equal(metaBookingEventId("ABC"), "square-booking-ABC");
});

test("sending is owner-only, off by default and claimed once", () => {
  const migration = read("supabase/migrations/20261219054139_booking_funnel.sql");
  assert.match(migration, /share_square_bookings boolean not null default false/);
  assert.match(migration, /revoke all on table public\.website_events from public, anon, authenticated/);
  assert.match(migration, /revoke all on table public\.ad_spend_entries from public, anon, authenticated/);
  const crm = read("db/supabase-crm.ts");
  const handler = crm.slice(crm.indexOf('action === "set_meta_booking_sharing"'), crm.indexOf('action === "add_ad_spend"'));
  assert.match(handler, /Only an owner can change what is shared with Meta/);
  assert.match(handler, /requireClient\(context, clientId\)/);
  const sender = read("db/square-booking-meta.ts");
  assert.match(sender, /\.update\(\{ meta_status: "sending" \}\)\.eq\("id", record\.id\)\.is\("meta_status", null\)/);
  assert.match(sender, /actionSource: "system_generated"/);
  const sync = read("db/square-booking-sync.ts");
  assert.match(sync, /if \(await afterBookingConfirmed\(c, raw, booking, customer, token\)\)\s+throw/);
});
