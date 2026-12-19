"use client";
import { useEffect, useState } from "react";
import { ArrowRight, ChevronDown } from "lucide-react";
import type { SquareWorkspace } from "../../db/supabase-square";
import type { Details } from "../../lib/client-report";
import { workspaceFetch } from "../workspace-fetch";
import s from "./Reports.module.css";

export const money = (n: number | null) =>
  n == null ? "—" : (n / 100).toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: n % 100 ? 2 : 0 });
export const num = (n: number | null) => (n == null ? "—" : n.toLocaleString("en-US"));
const day = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });

export function useReportInvoices(client: string | null) {
  const [retry, setRetry] = useState(0);
  const [loaded, set] = useState<{ key: string; data?: SquareWorkspace; error?: string }>();
  const key = client + "-" + retry;
  useEffect(() => {
    if (!client) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await workspaceFetch("/api/square?scope=client&clientId=" + encodeURIComponent(client!), {
          cache: "no-store",
          signal: controller.signal,
        });
        const body = await response.json();
        if (!response.ok || !body.data) throw new Error();
        if (!controller.signal.aborted) set({ key, data: body.data });
      } catch {
        if (!controller.signal.aborted) set({ key, error: "Couldn’t load Square invoices." });
      }
    }
    void load();
    return () => controller.abort();
  }, [client, key]);
  const result = client && loaded?.key === key ? loaded : null;
  return { data: result?.data, loading: !!client && !result, error: result?.error, retry: () => setRetry((n) => n + 1) };
}

export function Trend({ detail, prior }: { detail: Details; prior: Details }) {
  const metrics = { leads: "New leads", bookings: "Online bookings", spend: "Ad spend", collected: "Collected" };
  type Metric = keyof typeof metrics;
  const [metric, choose] = useState<Metric>("leads");
  const [focus, setFocus] = useState<number | null>(null);
  const valid = (d: Details) => metric === "leads" || (metric === "bookings" ? d.count : d[metric]) !== null;
  const label = (p: Details["points"][number]) => day(p.start) + (p.last > p.start ? " – " + day(p.last) : "");
  const format = metric === "spend" || metric === "collected" ? money : num;
  const peak = Math.max(1, ...detail.points.map((p) => p[metric]), ...prior.points.map((p) => p[metric]));
  const top = Math.ceil(peak / 2) * 2;
  const point = focus === null ? null : detail.points[focus];
  const before = focus === null ? null : prior.points[focus];
  return (
    <section className={s.panel}>
      <header>
        <h3>Performance trend</h3>
        <select
          aria-label="Chart metric"
          value={metric}
          onChange={(e) => {
            choose(e.target.value as Metric);
            setFocus(null);
          }}
        >
          {Object.entries(metrics).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </header>
      {valid(detail) ? (
        <>
          <div className={s.legend} aria-live="polite">
            <span>{point ? label(point) + " · " + format(point[metric]) : "Selected period"}</span>
            {valid(prior) && (
              <span>{point ? (before ? label(before) + " · " + format(before[metric]) : "No matching day") : "Prior period"}</span>
            )}
          </div>
          <div className={s.chart}>
            <div className={s.axis}>
              {[top, top / 2, 0].map((n) => (
                <span key={n}>{format(n)}</span>
              ))}
            </div>
            <div className={s.bars} onMouseLeave={() => setFocus(null)}>
              {detail.points.map((p, i) => {
                const prev = prior.points[i];
                return (
                  <button
                    type="button"
                    key={i}
                    aria-label={
                      label(p) +
                      " " +
                      metrics[metric] +
                      " " +
                      format(p[metric]) +
                      (prev && valid(prior) ? ", prior " + format(prev[metric]) : "")
                    }
                    onFocus={() => setFocus(i)}
                    onBlur={() => setFocus(null)}
                    onMouseEnter={() => setFocus(i)}
                    onClick={() => setFocus(i)}
                    aria-pressed={focus === i}
                  >
                    {prev && valid(prior) && <i style={{ height: (prev[metric] / top) * 100 + "%" }} />}
                    <b style={{ height: (p[metric] / top) * 100 + "%" }} />
                  </button>
                );
              })}
            </div>
            <div className={s.dates}>
              {detail.points
                .filter((_, i, a) => i === 0 || i === a.length - 1 || (a.length > 4 && i === Math.floor(a.length / 2)))
                .map((p) => (
                  <span key={+p.start}>{day(p.start)}</span>
                ))}
            </div>
          </div>
          <details>
            <summary>
              {detail.step === 1 ? "Daily figures" : "Figures by " + detail.step + "-day interval"} <ChevronDown size={14} />
            </summary>
            <div className={s.scroll}>
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>{metrics[metric]}</th>
                    <th>Prior date</th>
                    <th>Prior value</th>
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: Math.max(detail.points.length, prior.points.length) }, (_, i) => {
                    const a = detail.points[i],
                      b = prior.points[i];
                    return (
                      <tr key={i}>
                        <td>{a ? label(a) : "—"}</td>
                        <td>{a ? format(a[metric]) : "—"}</td>
                        <td>{b ? label(b) : "—"}</td>
                        <td>{b && valid(prior) ? format(b[metric]) : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </details>
        </>
      ) : (
        <p className={s.empty}>No {metrics[metric].toLowerCase()} data for this selection.</p>
      )}
    </section>
  );
}

export function CreditSummary({ detail: d, open }: { detail: Details; open?: () => void }) {
  const groups = ["Tracked", "Expired", "No credit", "Unknown"].map((name, i) => ({
    name,
    color: ["var(--crm-accent)", "#be792b", "#5e91a7", "#a4adbc"][i],
    count: d.journeys.filter((r) => r.credit === name).length,
  }));
  return (
    <section className={s.panel}>
      <header>
        <h3>Online bookings</h3>
        <small>Square</small>
      </header>
      <div className={s.score}>
        <strong>{num(d.count)}</strong>
        <span>{d.count ? Math.round((d.tracked! * 100) / d.count) + "% with tracked ad clicks" : "Confirmed bookings"}</span>
      </div>
      {d.count ? (
        <>
          <div className={s.stack}>
            {groups.map((g) => (g.count ? <i key={g.name} style={{ flex: g.count, background: g.color }} /> : null))}
          </div>
          {groups.map((g) => (
            <div className={s.line} key={g.name}>
              <i style={{ background: g.color }} />
              {g.name}
              <strong>{g.count}</strong>
            </div>
          ))}
        </>
      ) : (
        <p className={s.empty}>{d.count === 0 ? "No confirmed bookings in this period." : "No Square booking data available."}</p>
      )}
      {open && (
        <button className={s.link} onClick={open}>
          View booking details <ArrowRight size={15} />
        </button>
      )}
    </section>
  );
}

export function BookingRows({ detail: d, open }: { detail: Details; open: (id: string) => void }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All");
  const rows = d.journeys.filter(
    (r) =>
      (filter === "All" || r.credit === filter) &&
      [r.booking.contactName, r.booking.serviceType, r.ad?.campaignName, r.source]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  return (
    <section className={s.panel}>
      <header>
        <h3>Booking attribution</h3>
        <div className={s.actions}>
          <input
            type="search"
            aria-label="Search bookings"
            placeholder="Customer or service"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <select aria-label="Ad credit" value={filter} onChange={(e) => setFilter(e.target.value)}>
            {["All", "Tracked", "Expired", "No credit", "Unknown"].map((k) => (
              <option value={k} key={k}>
                {k === "All" ? "All outcomes" : k}
              </option>
            ))}
          </select>
        </div>
      </header>
      <p>Credit requires a matched Meta ad click within seven days before booking. A later Google visit keeps the original click date.</p>
      {rows.length ? (
        <div className={s.scroll}>
          <table className={s.journeys}>
            <thead>
              <tr>
                <th>Customer</th>
                <th>Booked</th>
                <th>Visit history</th>
                <th>Campaign</th>
                <th>Ad credit</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ booking: b, booked, click, source, credit, returned, ad, elapsed }) => (
                <tr key={b.clientId + b.id}>
                  <td>
                    {b.leadId ? (
                      <button className={s.link} onClick={() => open(b.leadId!)}>
                        {b.contactName || "Open lead"}
                      </button>
                    ) : (
                      b.contactName || "Guest"
                    )}
                    <small>{b.serviceType}</small>
                  </td>
                  <td>
                    <small className={s.mobileLabel}>Booked</small>
                    {day(new Date(booked))}
                  </td>
                  <td>
                    {click ? "Ad click " + day(new Date(click.at)) : source}
                    {returned ? " → Google" : ""}
                    <small>
                      {elapsed === null
                        ? "No linked ad click"
                        : elapsed < 86400000
                          ? "Booked within 24 hours"
                          : "Booked " + Math.floor(elapsed / 86400000) + " days later"}
                    </small>
                  </td>
                  <td>
                    <small className={s.mobileLabel}>Campaign</small>
                    {ad?.campaignName || "—"}
                  </td>
                  <td>
                    <span className={s.badge} data-credit={credit}>
                      {credit}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className={s.empty}>No matching bookings.</p>
      )}
    </section>
  );
}
