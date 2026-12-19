"use client";

import { useMemo, useState, type CSSProperties } from "react";
import type { CrmAppointment, CrmLead } from "../../../db/crm";
import type { SquareWorkspace } from "../../../db/supabase-square";
import { buildAdsMoney, type MoneyPoint } from "../../../lib/ads-money";
import { changePercent } from "../../../lib/payments-list";
import { money, plural } from "./format";
import styles from "./Payments.module.css";

// The one brand-coloured surface on the tab. It leads with money that has
// actually arrived, keeps what is still owed beside it, and lets the same chart
// show everything the business earned, including jobs and bookings that were
// not paid through an invoice.

const DAY_MS = 86_400_000;
const RANGES = [
  { days: 7, label: "7D", name: "7 days" },
  { days: 30, label: "30D", name: "30 days" },
  { days: 90, label: "90D", name: "90 days" },
  { days: 365, label: "12M", name: "12 months" },
];
const OPEN = ["unpaid", "partially_paid", "scheduled", "payment_pending"];
/** The server lists this many invoices at most; past it, history is partial. */
const LISTED_INVOICES = 200;

type Source = "invoicedCents" | "bookedCents" | "wonCents";
const SOURCES: { key: Source; label: string }[] = [
  { key: "invoicedCents", label: "Invoices" },
  { key: "bookedCents", label: "Online bookings" },
  { key: "wonCents", label: "Won jobs" },
];

const isoDay = (at: number) => new Date(at).toISOString().slice(0, 10);

function pointLabel(point: MoneyPoint) {
  const short = (iso: string) =>
    new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return point.from === point.to ? short(point.from) : `${short(point.from)} to ${short(point.to)}`;
}

export function PaymentsOverview({
  data,
  isClient,
  leads,
  appointments,
  onShowOverdue,
}: {
  data: SquareWorkspace;
  /** False for the agency's own account, which bills businesses, not leads. */
  isClient: boolean;
  leads: CrmLead[];
  appointments: CrmAppointment[];
  onShowOverdue: () => void;
}) {
  const [openedAt] = useState(() => Date.now());
  const [days, setDays] = useState(30);
  const [picked, setPicked] = useState<"collected" | "revenue" | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const currency = data.connection?.currency ?? "USD";
  const range = RANGES.find((item) => item.days === days) ?? RANGES[1];

  const { now, before, previousStart, recordsFrom } = useMemo(() => {
    const sales = {
      invoices: data.canInvoice ? data.invoices : [],
      leads: isClient ? leads : [],
      appointments: isClient ? appointments : [],
      spend: [],
      spendKnown: false,
    };
    const start = openedAt - days * DAY_MS;
    const previousEnd = start - DAY_MS;
    const from = isoDay(previousEnd - days * DAY_MS);
    const oldest = (dates: (string | undefined)[]) => dates.filter((at): at is string => Boolean(at)).sort()[0] ?? null;
    const invoicesFrom =
      sales.invoices.length >= LISTED_INVOICES ? null : oldest(sales.invoices.map((invoice) => invoice.createdAt));
    return {
      now: buildAdsMoney({ ...sales, rangeStart: isoDay(start), now: openedAt }),
      before: buildAdsMoney({ ...sales, rangeStart: from, now: previousEnd }),
      previousStart: from,
      recordsFrom: {
        collected: invoicesFrom,
        revenue: sales.invoices.length >= LISTED_INVOICES
          ? null
          : oldest([
              ...sales.invoices.map((invoice) => invoice.createdAt),
              ...sales.leads.map((lead) => lead.createdAt),
              ...sales.appointments.map((item) => item.bookedAt),
            ]),
      },
    };
  }, [data.canInvoice, data.invoices, isClient, leads, appointments, days, openedAt]);

  // Open on the figure that has something to say, until someone chooses.
  const canCompareSources = isClient && data.canInvoice;
  const view = !data.canInvoice
    ? "revenue"
    : picked ?? (isClient && !now.paidInvoices && now.revenueCents ? "revenue" : "collected");
  const collected = view === "collected";
  const total = collected ? now.invoicedCents : now.revenueCents ?? 0;
  const change = changePercent(
    total,
    collected ? before.invoicedCents : before.revenueCents ?? 0,
    recordsFrom[view],
    previousStart,
  );
  const keys: Source[] = collected ? ["invoicedCents"] : SOURCES.map((source) => source.key);
  const sumOf = (point: MoneyPoint) => keys.reduce((sum, key) => sum + point[key], 0);
  const peak = Math.max(0, ...now.points.map(sumOf));
  const point = active == null ? null : now.points[active];
  const known = data.connection != null || data.invoices.length > 0 || !collected;

  const open = data.invoices.filter((invoice) => OPEN.includes(invoice.status));
  const partPaid = open.reduce((sum, invoice) => sum + invoice.paidCents, 0);
  const today = isoDay(openedAt);
  const late = open.filter(
    (invoice) => ["unpaid", "partially_paid"].includes(invoice.status) && invoice.dueDate < today,
  ).length;

  return (
    <section className={styles.overview} aria-label="Financial overview">
      <div className={styles.revenue}>
        <div className={styles.overviewTop}>
          {canCompareSources ? (
            <div className={styles.switch} role="group" aria-label="Figure shown">
              {(["collected", "revenue"] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  className="crm-plain"
                  aria-pressed={view === option}
                  onClick={() => { setPicked(option); setActive(null); }}
                >
                  {option === "collected" ? "Collected" : "All revenue"}
                </button>
              ))}
            </div>
          ) : (
            <h2>{collected ? "Collected" : "All revenue"}</h2>
          )}
          <div className={styles.ranges} role="group" aria-label="Date range">
            {RANGES.map((option) => (
              <button
                key={option.days}
                type="button"
                className="crm-plain"
                aria-label={`Last ${option.name}`}
                aria-pressed={days === option.days}
                onClick={() => { setDays(option.days); setActive(null); }}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <p className={styles.total} aria-live="polite">
          <strong>{known ? money(total, currency) : "—"}</strong>
          {change == null ? null : (
            <span>
              {change === 0 ? "Same as" : `${change > 0 ? "Up" : "Down"} ${Math.abs(change).toLocaleString()}% from`} the{" "}
              {range.name} before
            </span>
          )}
        </p>
        <p className={styles.made}>
          {collected ? (
            !known ? "Square isn't connected yet"
            : now.paidInvoices ? `From ${plural(now.paidInvoices, "paid invoice")}`
            : `No invoices paid in the last ${range.name}`
          ) : (
            SOURCES.map((source) => (
              <span key={source.key}>
                <i data-source={source.key} aria-hidden="true" />
                {source.label} <b>{money(now[source.key], currency)}</b>
              </span>
            ))
          )}
        </p>

        <div className={styles.chart}>
          <div className={styles.bars} data-empty={peak ? undefined : ""} aria-hidden="true" onMouseLeave={() => setActive(null)}>
            {now.points.map((bar, index) => (
              <span
                key={bar.from}
                data-dim={active != null && active !== index ? "" : undefined}
                onMouseEnter={() => setActive(index)}
                onClick={() => setActive(index)}
              >
                {keys.map((key) =>
                  bar[key] > 0 ? (
                    <i key={key} data-source={key} style={{ height: `${Math.max((bar[key] / peak) * 100, 2)}%` }} />
                  ) : null,
                )}
              </span>
            ))}
          </div>
          <div className={styles.axis} aria-hidden="true">
            <span>{pointLabel(now.points[0])}</span>
            {peak > 0 ? <span>Best {now.byWeek ? "week" : "day"} {money(peak, currency)}</span> : null}
            <span>{pointLabel(now.points[now.points.length - 1])}</span>
          </div>
          {point && active != null ? (
            <output
              className={styles.tip}
              style={{ left: `clamp(72px, ${((active + 0.5) / now.points.length) * 100}%, calc(100% - 72px))` } as CSSProperties}
            >
              <span>{pointLabel(point)}</span>
              <strong>{money(sumOf(point), currency)}</strong>
              {collected
                ? null
                : SOURCES.filter((source) => point[source.key] > 0).map((source) => (
                    <span key={source.key}>{source.label} {money(point[source.key], currency)}</span>
                  ))}
            </output>
          ) : null}
          <table className="sr-only">
            <caption>{collected ? "Collected" : "All revenue"} by {now.byWeek ? "week" : "day"}</caption>
            <thead><tr><th scope="col">{now.byWeek ? "Week" : "Day"}</th><th scope="col">Amount</th></tr></thead>
            <tbody>
              {now.points.map((row) => (
                <tr key={row.from}><th scope="row">{pointLabel(row)}</th><td>{money(sumOf(row), currency)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        {!collected && now.unpricedBookings ? (
          <p className={styles.unpriced}>
            {plural(now.unpricedBookings, "online booking")} {now.unpricedBookings === 1 ? "has" : "have"} no price from
            Square and {now.unpricedBookings === 1 ? "isn't" : "aren't"} counted.
          </p>
        ) : null}
      </div>

      {data.canInvoice ? (
        <div className={styles.owed}>
          <div>
            <h2>Outstanding</h2>
            <strong>{data.connection || open.length ? money(data.totals.outstandingCents, currency) : "—"}</strong>
            {data.connection || open.length ? <p>
              {open.length
                ? `${plural(open.length, "open invoice")}${partPaid ? `, ${money(partPaid, currency)} already paid` : ""}`
                : "No open invoices"}
            </p> : null}
          </div>
          <div className={styles.overdue}>
            <h2>Overdue</h2>
            <strong>{data.connection || open.length ? money(data.totals.overdueCents, currency) : "—"}</strong>
            {late ? (
              <button type="button" className="crm-plain" onClick={onShowOverdue}>
                See {late === 1 ? "the invoice" : `all ${late}`}
              </button>
            ) : data.connection ? (
              <p>Nothing is late</p>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
