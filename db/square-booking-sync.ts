import { getSupabaseAdminClient as db } from "../lib/supabase/server";
import {
  listBookingLocations, listSquareBookings, readSquareBooking, readSquareCustomer,
  SquareApiError, squareEnvironment,
} from "../lib/square";
import {
  bookingCustomer, bookingRange, canReadBookings, normalizeBooking, SCAN_WINDOWS, squareId,
  type BookingLocation, type BookingPreview, type BookingSummary,
} from "../lib/square-bookings";
import { afterBookingConfirmed } from "./square-booking-meta";
import { canReadPrices } from "../lib/square-booking-value";

// Supabase rows follow the same shape as the existing Square adapter.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
type Token = (connection: Row) => Promise<string>;
type Result = {
  changed?: "activated" | "paused" | "resumed" | "retried";
  locations?: BookingLocation[];
  preview?: BookingPreview;
};

async function checked<T>(query: PromiseLike<{ data: T; error: unknown }>) {
  const { data, error } = await query;
  if (error) throw new Error("Booking sync could not save or load its progress. Try again.");
  return data;
}

export async function bookingSettings(c: Row) {
  const records = (status: string) => db().from("square_booking_records")
    .select("id", { count: "exact", head: true }).eq("connection_id", c.id)
    .not("first_confirmed_at", "is", null).eq("status", status);
  const jobs = () => db().from("square_booking_jobs")
    .select("event_id", { count: "exact", head: true }).eq("connection_id", c.id)
    .is("finished_at", null);
  let counts: BookingSummary | null = null;
  if (c.booking_since) {
    const results = await Promise.all([
      records("CONFIRMED"), records("CANCELED"), records("NO_SHOW"),
      jobs().lt("attempts", 8), jobs().gte("attempts", 8),
    ]);
    if (results.every(r => !r.error && r.count !== null)) {
      const [confirmed, cancelled, missed, pending, failed] = results.map(r => Number(r.count));
      counts = { confirmed, cancelled, missed, pending, failed };
    }
  }
  return {
    since: c.booking_since as string | null, paused: Boolean(c.booking_paused),
    locationName: c.booking_location_name as string | null,
    lastChecked: c.booking_checked_at as string | null, issue: c.booking_issue as string | null,
    counts, pricesReadable: canReadPrices(c.scopes), metaSharing: await metaSharingFor(c),
  };
}

async function metaSharingFor(c: Row) {
  if (!c.client_id) return false;
  const { data } = await db().from("meta_conversion_credentials").select("share_square_bookings")
    .eq("organization_id", c.organization_id).eq("client_id", c.client_id).maybeSingle();
  return data?.share_square_bookings === true;
}

function change(c: Row, fields: Row) {
  return db().from("square_connections").update(fields).eq("id", c.id)
    .eq("environment", c.environment).eq("merchant_id", c.merchant_id)
    .eq("organization_id", c.organization_id).eq("client_id", c.client_id)
    .eq("connected_at", c.connected_at).is("disconnected_at", null)
    .eq("booking_paused", c.booking_paused);
}

// Only called after owner and client authorization. Setup previews count the
// first page in memory. Never save a prior booking or return a customer's name.
export async function configureBookings(c: Row, input: Record<string, unknown>, access: Token): Promise<Result> {
  if (c.environment !== squareEnvironment()) throw new Error("Reconnect Square in the current environment.");
  const action = input.action;
  const now = new Date().toISOString();
  const restart = { booking_anchor: now, booking_next_scan: now, booking_window: 0,
    booking_cursor: null, booking_issue: null };
  if (!c.booking_since && ["booking_locations", "booking_preview", "booking_activate"].includes(String(action))) {
    const token = await access(c);
    const locations = await listBookingLocations(token);
    if (action === "booking_locations") return { locations };
    const location = locations.find(l => l.id === squareId(input.locationId));
    if (!location) throw new Error("Choose an active location from this Square account.");
    const page = await listSquareBookings(token, location.id, {
      start_at_min: now, start_at_max: new Date(Date.parse(now) + 30 * 86400000).toISOString(),
    });
    if (action === "booking_preview") {
      const exampleCount = page.bookings.filter(raw =>
        normalizeBooking(raw, { locationId: location.id, since: "1970-01-01T00:00:00Z" })?.status === "CONFIRMED"
      ).length;
      return { preview: { location, exampleCount, more: Boolean(page.cursor) } };
    }
    if (input.approved !== true) throw new Error("Approve the selected location before starting.");
    await checked(change(c, {
      ...restart, booking_since: new Date().toISOString(), booking_paused: false,
      booking_location_id: location.id, booking_location_name: location.name,
    }).is("booking_since", null).select("id").single());
    return { changed: "activated" };
  }
  if (!c.booking_since) throw new Error("Preview the Square location first.");
  if (action === "booking_pause" && !c.booking_paused) {
    await checked(change(c, { booking_paused: true }).eq("booking_since", c.booking_since).select("id").single());
    return { changed: "paused" };
  }
  if (action === "booking_resume" && c.booking_paused) {
    await checked(change(c, { ...restart, booking_paused: false }).eq("booking_since", c.booking_since).select("id").single());
    return { changed: "resumed" };
  }
  if (action === "booking_retry" && !c.booking_paused) {
    await checked(change(c, restart).eq("booking_since", c.booking_since).select("id").single());
    await checked(db().from("square_booking_jobs").update({ attempts: 0, due_at: now, lease: null })
      .eq("connection_id", c.id).is("finished_at", null).gte("attempts", 8).lte("due_at", now));
    return { changed: "retried" };
  }
  throw new Error("Booking settings have changed. Refresh and try again.");
}

function activeConnections() {
  return db().from("square_connections").select("*").eq("environment", squareEnvironment())
    .is("disconnected_at", null).eq("booking_paused", false).in("status", ["connected", "attention"]);
}

function selection(c: Row) {
  return { locationId: String(c.booking_location_id), since: String(c.booking_since) };
}

// Resolve the local row inside the authorized business. Neither the Square
// customer ID nor the external booking ID may come from the browser.
export async function readBookingContact(c: Row, appointmentId: unknown, access: Token) {
  const match = typeof appointmentId === "string" &&
    /^square:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(appointmentId);
  if (!match || !c.client_id || !c.booking_since || c.booking_paused ||
      !canReadBookings(c.scopes) || c.environment !== squareEnvironment()) return null;
  const record = await checked(db().from("square_booking_records").select("booking_id,customer_id")
    .eq("id", match[1]).eq("connection_id", c.id).eq("organization_id", c.organization_id)
    .eq("client_id", c.client_id).not("first_confirmed_at", "is", null).eq("status", "CONFIRMED")
    .maybeSingle());
  const id = squareId(record?.booking_id);
  const customerId = squareId(record?.customer_id);
  if (!id || !customerId) return null;
  const token = await access(c);
  const current = normalizeBooking(await readSquareBooking(token, id), selection(c));
  if (current?.status !== "CONFIRMED" || current.customerId !== customerId) return null;
  const person = bookingCustomer(await readSquareCustomer(token, customerId), customerId);
  if (!person) return null;
  // A pause, disconnect or change of merchant during the remote reads must
  // prevent disclosure even if the old token was still valid at Square.
  const active = await checked(activeConnections().eq("id", c.id).eq("client_id", c.client_id)
    .eq("organization_id", c.organization_id).eq("merchant_id", c.merchant_id)
    .eq("connected_at", c.connected_at).eq("booking_since", c.booking_since)
    .eq("booking_location_id", c.booking_location_id).maybeSingle());
  return active ? { name: person.name, phone: person.phone, email: person.email } : null;
}

async function processBooking(job: Row, access: Token) {
  const c = await checked(activeConnections().eq("id", job.connection_id).maybeSingle()) as Row | null;
  if (!c || !canReadBookings(c.scopes)) return; // A pause can race a lease.
  const id = squareId(job.booking_id);
  if (!id) throw new Error("Invalid booking reference.");
  const token = await access(c);
  const raw = await readSquareBooking(token, id);
  const booking = normalizeBooking(raw, selection(c));
  if (booking) {
    let customer = null;
    let retryCustomer = false;
    if (booking.status === "CONFIRMED" && booking.customerId) {
      try {
        customer = bookingCustomer(await readSquareCustomer(token, booking.customerId), booking.customerId);
        // A successful lookup may only return a phone or email. Distinguish
        // an unnamed customer from a failed lookup awaiting a retry.
        if (customer && !customer.name) customer.name = "Square customer";
      } catch (error) {
        // Preserve the appointment even when contact lookup is unavailable.
        retryCustomer = !(error instanceof SquareApiError && error.status === 404);
        if (!retryCustomer) customer = { name: "Square customer", phone: null, email: null };
      }
    }
    await checked(db().rpc("save_square_booking", {
      p_connection: c.id, p_environment: c.environment, p_merchant: c.merchant_id,
      p_location: c.booking_location_id, p_since: c.booking_since, p_booking: booking, p_customer: customer,
    }));
    if (retryCustomer) throw new Error("Customer lookup needs a retry.");
    if (await afterBookingConfirmed(c, raw, booking, customer, token))
      throw new Error("Meta could not be reached. Retry the send.");
  }
  await settle(job, { finished_at: new Date().toISOString() });
}

async function settle(job: Row, update: Row) {
  await checked(db().from("square_booking_jobs").update({ ...update, lease: null })
    .eq("connection_id", job.connection_id).eq("event_id", job.event_id).eq("lease", job.lease));
}

export async function drainBookingQueue(access: Token) {
  const jobs = await checked(db().rpc("claim_square_bookings", {
    p_environment: squareEnvironment(), p_limit: 6,
  })) as Row[] | null;
  // Share a refresh only within the same authorization and worker invocation.
  const tokens = new Map<string, Promise<string>>();
  const token: Token = c => {
    const key = c.id + "/" + c.connected_at;
    const pending = tokens.get(key) ?? access(c);
    tokens.set(key, pending);
    return pending;
  };
  await Promise.all((jobs ?? []).map(async job => {
    try {
      await processBooking(job, token);
    } catch {
      const wait = Math.min(3600, 30 * 2 ** job.attempts);
      await settle(job, { due_at: new Date(Date.now() + (job.attempts >= 8 ? 0 : wait * 1000)).toISOString() });
    }
  }));
}

// One run reads every upcoming window, then is due again on the next tick. A
// very busy location stops at the page limit and picks up where it left off.
const PAGES_PER_RUN = 14;

async function scan(c: Row, access: Token) {
  const now = new Date().toISOString();
  const anchor = c.booking_anchor ?? now;
  let part = Number(c.booking_window);
  let cursor: string | null = c.booking_cursor ?? null;
  let changes: Row;
  try {
    const token = await access(c);
    for (let read = 0; read < PAGES_PER_RUN && part < SCAN_WINDOWS; read++) {
      const page = await listSquareBookings(token, c.booking_location_id, bookingRange(anchor, part), cursor);
      const references = page.bookings.flatMap(raw => {
        const item = normalizeBooking(raw, selection(c));
        return item ? [{ id: item.bookingId, version: item.version }] : [];
      });
      if (references.length) await checked(db().rpc("queue_square_booking_page", {
        p_connection: c.id, p_since: c.booking_since, p_page: references,
      }));
      cursor = page.cursor;
      if (!cursor) part += 1;
    }
    const done = part >= SCAN_WINDOWS;
    changes = {
      booking_anchor: done ? null : anchor, booking_window: done ? 0 : part,
      booking_cursor: cursor, booking_issue: null, booking_checked_at: now, booking_next_scan: now,
    };
  } catch (error) {
    const needsAccess = error instanceof SquareApiError && (error.unauthorized || error.status === 403);
    changes = {
      booking_anchor: anchor, booking_window: part,
      booking_cursor: error instanceof SquareApiError && error.status === 400 ? null : cursor,
      booking_issue: needsAccess ? "Check your Square appointment permissions and reconnect."
        : "The last Square check failed. BrizBuilder will retry automatically.",
      booking_next_scan: new Date(Date.now() + (needsAccess ? 15 : 2) * 60000).toISOString(),
    };
  }
  await checked(change(c, changes).eq("booking_since", c.booking_since).eq("booking_next_scan", c.booking_next_scan));
}

export async function scanBookingWindows(access: Token) {
  const connections = await checked(activeConnections().lte("booking_next_scan", new Date().toISOString())
    .order("booking_next_scan").limit(5)) as Row[] | null;
  await Promise.all((connections ?? []).map(c => scan(c, access)));
}
