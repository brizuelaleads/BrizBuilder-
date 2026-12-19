"use client";

import { Wallet } from "lucide-react";
import type { AdsMoney } from "../../lib/ads-money";
import { RevenueChart, UnpricedNote, many, wholeMoney } from "./RevenueChart";
import styles from "./RevenueOverview.module.css";

// The whole business's money for the range, read as a sum: revenue, less what
// the ads cost, is what is left. The chart under it shows which days the
// revenue came in on.

const amount = (cents: number | null) => (cents == null ? "—" : wholeMoney(cents));

export function RevenueOverview({
  data,
  rangeLabel,
  spendNote,
}: {
  data: AdsMoney;
  rangeLabel: string;
  spendNote: string;
}) {
  const sources = [
    data.wonJobs ? many(data.wonJobs, "won job") : null,
    data.bookings ? many(data.bookings, "online booking") : null,
  ].filter(Boolean);

  return (
    <section className={`crm-panel ${styles.panel}`} aria-labelledby="crm-revenue-title">
      <header>
        <div className="crm-dashboard-widget-heading">
          <Wallet aria-hidden="true" />
          <h3 id="crm-revenue-title">Business value</h3>
        </div>
        <small>{rangeLabel}</small>
      </header>

      <dl className={styles.sum}>
        <div className={styles.revenue}>
          <dt>Won & booked value</dt>
          <dd>{amount(data.revenueCents)}</dd>
          <dd className={styles.note}>{sources.length ? sources.join(" and ") : "Nothing recorded yet"}</dd>
        </div>
        <div className={styles.minus}>
          <dt>Ad spend</dt>
          <dd>{amount(data.spendCents)}</dd>
          <dd className={styles.note}>{spendNote}</dd>
        </div>
        <div className={styles.equals}>
          <dt>Value less spend</dt>
          <dd className={data.leftCents != null && data.leftCents < 0 ? styles.negative : undefined}>
            {amount(data.leftCents)}
          </dd>
          <dd className={styles.note}>Before other costs</dd>
        </div>
      </dl>

      <RevenueChart
        points={data.points}
        byWeek={data.byWeek}
        sources={["wonCents", "bookedCents"]}
        showSpend
        spendKnown={data.spendCents != null}
        empty="Won jobs and online bookings with a price show up here."
      />
      <UnpricedNote count={data.unpricedBookings} />
    </section>
  );
}
