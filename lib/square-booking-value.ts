// Pure rules for a confirmed Square booking's value and its one Meta Schedule
// event. No credentials or network calls belong here.

// Same id rule as lib/square-bookings; repeated so this file has no imports.
function squareId(value: unknown): string | null {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,192}$/.test(value) ? value : null;
}

/** The extra Square permission needed to read service prices. */
export const BOOKING_VALUE_SCOPE = "ITEMS_READ";

export function canReadPrices(scopes: unknown): boolean {
  return Array.isArray(scopes) && scopes.includes(BOOKING_VALUE_SCOPE);
}

/** The service variations booked, one entry per appointment segment. */
export function bookedVariations(raw: unknown): string[] | null {
  const segments = (raw as { appointment_segments?: unknown } | null)?.appointment_segments;
  if (!Array.isArray(segments) || !segments.length || segments.length > 20) return null;
  const ids = segments.map((segment) =>
    squareId((segment as { service_variation_id?: unknown } | null)?.service_variation_id));
  return ids.every(Boolean) ? (ids as string[]) : null;
}

/**
 * Adds up the catalog prices of the booked variations. Unknown when any
 * service has no fixed price (variable pricing) or prices are in different
 * currencies: a partial total would understate the booking.
 */
export function bookingValue(
  variationIds: string[],
  objects: unknown,
): { cents: number; currency: string } | null {
  const list = Array.isArray(objects) ? objects : [];
  let cents = 0;
  let currency: string | null = null;
  for (const id of variationIds) {
    const object = list.find((item) => (item as { id?: unknown } | null)?.id === id) as
      | { type?: unknown; item_variation_data?: { pricing_type?: unknown; price_money?: { amount?: unknown; currency?: unknown } } }
      | undefined;
    const data = object?.type === "ITEM_VARIATION" ? object.item_variation_data : undefined;
    const amount = data?.price_money?.amount;
    const code = data?.price_money?.currency;
    if (
      !data ||
      (data.pricing_type != null && data.pricing_type !== "FIXED_PRICING") ||
      typeof amount !== "number" ||
      !Number.isSafeInteger(amount) ||
      amount < 0 ||
      typeof code !== "string" ||
      !/^[A-Z]{3}$/.test(code)
    )
      return null;
    if (currency && currency !== code) return null;
    currency = code;
    cents += amount;
  }
  return currency ? { cents, currency } : null;
}

/** Meta ignores server events dated more than seven days back. */
export const META_EVENT_MAX_AGE_MS = 7 * 86_400_000;

export type MetaBookingDecision =
  | { send: true }
  | { send: false; reason: "sharing_off" | "before_sharing" | "too_old" | "no_contact" };

/**
 * Whether a newly confirmed booking may be sent to Meta: only when the owner
 * switched sharing on, only bookings made after that moment, only while Meta
 * still accepts the event, and only with an email or phone to match on.
 */
export function decideMetaBooking(input: {
  sharingSince: string | null;
  bookedAt: string;
  now: number;
  email: string | null;
  phone: string | null;
}): MetaBookingDecision {
  if (!input.sharingSince) return { send: false, reason: "sharing_off" };
  const booked = Date.parse(input.bookedAt);
  const since = Date.parse(input.sharingSince);
  if (!Number.isFinite(booked) || !Number.isFinite(since) || booked < since)
    return { send: false, reason: "before_sharing" };
  if (input.now - booked > META_EVENT_MAX_AGE_MS - 3_600_000) return { send: false, reason: "too_old" };
  if (!input.email && !input.phone) return { send: false, reason: "no_contact" };
  return { send: true };
}

/** One stable id per booking, so a retry or a second sender is deduplicated by Meta. */
export function metaBookingEventId(bookingId: string) {
  return `square-booking-${bookingId}`;
}
