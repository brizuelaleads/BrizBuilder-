"use client";

import { useId, useMemo, useState } from "react";
import { ChevronRight, ChartNoAxesCombined } from "lucide-react";
import type { CrmAppointment, CrmLead } from "../../../db/crm";
import type { SquareWorkspace } from "../../../db/supabase-square";
import { buildAdsMoney, type MoneyPoint } from "../../../lib/ads-money";
import { invoiceDisplayState, isoDay } from "../../../lib/square-core";
import s from "./Payments.module.css";

export const openStatuses = new Set(["unpaid", "partially_paid", "scheduled", "payment_pending"]);

function day(date: string) {
  return new Date(date + "T12:00:00Z").toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function Trend({
  points,
  all,
  format,
}: {
  points: MoneyPoint[];
  all: boolean;
  format: (value: number) => string;
}) {
  const id = useId();
  const [hover, setHover] = useState<number | null>(null);
  const amount = (p: MoneyPoint) => p.invoicedCents + (all ? p.bookedCents + p.wonCents : 0);
  const sums: number[] = [];
  for (const point of points) sums.push((sums.at(-1) ?? 0) + amount(point));
  const total = sums.at(-1) ?? 0;
  const x = (i: number) => (i * 100) / (points.length - 1);
  const y = (i: number) => 96 - (90 * sums[i]) / Math.max(total, 1);
  const path = sums.map((_, i) => (i ? "L" : "M") + x(i) + " " + y(i)).join(" ");
  const index = hover ?? points.length - 1;
  const p = points[index];
  const when = day(p.from) + (p.from === p.to ? "" : " – " + day(p.to));
  return (
    <div className={s.trend}>
      <div
        className={s.plot}
        role="slider"
        tabIndex={0}
        aria-label="Cumulative revenue"
        aria-valuemin={0}
        aria-valuemax={points.length - 1}
        aria-valuenow={index}
        aria-valuetext={
          when + ", " + format(amount(p)) + " for period, " + format(sums[index]) + " cumulative"
        }
        onPointerMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          setHover(
            Math.min(
              points.length - 1,
              Math.max(0, Math.round(((e.clientX - box.left) / box.width) * (points.length - 1))),
            ),
          );
        }}
        onPointerLeave={() => setHover(null)}
        onFocus={() => setHover(index)}
        onBlur={() => setHover(null)}
        onKeyDown={(e) => {
          const to = (
            { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: points.length - 1 } as Record<
              string,
              number
            >
          )[e.key];
          if (to != null) {
            e.preventDefault();
            setHover(Math.max(0, Math.min(points.length - 1, to)));
          }
        }}
      >
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id={id} x2="0" y2="1">
              <stop stopColor="currentColor" stopOpacity=".17" />
              <stop offset="1" stopColor="currentColor" stopOpacity=".01" />
            </linearGradient>
          </defs>
          {[6, 36, 66, 96].map((v) => (
            <path
              key={v}
              d={"M0 " + v + "H100"}
              stroke="var(--crm-line)"
              strokeDasharray="3 4"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          <path d={path + " L100 100 L0 100Z"} fill={"url(#" + id + ")"} />
          <path
            d={path}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.3"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <i style={{ left: x(index) + "%", top: y(index) + "%" }} />
        {hover !== null && (
          <div
            className={s.tip}
            style={x(index) > 50 ? { right: 100 - x(index) + "%" } : { left: x(index) + "%" }}
          >
            {when}
            <br />
            {format(amount(p))} this {points[0].from !== points[0].to ? "week" : "day"}
            <br />
            <b>{format(sums[index])} to date</b>
          </div>
        )}
      </div>
      <div className={s.axis}>
        {[0, 0.25, 0.5, 0.75, 1].map((t) => (
          <span key={t}>{day(points[Math.round(t * (points.length - 1))].to)}</span>
        ))}
      </div>
    </div>
  );
}

export function PaymentsMoney({
  data,
  isClient,
  leads,
  appointments,
  review,
}: {
  data: SquareWorkspace;
  isClient: boolean;
  leads: CrmLead[];
  appointments: CrmAppointment[];
  review: (filter: string) => void;
}) {
  const [days, setDays] = useState(30);
  const [all, setAll] = useState(!data.canInvoice);
  const [openedAt] = useState(() => Date.now());
  const invoices = useMemo(() => (data.canInvoice ? data.invoices : []), [data.canInvoice, data.invoices]);
  const money = useMemo(
    () =>
      buildAdsMoney({
        invoices,
        leads: isClient ? leads : [],
        appointments: isClient ? appointments : [],
        spend: [],
        spendKnown: false,
        rangeStart: new Date(openedAt - (days - 1) * 86400000).toISOString().slice(0, 10),
        now: openedAt,
      }),
    [invoices, leads, appointments, isClient, days, openedAt],
  );
  const currency = data.connection?.currency || "USD";
  const formatter = new Intl.NumberFormat("en-US", { style: "currency", currency });
  const format = (n: number | null) => (n == null ? "—" : formatter.format(n / 100));
  const hasBillingData = Boolean(data.connection || invoices.length || data.readyToInvoice.length);
  const hasBilling = data.canInvoice && hasBillingData;
  const combined = isClient && (all || !hasBilling);
  const collected = money.paidInvoices ? money.invoicedCents : null;
  const value = combined ? money.revenueCents : collected;
  const open = invoices.filter((i) => openStatuses.has(i.status));
  const today = isoDay(new Date());
  const late = open.filter((i) => invoiceDisplayState(i.status, i.dueDate, today).overdue);
  const known = Boolean(data.connection || invoices.length);
  const next = data.recurringPlans
    .filter((p) => p.status === "active" && p.nextRunOn)
    .sort((a, b) => String(a.nextRunOn).localeCompare(String(b.nextRunOn)))[0];
  const ready = data.readyToInvoice;
  const source = (label: string, cents: number | null) => (
    <div>
      <span>{label}</span>
      <b>{format(cents)}</b>
    </div>
  );
  return (
    <section className={s.overview} aria-label="Revenue overview">
      <div className={s.analytics}>
        <div className={s.bar}>
          {isClient && hasBilling ? (
            <div className={s.modes}>
              {["Collected", "Job value"].map((label, i) => (
                <button key={label} aria-pressed={all === Boolean(i)} onClick={() => setAll(Boolean(i))}>
                  {label}
                </button>
              ))}
            </div>
          ) : (
            <b>{isClient ? "Booked & won value" : "Collected"}</b>
          )}
          <div className={s.period}>
            {[7, 30, 90, 365].map((d) => (
              <button key={d} aria-pressed={days === d} onClick={() => setDays(d)}>
                {d === 365 ? "12M" : d + "D"}
              </button>
            ))}
          </div>
        </div>
        <div className={s.figure}>{format(value)}</div>
        <span className={s.caption}>
          {combined
            ? "Includes booking and job value that may be unpaid"
            : !known
              ? "No invoice history"
              : money.paidInvoices + " paid invoice" + (money.paidInvoices === 1 ? "" : "s")}
        </span>
        {value !== null ? (
          <Trend key={days} points={money.points} all={combined} format={format} />
        ) : (
          <div className={s.blank}>
            <ChartNoAxesCombined />
            {combined ? "No priced activity in this period" : "No paid invoices in this period"}
          </div>
        )}
        {isClient && (
          <div className={s.sources} data-combined={combined}>
            {hasBilling && source("Paid invoices", collected)}
            {source("Booked value", money.bookings ? money.bookedCents : null)}
            {source("Won value", money.wonJobs ? money.wonCents : null)}
          </div>
        )}
      </div>
      {hasBillingData && data.canInvoice && (
        <aside className={s.summary}>
          <button onClick={() => review("Outstanding")}>
            <span>
              Outstanding <ChevronRight />
            </span>
            <strong>{format(known ? data.totals.outstandingCents : null)}</strong>
            <small>
              {known
                ? open.length + " open invoice" + (open.length === 1 ? "" : "s") + " · Today"
                : "Square disconnected"}
            </small>
          </button>
          <button onClick={() => review("Overdue")} className={late.length ? s.warn : ""}>
            <span>
              Overdue <ChevronRight />
            </span>
            <strong>{format(known ? data.totals.overdueCents : null)}</strong>
            <small>
              {!known
                ? "No invoice history"
                : late.length
                  ? late.length + " past due"
                  : "No past due invoices"}
            </small>
          </button>
          {isClient && (
            <button onClick={() => review("Ready to invoice")}>
              <span>Ready to invoice</span>
              <b>
                {ready.length} {ready.length === 1 ? "job" : "jobs"}
              </b>
            </button>
          )}
          {next && (
            <button onClick={() => review("Recurring")}>
              <span>Next · {day(next.nextRunOn!)}</span>
              <b>{format(next.amountCents)}</b>
            </button>
          )}
        </aside>
      )}
    </section>
  );
}
