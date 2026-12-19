// Pure decisions for online appointments. No credentials, browser attribution,
// invoicing, or ad platform calls belong in this module.
export const BOOKING_SCOPES = [
  "MERCHANT_PROFILE_READ",
  "APPOINTMENTS_READ",
  "APPOINTMENTS_ALL_READ",
  "CUSTOMERS_READ",
] as const;

export function canReadBookings(scopes: unknown): boolean {
  return Array.isArray(scopes) && BOOKING_SCOPES.every(scope => scopes.includes(scope));
}

export function isBookingOnly(scopes: unknown): boolean {
  return Array.isArray(scopes) && scopes.includes("APPOINTMENTS_READ") && !scopes.includes("INVOICES_WRITE");
}

export function requestedSquareScopes(invoices: readonly string[], existing: unknown,
  purpose: "invoices" | "bookings" | "services" | "all") {
  // Preserve active grants when an owner explicitly adds another feature.
  // "all" is onboarding: invoices and bookings in one approval.
  const billing = purpose === "invoices" || purpose === "all" || (Array.isArray(existing) && existing.includes("INVOICES_WRITE"));
  const bookings = purpose !== "invoices" || canReadBookings(existing);
  // ITEMS_READ lets the Ads tab value a booking at its service price. It is
  // requested with bookings but never required to read them.
  const editing = purpose === "services" || (bookings && Array.isArray(existing) && existing.includes("ITEMS_WRITE"));
  return [...new Set([
    ...(billing ? invoices : []),
    ...(bookings ? [...BOOKING_SCOPES, "ITEMS_READ"] : []),
    ...(editing ? ["ITEMS_WRITE"] : []),
  ])];
}

export type BookingLocation = { id: string; name: string };
export type BookingPreview = {
  location: BookingLocation;
  exampleCount: number;
  more: boolean;
};
export type BookingSummary = {
  confirmed: number;
  cancelled: number;
  missed: number;
  pending: number;
  failed: number;
};

export function squareId(value: unknown): string | null {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,192}$/.test(value) ? value : null;
}

export function bookingNotification(type: string, data: Record<string, unknown>) {
  if (type !== "booking.created" && type !== "booking.updated") return null;
  const booking = (data.object as { booking?: { id?: unknown } } | null)?.booking;
  const id = squareId(booking?.id);
  // Square can suffix data.id with ":version". Only object.booking.id is the API ID.
  if (!id || (data.id != null && String(data.id).split(":")[0] !== id))
    throw new Error("Invalid booking notification.");
  return id;
}

export type BookingWindow = {
  locationId: string;
  since: string;
};

export type BookingSnapshot = {
  bookingId: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  startsAt: string;
  endsAt: string;
  status: "CONFIRMED" | "CANCELED" | "NO_SHOW";
  customerId: string | null;
};

function time(value: unknown) {
  return typeof value === "string" && /^\d{4}-\d\d-\d\dT/.test(value) ? Date.parse(value) : NaN;
}

// Validate the fresh server-side Square response. Ignore unsupported sources,
// including staff and API bookings, even if a customer is attached.
export function normalizeBooking(raw: unknown, selection: BookingWindow): BookingSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const b = raw as Record<string, unknown>;
  if (!selection.locationId || b.location_id !== selection.locationId ||
      b.source !== "FIRST_PARTY_BUYER") return null;
  const status = b.status === "ACCEPTED" ? "CONFIRMED"
    : b.status === "NO_SHOW" ? "NO_SHOW"
    : b.status === "CANCELLED_BY_CUSTOMER" || b.status === "CANCELLED_BY_SELLER"
      ? "CANCELED" : null;
  const bookingId = squareId(b.id);
  const version = b.version;
  const since = time(selection.since);
  const start = time(b.start_at);
  const created = time(b.created_at);
  const updated = time(b.updated_at);
  if (!status || !bookingId || typeof version !== "number" ||
      !Number.isSafeInteger(version) || version < 0 ||
      ![since, start, created, updated].every(Number.isFinite) ||
      created < since || updated < created) return null;
  const segments = Array.isArray(b.appointment_segments) ? b.appointment_segments : [];
  const minutes = segments.reduce((total: number, segment: { duration_minutes?: unknown; intermission_minutes?: unknown }, index) => {
    const n = segment?.duration_minutes;
    const gap = index + 1 < segments.length ? segment?.intermission_minutes ?? 0 : 0;
    return typeof n === "number" && Number.isSafeInteger(n) && n > 0 &&
      typeof gap === "number" && Number.isSafeInteger(gap) && gap >= 0 ? total + n + gap : NaN;
  }, 0);
  if (!Number.isFinite(minutes) || !minutes || minutes > 60 * 24 * 7) return null;
  return {
    bookingId, version, status, customerId: squareId(b.customer_id),
    createdAt: new Date(created).toISOString(), updatedAt: new Date(updated).toISOString(),
    startsAt: new Date(start).toISOString(), endsAt: new Date(start + minutes * 60000).toISOString(),
  };
}

export function bookingCustomer(raw: unknown, id: string) {
  const customer = raw as Record<string, unknown> | null;
  if (!customer || customer.id !== id) return null;
  const clean = (v: unknown, max: number) => typeof v === "string"
    ? v.trim().replace(/\s+/g, " ").slice(0, max) || null : null;
  return {
    name: [clean(customer.given_name, 80), clean(customer.family_name, 80)].filter(Boolean).join(" ") || null,
    email: clean(customer.email_address, 254)?.toLowerCase() ?? null,
    phone: clean(customer.phone_number, 40),
  };
}

// Square lists appointments by start time. Sweep a rolling horizon in small
// windows; notifications handle bookings outside it. A cursor pins both dates.
export const SCAN_WINDOWS = 7;
export function bookingRange(anchor: string, part: number) {
  if (!Number.isInteger(part) || part < 0 || part >= SCAN_WINDOWS) throw new Error("Invalid booking window.");
  const day = 86400000;
  const from = Date.parse(anchor) + (part * 30 - 7) * day;
  return { start_at_min: new Date(from).toISOString(), start_at_max: new Date(from + 30 * day).toISOString() };
}
