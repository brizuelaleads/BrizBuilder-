"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { MoreHorizontal, X } from "lucide-react";
import { paymentTimeline } from "../../../lib/payments-list";
import { dateTime } from "../ui";
import { ActionMenu } from "./ActionMenu";
import { exactMoney, initials, readableDate } from "./format";
import { PaymentStatus, paymentDate, type PaymentRow } from "./PaymentsTable";
import styles from "./Payments.module.css";

/** A panel from the right. A native dialog keeps focus inside and closes on Escape. */
export function SideDrawer({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className={styles.drawer}
      aria-label={title}
      onClose={onClose}
      onClick={(event) => event.target === event.currentTarget && event.currentTarget.close()}
    >
      <div>
        <header className={styles.drawerHead}>
          <h2>{title}</h2>
          <button type="button" className={`crm-plain ${styles.dots}`} aria-label="Close" onClick={() => dialog.current?.close()}>
            <X aria-hidden="true" />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

export function PaymentDrawer({
  row,
  error,
  notice,
  action,
  onClose,
}: {
  row: PaymentRow;
  error: string;
  notice: string;
  /** The one thing worth doing next from here, if there is one. */
  action: { label: string; run: () => void } | null;
  onClose: () => void;
}) {
  const { invoice, state, menu, busy } = row;
  const money = (cents: number) => exactMoney(cents, invoice.currency);
  // What the drawer already shows or offers is left out of its menu.
  const rest = menu.filter((item) => !("label" in item) || (item.label !== "View details" && item.label !== action?.label));
  const partPaid = invoice.paidCents > 0 && invoice.paidCents < invoice.amountCents;
  return (
    <SideDrawer title={invoice.invoiceNumber ? `Invoice ${invoice.invoiceNumber}` : "Payment"} onClose={onClose}>
      <div className={styles.hero}>
        <strong>{money(invoice.amountCents)}</strong>
        <p>
          <PaymentStatus state={state} />
          <span>{paymentDate(state)}</span>
        </p>
        <div>
          {action ? (
            <button type="button" className="crm-button-primary" disabled={busy} onClick={action.run}>
              {action.label}
            </button>
          ) : null}
          <ActionMenu label="More actions" className="crm-button-secondary" disabled={busy} items={rest}>
            <MoreHorizontal aria-hidden="true" /> More
          </ActionMenu>
        </div>
        {error ? <p className={styles.problem} role="alert">{error}</p> : notice ? <p role="status">{notice}</p> : null}
      </div>

      {invoice.lastError ? (
        <section className={styles.part}>
          <h3>What went wrong</h3>
          <p className={styles.problem}>{invoice.lastError}</p>
          {invoice.status === "failed" ? <p>This invoice never reached the customer. Nothing was charged.</p> : null}
        </section>
      ) : null}

      <section className={styles.part}>
        <h3>Customer</h3>
        <div className={styles.person}>
          <i aria-hidden="true">{initials(invoice.recipientName, invoice.recipientEmail)}</i>
          <div>
            <strong>{invoice.recipientName}</strong>
            <a href={`mailto:${invoice.recipientEmail}`}>{invoice.recipientEmail}</a>
          </div>
        </div>
      </section>

      <section className={styles.part}>
        <h3>Payment</h3>
        <dl className={styles.facts}>
          <div><dt>Paid so far</dt><dd>{money(invoice.paidCents)}</dd></div>
          {state.balanceCents ? (
            <div><dt>{partPaid ? "Balance left" : "Still owed"}</dt><dd data-strong="">{money(state.balanceCents)}</dd></div>
          ) : null}
          {invoice.paidAt ? <div><dt>Paid on</dt><dd>{dateTime(invoice.paidAt)}</dd></div> : null}
          <div><dt>Due</dt><dd>{readableDate(invoice.dueDate, true)}</dd></div>
          <div><dt>Payment method</dt><dd>{invoice.paidCents > 0 ? "Shown in Square only" : "Not paid yet"}</dd></div>
        </dl>
      </section>

      <section className={styles.part}>
        <h3>Invoice</h3>
        <p><b>{invoice.title}</b>{invoice.recurringPlanId ? ", from a recurring plan" : ""}</p>
        {invoice.lineItems.length ? (
          <dl className={styles.facts}>
            {invoice.lineItems.map((line, index) => (
              <div key={index}>
                <dt>{line.name}{line.quantity === 1 ? "" : ` × ${line.quantity}`}</dt>
                <dd>{money(Math.round(line.quantity * line.unitCents))}</dd>
              </div>
            ))}
            <div><dt>Total</dt><dd data-strong="">{money(invoice.amountCents)}</dd></div>
          </dl>
        ) : null}
        {invoice.message ? <p className={styles.message}>{invoice.message}</p> : null}
        {invoice.attachmentName ? <p>Attached: {invoice.attachmentName}</p> : null}
        <p className={styles.reference}>Reference {invoice.id}</p>
      </section>

      <section className={styles.part}>
        <h3>Activity</h3>
        <ol className={styles.timeline}>
          {paymentTimeline(invoice, state).map((event) => (
            <li key={event.label} data-kind={event.kind}>
              <span>{event.label}</span>
              {event.at ? <small>{event.calendarDay ? readableDate(event.at, true) : dateTime(event.at)}</small> : null}
            </li>
          ))}
        </ol>
      </section>
    </SideDrawer>
  );
}
