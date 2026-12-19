import { getSupabaseAdminClient as db } from "../lib/supabase/server";
import { readCatalogObjects } from "../lib/square";
import type { BookingSnapshot } from "../lib/square-bookings";
import {
  bookedVariations, bookingValue, canReadPrices, decideMetaBooking, metaBookingEventId,
} from "../lib/square-booking-value";

// After a confirmed booking is saved: record what the booked services cost,
// then, only if the business switched it on, send the booking to Meta once as
// a Schedule event. The booking itself is already saved, so nothing here can
// lose it. Returns true when Meta could not be reached: the caller leaves the
// job on its own retry schedule, and the stable event id keeps a repeat from
// counting twice. A refusal by Meta is final and shown on the Ads tab.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
type Customer = { name: string | null; email: string | null; phone: string | null } | null;

export async function afterBookingConfirmed(
  c: Row,
  raw: unknown,
  booking: BookingSnapshot,
  customer: Customer,
  token: string,
): Promise<boolean> {
  if (booking.status !== "CONFIRMED" || !c.client_id) return false;
  try {
    const { data: record } = await db().from("square_booking_records")
      .select("id,value_cents,value_currency,meta_status,booked_at,first_confirmed_at")
      .eq("connection_id", c.id).eq("booking_id", booking.bookingId)
      .eq("organization_id", c.organization_id).eq("client_id", c.client_id)
      .not("first_confirmed_at", "is", null).maybeSingle();
    if (!record) return false;

    let valueCents = record.value_cents == null ? null : Number(record.value_cents);
    let currency = record.value_currency as string | null;
    if (valueCents == null && canReadPrices(c.scopes)) {
      const ids = bookedVariations(raw);
      const value = ids ? bookingValue(ids, await readCatalogObjects(token, ids)) : null;
      if (value) {
        valueCents = value.cents;
        currency = value.currency;
        await db().from("square_booking_records")
          .update({ value_cents: value.cents, value_currency: value.currency })
          .eq("id", record.id).is("value_cents", null);
      }
    }

    if (record.meta_status != null) return false;
    const { data: sharing } = await db().from("meta_conversion_credentials")
      .select("share_square_bookings,share_square_bookings_since")
      .eq("organization_id", c.organization_id).eq("client_id", c.client_id).maybeSingle();
    const decision = decideMetaBooking({
      sharingSince: sharing?.share_square_bookings ? sharing.share_square_bookings_since ?? null : null,
      bookedAt: String(record.booked_at),
      now: Date.now(),
      email: customer?.email ?? null,
      phone: customer?.phone ?? null,
    });
    if (!decision.send) {
      if (decision.reason !== "sharing_off")
        await db().from("square_booking_records").update({ meta_status: "skipped" })
          .eq("id", record.id).is("meta_status", null);
      return false;
    }

    // Claim the one send. A second worker that loses this race stops here.
    const { data: claimed } = await db().from("square_booking_records")
      .update({ meta_status: "sending" }).eq("id", record.id).is("meta_status", null).select("id");
    if (!claimed?.length) return false;

    // Loaded only when a booking is actually sent, so the booking sync does
    // not pull Meta credential handling in for businesses that never share.
    const { dispatchMetaConversion } = await import("../lib/meta-conversions-store");
    const outcome = await dispatchMetaConversion({
      organizationId: String(c.organization_id),
      clientId: String(c.client_id),
      eventName: "Schedule",
      eventId: metaBookingEventId(booking.bookingId),
      // A Square booking carries no browser details, so it is not presented
      // as a website event. Meta matches it on the hashed email and phone.
      actionSource: "system_generated",
      eventTime: Math.floor(Date.parse(String(record.booked_at)) / 1000),
      identity: { email: customer?.email ?? null, phone: customer?.phone ?? null },
      attribution: {},
      customData: valueCents != null && currency ? { value: valueCents / 100, currency } : undefined,
    });
    const unreachable = outcome.status === "error";
    await db().from("square_booking_records")
      .update({ meta_status: outcome.ok ? "sent" : unreachable ? null : "failed" })
      .eq("id", record.id).eq("meta_status", "sending");
    return unreachable;
  } catch {
    // See the contract above: the booking itself is already saved.
    return false;
  }
}
