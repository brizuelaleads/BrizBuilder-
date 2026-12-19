"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Search } from "lucide-react";
import type { CrmAppointment, CrmLead, CrmMetaAdInsight } from "../../db/crm";
import { attributeBookings } from "../../lib/booking-attribution";
import { Badge, dateTime } from "./ui";
import layout from "./AdsLayout.module.css";
import s from "./Attribution.module.css";

function delay(ms: number) {
  const minutes = Math.floor(ms / 60000);
  const hours = Math.floor(minutes / 60);
  if (hours >= 24) return Math.floor(hours / 24) + "d " + hours % 24 + "h";
  return hours ? hours + "h " + minutes % 60 + "m" : minutes ? minutes + " min" : "Under 1 min";
}

function value(booking: CrmAppointment) {
  if (booking.valueCents == null || !booking.valueCurrency || !/^[A-Z]{3}$/.test(booking.valueCurrency)) return "Unknown";
  const format = new Intl.NumberFormat("en-US", { style: "currency", currency: booking.valueCurrency, currencyDisplay: "code" });
  return format.format(booking.valueCents / 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2));
}

export function Attribution({ appointments, leads, insights, clientId, start, now, range, meta, back, websites, parameters }: {
  appointments: CrmAppointment[];
  leads: CrmLead[];
  insights: CrmMetaAdInsight[];
  clientId: string;
  start: string;
  now: number;
  range: string;
  meta: number | null;
  back: () => void;
  websites?: () => void;
  parameters: string;
}) {
  const [search, setSearch] = useState("");
  const [credit, setCredit] = useState("All");
  const [limit, setLimit] = useState(25);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: "start" });
  }, []);
  const rows = useMemo(() => attributeBookings(appointments, leads, insights, clientId, start, now),
    [appointments, leads, insights, clientId, start, now]);
  const filtered = rows.filter(row => (credit === "All" || row.credit === credit) &&
    [row.booking.contactName, row.booking.clientName, row.ad?.campaignName, row.ad?.adName, row.source]
      .join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  const tracked = rows.filter(row => row.credit === "Tracked");
  const unknown = rows.filter(row => row.credit === "Unknown").length;

  return (
    <div className={`crm-view crm-dashboard-view crm-ads-view ${layout.root}`}>
      <div className={layout.top}>
        <h2 ref={heading} tabIndex={-1} className={s.title}>Attribution <small>{range}</small></h2>
        <div className={layout.controls}><button onClick={back}><ArrowLeft /> Back to Ads</button></div>
      </div>
      <div className={s.stats}>
        <div>Meta-reported bookings<strong>{meta ?? "Unavailable"}</strong></div>
        <div>BrizBuilder tracked<strong>{tracked.length}</strong></div>
        <div>Confirmed on Square<strong>{rows.length}</strong></div>
        <div>Unknown credit<strong>{unknown}</strong></div>
      </div>
      <section className={s.panel} aria-label="Customer attribution">
        <div className={s.head}>
          <div><h3>Booking journeys</h3><p>7-day click only · By booking date</p></div>
          <div className={layout.controls}>
            <label className={layout.search}><Search aria-hidden="true" />
              <input type="search" aria-label="Search customers, campaigns or ads" placeholder="Customer, campaign or ad"
                value={search} onChange={e => { setSearch(e.target.value); setLimit(25); }} />
            </label>
            <select aria-label="Filter by ad credit" value={credit}
              onChange={e => { setCredit(e.target.value); setLimit(25); }}>
              {["All", "Tracked", "Expired", "No credit", "Unknown"].map(option =>
                <option key={option} value={option}>{option === "All" ? "All outcomes" : option}</option>)}
            </select>
          </div>
        </div>
        <p className={s.explain}>BrizBuilder estimates ad credit from linked website visits. Meta reports totals separately and may use different attribution settings. A booking sent to Meta doesn’t confirm ad credit.</p>
        {filtered.length ? (
          <table className={s.journeys}>
            <thead><tr><th>Customer</th><th>What happened</th><th>Campaign / ad</th><th>Booking value</th><th>Ad credit</th></tr></thead>
            <tbody>{filtered.slice(0, limit).map(row => (
              <tr key={row.booking.id}>
                <td data-label="Customer"><strong>{row.booking.contactName}</strong>
                  {clientId === "all" && <small>{row.booking.clientName}</small>}
                  <small>{row.click && !row.ad ? "Unmatched Meta link" : row.source}</small>
                </td>
                <td data-label="Journey">
                  {row.click && <span>Clicked {dateTime(new Date(row.click.at).toISOString())}</span>}
                  {row.google && (!row.click || row.returned) && <small>{row.returned ? "Returned via Google" : "Google visit"} · {dateTime(new Date(row.google.at).toISOString())}</small>}
                  <span>Booked {dateTime(row.booking.bookedAt!)}</span>
                  {row.elapsed !== null && <small>{delay(row.elapsed)} after click</small>}
                </td>
                <td data-label="Campaign / ad">{row.ad?.campaignName || "—"}<small>{row.ad?.adName}</small></td>
                <td data-label="Service value">{value(row.booking)}</td>
                <td data-label="Ad credit">
                  <Badge tone={row.credit === "Tracked" ? "green" : row.credit === "Expired" ? "orange" : "neutral"}>{row.credit === "Tracked" ? "Yes \u00b7 Tracked" : row.credit === "Expired" ? "No \u00b7 Expired" : row.credit}</Badge>
                  {row.credit === "Unknown" && <small>{row.click ? "Ad not matched" : "No linked ad click"}</small>}
                </td>
              </tr>
            ))}</tbody>
          </table>
        ) : <p className={s.empty}>{rows.length ? "No bookings match these filters." : "No confirmed Square bookings in this period."}</p>}
        {filtered.length > limit && <div className={layout.controls}><button onClick={() => setLimit(limit + 25)}>Show more</button></div>}
      </section>
      <details className={s.guide}>
        <summary>How credit works and how to set up tracking</summary>
        <p>Tracked means the last recorded paid Meta link matched a synced ad for this business within 168 hours before booking. Returning through Google doesn’t reset that clock. Older clicks expire. An explicitly tagged Google organic visit without a recorded Meta click gets no credit. Views alone never earn click credit.</p>
        <p>Direct Square links, unmatched contacts, and visits before tracking was installed can remain unknown. Values are service prices, not payments.</p>
        <p>Use these URL parameters on Meta ads. Install the booking tracker from Websites / Form setup / Developer instructions on your landing pages and connect the form before sending customers to Square.</p>
        <code>{parameters}</code>
        {websites && <div className={layout.controls}><button onClick={websites}>Open Websites</button></div>}
      </details>
    </div>
  );
}
