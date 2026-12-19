// The Revenue card on the Ads tab: everything the business earned in the
// range, from ads or not, against what it spent on ads.
//
// Revenue has two sources that must never count the same sale twice:
//
//   won jobs          the final revenue on leads marked won
//   online bookings   the service price of confirmed Square bookings whose own
//                     lead has not already been counted as a won job
//
// Nothing is estimated. With nothing to add up, a figure is null, not zero.

const DAY_MS = 86_400_000;

export type MoneyLead = { id: string; status: string; finalRevenueCents: number; createdAt: string };
export type MoneyAppointment = {
  source?: string;
  leadId: string | null;
  status: string;
  bookedAt?: string;
  valueCents?: number | null;
};
export type MoneySpend = { date: string; cents: number };

export type MoneyPoint = {
  /** First and last day covered, as ISO dates. The same day unless by week. */
  from: string;
  to: string;
  wonCents: number;
  bookedCents: number;
  spendCents: number;
};

export type AdsMoney = {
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
    wonCents: 0,
    bookedCents: 0,
    spendCents: 0,
  }));
  const pointFor = (value: string | undefined) => {
    const day = dayOf(value);
    return day == null || day < start || day > end ? null : points[Math.floor((day - start) / size)];
  };

  let wonCents = 0;
  let wonJobs = 0;
  const countedLeads = new Set<string>();
  for (const lead of input.leads) {
    if (lead.status !== "WON" || lead.finalRevenueCents <= 0) continue;
    const point = pointFor(lead.createdAt);
    if (!point) continue;
    countedLeads.add(lead.id);
    wonCents += lead.finalRevenueCents;
    wonJobs += 1;
    point.wonCents += lead.finalRevenueCents;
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
    bookedCents += appointment.valueCents;
    bookings += 1;
    point.bookedCents += appointment.valueCents;
  }

  let spendCents = 0;
  for (const row of input.spend) {
    const point = pointFor(row.date);
    if (!point) continue;
    spendCents += row.cents;
    point.spendCents += row.cents;
  }

  const revenueCents = wonJobs || bookings ? wonCents + bookedCents : null;
  const knownSpend = input.spendKnown ? spendCents : null;
  return {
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
