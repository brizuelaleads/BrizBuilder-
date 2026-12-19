import { isValidFbclid } from "./meta-eligibility.ts";
import type { CrmAppointment, CrmLead, CrmMetaAdInsight } from "../db/crm";

const day = 86400000;
export type BookingTouch = {
  click?: { at: number; campaign: string; ad: string };
  google?: { at: number; organic: boolean };
};

// Public form metadata is evidence for a local estimate only. Never feed these
// fields into Meta eligibility, a CAPI event, or the existing ad report.
export function readBookingTouch(raw: unknown, submitted: number): BookingTouch | undefined {
  if (!raw || typeof raw !== "object" || !Number.isFinite(submitted)) return;
  const { click, google } = raw as BookingTouch;
  const valid = (at: number) => Number.isSafeInteger(at) && at <= submitted && at >= submitted - 30 * day;
  const id = (v: unknown) => typeof v === "string" && /^[0-9]{5,32}$/.test(v);
  const touch: BookingTouch = {};
  if (click && valid(click.at) && id(click.campaign) && id(click.ad))
    touch.click = { at: click.at, campaign: click.campaign, ad: click.ad };
  if (google && valid(google.at)) touch.google = { at: google.at, organic: google.organic === true };
  return touch.click || touch.google ? touch : undefined;
}

export function captureBookingTouch(input: Record<string, unknown>, submitted: number) {
  if (input.consent !== true && input.consent !== "granted") return;
  const raw = input.bookingTouch as { click?: { fbclid?: unknown } } | undefined;
  const touch = readBookingTouch(raw, submitted);
  if (touch?.click && !isValidFbclid(raw?.click?.fbclid)) return;
  return touch;
}

export type Credit = "Tracked" | "Expired" | "No credit" | "Unknown";

export function attributeBookings(
  bookings: CrmAppointment[], leads: CrmLead[], insights: CrmMetaAdInsight[],
  clientId: string, start: string | null, now: number,
) {
  const allowed = (id: string) => Boolean(id) && (clientId === "all" || id === clientId);
  const ads = new Map<string, CrmMetaAdInsight>();
  for (const ad of insights) {
    if (!allowed(ad.clientId)) continue;
    const key = JSON.stringify([ad.clientId, ad.campaignId, ad.adId]);
    if ((ads.get(key)?.date ?? "") < ad.date) ads.set(key, ad);
  }
  const contacts = new Map<string, CrmLead[]>();
  const linked = new Map<string, CrmLead>();
  for (const lead of leads) {
    if (!allowed(lead.clientId) || lead.status === "SPAM") continue;
    linked.set(JSON.stringify([lead.clientId, lead.id]), lead);
    if (!lead.contactId || !lead.bookingTouch) continue;
    const key = JSON.stringify([lead.clientId, lead.contactId]);
    const group = contacts.get(key) ?? [];
    group.push(lead);
    contacts.set(key, group);
  }
  const from = start ? Date.parse(start) : 0;
  return bookings.flatMap(booking => {
    const booked = Date.parse(booking.bookedAt ?? "");
    if (!allowed(booking.clientId) || booking.source !== "square" || booking.status !== "CONFIRMED" ||
        !Number.isFinite(booked) || booked < from || booked > now) return [];
    const lead = booking.leadId ? linked.get(JSON.stringify([booking.clientId, booking.leadId])) : undefined;
    const contact = booking.contactId || lead?.contactId;
    const candidates = contact && (!lead?.contactId || lead.contactId === contact) ? contacts.get(JSON.stringify([booking.clientId, contact])) ?? [] : [];
    let click: BookingTouch["click"];
    let google: BookingTouch["google"];
    for (const candidate of candidates) {
      const submitted = Date.parse(candidate.firstContactedAt ?? candidate.createdAt);
      if (submitted > booked || Date.parse(candidate.createdAt) > booked) continue;
      const touch = readBookingTouch(candidate.bookingTouch, submitted);
      if (touch?.click && (!click || touch.click.at > click.at)) click = touch.click;
      if (touch?.google && (!google || touch.google.at > google.at)) google = touch.google;
    }
    const ad = click && ads.get(JSON.stringify([booking.clientId, click.campaign, click.ad]));
    const elapsed = click ? booked - click.at : null;
    let credit: Credit = "Unknown";
    if (ad && elapsed !== null) credit = elapsed <= 7 * day ? "Tracked" : "Expired";
    else if (!click && google?.organic && booked - google.at <= 7 * day) credit = "No credit";
    const source = click ? "Meta ad" : google?.organic ? "Google organic" : google ? "Google" : "Unknown";
    const returned = !!(click && google && google.at > click.at);
    return [{ booking, booked, click, ad, elapsed, source, returned, credit, google }];
  }).sort((a, b) => b.booked - a.booked);
}
