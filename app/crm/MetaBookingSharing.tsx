"use client";

/**
 * The owner's switch for sending confirmed online bookings to Meta's
 * Conversions API, so Meta can verify which bookings came from the ads.
 * Off by default; only bookings made after it is switched on are sent.
 */
export function MetaBookingSharing({
  clientId,
  enabled,
  live,
  mutate,
}: {
  clientId: string;
  enabled: boolean;
  /** False while the Meta connection still sends to Test Events. */
  live: boolean;
  mutate: (payload: Record<string, unknown>, success: string) => Promise<unknown>;
}) {
  return (
    <div className="crm-connection-note">
      <p>
        <strong>Square bookings: {enabled ? "sent to Meta" : "not sent"}</strong>
        <br />
        {enabled
          ? "Each new confirmed online booking goes to Meta once as a Schedule event, with the customer's email and phone hashed and the booked service price. The Ads tab shows how many Meta credits to the ads."
          : "Turn this on to verify which bookings came from the ads. Each new confirmed booking would go to Meta once, with the customer's email and phone hashed and the booked service price. Make sure the business has agreed first."}
        {live ? "" : " This connection is still in test mode, so Meta will not credit any bookings until you choose Go live."}
      </p>
      <button
        type="button"
        className="crm-button-secondary"
        onClick={() =>
          window.confirm(
            enabled
              ? "Stop sending Square bookings to Meta? Bookings already sent stay in Meta."
              : "Send new confirmed Square bookings to Meta? Each one shares the customer's hashed email and phone and the service price with Meta. Only bookings made from now on are sent.",
          ) &&
          void mutate(
            { action: "set_meta_booking_sharing", clientId, enabled: !enabled },
            enabled ? "Square bookings are no longer sent to Meta." : "New Square bookings will be sent to Meta.",
          ).catch(() => {})
        }
      >
        {enabled ? "Stop sending bookings" : "Send bookings to Meta"}
      </button>
    </div>
  );
}
