"use client";

import { useState, type CSSProperties } from "react";
import { Wallet } from "lucide-react";
import type { AdsMoney, MoneyPoint } from "../../lib/ads-money";
import styles from "./RevenueOverview.module.css";

// The whole business's money for the range, read as a sum: revenue, less what
// the ads cost, is what is left. The chart under it shows which days the
// revenue came in on.

function money(cents: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(Math.round(cents / 100));
}

const amount = (cents: number | null) => (cents == null ? "—" : money(cents));

function dayLabel(point: MoneyPoint) {
  const short = (iso: string) =>
    new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return point.from === point.to ? short(point.from) : `${short(point.from)} to ${short(point.to)}`;
}

const many = (n: number, one: string) => `${n.toLocaleString()} ${one}${n === 1 ? "" : "s"}`;

export function RevenueOverview({
  data,
  rangeLabel,
  spendNote,
}: {
  data: AdsMoney;
  rangeLabel: string;
  spendNote: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const { points } = data;
  const total = (point: MoneyPoint) => point.wonCents + point.bookedCents;
  const peak = Math.max(0, ...points.map(total));
  const point = active == null ? null : points[active];
  const hasBoth = data.wonCents > 0 && data.bookedCents > 0;
  const unit = data.byWeek ? "week" : "day";
  const sources = [
    data.wonJobs ? many(data.wonJobs, "won job") : null,
    data.bookings ? many(data.bookings, "online booking") : null,
  ].filter(Boolean);
  const height = (cents: number) =>
    ({ height: peak > 0 ? `${Math.max((cents / peak) * 100, 2)}%` : "0%" }) as CSSProperties;

  return (
    <section className={`crm-panel ${styles.panel}`} aria-labelledby="crm-revenue-title">
      <header>
        <div className="crm-dashboard-widget-heading">
          <Wallet aria-hidden="true" />
          <h3 id="crm-revenue-title">Revenue</h3>
        </div>
        <small>{rangeLabel}</small>
      </header>

      <dl className={styles.sum}>
        <div className={styles.revenue}>
          <dt>Total revenue</dt>
          <dd>{amount(data.revenueCents)}</dd>
          <dd className={styles.note}>{sources.length ? sources.join(" and ") : "Nothing recorded yet"}</dd>
        </div>
        <div className={styles.minus}>
          <dt>Ad spend</dt>
          <dd>{amount(data.spendCents)}</dd>
          <dd className={styles.note}>{spendNote}</dd>
        </div>
        <div className={styles.equals}>
          <dt>Left after ads</dt>
          <dd className={data.leftCents != null && data.leftCents < 0 ? styles.negative : undefined}>
            {amount(data.leftCents)}
          </dd>
          <dd className={styles.note}>Before your other costs</dd>
        </div>
      </dl>

      <div className={styles.chart}>
        <div className={styles.key}>
          {hasBoth ? (
            <ul>
              <li><i className={styles.won} aria-hidden="true" />Won jobs</li>
              <li><i className={styles.booked} aria-hidden="true" />Online bookings</li>
            </ul>
          ) : (
            <span>Revenue by {unit}</span>
          )}
          {peak > 0 ? <span>Best {unit} {money(peak)}</span> : null}
        </div>
        <div className={styles.bars} aria-hidden="true" onMouseLeave={() => setActive(null)}>
          {peak > 0 ? (
            points.map((bar, index) => (
              <span
                key={bar.from}
                className={active == null || active === index ? undefined : styles.dim}
                onMouseEnter={() => setActive(index)}
                onClick={() => setActive(index)}
              >
                {bar.bookedCents ? <i className={styles.booked} style={height(bar.bookedCents)} /> : null}
                {bar.wonCents ? <i className={styles.won} style={height(bar.wonCents)} /> : null}
              </span>
            ))
          ) : (
            <p>Won jobs and online bookings with a price show up here.</p>
          )}
        </div>
        <div className={styles.axis} aria-hidden="true">
          <span>{dayLabel(points[0])}</span>
          <span>{dayLabel(points[points.length - 1])}</span>
        </div>
        {point && active != null ? (
          <output
            className={styles.tip}
            style={{ left: `clamp(88px, ${((active + 0.5) / points.length) * 100}%, calc(100% - 88px))` } as CSSProperties}
          >
            <time>{dayLabel(point)}</time>
            <span><strong>{money(total(point))}</strong> revenue</span>
            {hasBoth ? (
              <>
                <span><strong>{money(point.wonCents)}</strong> won jobs</span>
                <span><strong>{money(point.bookedCents)}</strong> online bookings</span>
              </>
            ) : null}
            {data.spendCents != null ? <span><strong>{money(point.spendCents)}</strong> ad spend</span> : null}
          </output>
        ) : null}
        <table className="sr-only">
          <caption>Revenue and ad spend by {unit}</caption>
          <thead>
            <tr>
              <th scope="col">{data.byWeek ? "Week" : "Day"}</th>
              <th scope="col">Won jobs</th>
              <th scope="col">Online bookings</th>
              <th scope="col">Ad spend</th>
            </tr>
          </thead>
          <tbody>
            {points.map((row) => (
              <tr key={row.from}>
                <th scope="row">{dayLabel(row)}</th>
                <td>{money(row.wonCents)}</td>
                <td>{money(row.bookedCents)}</td>
                <td>{data.spendCents == null ? "Not recorded" : money(row.spendCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {data.unpricedBookings ? (
        <p className={styles.foot}>
          {many(data.unpricedBookings, "online booking")} {data.unpricedBookings === 1 ? "has" : "have"} no price from
          Square, so {data.unpricedBookings === 1 ? "it isn't" : "they aren't"} counted.
        </p>
      ) : null}
    </section>
  );
}
