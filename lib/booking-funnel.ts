// The booking funnel on the Ads tab, for businesses whose customers book
// appointments online. Pure arithmetic over figures that each have one source:
//
//   spend               Meta Ads (synced) + spend entered by hand per platform
//   website visitors    BrizBuilder snippet, distinct visitors per day
//   booking attempts    BrizBuilder snippet, distinct visitors per day who
//                       clicked through to the booking calendar
//   confirmed           the CRM's appointments (Square online bookings, or
//                       any appointment for other schedulers)
//   verified bookings   Schedule conversions Meta itself credited to the ads,
//                       which exist only once bookings are sent through the
//                       Conversions API
//   verified revenue    the value Meta reports for those conversions (the
//                       booked service price BrizBuilder sent)
//
// Nothing is estimated. A figure with no source is null and the interface
// says why, rather than showing a zero that looks like a result.

export type FunnelInsight = {
  date: string;
  spendCents: number;
  landingPageViews: number;
  schedules: number;
  scheduleValueCents: number;
};

export type FunnelSpendEntry = { spentOn: string; platform: string; amountCents: number };
export type FunnelWebsiteDay = { date: string; adPlatform: string; visitors: number; bookingAttempts: number };
export type FunnelAppointment = {
  status: string;
  startsAt: string;
  bookedAt?: string;
  source?: string;
  valueCents?: number | null;
};

export type BookingFunnelInput = {
  insights: FunnelInsight[];
  spendEntries: FunnelSpendEntry[];
  websiteDays: FunnelWebsiteDay[];
  appointments: FunnelAppointment[];
  /** ISO date (inclusive) or null for all time. */
  rangeStart: string | null;
  metaAdsConnected: boolean;
  /** At least one business in view sends confirmed bookings to Meta. */
  metaSharing: boolean;
};

export type BookingFunnel = {
  spend: {
    totalCents: number;
    metaCents: number;
    /** Hand-entered spend per platform, largest first. */
    other: Array<{ platform: string; cents: number }>;
  };
  visitors: { total: number; fromAds: number; byPlatform: Array<{ platform: string; count: number }> } | null;
  /** Meta's own count of landing pages that loaded after an ad click. */
  metaLandingPageViews: number;
  attempts: { total: number; fromAds: number } | null;
  confirmed: {
    total: number;
    online: number;
    canceled: number;
    noShows: number;
    /** Booked service value of the confirmed online bookings that have one. */
    bookedValueCents: number;
    withoutValue: number;
  };
  verified: {
    bookings: number;
    /** Null when Meta credited bookings but reported no value for them. */
    revenueCents: number | null;
    /** Meta spend divided by Meta-verified bookings. */
    costPerBookingCents: number | null;
    /** Meta-verified revenue over Meta spend. */
    roas: number | null;
  } | null;
  /** Why the verified figures are missing, when they are. */
  verifiedMissing: "meta_not_connected" | "sharing_off" | null;
  rates: {
    visitorToAttempt: number | null;
    attemptToConfirmed: number | null;
  };
};

const CANCELED = new Set(["CANCELED", "CANCELLED"]);
const NO_SHOW = new Set(["NO_SHOW", "NOSHOW", "NO-SHOW"]);

function inRange(date: string | undefined, rangeStart: string | null) {
  if (!date) return false;
  return rangeStart == null || date.slice(0, 10) >= rangeStart;
}

function ratio(part: number, whole: number) {
  return whole > 0 ? part / whole : null;
}

export function buildBookingFunnel(input: BookingFunnelInput): BookingFunnel {
  const { rangeStart } = input;
  const insights = input.insights.filter((row) => inRange(row.date, rangeStart));
  const metaCents = insights.reduce((sum, row) => sum + row.spendCents, 0);

  const otherByPlatform = new Map<string, number>();
  for (const entry of input.spendEntries) {
    if (!inRange(entry.spentOn, rangeStart)) continue;
    otherByPlatform.set(entry.platform, (otherByPlatform.get(entry.platform) ?? 0) + entry.amountCents);
  }
  const other = [...otherByPlatform.entries()]
    .map(([platform, cents]) => ({ platform, cents }))
    .sort((a, b) => b.cents - a.cents);
  const totalCents = metaCents + other.reduce((sum, row) => sum + row.cents, 0);

  const days = input.websiteDays.filter((day) => inRange(day.date, rangeStart));
  let visitors: BookingFunnel["visitors"] = null;
  let attempts: BookingFunnel["attempts"] = null;
  if (days.length) {
    const byPlatform = new Map<string, number>();
    let total = 0;
    let attemptTotal = 0;
    let attemptAds = 0;
    for (const day of days) {
      total += day.visitors;
      attemptTotal += day.bookingAttempts;
      if (day.adPlatform !== "none") {
        attemptAds += day.bookingAttempts;
        byPlatform.set(day.adPlatform, (byPlatform.get(day.adPlatform) ?? 0) + day.visitors);
      }
    }
    const platforms = [...byPlatform.entries()]
      .map(([platform, count]) => ({ platform, count }))
      .filter((row) => row.count > 0)
      .sort((a, b) => b.count - a.count);
    visitors = { total, fromAds: platforms.reduce((sum, row) => sum + row.count, 0), byPlatform: platforms };
    attempts = { total: attemptTotal, fromAds: attemptAds };
  }

  const confirmed = { total: 0, online: 0, canceled: 0, noShows: 0, bookedValueCents: 0, withoutValue: 0 };
  for (const appointment of input.appointments) {
    // An online booking counts on the day it was made; any other appointment
    // on the day it is for, which is the only date the CRM keeps for it.
    if (!inRange(appointment.bookedAt ?? appointment.startsAt, rangeStart)) continue;
    const status = appointment.status.toUpperCase();
    if (CANCELED.has(status)) {
      confirmed.canceled += 1;
      continue;
    }
    if (NO_SHOW.has(status)) {
      confirmed.noShows += 1;
      continue;
    }
    confirmed.total += 1;
    if (appointment.source === "square") {
      confirmed.online += 1;
      if (appointment.valueCents == null) confirmed.withoutValue += 1;
      else confirmed.bookedValueCents += appointment.valueCents;
    }
  }

  const schedules = insights.reduce((sum, row) => sum + row.schedules, 0);
  const revenueCents = insights.reduce((sum, row) => sum + row.scheduleValueCents, 0);
  const verifiedMissing = !input.metaAdsConnected
    ? "meta_not_connected"
    : !input.metaSharing && schedules === 0
      ? "sharing_off"
      : null;
  const verified = verifiedMissing
    ? null
    : {
        bookings: schedules,
        revenueCents: schedules > 0 && revenueCents === 0 ? null : revenueCents,
        costPerBookingCents: schedules > 0 ? Math.round(metaCents / schedules) : null,
        roas: metaCents > 0 && revenueCents > 0 ? revenueCents / metaCents : null,
      };

  return {
    spend: { totalCents, metaCents, other },
    visitors,
    metaLandingPageViews: insights.reduce((sum, row) => sum + row.landingPageViews, 0),
    attempts,
    confirmed,
    verified,
    verifiedMissing,
    rates: {
      visitorToAttempt: visitors && attempts ? ratio(attempts.total, visitors.total) : null,
      attemptToConfirmed: attempts ? ratio(confirmed.online || confirmed.total, attempts.total) : null,
    },
  };
}
