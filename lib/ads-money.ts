// The Revenue cards on the Ads and Payments tabs: everything the business
// earned in the range, from ads or not, against what it spent on ads.
//
// Revenue has three sources that must never count the same sale twice:
//
//   paid invoices     what a customer paid on a Square invoice (Payments only:
//                     invoices are shown to owners and managers, not on Ads)
//   won jobs          the final revenue on leads marked won, less anything the
//                     customer already paid for by invoice since the lead came in
//   online bookings   the service price of confirmed Square bookings whose own
//                     lead has not already been counted as a won job, less the
//                     same
//
// Nothing is estimated. With nothing to add up, a figure is null, not zero.

const DAY_MS = 86_400_000;

export type MoneyLead = {
  id: string;
  contactId?: string | null;
  status: string;
  finalRevenueCents: number;
  createdAt: string;
};
export type MoneyInvoice = {
  /** The contact billed. */
  recipientId: string | null;
  status: string;
  paidCents: number;
  paidAt: string | null;
  createdAt: string;
};
export type MoneyAppointment = {
  source?: string;
  leadId: string | null;
  contactId?: string | null;
  status: string;
  bookedAt?: string;
  valueCents?: number | null;
};
export type MoneySpend = { date: string; cents: number };

export type MoneyPoint = {
  /** First and last day covered, as ISO dates. The same day unless by week. */
  from: string;
  to: string;
  invoicedCents: number;
  wonCents: number;
  bookedCents: number;
  spendCents: number;
};

export type AdsMoney = {
  invoicedCents: number;
  paidInvoices: number;
  wonCents: number;
  wonJobs: number;
  bookedCents: number;
  bookings: number;
  /** Confirmed online bookings Square gave no price for. */
  unpricedBookings: number;
  revenueCents: number | null;
  spendCents: number | null;
  /** Revenue less ad spend; null until both are known. */
  leftCents: number | null;
  byWeek: boolean;
  points: MoneyPoint[];
};

function dayOf(value: string | undefined) {
  const at = value ? Date.parse(value) : Number.NaN;
  return Number.isFinite(at) ? Math.floor(at / DAY_MS) : null;
}

const isoDay = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10);

export function buildAdsMoney(input: {
  invoices?: MoneyInvoice[];
  leads: MoneyLead[];
  appointments: MoneyAppointment[];
  spend: MoneySpend[];
  /** False when no ad account is connected and no spend was typed in. */
  spendKnown: boolean;
  /** ISO date, inclusive. */
  rangeStart: string;
  now: number;
}): AdsMoney {
  const end = Math.floor(input.now / DAY_MS);
  const start = Math.min(end, dayOf(input.rangeStart) ?? end);
  const days = end - start + 1;
  const byWeek = days > 45;
  const size = byWeek ? 7 : 1;
  const points: MoneyPoint[] = Array.from({ length: Math.ceil(days / size) }, (_, index) => ({
    from: isoDay(start + index * size),
    to: isoDay(Math.min(end, start + (index + 1) * size - 1)),
    invoicedCents: 0,
    wonCents: 0,
    bookedCents: 0,
    spendCents: 0,
  }));
  const pointFor = (value: string | undefined) => {
    const day = dayOf(value);
    return day == null || day < start || day > end ? null : points[Math.floor((day - start) / size)];
  };

  let invoicedCents = 0;
  let paidInvoices = 0;
  // What each customer paid by invoice, not yet matched to a job or booking.
  const paidBy = new Map<string, { billedAt: number; leftCents: number }[]>();
  for (const invoice of input.invoices ?? []) {
    if (invoice.status !== "paid" || !invoice.paidAt || invoice.paidCents <= 0) continue;
    if (invoice.recipientId) {
      const list = paidBy.get(invoice.recipientId) ?? [];
      list.push({ billedAt: Date.parse(invoice.createdAt), leftCents: invoice.paidCents });
      paidBy.set(invoice.recipientId, list);
    }
    const point = pointFor(invoice.paidAt);
    if (!point) continue;
    invoicedCents += invoice.paidCents;
    paidInvoices += 1;
    point.invoicedCents += invoice.paidCents;
  }
  // The part of a sale its customer has not already paid for by invoice.
  const notInvoiced = (cents: number, contactId: string | null | undefined, since: string | undefined) => {
    let rest = cents;
    for (const paid of (contactId && paidBy.get(contactId)) || []) {
      if (!since || paid.billedAt < Date.parse(since)) continue;
      const used = Math.min(rest, paid.leftCents);
      paid.leftCents -= used;
      rest -= used;
    }
    return rest;
  };

  let wonCents = 0;
  let wonJobs = 0;
  const countedLeads = new Set<string>();
  for (const lead of input.leads) {
    if (lead.status !== "WON" || lead.finalRevenueCents <= 0) continue;
    const point = pointFor(lead.createdAt);
    if (!point) continue;
    countedLeads.add(lead.id);
    const cents = notInvoiced(lead.finalRevenueCents, lead.contactId, lead.createdAt);
    if (!cents) continue;
    wonCents += cents;
    wonJobs += 1;
    point.wonCents += cents;
  }

  let bookedCents = 0;
  let bookings = 0;
  let unpricedBookings = 0;
  for (const appointment of input.appointments) {
    if (appointment.source !== "square" || appointment.status.toUpperCase() !== "CONFIRMED") continue;
    if (appointment.leadId && countedLeads.has(appointment.leadId)) continue;
    const point = pointFor(appointment.bookedAt);
    if (!point) continue;
    if (appointment.valueCents == null) {
      unpricedBookings += 1;
      continue;
    }
    const cents = notInvoiced(appointment.valueCents, appointment.contactId, appointment.bookedAt);
    if (!cents && appointment.valueCents > 0) continue;
    bookedCents += cents;
    bookings += 1;
    point.bookedCents += cents;
  }

  let spendCents = 0;
  for (const row of input.spend) {
    const point = pointFor(row.date);
    if (!point) continue;
    spendCents += row.cents;
    point.spendCents += row.cents;
  }

  const revenueCents = paidInvoices || wonJobs || bookings ? invoicedCents + wonCents + bookedCents : null;
  const knownSpend = input.spendKnown ? spendCents : null;
  return {
    invoicedCents,
    paidInvoices,
    wonCents,
    wonJobs,
    bookedCents,
    bookings,
    unpricedBookings,
    revenueCents,
    spendCents: knownSpend,
    leftCents: revenueCents == null || knownSpend == null ? null : revenueCents - knownSpend,
    byWeek,
    points,
  };
}
