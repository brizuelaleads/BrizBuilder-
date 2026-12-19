"use client";

import { useState } from "react";
import { ChevronDown, MoreHorizontal, Search } from "lucide-react";
import type { SquareInvoiceView } from "../../../db/supabase-square";
import { matchesFilter, matchesSearch, type PaymentFilter, type PaymentState } from "../../../lib/payments-list";
import { ActionMenu, type MenuItem } from "./ActionMenu";
import { exactMoney, initials, plural, readableDate } from "./format";
import styles from "./Payments.module.css";

/** Rows drawn before "Show more"; search and filters always cover every one. */
const PAGE = 50;

const TABS: { id: PaymentFilter; label: string }[] = [
  { id: "all", label: "All payments" },
  { id: "attention", label: "Needs attention" },
  { id: "paid", label: "Paid" },
  { id: "pending", label: "Pending" },
  { id: "overdue", label: "Overdue" },
];
const MORE: { id: PaymentFilter; label: string }[] = [
  { id: "draft", label: "Drafts" },
  { id: "partial", label: "Partly paid" },
  { id: "failed", label: "Failed" },
  { id: "refunded", label: "Refunded" },
  { id: "canceled", label: "Canceled" },
  { id: "recurring", label: "Recurring" },
];

export type PaymentRow = {
  invoice: SquareInvoiceView;
  state: PaymentState;
  action: { label: string; run: () => void } | null;
  menu: MenuItem[];
  busy: boolean;
};

export function PaymentStatus({ state }: { state: PaymentState }) {
  return <span className={styles.status} data-tone={state.tone}>{state.label}</span>;
}

/** Paid, due or created, whichever this payment is waiting on or finished with. */
export function paymentDate(state: PaymentState) {
  return `${state.date.verb} ${readableDate(state.date.value, state.date.calendarDay)}`;
}

export function PaymentsTable({
  rows,
  filter,
  onFilter,
  onOpen,
}: {
  rows: PaymentRow[];
  filter: PaymentFilter;
  onFilter: (filter: PaymentFilter) => void;
  onOpen: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const count = (id: PaymentFilter) => rows.filter((row) => matchesFilter(row.invoice, row.state, id)).length;
  const found = rows.filter(
    (row) => matchesFilter(row.invoice, row.state, filter) && matchesSearch(row.invoice, query),
  );
  const extra = MORE.find((item) => item.id === filter);
  const choose = (id: PaymentFilter) => {
    onFilter(id);
    setLimit(PAGE);
  };

  return (
    <>
      <div className={styles.toolbar}>
        <div className={styles.filters} role="group" aria-label="Filter payments">
          {TABS.map((item) => {
            const total = count(item.id);
            return (
              <button
                key={item.id}
                type="button"
                className="crm-plain"
                aria-pressed={filter === item.id}
                onClick={() => choose(item.id)}
              >
                {item.label}
                {item.id !== "all" && total ? (
                  <small data-alert={item.id === "overdue" ? "" : undefined}>{total}</small>
                ) : null}
              </button>
            );
          })}
        </div>
        <div className={styles.tools}>
          <label className={styles.search}>
            <Search aria-hidden="true" />
            <input
              type="search"
              aria-label="Search payments"
              placeholder="Name, email, invoice or amount"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setLimit(PAGE);
              }}
            />
          </label>
          <ActionMenu
            label="More filters"
            className={`crm-plain ${styles.filterButton} ${extra ? styles.filterOn : ""}`}
            items={[
              ...MORE.map((item) => ({
                label: item.label,
                count: count(item.id),
                checked: filter === item.id,
                onSelect: () => choose(filter === item.id ? "all" : item.id),
              })),
            ]}
          >
            {extra?.label ?? "Filters"}
            <ChevronDown aria-hidden="true" />
          </ActionMenu>
        </div>
      </div>

      {found.length ? (
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Customer</th>
              <th scope="col">Payment</th>
              <th scope="col" className={styles.amount}>Amount</th>
              <th scope="col">Status</th>
              <th scope="col">Date</th>
              <th scope="col"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {found.slice(0, limit).map(({ invoice, state, action, menu, busy }) => (
              <tr key={invoice.id} onClick={() => onOpen(invoice.id)} aria-busy={busy}>
                <td className={styles.customer}>
                  <i aria-hidden="true">{initials(invoice.recipientName, invoice.recipientEmail)}</i>
                  <div>
                    {/* The whole row opens it; this is the same thing for a keyboard. */}
                    <button
                      type="button"
                      className="crm-plain"
                      aria-haspopup="dialog"
                      onClick={(event) => {
                        event.stopPropagation();
                        onOpen(invoice.id);
                      }}
                    >
                      {invoice.recipientName || invoice.recipientEmail}
                    </button>
                    <small>{invoice.recipientEmail}</small>
                  </div>
                </td>
                <td className={styles.payment}>
                  <span>{invoice.title}</span>
                  <small>
                    {invoice.invoiceNumber ? `Invoice ${invoice.invoiceNumber}` : "No invoice number yet"}
                    {invoice.recurringPlanId ? ", recurring" : ""}
                  </small>
                </td>
                <td className={styles.amount}>
                  <span>{exactMoney(invoice.amountCents, invoice.currency)}</span>
                  {invoice.status === "partially_paid" ? (
                    <small>{exactMoney(state.balanceCents, invoice.currency)} left</small>
                  ) : null}
                </td>
                <td className={styles.state}><PaymentStatus state={state} /></td>
                <td className={styles.date}>
                  <span>{paymentDate(state)}</span>
                  {state.daysLate ? <small data-alert="">{plural(state.daysLate, "day")} late</small> : null}
                </td>
                <td className={styles.act}>
                  <div>
                    {action ? (
                      <button
                        type="button"
                        className={`crm-plain ${styles.next}`}
                        disabled={busy}
                        onClick={(event) => {
                          event.stopPropagation();
                          action.run();
                        }}
                      >
                        {action.label}
                      </button>
                    ) : null}
                    <ActionMenu
                      label={`More for ${invoice.recipientName}, ${invoice.title}`}
                      className={`crm-plain ${styles.dots}`}
                      disabled={busy}
                      items={menu}
                    >
                      <MoreHorizontal aria-hidden="true" />
                    </ActionMenu>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className={styles.none} role="status">
          <p>{query.trim() ? `Nothing matches “${query.trim()}”.` : "Nothing here right now."}</p>
          <button
            type="button"
            className={`crm-plain ${styles.next}`}
            onClick={() => {
              setQuery("");
              choose("all");
            }}
          >
            Show all payments
          </button>
        </div>
      )}
      {found.length > limit ? (
        <div className={styles.more}>
          <button type="button" className={`crm-plain ${styles.next}`} onClick={() => setLimit(limit + PAGE)}>
            Show {Math.min(PAGE, found.length - limit)} more
          </button>
          <span>{limit} of {found.length}</span>
        </div>
      ) : null}
    </>
  );
}
