"use client";
import { workspaceFetch as fetch } from "../workspace-fetch";

import { useEffect, useState } from "react";
import type { CrmAppointment } from "../../db/crm";
import styles from "./SquareBookingContact.module.css";

type Contact = { name: string | null; email: string | null; phone: string | null };
type Result = { key: string; contact?: Contact; error?: string };

// Only request details for the open record. Never merge the result into the
// saved lead, its edit form, browser storage, the CRM bootstrap or exports.
export function useSquareBookingContact(booking: CrmAppointment | null) {
  const clientId = booking?.clientId;
  const appointmentId = booking?.source === "square" && booking.canViewSquareContact &&
    booking.status === "CONFIRMED" ? booking.id : null;
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const key = appointmentId ? JSON.stringify([clientId, appointmentId, attempt]) : null;
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    async function load(requestKey: string) {
      try {
        const response = await fetch("/api/square", {
          method: "POST", cache: "no-store", signal: controller.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ scope: "client", clientId, action: "booking_contact", appointmentId }),
        });
        const body = await response.json() as { contact?: Contact | null; error?: string };
        if (controller.signal.aborted) return;
        if (response.ok && body.contact) {
          setResult({ key: requestKey, contact: body.contact });
        } else {
          setResult({ key: requestKey, error: body.error || "Contact details are unavailable. Check the booking in Square." });
        }
      } catch {
        if (!controller.signal.aborted) setResult({ key: requestKey, error: "Could not reach Square." });
      }
    }
    void load(key);
    return () => controller.abort();
  }, [appointmentId, clientId, key]);
  const current = key && result?.key === key ? result : null;
  return {
    contact: current?.contact, error: current?.error, loading: !!key && !current,
    retry: () => setAttempt(value => value + 1),
  };
}

function CalendarContact({ booking }: { booking: CrmAppointment }) {
  const { contact, loading, error, retry } = useSquareBookingContact(booking);
  if (loading) return <div role="status">Checking Square…</div>;
  if (error) return <div role="alert">{error} <button type="button" className={styles.show} onClick={retry}>Try again</button></div>;
  return contact && <div role="status" className={styles.details}>
    {contact.name && contact.name !== booking.contactName && <strong>{contact.name}</strong>}
    <div>Phone <strong>{contact.phone || "Not provided"}</strong></div>
    <div>Email <strong>{contact.email || "Not provided"}</strong></div>
  </div>;
}

export function SquareBookingContact({ booking }: { booking: CrmAppointment }) {
  const [open, setOpen] = useState(false);
  if (booking.source !== "square" || !booking.canViewSquareContact || booking.status !== "CONFIRMED") return null;
  return (
    <div className={styles.contact}>
      <button type="button" className={styles.show} aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? "Hide contact" : "View contact"}
      </button>
      {open && <CalendarContact key={booking.id} booking={booking} />}
    </div>
  );
}
