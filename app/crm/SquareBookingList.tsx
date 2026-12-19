"use client";

import { useState } from "react";
import { CalendarCheck, RefreshCw } from "lucide-react";
import type { CrmAppointment } from "../../db/crm";
import { Badge, dateTime } from "./ui";
import styles from "./SquareBookingList.module.css";

type Contact = { name: string | null; email: string | null; phone: string | null };

// No phone/email in the CRM bootstrap, the page URL, exports or browser storage.
// Each button belongs to one appointment and drops its result when closed.
export function SquareBookingContact({ booking }: { booking: CrmAppointment }) {
  const [loading, setLoading] = useState(false);
  const [contact, setContact] = useState<Contact | null>(null);
  const [error, setError] = useState("");
  if (booking.source !== "square" || !booking.canViewSquareContact || booking.status !== "CONFIRMED") return null;

  async function toggle() {
    if (contact) {
      setContact(null);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/square", {
        method: "POST", cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scope: "client", clientId: booking.clientId,
          action: "booking_contact", appointmentId: booking.id,
        }),
      });
      const body = await response.json() as { contact?: Contact | null; error?: string };
      if (!response.ok) {
        setError(body.error || "Could not load Square contact details.");
      } else if (!body.contact) {
        setError("Contact details are unavailable for this appointment. Check the booking in Square.");
      } else {
        setContact(body.contact);
      }
    } catch {
      setError("Could not reach Square. Try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className={styles.contact}>
      <button type="button" className={styles.show} disabled={loading} aria-expanded={!!contact}
        onClick={() => void toggle()}>
        {loading ? "Checking Square…" : contact ? "Hide contact" : error ? "Try again" : "View contact"}
      </button>
      {error && <div role="alert">{error}</div>}
      {contact && <div role="status" className={styles.details}>
        {contact.name && contact.name !== booking.contactName && <strong>{contact.name}</strong>}
        <div>Phone <strong>{contact.phone || "Not provided"}</strong></div>
        <div>Email <strong>{contact.email || "Not provided"}</strong></div>
      </div>}
    </div>
  );
}

export function SquareBookingList({ bookings, onRefresh }: {
  bookings: CrmAppointment[];
  onRefresh: () => Promise<void>;
}) {
  const [limit, setLimit] = useState(5);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const term = query.trim().toLowerCase();
  const shown = bookings.filter(b => [b.contactName, b.clientName].join(" ").toLowerCase().includes(term));

  async function refresh() {
    setBusy(true);
    setFailed(false);
    try {
      await onRefresh();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Square bookings" className={styles.panel}>
      <div className={styles.heading}>
        <CalendarCheck aria-hidden="true" size={18} />
        <h3>Square bookings</h3>
        <Badge>{bookings.length}</Badge>
        <button type="button" className={styles.reload} disabled={busy} onClick={() => void refresh()}>
          <RefreshCw size={14} aria-hidden="true" />{busy ? "Refreshing…" : "Refresh list"}
        </button>
      </div>
      <p>Bookings appear by the date the customer booked. They stay separate from lead and ad totals.</p>
      {failed && <div role="alert">Could not refresh bookings. Try again.</div>}
      {(bookings.length > 5 || query) && <input type="search" aria-label="Search Square bookings"
        placeholder="Search by customer or business" value={query}
        onChange={e => { setQuery(e.target.value); setLimit(5); }} />}
      {!shown.length && <p>No matching bookings.</p>}
      {shown.slice(0, limit).map(booking => (
        <article key={booking.id} className={styles.row}>
          <div>
            <strong>{booking.contactName}</strong>
            <small>{booking.clientName}</small>
          </div>
          <div>
            <strong>{dateTime(booking.startsAt)}</strong>
            {booking.bookedAt && <small>Booked {dateTime(booking.bookedAt)}</small>}
          </div>
          <div>
            <Badge tone={booking.status === "CONFIRMED" ? "green" : "neutral"}>
              {booking.status === "CONFIRMED" ? "Confirmed" : booking.status === "NO_SHOW" ? "No-show" : "Canceled"}
            </Badge>
          </div>
          <SquareBookingContact booking={booking} />
        </article>
      ))}
      {shown.length > limit && <button type="button" className={styles.show} onClick={() => setLimit(n => n + 10)}>
        Show more bookings
      </button>}
    </section>
  );
}
