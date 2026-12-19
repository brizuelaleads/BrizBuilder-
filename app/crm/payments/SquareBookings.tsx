"use client";

import { useState, type CSSProperties, type Ref } from "react";
import { CalendarCheck } from "lucide-react";
import type { SquareWorkspace } from "../../../db/supabase-square";
import type { BookingLocation, BookingPreview } from "../../../lib/square-bookings";
import { Badge, dateTime } from "../ui";
import card from "./Payments.module.css";
import styles from "./SquareBookings.module.css";

type Props = {
  panelRef: Ref<HTMLElement>;
  data: SquareWorkspace;
  clientId: string;
  connectHref: string;
  onData: (workspace: SquareWorkspace) => void;
};

export function SquareBookings({ panelRef, data, clientId, connectHref, onData }: Props) {
  const [locations, setLocations] = useState<BookingLocation[]>([]);
  const [locationId, setLocationId] = useState("");
  const [preview, setPreview] = useState<BookingPreview | null>(null);
  const [approved, setApproved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const settings = data.connection?.status === "revoked" ? null : data.bookings;
  const counts = settings?.counts;
  const connected = data.connection && data.connection.status !== "revoked";
  const bookingHref = connectHref + "&purpose=bookings";
  if (!settings && !data.canConnect) return null;

  async function run(action: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = action === "refresh"
        ? await fetch("/api/square?scope=client&clientId=" + encodeURIComponent(clientId), { cache: "no-store" })
        : await fetch("/api/square", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, clientId, scope: "client", locationId, approved }),
        });
      const body = await response.json() as {
        data?: SquareWorkspace;
        result?: { locations?: BookingLocation[]; preview?: BookingPreview };
        error?: string;
      };
      if (!response.ok || !body.data) throw new Error(body.error || "Check Square access and try again.");
      onData(body.data);
      if (body.result?.locations) {
        const list = body.result.locations;
        setLocations(list);
        setLocationId(list.length === 1 ? list[0].id : "");
        if (!list.length) setError("Square has no active locations. Check your account and try again.");
      }
      if (body.result?.preview) setPreview(body.result.preview);
      if (action === "booking_retry") setNotice("A fresh check is scheduled for the next sync.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not check Square appointments.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section ref={panelRef} tabIndex={-1} className={`crm-panel ${styles.panel}`} aria-label="Square online bookings" aria-busy={busy}>
      <header>
        <h3><CalendarCheck aria-hidden="true" />Square online bookings</h3>
        <div className={styles.badges}>
          {settings?.since && <Badge tone={settings.paused ? "orange" : "green"}>
            {settings.paused ? "Paused" : "Active"}
          </Badge>}
          {data.environment !== "production" && <Badge tone="orange">Sandbox</Badge>}
          <Badge tone={settings?.metaSharing ? "green" : undefined}>{settings?.metaSharing ? "Sent to Meta" : "Meta sharing off"}</Badge>
        </div>
      </header>
      {!settings?.since ? (
        <div className={styles.setup}>
          <p>Show new online bookings in Leads and on your calendar. Square handles booking, deposits, cancellations and no-show fees.</p>
          {!settings ? (
            <div className={styles.row}>
              <a className="crm-button-primary" href={bookingHref}>
                {connected ? "Add booking access" : "Connect bookings"}
              </a>
              <small>{connected ? "Keeps your current invoice permissions." : "Read-only access to locations, appointments and customers."}</small>
            </div>
          ) : !data.canConnect ? <p>An owner can finish setup.</p> : (
            <>
              <div className={styles.row}>
                {!locations.length ? (
                  <button type="button" className="crm-button-primary" disabled={busy} onClick={() => void run("booking_locations")}>
                    Find Square locations
                  </button>
                ) : (
                  <>
                    <select aria-label="Square location" value={locationId} disabled={busy} onChange={e => {
                      setLocationId(e.target.value);
                      setPreview(null);
                      setApproved(false);
                    }}>
                      <option value="">Choose a location</option>
                      {locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                    </select>
                    <button type="button" className="crm-button-secondary" disabled={busy || !locationId}
                      onClick={() => void run("booking_preview")}>Preview bookings</button>
                  </>
                )}
              </div>
              {preview && preview.location.id === locationId && (
                <div className={styles.preview}>
                  <strong>{preview.location.name} · Next 30 days</strong>
                  <p>{preview.exampleCount}{preview.more ? "+" : ""} confirmed online {preview.exampleCount === 1 && !preview.more ? "booking" : "bookings"} found. Preview only. Existing bookings stay out of the sync.</p>
                  <p>Includes every staff member and service at this location, including direct Square links. BrizBuilder uses email and phone to match contacts. It saves the appointment and customer name and links or creates a CRM lead. Leads and contacts remain if you disconnect.</p>
                  <label>
                    <input type="checkbox" checked={approved} disabled={busy} onChange={e => setApproved(e.target.checked)} />
                    I authorize BrizBuilder to import new bookings for this location into Leads and Calendar.
                  </label>
                  <button type="button" className="crm-button-primary" disabled={!approved || busy}
                    onClick={() => void run("booking_activate")}>Start tracking</button>
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        <>
          <p className={card.lead}><strong>{settings.locationName}</strong>, all staff and services since {dateTime(settings.since)}</p>
          {!settings.pricesReadable && data.canConnect && (
            <div className={styles.callout}>
              <div>
                <strong>Show what each booking is worth</strong>
                <p>Let BrizBuilder read service prices from Square. It can&apos;t change them.</p>
              </div>
              <a className="crm-button-primary" href={bookingHref}>Allow price access</a>
            </div>
          )}
          {counts ? (
            <dl className={`${card.cells} ${card.big}`} style={{ "--cells": 5 } as CSSProperties}>
              <div><dt>Confirmed</dt><dd>{counts.confirmed}</dd></div>
              <div><dt>Canceled</dt><dd>{counts.cancelled}</dd></div>
              <div><dt>No-shows</dt><dd>{counts.missed}</dd></div>
              <div><dt>Waiting</dt><dd>{counts.pending}</dd></div>
              <div><dt>Failed</dt><dd>{counts.failed}</dd></div>
            </dl>
          ) : <p className={card.quiet}>Booking counts are unavailable. Refresh to try again.</p>}
          {(settings.paused || settings.issue || Boolean(counts?.failed)) && (
            <div className={styles.notes}>
              {settings.paused && <p>Existing appointments stay visible. Resuming checks for changes during the pause.</p>}
              {settings.issue && <p role="alert">{settings.issue}</p>}
              {Boolean(counts?.failed) && <p role="alert">Some updates failed. Check access and retry.</p>}
            </div>
          )}
          <div className={card.foot}>
            <p>
              {settings.lastChecked ? "Last checked " + dateTime(settings.lastChecked) + "." : "Waiting for the first check."}{" "}
              {settings.paused ? null : "BrizBuilder checks Square about every minute, for appointments up to 6 months away. "}
              Counts include direct bookings. Square does not tell us which ad led to a booking; Meta can, once bookings are sent to it from Connections.
            </p>
            <div className={card.actions}>
              <button type="button" className="crm-button-secondary" disabled={busy} onClick={() => void run("refresh")}>Refresh counts</button>
              {data.canConnect && (
                <>
                  <button type="button" className="crm-button-secondary" disabled={busy}
                    onClick={() => void run(settings.paused ? "booking_resume" : "booking_pause")}>
                    {settings.paused ? "Resume sync" : "Pause sync"}
                  </button>
                  {!settings.paused && <button type="button" className="crm-button-secondary" disabled={busy}
                    onClick={() => void run("booking_retry")}>Retry sync</button>}
                  {settings.issue && <a className="crm-button-secondary" href={bookingHref}>Reconnect Square</a>}
                </>
              )}
            </div>
          </div>
        </>
      )}
      {((settings && data.environment !== "production") || error || busy || notice) && (
        <div className={styles.notes}>
          {settings && data.environment !== "production" && <small>Sandbox appointments stay off the live calendar.</small>}
          {error && <p role="alert">{error}</p>}
          {(busy || notice) && <small role="status">{busy ? "Checking Square…" : notice}</small>}
        </div>
      )}
    </section>
  );
}
