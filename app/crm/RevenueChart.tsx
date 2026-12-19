"use client";

import { useState, type CSSProperties } from "react";
import type { MoneyPoint } from "../../lib/ads-money";
import styles from "./RevenueOverview.module.css";

// Revenue by day or week, stacked by where it came from. Both money cards (Ads
// and Payments) draw it, so a source keeps its colour from one tab to the next.

export type RevenueSource = "invoicedCents" | "bookedCents" | "wonCents";

// Top of the stack first.
const SOURCES: { key: RevenueSource; label: string; color: string }[] = [
  { key: "invoicedCents", label: "Paid invoices", color: styles.invoiced },
  { key: "bookedCents", label: "Online bookings", color: styles.booked },
  { key: "wonCents", label: "Won jobs", color: styles.won },
];

export function wholeMoney(cents: number, currency = "USD") {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(Math.round(cents / 100));
}

export const many = (n: number, one: string) => `${n.toLocaleString()} ${one}${n === 1 ? "" : "s"}`;

function dayLabel(point: MoneyPoint) {
  const short = (iso: string) =>
    new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return point.from === point.to ? short(point.from) : `${short(point.from)} to ${short(point.to)}`;
}

export function RevenueChart({
  points,
  byWeek,
  sources,
  currency,
  legend = true,
  showSpend = false,
  spendKnown = false,
  empty,
}: {
  points: MoneyPoint[];
  byWeek: boolean;
  /** The sources this card counts, whether or not they have money yet. */
  sources: RevenueSource[];
  currency?: string;
  /** Off where the figures above already carry the colours. */
  legend?: boolean;
  showSpend?: boolean;
  spendKnown?: boolean;
  empty: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const money = (cents: number) => wholeMoney(cents, currency);
  const counted = SOURCES.filter((source) => sources.includes(source.key));
  const earning = counted.filter((source) => points.some((point) => point[source.key] > 0));
  const total = (point: MoneyPoint) => counted.reduce((sum, source) => sum + point[source.key], 0);
  const peak = Math.max(0, ...points.map(total));
  const point = active == null ? null : points[active];
  const unit = byWeek ? "week" : "day";

  return (
    <div className={styles.chart}>
      <div className={styles.key}>
        {legend && earning.length > 1 ? (
          <ul>
            {[...earning].reverse().map((source) => (
              <li key={source.key}><i className={source.color} aria-hidden="true" />{source.label}</li>
            ))}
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
              {earning.map((source) =>
                bar[source.key] > 0 ? (
                  <i
                    key={source.key}
                    className={source.color}
                    style={{ height: `${Math.max((bar[source.key] / peak) * 100, 2)}%` } as CSSProperties}
                  />
                ) : null,
              )}
            </span>
          ))
        ) : (
          <p>{empty}</p>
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
          {earning.length > 1
            ? [...earning].reverse().map((source) => (
                <span key={source.key}><strong>{money(point[source.key])}</strong> {source.label.toLowerCase()}</span>
              ))
            : null}
          {showSpend && spendKnown ? <span><strong>{money(point.spendCents)}</strong> ad spend</span> : null}
        </output>
      ) : null}
      <table className="sr-only">
        <caption>{showSpend ? "Revenue and ad spend" : "Revenue"} by {unit}</caption>
        <thead>
          <tr>
            <th scope="col">{byWeek ? "Week" : "Day"}</th>
            {counted.map((source) => <th key={source.key} scope="col">{source.label}</th>)}
            {showSpend ? <th scope="col">Ad spend</th> : null}
          </tr>
        </thead>
        <tbody>
          {points.map((row) => (
            <tr key={row.from}>
              <th scope="row">{dayLabel(row)}</th>
              {counted.map((source) => <td key={source.key}>{money(row[source.key])}</td>)}
              {showSpend ? <td>{spendKnown ? money(row.spendCents) : "Not recorded"}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The bookings a total leaves out, said plainly under the chart. */
export function UnpricedNote({ count }: { count: number }) {
  if (!count) return null;
  return (
    <p className={styles.foot}>
      {many(count, "online booking")} {count === 1 ? "has" : "have"} no price from Square, so{" "}
      {count === 1 ? "it isn't" : "they aren't"} counted.
    </p>
  );
}
