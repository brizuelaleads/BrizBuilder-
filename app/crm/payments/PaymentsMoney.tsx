"use client";

import { useMemo, useState } from "react";
import { CircleAlert, CircleCheck, CircleMinus, HandCoins, Wallet } from "lucide-react";
import type { CrmAppointment, CrmLead } from "../../../db/crm";
import type { SquareWorkspace } from "../../../db/supabase-square";
import { buildAdsMoney } from "../../../lib/ads-money";
import { PageSection, frame } from "../PageSections";
import { RevenueChart, UnpricedNote, many, wholeMoney } from "../RevenueChart";
import revenue from "../RevenueOverview.module.css";
import styles from "./Payments.module.css";

// The first thing the Payments tab answers: what the business has made, and
// what it is still waiting on. Revenue covers the range picked at the top;
// what is owed is always as of now.

const DAY_MS = 86_400_000;
const RANGE_LABELS: Record<string, string> = { "7": "Last 7 days", "30": "Last 30 days" };
const OPEN_STATUSES = new Set(["unpaid", "partially_paid", "scheduled", "payment_pending"]);

function shortDay(day: string) {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

export function PaymentsMoney({
  data,
  isClient,
  leads,
  appointments,
  range,
}: {
  data: SquareWorkspace;
  /** False for the agency's own account, which bills businesses, not leads. */
  isClient: boolean;
  leads: CrmLead[];
  appointments: CrmAppointment[];
  range: string;
}) {
  const [openedAt] = useState(() => Date.now());
  const currency = data.connection?.currency ?? "USD";
  // "All time" is held to ninety days, the same as the Ads tab.
  const rangeLabel = RANGE_LABELS[range] ?? "Last 90 days";
  const days = RANGE_LABELS[range] ? Number(range) : 90;
  const invoices = useMemo(() => (data.canInvoice ? data.invoices : []), [data.canInvoice, data.invoices]);
  const money = useMemo(
    () =>
      buildAdsMoney({
        invoices,
        leads: isClient ? leads : [],
        appointments: isClient ? appointments : [],
        spend: [],
        spendKnown: false,
        rangeStart: new Date(openedAt - days * DAY_MS).toISOString().slice(0, 10),
        now: openedAt,
      }),
    [invoices, isClient, leads, appointments, days, openedAt],
  );

  const parts = [
    {
      label: "Paid invoices",
      color: revenue.invoiced,
      cents: money.paidInvoices ? money.invoicedCents : null,
      note: money.paidInvoices ? `${money.paidInvoices.toLocaleString()} paid` : "None paid yet",
    },
    {
      label: "Won jobs",
      color: revenue.won,
      cents: money.wonJobs ? money.wonCents : null,
      note: money.wonJobs ? `${money.wonJobs.toLocaleString()} not paid by invoice` : "None with a price",
    },
    {
      label: "Online bookings",
      color: revenue.booked,
      cents: money.bookings ? money.bookedCents : null,
      note: money.bookings ? `${money.bookings.toLocaleString()} at service price` : "None with a price",
    },
  ];

  const card = (
    <section className={`crm-panel ${revenue.panel}`} aria-labelledby="crm-payments-revenue">
      <header>
        <h3 id="crm-payments-revenue" className={styles.title}><Wallet aria-hidden="true" />Revenue</h3>
        <small className={styles.when}>{rangeLabel}</small>
      </header>
      <dl className={`${revenue.sum} ${isClient ? revenue.parts : revenue.only}`}>
        <div className={revenue.revenue}>
          <dt>Total revenue</dt>
          <dd>{money.revenueCents == null ? "—" : wholeMoney(money.revenueCents, currency)}</dd>
          <dd className={revenue.note}>
            {money.revenueCents == null
              ? "Nothing recorded yet"
              : isClient
                ? "Each sale counted once"
                : many(money.paidInvoices, "paid invoice")}
          </dd>
        </div>
        {isClient
          ? parts.map((part, index) => (
              <div key={part.label} className={index ? revenue.plus : revenue.equals}>
                <dt><i className={part.color} aria-hidden="true" />{part.label}</dt>
                <dd>{part.cents == null ? "—" : wholeMoney(part.cents, currency)}</dd>
                <dd className={revenue.note}>{part.note}</dd>
              </div>
            ))
          : null}
      </dl>
      <RevenueChart
        points={money.points}
        byWeek={money.byWeek}
        sources={isClient ? ["invoicedCents", "wonCents", "bookedCents"] : ["invoicedCents"]}
        currency={currency}
        legend={false}
        empty={
          isClient
            ? "Paid invoices, won jobs and online bookings with a price show up here."
            : "Paid invoices show up here."
        }
      />
      <UnpricedNote count={money.unpricedBookings} />
    </section>
  );

  return (
    <PageSection title="Money" description="What you have made, and what you are waiting on.">
      {data.canInvoice ? (
        <div className={frame.split}>
          {card}
          <StillToCollect data={data} isClient={isClient} currency={currency} />
        </div>
      ) : (
        card
      )}
    </PageSection>
  );
}

function StillToCollect({ data, isClient, currency }: { data: SquareWorkspace; isClient: boolean; currency: string }) {
  const { outstandingCents, overdueCents } = data.totals;
  const open = data.invoices.filter((invoice) => OPEN_STATUSES.has(invoice.status)).length;
  // Before Square is connected nothing is known, so it is a dash, not zero.
  const known = data.connection != null || data.invoices.length > 0;
  const cents = (value: number) => (known ? wholeMoney(value, currency) : "—");
  const readyCents = data.readyToInvoice.reduce((sum, job) => sum + job.valueCents, 0);
  const next = data.recurringPlans
    .filter((plan) => plan.status === "active" && plan.nextRunOn)
    .sort((a, b) => String(a.nextRunOn).localeCompare(String(b.nextRunOn)))[0];
  const verdict = overdueCents > 0
    ? { icon: <CircleAlert aria-hidden="true" />, tone: styles.bad, label: `${wholeMoney(overdueCents, currency)} is overdue` }
    : open
      ? { icon: <CircleCheck aria-hidden="true" />, tone: styles.good, label: "Nothing is overdue" }
      : { icon: <CircleMinus aria-hidden="true" />, tone: "", label: known ? "No open invoices" : "Square isn't connected" };

  return (
    <section className={`crm-panel ${styles.collect}`} aria-labelledby="crm-payments-collect">
      <header>
        <h3 id="crm-payments-collect" className={styles.title}><HandCoins aria-hidden="true" />Still to collect</h3>
        <small className={styles.when}>Right now</small>
      </header>
      <div className={styles.owed}>
        <span>Outstanding on invoices</span>
        <strong>{cents(outstandingCents)}</strong>
        <em className={verdict.tone}>{verdict.icon}{verdict.label}</em>
        <small>{open ? `${many(open, "invoice")} sent and not yet paid` : "Invoices you send are counted here"}</small>
      </div>
      <dl className={styles.lines}>
        <div>
          <dt>Overdue</dt>
          <dd className={overdueCents > 0 ? styles.late : undefined}>{cents(overdueCents)}</dd>
          <dd>Past the due date</dd>
        </div>
        {isClient ? (
          <div>
            <dt>Ready to invoice</dt>
            <dd>{data.readyToInvoice.length && !readyCents ? "—" : cents(readyCents)}</dd>
            <dd>
              {data.readyToInvoice.length
                ? `${many(data.readyToInvoice.length, "won job")} with no invoice`
                : "No won jobs waiting"}
            </dd>
          </div>
        ) : null}
        <div>
          <dt>Next recurring</dt>
          <dd>{next ? wholeMoney(next.amountCents, currency) : "—"}</dd>
          <dd>{next?.nextRunOn ? `${next.recipientName}, ${shortDay(next.nextRunOn)}` : "Nothing scheduled"}</dd>
        </div>
      </dl>
    </section>
  );
}
