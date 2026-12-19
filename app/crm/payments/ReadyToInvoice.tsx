"use client";

import { useState } from "react";
import { Search } from "lucide-react";
import type { SquareWorkspace } from "../../../db/supabase-square";
import { exactMoney, money, plural, readableDate } from "./format";
import { SideDrawer } from "./PaymentDrawer";
import styles from "./Payments.module.css";

type Job = SquareWorkspace["readyToInvoice"][number];

/** Won jobs nobody has billed yet: one line on the page, the full list beside it. */
export function ReadyToInvoice({
  jobs,
  currency,
  disabled,
  open,
  onOpen,
  onBill,
}: {
  jobs: Job[];
  currency: string;
  disabled: boolean;
  open: boolean;
  onOpen: (open: boolean) => void;
  /** Opens the invoice form filled in. Nothing is sent from here. */
  onBill: (job: Job) => void;
}) {
  const [query, setQuery] = useState("");
  const terms = query.trim().toLowerCase().split(/\s+/);
  const matches = jobs.filter((job) => {
    const text = [job.name, job.email, job.service].join(" ").toLowerCase();
    return terms.every((term) => text.includes(term));
  });
  const total = jobs.reduce((sum, job) => sum + job.valueCents, 0);
  const only = jobs.length === 1 ? jobs[0] : null;

  return (
    <section className={styles.ready} aria-label="Ready to invoice">
      <p>
        <strong>
          {only ? `${only.name || only.email} hasn't been invoiced yet` : `${plural(jobs.length, "won job")} not invoiced yet`}
        </strong>
        <span>
          {only
            ? `${only.service || "Won job"}${only.valueCents ? `, ${money(only.valueCents, currency)}` : ""}, won ${readableDate(only.wonAt, false)}`
            : total ? `${money(total, currency)} you can bill now` : "Add a price and send"}
        </span>
      </p>
      <button
        type="button"
        className="crm-button-secondary"
        disabled={disabled}
        onClick={() => (only ? onBill(only) : onOpen(true))}
      >
        {only ? "Create invoice" : "Review jobs"}
      </button>

      {open ? (
        <SideDrawer title="Ready to invoice" onClose={() => onOpen(false)}>
          <div className={styles.drawerTools}>
            <p>The customer, job and price are filled in for you. You check it before anything is sent.</p>
            <label className={styles.search}>
              <Search aria-hidden="true" />
              <input
                type="search"
                aria-label="Search ready-to-invoice jobs"
                placeholder="Name, email or service"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
          </div>
          {matches.length ? (
            <ul className={styles.jobs}>
              {matches.map((job) => (
                <li key={job.leadId}>
                  <div>
                    <strong>{job.name || job.email}</strong>
                    <small>{job.service || "Won job"}, won {readableDate(job.wonAt, false)}</small>
                  </div>
                  <span>{job.valueCents ? exactMoney(job.valueCents, currency) : "No price yet"}</span>
                  <button type="button" className={`crm-plain ${styles.next}`} disabled={disabled} onClick={() => onBill(job)}>
                    Create invoice
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.none}>No won jobs match &ldquo;{query.trim()}&rdquo;.</p>
          )}
        </SideDrawer>
      ) : null}
    </section>
  );
}
