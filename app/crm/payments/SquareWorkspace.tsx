"use client";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Check, Lock, MoreHorizontal, Paperclip, Pencil, Plus, Repeat, Trash2 } from "lucide-react";
import type { CrmAppointment, CrmLead } from "../../../db/crm";
import type { SquareInvoiceView, SquareWorkspace as SquareWorkspaceData } from "../../../db/supabase-square";
import {
  MAX_ATTACHMENT_BYTES,
  MAX_INVOICE_LINE_ITEMS,
  isoDay,
  parseMoneyToCents,
  type RecurringFrequency,
} from "../../../lib/square-core";
import { paymentState, type PaymentFilter } from "../../../lib/payments-list";
import { Modal, dateTime } from "../ui";
import { ActionMenu, type MenuItem } from "./ActionMenu";
import { PaymentDrawer } from "./PaymentDrawer";
import { PaymentsOverview } from "./PaymentsOverview";
import { PaymentsTable, type PaymentRow } from "./PaymentsTable";
import { ReadyToInvoice } from "./ReadyToInvoice";
import { RecurringPlans } from "./RecurringPlans";
import { SquareBookings } from "./SquareBookings";
import styles from "./Payments.module.css";

export type SquareScopeChoice =
  | { kind: "agency"; label: string }
  | { kind: "client"; clientId: string; label: string };

type Line = { key: number; name: string; quantity: string; unitPrice: string };

/** What a new invoice starts from: a won job, an earlier invoice, or nothing. */
type InvoicePreset = {
  source: "blank" | "job" | "repeat" | "plan";
  /** Editing an existing recurring plan. */
  planId?: string;
  /** Start with "Repeats" set to this. */
  repeat?: RecurringFrequency;
  startDate?: string | null;
  dueInDays?: number;
  endAfterCount?: number | null;
  recipientId?: string | null;
  recipientName?: string;
  recipientEmail?: string;
  title?: string;
  message?: string | null;
  lines?: { name: string; quantity: number; unitCents: number }[];
};

type RecurringSubmit = {
  planId: string | null;
  frequency: RecurringFrequency;
  startDate: string;
  dueInDays: number;
  endAfterCount: number | null;
};

type Step = 0 | 1 | 2 | 3;

const REPEAT_OPTIONS: { value: RecurringFrequency; label: string; sentence: string; hint: string }[] = [
  { value: "weekly", label: "Weekly", sentence: "every week", hint: "Same day each week" },
  { value: "biweekly", label: "Every 2 weeks", sentence: "every 2 weeks", hint: "Every other week" },
  { value: "monthly", label: "Monthly", sentence: "every month", hint: "Same date each month" },
  { value: "quarterly", label: "Every 3 months", sentence: "every 3 months", hint: "Four times a year" },
  { value: "yearly", label: "Yearly", sentence: "every year", hint: "Once a year" },
];

/** Whole days from one calendar day to another. */
function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

function initials(name: string) {
  const parts = name.trim().split(/[\s@.]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[1][0] : "")).toUpperCase() || "?";
}

const PAY_WITHIN = [
  { value: "0", label: "On receipt" },
  { value: "7", label: "In 7 days" },
  { value: "14", label: "In 14 days" },
  { value: "30", label: "In 30 days" },
];

const DUE_PRESETS = [
  { label: "Today", days: 0 },
  { label: "7 days", days: 7 },
  { label: "14 days", days: 14 },
  { label: "30 days", days: 30 },
];

function centsInput(cents: number) {
  return cents > 0 ? (cents / 100).toFixed(2) : "";
}

function autoTitle(lines: Line[]) {
  const named = lines.map((line) => line.name.trim()).filter(Boolean);
  if (!named.length) return "";
  const title = named.length > 1 ? `${named[0]} + ${named.length - 1} more` : named[0];
  return title.slice(0, 120);
}

/** A due date is a calendar day, so read it in local time, not as UTC midnight. */
function dayLabel(day: string) {
  const [year, month, date] = day.split("-").map(Number);
  const value = new Date(year, (month || 1) - 1, date || 1);
  if (Number.isNaN(value.getTime())) return day;
  return value.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: year !== new Date().getFullYear() ? "numeric" : undefined,
  });
}

function scopeQuery(scope: SquareScopeChoice) {
  return scope.kind === "agency"
    ? "scope=agency"
    : `scope=client&clientId=${encodeURIComponent(scope.clientId)}`;
}

function scopeBody(scope: SquareScopeChoice) {
  return scope.kind === "agency"
    ? { scope: "agency" }
    : { scope: "client", clientId: scope.clientId };
}

function formatMoney(cents: number, currency: string | null) {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currency || "USD",
    }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency ?? ""}`.trim();
  }
}

/** Opens in the owner's own email app. BrizBuilder sends nothing by itself. */
function reminderEmail(invoice: SquareInvoiceView, balanceCents: number) {
  const body = [
    `Hi ${invoice.recipientName},`,
    `This is a reminder that ${formatMoney(balanceCents, invoice.currency)} for ${invoice.title} was due ${dayLabel(invoice.dueDate)}.`,
    `You can pay here: ${invoice.publicUrl}`,
  ].join("\n\n");
  return `mailto:${encodeURIComponent(invoice.recipientEmail)}?subject=${encodeURIComponent(`Reminder: ${invoice.title}`)}&body=${encodeURIComponent(body)}`;
}

export function SquareWorkspace({
  scope,
  leads,
  appointments,
  actionsHost,
  onConnections,
}: {
  scope: SquareScopeChoice;
  /** This business's own leads and bookings, for the revenue figures. */
  leads: CrmLead[];
  appointments: CrmAppointment[];
  /** The top bar, where every tab keeps its main action. */
  actionsHost: HTMLElement | null;
  onConnections?: () => void;
}) {
  const [data, setData] = useState<SquareWorkspaceData | null>(null);
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState(false);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [creating, setCreating] = useState<InvoicePreset | null>(null);
  const [filter, setFilter] = useState<PaymentFilter>("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const [readyOpen, setReadyOpen] = useState(false);
  const table = useRef<HTMLElement>(null);
  const query = scopeQuery(scope);

  // The parent keys this component by scope, so a new business starts from a
  // clean slate and this only ever loads once per mount.
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/square?${query}`, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        const body = (await response.json().catch(() => ({}))) as {
          data?: SquareWorkspaceData;
          error?: string;
        };
        if (response.status === 403) return setForbidden(true);
        if (!response.ok || !body.data)
          throw new Error(body.error ?? "Square could not be loaded.");
        setData(body.data);
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        setError(reason instanceof Error ? reason.message : "Square could not be loaded.");
      });
    return () => controller.abort();
  }, [query]);

  const act = useCallback(
    async (input: Record<string, unknown>, done: string, key: string, file?: File | null) => {
      setBusy(key);
      setError("");
      setNotice("");
      try {
        const payload = { ...scopeBody(scope), ...input };
        let response: Response;
        if (file) {
          const form = new FormData();
          form.set("payload", JSON.stringify(payload));
          form.set("contract", file);
          response = await fetch("/api/square", { method: "POST", body: form });
        } else {
          response = await fetch("/api/square", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
        }
        const body = (await response.json().catch(() => ({}))) as {
          data?: SquareWorkspaceData;
          error?: string;
        };
        if (!response.ok) throw new Error(body.error ?? "That did not work. Try again.");
        if (body.data) setData(body.data);
        setNotice(done);
        return true;
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "That did not work. Try again.");
        // A failed send still leaves a row explaining why, so show it.
        fetch(`/api/square?${scopeQuery(scope)}`, { cache: "no-store" })
          .then((response) => (response.ok ? response.json() : null))
          .then((body: { data?: SquareWorkspaceData } | null) => {
            if (body?.data) setData(body.data);
          })
          .catch(() => undefined);
        return false;
      } finally {
        setBusy("");
      }
    },
    [scope],
  );

  if (forbidden)
    return (
      <section className="crm-stripe-owner-gate">
        <strong>Invoices are for owners and managers</strong>
        <p>
          Ask the owner of {scope.label} to open Payments, or to give you a
          manager role.
        </p>
      </section>
    );

  if (!data)
    return error ? (
      <p className={styles.alert} data-tone="alert" role="alert">{error}</p>
    ) : (
      <section className={styles.loading} aria-busy="true">Loading payments…</section>
    );

  const currency = data.connection?.currency ?? "USD";
  const connectHref = `/api/integrations/square/connect?${query}`;
  const today = isoDay(new Date());
  const needsReconnect =
    data.connection?.status === "attention" || data.connection?.status === "revoked";
  // A revoked account counts as not connected: Square has to be linked again.
  const linked = data.connection && data.connection.status !== "revoked" ? data.connection : null;
  const canBill = Boolean(linked) && data.canInvoice;

  async function copyLink(invoice: SquareInvoiceView) {
    setError("");
    setNotice("");
    try {
      await navigator.clipboard.writeText(invoice.publicUrl ?? "");
      setNotice(`Pay link copied. Paste it into a message to ${invoice.recipientName}.`);
    } catch {
      setError("The link could not be copied. Use Open invoice page and copy it from there.");
    }
  }

  const show = (id: string) => {
    setError("");
    setNotice("");
    setOpenId(id);
  };

  // Every control an invoice has, once: the row and the drawer both use these.
  const rows: PaymentRow[] = (canBill ? data.invoices : []).map((invoice) => {
    const state = paymentState(invoice, today, !needsReconnect);
    const isOpen = state.group === "pending" || state.group === "overdue";
    const send = () =>
      window.confirm(
        `Send this ${formatMoney(invoice.amountCents, invoice.currency)} invoice to ${invoice.recipientEmail}? Square emails it right away.`,
      ) &&
      void act(
        { action: "send_invoice", invoiceId: invoice.id },
        `Invoice sent to ${invoice.recipientEmail}.`,
        invoice.id,
      );
    const billAgain = () => {
      setOpenId(null);
      setCreating({
        source: "repeat",
        recipientId: invoice.recipientId,
        recipientName: invoice.recipientName,
        recipientEmail: invoice.recipientEmail,
        title: invoice.title,
        message: invoice.message,
        lines: invoice.lineItems,
      });
    };
    const canRepeat = !needsReconnect && invoice.lineItems.length > 0;
    const menu: MenuItem[] = [{ label: "View details", onSelect: () => show(invoice.id) }];
    if (invoice.publicUrl) menu.push({ label: "Open invoice page", href: invoice.publicUrl });
    if (isOpen && invoice.publicUrl) menu.push({ label: "Copy pay link", onSelect: () => void copyLink(invoice) });
    if (state.group === "overdue" && invoice.publicUrl)
      menu.push({ label: "Write a reminder email", href: reminderEmail(invoice, state.balanceCents) });
    if (invoice.actionable && invoice.status === "draft") menu.push({ label: "Send invoice", onSelect: send });
    if (canRepeat) menu.push({ label: "Bill again", onSelect: billAgain });
    if (invoice.actionable && ["unpaid", "scheduled", "partially_paid"].includes(invoice.status))
      menu.push(
        { kind: "divider" },
        {
          label: "Cancel invoice",
          danger: true,
          onSelect: () =>
            window.confirm(
              `Cancel this invoice to ${invoice.recipientName}? Square will tell them it was canceled.`,
            ) &&
            void act({ action: "cancel_invoice", invoiceId: invoice.id }, "Invoice canceled.", invoice.id),
        },
      );
    if (invoice.status === "failed" || (invoice.status === "draft" && invoice.actionable))
      menu.push(
        { kind: "divider" },
        {
          label: "Delete",
          danger: true,
          onSelect: () =>
            window.confirm("Delete this invoice? It was never sent.") &&
            void act({ action: "delete_invoice", invoiceId: invoice.id }, "Invoice deleted.", invoice.id),
        },
      );
    const action =
      state.next === "send" ? { label: "Send invoice", run: send }
      : state.next === "copy_link" ? { label: "Copy pay link", run: () => void copyLink(invoice) }
      : state.next === "review" ? { label: "Review failure", run: () => show(invoice.id) }
      : state.next === "view_balance" ? { label: "View balance", run: () => show(invoice.id) }
      : null;
    return { invoice, state, action, menu, busy: busy === invoice.id };
  });
  const opened = rows.find((row) => row.invoice.id === openId) ?? null;
  // Inside the drawer "review" and "view balance" are already answered, so the
  // next step is the one after them.
  const drawerAction = !opened ? null
    : opened.invoice.status === "failed"
      ? opened.menu.some((item) => item.kind !== "divider" && item.kind !== "heading" && item.label === "Bill again")
        ? {
            label: "Start a new invoice",
            run: () => {
              const again = opened.menu.find((item) => "onSelect" in item && item.label === "Bill again");
              if (again && "onSelect" in again) again.onSelect?.();
            },
          }
        : null
      : opened.state.next === "send" ? opened.action
      : opened.invoice.publicUrl && opened.state.balanceCents
        ? { label: "Copy pay link", run: () => void copyLink(opened.invoice) }
        : null;

  const billJob = (job: SquareWorkspaceData["readyToInvoice"][number]) => {
    setReadyOpen(false);
    setCreating({
      source: "job",
      recipientId: job.recipientId,
      recipientName: job.name,
      recipientEmail: job.email,
      title: job.service,
      lines: [{ name: job.service || "Services", quantity: 1, unitCents: job.valueCents }],
    });
  };

  const more: MenuItem[] = [];
  if (canBill) {
    more.push(
      {
        label: busy === "sync" ? "Checking Square…" : "Refresh status",
        disabled: busy === "sync" || needsReconnect,
        onSelect: () => void act({ action: "sync" }, "Payment status is up to date.", "sync"),
      },
      {
        label: "Set up recurring billing",
        disabled: needsReconnect,
        onSelect: () => setCreating({ source: "blank", repeat: "monthly" }),
      },
    );
  }
  if (onConnections) more.push({ label: "Connections", onSelect: onConnections });

  return (
    <div className={styles.page}>
      {actionsHost
        ? createPortal(
            <>
              {more.length ? (
                <ActionMenu label="More payment actions" className={`crm-topbar-icon-button ${styles.topMore}`} items={more}>
                  <MoreHorizontal aria-hidden="true" />
                </ActionMenu>
              ) : null}
              {canBill ? (
                <button
                  type="button"
                  className="crm-topbar-action crm-topbar-action-primary"
                  disabled={needsReconnect}
                  onClick={() => setCreating({ source: "blank" })}
                >
                  <Plus aria-hidden="true" />
                  <span>New invoice</span>
                </button>
              ) : null}
            </>,
            actionsHost,
          )
        : null}

      {error && !opened ? <p className={styles.alert} data-tone="alert" role="alert">{error}</p> : null}
      {notice && !opened ? <p className={styles.alert} role="status">{notice}</p> : null}
      {linked && needsReconnect ? (
        <p className={styles.alert} data-tone="alert" role="status">
          <span>{linked.lastError ?? "Square needs to be connected again."}</span>
          {data.canConnect ? (
            <a href={data.canInvoice ? connectHref : connectHref + "&purpose=bookings"}>Reconnect Square</a>
          ) : null}
        </p>
      ) : null}
      {linked && data.canInvoice && linked.environment !== "production" ? (
        <p className={styles.alert} role="note">
          Square sandbox. Invoices here are tests: no real customer is emailed and no real money moves.
        </p>
      ) : null}

      <PaymentsOverview
        data={data}
        isClient={scope.kind === "client"}
        leads={leads}
        appointments={appointments}
        onShowOverdue={() => {
          setFilter("overdue");
          table.current?.scrollIntoView({ behavior: "smooth", block: "start" });
        }}
      />

      {canBill && data.readyToInvoice.length ? (
        <ReadyToInvoice
          jobs={data.readyToInvoice}
          currency={currency}
          disabled={needsReconnect}
          open={readyOpen}
          onOpen={setReadyOpen}
          onBill={billJob}
        />
      ) : null}

      {!data.configured ? (
        <section className={styles.start}>
          <h2>Square is not set up on BrizBuilder yet</h2>
          <p>
            {data.missingSettings.length
              ? `Add these to the BrizBuilder server settings first: ${data.missingSettings.join(", ")}.`
              : "Your BrizBuilder administrator needs to finish the Square setup before a Square account can be connected."}
          </p>
        </section>
      ) : !linked ? (
        <section className={styles.start}>
          <h2>Connect {scope.label}&apos;s Square account</h2>
          <p>
            Send invoices from BrizBuilder and see which are paid. Square
            collects the money and pays it out to {scope.label} directly.
            {data.connection?.status === "revoked" ? " Access was removed from inside Square, so it needs connecting again." : ""}
          </p>
          {data.canConnect ? (
            <a className="crm-button-primary" href={connectHref}>Connect Square invoicing</a>
          ) : (
            <p>Only the business owner can connect Square.</p>
          )}
          {data.environment !== "production" && data.canConnect ? (
            <p>
              Square test mode: the test sign-in page loads blank unless a Square test
              account is open in this browser. First open one from the{" "}
              <a href="https://developer.squareup.com/apps" target="_blank" rel="noreferrer">
                Square Developer Console
              </a>{" "}
              (your app, then Sandbox test accounts, then Open in Square
              Dashboard), then connect.
            </p>
          ) : null}
        </section>
      ) : data.canInvoice ? (
        <section ref={table} className={styles.list} aria-label="Payments">
          {rows.length ? (
            <PaymentsTable rows={rows} filter={filter} onFilter={setFilter} onOpen={show} />
          ) : (
            <div className={styles.start}>
              <h2>No payments yet</h2>
              <p>
                {scope.kind === "client"
                  ? "Send an invoice and it shows up here with who it went to, what is owed and when it is due. Leads marked Won with an email address are offered here too, with the price filled in."
                  : "Send an invoice and it shows up here with who it went to, what is owed and when it is due."}
              </p>
              <button
                type="button"
                className="crm-button-secondary"
                disabled={needsReconnect}
                onClick={() => setCreating({ source: "blank" })}
              >
                Create the first invoice
              </button>
            </div>
          )}
        </section>
      ) : data.canConnect ? (
        <section className={styles.start}>
          <h2>Invoicing is off</h2>
          <p>Square is connected for bookings only. Add invoicing to bill customers from here.</p>
          <a className="crm-button-secondary" href={connectHref}>Add invoicing</a>
        </section>
      ) : null}

      {canBill && data.recurringPlans.length ? (
        <RecurringPlans
          plans={data.recurringPlans}
          currency={currency}
          busyId={busy}
          onEdit={(plan) =>
            setCreating({
              source: "plan",
              planId: plan.id,
              repeat: plan.frequency,
              recipientId: plan.recipientId,
              recipientName: plan.recipientName,
              recipientEmail: plan.recipientEmail,
              title: plan.title,
              message: plan.message,
              lines: plan.lineItems,
              startDate: plan.nextRunOn,
              dueInDays: plan.dueInDays,
              endAfterCount: plan.endAfterCount,
            })
          }
          onChange={(plan, change, done) =>
            void act({ action: "recurring_status", planId: plan.id, change }, done, plan.id)
          }
        />
      ) : null}

      {data.configured && scope.kind === "client" && ((linked && data.bookings) || data.canConnect) ? (
        <SquareBookings data={data} clientId={scope.clientId} connectHref={connectHref} onData={setData} />
      ) : null}

      {linked ? (
        <section className={styles.account} aria-label="Square account">
          <p>
            <strong>{linked.merchantName ?? "Square account"}</strong>
            <span>
              {needsReconnect ? "Square needs reconnecting" : "Connected to Square"}
              {linked.locationName ? `, ${linked.locationName}` : ""}
              {linked.environment === "production" ? "" : ", sandbox"}.{" "}
              {!data.canInvoice
                ? ""
                : data.webhookReady
                  ? `Payments update on their own. Last checked ${dateTime(linked.lastCheckedAt)}.`
                  : `Use Refresh status to check for new payments. Last checked ${dateTime(linked.lastCheckedAt)}.`}
            </span>
          </p>
          {data.canConnect ? (
            <button
              type="button"
              className={`crm-plain ${styles.quietDanger}`}
              disabled={busy === "disconnect"}
              onClick={() =>
                window.confirm(
                  data.bookings?.since
                    ? "Disconnect Square and remove imported appointments from BrizBuilder? Leads and contacts stay in BrizBuilder. Bookings and invoices stay in Square."
                    : "Disconnect Square from BrizBuilder? Invoices already sent stay in Square, but their status will stop updating here.",
                ) && void act({ action: "disconnect" }, "Square disconnected.", "disconnect")
              }
            >
              {busy === "disconnect" ? "Disconnecting…" : "Disconnect Square"}
            </button>
          ) : null}
        </section>
      ) : null}

      {opened ? (
        <PaymentDrawer
          key={opened.invoice.id}
          row={opened}
          error={error}
          notice={notice}
          action={drawerAction}
          onClose={() => setOpenId(null)}
        />
      ) : null}

      {creating && data.connection ? (
        <NewInvoiceModal
          scope={scope}
          currency={currency}
          recipients={data.recipients}
          readyToInvoice={data.readyToInvoice}
          savedItems={data.savedItems}
          lastMessage={data.lastMessage}
          preset={creating}
          busy={busy === "create"}
          onClose={() => setCreating(null)}
          onSubmit={async (invoice, file, plan) => {
            const ok = plan
              ? await act(
                  plan.planId
                    ? { action: "update_recurring", planId: plan.planId, plan: { ...invoice, ...plan } }
                    : { action: "create_recurring", plan: { ...invoice, ...plan } },
                  plan.planId
                    ? "Recurring plan updated."
                    : plan.startDate <= today
                      ? `Recurring billing started. The first invoice went to ${String(invoice.recipientEmail)}.`
                      : `Recurring billing set. The first invoice goes out ${dayLabel(plan.startDate)}.`,
                  "create",
                )
              : await act(
                  { action: "create_invoice", invoice },
                  invoice.send
                    ? `Invoice sent to ${String(invoice.recipientEmail)}.`
                    : "Draft saved. Send it when you are ready.",
                  "create",
                  file,
                );
            if (ok) setCreating(null);
            return ok;
          }}
        />
      ) : null}
    </div>
  );
}

function NewInvoiceModal({
  scope,
  currency,
  recipients,
  readyToInvoice,
  savedItems,
  lastMessage,
  preset,
  busy,
  onClose,
  onSubmit,
}: {
  scope: SquareScopeChoice;
  currency: string;
  recipients: SquareWorkspaceData["recipients"];
  readyToInvoice: SquareWorkspaceData["readyToInvoice"];
  savedItems: SquareWorkspaceData["savedItems"];
  lastMessage: string | null;
  preset: InvoicePreset;
  busy: boolean;
  onClose: () => void;
  onSubmit: (
    invoice: Record<string, unknown>,
    file: File | null,
    plan: RecurringSubmit | null,
  ) => Promise<boolean>;
}) {
  const itemListId = useId();
  const [recipientId, setRecipientId] = useState(() =>
    preset.recipientId && recipients.some((item) => item.id === preset.recipientId)
      ? preset.recipientId
      : "",
  );
  const [recipientName, setRecipientName] = useState(preset.recipientName ?? "");
  const [recipientEmail, setRecipientEmail] = useState(preset.recipientEmail ?? "");
  const [lines, setLines] = useState<Line[]>(() =>
    preset.lines?.length
      ? preset.lines.map((line, index) => ({
          key: index + 1,
          name: line.name,
          quantity: String(line.quantity),
          unitPrice: centsInput(line.unitCents),
        }))
      : [{ key: 1, name: "", quantity: "1", unitPrice: "" }],
  );
  // The title follows the line items until someone types their own.
  const [customTitle, setCustomTitle] = useState(preset.title?.trim() ?? "");
  const [message, setMessage] = useState(preset.message ?? lastMessage ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [problem, setProblem] = useState("");
  // Every submit button in the CRM is styled as the primary action, so "Save
  // draft" is a plain button that submits the form with this flag set.
  const saveAsDraft = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  // Read the clock once, when the form opens, not on every render.
  const [dates] = useState(() => {
    const now = new Date();
    return { now: now.getTime(), today: isoDay(now) };
  });
  const dueIn = (days: number) => isoDay(new Date(dates.now + days * 86_400_000));
  const [dueDate, setDueDate] = useState(() => dueIn(14));
  const editingPlan = Boolean(preset.planId);
  const [repeat, setRepeat] = useState<RecurringFrequency | "">(preset.repeat ?? "");
  const [startDate, setStartDate] = useState(() =>
    preset.startDate && preset.startDate > dates.today ? preset.startDate : dates.today,
  );
  const [payWithin, setPayWithin] = useState(String(preset.dueInDays ?? 14));
  const [endAfter, setEndAfter] = useState(preset.endAfterCount ? String(preset.endAfterCount) : "");
  const [quantitiesOpen, setQuantitiesOpen] = useState(false);

  const title = customTitle || autoTitle(lines);
  const totalCents = lines.reduce((sum, line) => {
    const cents = parseMoneyToCents(line.unitPrice);
    const quantity = Number(line.quantity);
    return cents !== null && Number.isInteger(quantity) && quantity > 0
      ? sum + cents * quantity
      : sum;
  }, 0);
  const usedNames = new Set(lines.map((line) => line.name.trim().toLowerCase()));
  const quickItems = savedItems.filter((item) => !usedNames.has(item.name.toLowerCase())).slice(0, 6);
  const heading = editingPlan
    ? "Edit recurring plan"
    : repeat
      ? "Set up recurring billing"
      : preset.source === "job"
        ? "Invoice a won job"
        : preset.source === "repeat"
          ? "Bill again"
          : "New invoice";

  function chooseRecipient(id: string) {
    setRecipientId(id);
    const match = recipients.find((item) => item.id === id);
    if (!match) {
      setRecipientName("");
      setRecipientEmail("");
      return;
    }
    setRecipientName(match.name);
    setRecipientEmail(match.email);
    // A customer with a won job and an untouched form gets that job filled in.
    const job = readyToInvoice.find((item) => item.recipientId === id);
    const untouched = lines.every((line) => !line.name.trim() && !line.unitPrice.trim());
    if (job && untouched) {
      setLines([
        { key: 1, name: job.service || "Services", quantity: "1", unitPrice: centsInput(job.valueCents) },
      ]);
    }
  }

  function updateLine(key: number, patch: Partial<Line>) {
    setLines((current) =>
      current.map((line) => {
        if (line.key !== key) return line;
        const next = { ...line, ...patch };
        // Typing or picking a saved item fills in the price it was last billed at.
        if (patch.name !== undefined && !line.unitPrice.trim()) {
          const saved = savedItems.find(
            (item) => item.name.toLowerCase() === patch.name!.trim().toLowerCase(),
          );
          if (saved) next.unitPrice = centsInput(saved.unitCents);
        }
        return next;
      }),
    );
  }

  function addSavedItem(item: SquareWorkspaceData["savedItems"][number]) {
    setLines((current) => {
      const filled = { name: item.name, quantity: "1", unitPrice: centsInput(item.unitCents) };
      const blank = current.find((line) => !line.name.trim() && !line.unitPrice.trim());
      if (blank) return current.map((line) => (line.key === blank.key ? { ...line, ...filled } : line));
      if (current.length >= MAX_INVOICE_LINE_ITEMS) return current;
      return [...current, { key: Math.max(...current.map((line) => line.key)) + 1, ...filled }];
    });
  }

  function chooseFile(next: File | null) {
    setProblem("");
    if (next && next.size > MAX_ATTACHMENT_BYTES) {
      setFile(null);
      setProblem("That file is too large. Attach a PDF under 10 MB.");
      return;
    }
    if (next && next.type && next.type !== "application/pdf") {
      setFile(null);
      setProblem("The attachment must be a PDF file.");
      return;
    }
    setFile(next);
  }

  // ---- Step flow ----------------------------------------------------------
  // One question per step. Anything already known (a won job, Bill again, a
  // plan being edited) opens on the review step, so the fast path is one tap.
  const [step, setStep] = useState<Step>(() => {
    const knowsWho = Boolean(preset.recipientName?.trim() && preset.recipientEmail?.trim());
    const knowsWhat = Boolean(preset.lines?.length && preset.lines.every((line) => line.unitCents > 0));
    if (knowsWho && knowsWhat) return 3;
    return knowsWho ? 1 : 0;
  });
  const [search, setSearch] = useState("");
  const [typingNew, setTypingNew] = useState(() => !recipients.length);

  const showQuantity = quantitiesOpen || lines.some((line) => line.quantity.trim() !== "1");
  const endsAfterCount = endAfter !== "";
  const when = (day: string) => (day === dates.today ? "today" : dayLabel(day));
  const cadence = REPEAT_OPTIONS.find((option) => option.value === repeat);
  const query = search.trim().toLowerCase();
  const matches = (query
    ? recipients.filter(
        (item) => item.name.toLowerCase().includes(query) || item.email.toLowerCase().includes(query),
      )
    : recipients
  ).slice(0, 8);
  const whoDone = Boolean(recipientName.trim() && recipientEmail.trim());
  const whatDone = totalCents > 0 && lines.every((line) => line.name.trim());
  const singleLine = lines.length === 1 && !showQuantity;
  const firstItem = lines[0];

  function pick(id: string) {
    chooseRecipient(id);
    setTypingNew(false);
    setSearch("");
    setStep(1);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProblem("");
    // Before the last step, Enter or Continue moves on. The browser has
    // already checked the fields on screen.
    if (step === 0) {
      if (!typingNew && !whoDone) {
        if (matches[0]) pick(matches[0].id);
        return;
      }
      setStep(1);
      return;
    }
    if (step < 3) {
      setStep((step + 1) as Step);
      return;
    }
    const draft = saveAsDraft.current;
    saveAsDraft.current = false;
    void onSubmit(
      {
        recipientId: recipientId || null,
        recipientName,
        recipientEmail,
        title: title || "Invoice",
        message,
        dueDate,
        lineItems: lines.map((line) => ({
          name: line.name,
          quantity: Number(line.quantity),
          unitPrice: line.unitPrice,
        })),
        send: !draft,
      },
      repeat ? null : file,
      repeat
        ? {
            planId: preset.planId ?? null,
            frequency: repeat,
            startDate,
            dueInDays: Number(payWithin),
            endAfterCount: endAfter ? Number(endAfter) : null,
          }
        : null,
    );
  }

  const progress: { label: string; value: string; done: boolean }[] = [
    { label: "Who", value: whoDone ? recipientName.trim() : "Customer", done: whoDone },
    { label: "What", value: whatDone ? formatMoney(totalCents, currency) : "Amount", done: whatDone },
    { label: "When", value: cadence ? cadence.label : "One time", done: step > 2 },
    { label: "Send", value: "Review", done: false },
  ];

  return (
    <Modal title={heading} eyebrow={`SQUARE · ${scope.label.toUpperCase()}`} onClose={onClose} wide>
      <form ref={formRef} className="crm-form crm-square-form crm-square-wizard" onSubmit={submit}>
        <ol className="crm-field-span crm-square-steps" aria-label="Steps">
          {progress.map((item, index) => (
            <li key={item.label}>
              <button
                type="button"
                className={index === step ? "is-current" : item.done ? "is-done" : undefined}
                aria-current={index === step ? "step" : undefined}
                // Moving forward past an unanswered step is what Continue is for.
                disabled={index > step && !(index <= 1 ? whoDone : whoDone && whatDone)}
                onClick={() => setStep(index as Step)}
              >
                <span className="crm-square-step-dot" aria-hidden="true">
                  {item.done && index !== step ? <Check /> : index + 1}
                </span>
                <span className="crm-square-step-text">
                  <small>{item.label}</small>
                  {item.value}
                </span>
              </button>
            </li>
          ))}
        </ol>

        <div key={step} className="crm-field-span crm-square-stage">
          {step === 0 ? (
            <>
              <h3>Who are you billing?</h3>
              {typingNew ? (
                <div className="crm-square-new-person">
                  <input
                    aria-label="Name on the invoice"
                    value={recipientName}
                    onChange={(event) => {
                      setRecipientId("");
                      setRecipientName(event.target.value);
                    }}
                    maxLength={120}
                    placeholder="Their name"
                    autoFocus
                    required
                  />
                  <input
                    aria-label="Email the invoice to"
                    type="email"
                    value={recipientEmail}
                    onChange={(event) => {
                      setRecipientId("");
                      setRecipientEmail(event.target.value);
                    }}
                    maxLength={254}
                    placeholder="Their email"
                    required
                  />
                  {recipients.length ? (
                    <button type="button" className="crm-square-link" onClick={() => setTypingNew(false)}>
                      Pick from your {scope.kind === "agency" ? "clients" : "contacts"} instead
                    </button>
                  ) : null}
                </div>
              ) : (
                <>
                  <input
                    className="crm-square-search"
                    aria-label={scope.kind === "agency" ? "Search your clients" : "Search your contacts"}
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder={scope.kind === "agency" ? "Search clients…" : "Search by name or email…"}
                    autoFocus
                  />
                  <div className="crm-square-people">
                    {matches.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className={`crm-square-person${item.id === recipientId ? " is-selected" : ""}`}
                        onClick={() => pick(item.id)}
                      >
                        <span className="crm-square-avatar" aria-hidden="true">
                          {initials(item.name || item.email)}
                        </span>
                        <span>
                          <strong>{item.name || item.email}</strong>
                          <small>{item.email || "No email yet"}</small>
                        </span>
                        {readyToInvoice.some((job) => job.recipientId === item.id) ? (
                          <em>Won job</em>
                        ) : null}
                      </button>
                    ))}
                    <button
                      type="button"
                      className="crm-square-person is-new"
                      onClick={() => {
                        setRecipientId("");
                        setRecipientName(search.includes("@") ? "" : search.trim());
                        setRecipientEmail(search.includes("@") ? search.trim() : "");
                        setTypingNew(true);
                      }}
                    >
                      <span className="crm-square-avatar" aria-hidden="true">
                        <Plus />
                      </span>
                      <span>
                        <strong>{search.trim() ? `Bill "${search.trim()}"` : "Someone new"}</strong>
                        <small>Type their name and email</small>
                      </span>
                    </button>
                  </div>
                  {query && !matches.length ? (
                    <p className="crm-square-hint">No match. Add them as someone new.</p>
                  ) : null}
                </>
              )}
            </>
          ) : null}

          {step === 1 ? (
            <>
              <h3>What are you billing {recipientName.trim().split(/\s+/)[0] || "them"} for?</h3>
              {singleLine && firstItem ? (
                <div className="crm-square-hero">
                  <label className="crm-square-hero-amount">
                    <span aria-hidden="true">$</span>
                    <input
                      aria-label="Amount"
                      inputMode="decimal"
                      value={firstItem.unitPrice}
                      onChange={(event) => updateLine(firstItem.key, { unitPrice: event.target.value })}
                      placeholder="0"
                      pattern="\$?[0-9,]+(\.[0-9]{1,2})?"
                      title="An amount such as 250 or 250.00"
                      autoFocus={!firstItem.unitPrice}
                      required
                    />
                  </label>
                  <input
                    className="crm-square-hero-what"
                    aria-label="What it's for"
                    value={firstItem.name}
                    onChange={(event) => updateLine(firstItem.key, { name: event.target.value })}
                    placeholder="What's it for? e.g. Gutter installation"
                    maxLength={200}
                    list={savedItems.length ? itemListId : undefined}
                    autoComplete="off"
                    autoFocus={Boolean(firstItem.unitPrice) && !firstItem.name}
                    required
                  />
                </div>
              ) : (
                <div className="crm-square-items">
                  {lines.map((line, index) => (
                    <div key={line.key} className={`crm-square-item${showQuantity ? " has-quantity" : ""}`}>
                      <input
                        aria-label={`Line ${index + 1} description`}
                        value={line.name}
                        onChange={(event) => updateLine(line.key, { name: event.target.value })}
                        placeholder="What you're billing for"
                        maxLength={200}
                        list={savedItems.length ? itemListId : undefined}
                        autoComplete="off"
                        required
                      />
                      {showQuantity ? (
                        <input
                          aria-label={`Line ${index + 1} quantity`}
                          type="number"
                          min={1}
                          max={999}
                          step={1}
                          value={line.quantity}
                          onChange={(event) => updateLine(line.key, { quantity: event.target.value })}
                          required
                        />
                      ) : null}
                      <span className="crm-square-money">
                        <span aria-hidden="true">$</span>
                        <input
                          aria-label={`Line ${index + 1} price`}
                          inputMode="decimal"
                          value={line.unitPrice}
                          onChange={(event) => updateLine(line.key, { unitPrice: event.target.value })}
                          placeholder="0.00"
                          pattern="\$?[0-9,]+(\.[0-9]{1,2})?"
                          title="An amount such as 250 or 250.00"
                          required
                        />
                      </span>
                      {lines.length > 1 ? (
                        <button
                          type="button"
                          className="crm-square-remove"
                          aria-label={`Remove line ${index + 1}`}
                          onClick={() => setLines((current) => current.filter((item) => item.key !== line.key))}
                        >
                          <Trash2 aria-hidden="true" />
                        </button>
                      ) : null}
                    </div>
                  ))}
                  <p className="crm-square-items-total">
                    Total <strong>{formatMoney(totalCents, currency)}</strong>
                  </p>
                </div>
              )}
              {savedItems.length ? (
                <datalist id={itemListId}>
                  {savedItems.map((item) => (
                    <option key={item.name} value={item.name} />
                  ))}
                </datalist>
              ) : null}
              {quickItems.length ? (
                <div className="crm-square-saved">
                  <small>Billed before — tap to add</small>
                  <div>
                    {quickItems.map((item) => (
                      <button
                        key={item.name}
                        type="button"
                        className="crm-square-saved-item"
                        disabled={lines.length >= MAX_INVOICE_LINE_ITEMS && !lines.some((line) => !line.name.trim())}
                        onClick={() => addSavedItem(item)}
                      >
                        <span>{item.name}</span>
                        <strong>{formatMoney(item.unitCents, currency)}</strong>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
              <div className="crm-square-item-links">
                <button
                  type="button"
                  className="crm-square-link"
                  disabled={lines.length >= MAX_INVOICE_LINE_ITEMS}
                  onClick={() =>
                    setLines((current) => [
                      ...current,
                      {
                        key: Math.max(...current.map((item) => item.key)) + 1,
                        name: "",
                        quantity: "1",
                        unitPrice: "",
                      },
                    ])
                  }
                >
                  <Plus aria-hidden="true" /> Add another item
                </button>
                {showQuantity ? null : (
                  <button type="button" className="crm-square-link" onClick={() => setQuantitiesOpen(true)}>
                    Set quantities
                  </button>
                )}
              </div>
            </>
          ) : null}

          {step === 2 ? (
            <>
              <h3>How often?</h3>
              <div className="crm-square-cadences" role="group" aria-label="How often">
                {editingPlan ? null : (
                  <button
                    type="button"
                    className="crm-square-cadence"
                    aria-pressed={repeat === ""}
                    onClick={() => setRepeat("")}
                  >
                    <strong>One time</strong>
                    <small>A single invoice</small>
                  </button>
                )}
                {REPEAT_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className="crm-square-cadence"
                    aria-pressed={repeat === option.value}
                    onClick={() => setRepeat(option.value)}
                  >
                    <strong>{option.label}</strong>
                    <small>{option.hint}</small>
                  </button>
                ))}
              </div>
              {repeat ? (
                <div className="crm-square-rows">
                  <div className="crm-square-row">
                    <span>{editingPlan ? "Next one" : "Starts"}</span>
                    <div className="crm-square-chips">
                      <button
                        type="button"
                        className="crm-square-chip"
                        aria-pressed={startDate === dates.today}
                        onClick={() => setStartDate(dates.today)}
                      >
                        Today
                      </button>
                      <input
                        aria-label={editingPlan ? "Next invoice date" : "First invoice date"}
                        type="date"
                        value={startDate}
                        min={dates.today}
                        onChange={(event) => setStartDate(event.target.value)}
                        required
                      />
                    </div>
                  </div>
                  <div className="crm-square-row">
                    <span>Due</span>
                    <div className="crm-square-chips" role="group" aria-label="When each invoice is due">
                      {PAY_WITHIN.map((option) => (
                        <button
                          key={option.value}
                          type="button"
                          className="crm-square-chip"
                          aria-pressed={payWithin === option.value}
                          onClick={() => setPayWithin(option.value)}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="crm-square-row">
                    <span>Ends</span>
                    <div className="crm-square-chips" role="group" aria-label="When billing stops">
                      <button
                        type="button"
                        className="crm-square-chip"
                        aria-pressed={!endsAfterCount}
                        onClick={() => setEndAfter("")}
                      >
                        Never
                      </button>
                      <button
                        type="button"
                        className="crm-square-chip"
                        aria-pressed={endsAfterCount}
                        onClick={() => setEndAfter(endAfter || "12")}
                      >
                        After a set number
                      </button>
                      {endsAfterCount ? (
                        <label className="crm-square-count">
                          <input
                            aria-label="Number of invoices"
                            type="number"
                            min={1}
                            max={500}
                            step={1}
                            value={endAfter}
                            onChange={(event) => setEndAfter(event.target.value)}
                            required
                          />
                          invoices
                        </label>
                      ) : null}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="crm-square-rows">
                  <div className="crm-square-row">
                    <span>Due</span>
                    <div className="crm-square-chips">
                      {DUE_PRESETS.map((option) => {
                        const day = dueIn(option.days);
                        return (
                          <button
                            key={option.label}
                            type="button"
                            className="crm-square-chip"
                            aria-pressed={dueDate === day}
                            onClick={() => setDueDate(day)}
                          >
                            {option.label}
                          </button>
                        );
                      })}
                      <input
                        aria-label="Due date"
                        type="date"
                        value={dueDate}
                        min={dates.today}
                        onChange={(event) => setDueDate(event.target.value)}
                        required
                      />
                    </div>
                  </div>
                </div>
              )}
            </>
          ) : null}

          {step === 3 ? (
            <>
              <h3>{repeat ? "Ready to start billing" : "Ready to send"}</h3>
              <article className="crm-square-paper">
                {repeat && cadence ? (
                  <div className="crm-square-paper-repeat">
                    <Repeat aria-hidden="true" />
                    <span>
                      <strong>Repeats {cadence.sentence}</strong>
                      {` · ${editingPlan ? "next on" : "starting"} ${when(startDate)}`}
                      {endsAfterCount && Number(endAfter) > 0
                        ? ` · ${endAfter} invoices`
                        : " · until you stop it"}
                    </span>
                    <button type="button" className="crm-square-edit" aria-label="Change schedule" onClick={() => setStep(2)}>
                      <Pencil aria-hidden="true" />
                    </button>
                  </div>
                ) : null}

                <header className="crm-square-paper-head">
                  <div className="crm-square-paper-brand">
                    <span aria-hidden="true">{initials(scope.label)}</span>
                    <strong>{scope.label}</strong>
                  </div>
                  <small>INVOICE</small>
                </header>

                <input
                  className="crm-square-paper-title"
                  aria-label="Invoice title"
                  value={customTitle}
                  onChange={(event) => setCustomTitle(event.target.value)}
                  maxLength={120}
                  placeholder={autoTitle(lines) || "Invoice title"}
                />

                <dl className="crm-square-paper-meta">
                  <div>
                    <dt>
                      Bill to
                      <button type="button" className="crm-square-edit" aria-label="Change customer" onClick={() => setStep(0)}>
                        <Pencil aria-hidden="true" />
                      </button>
                    </dt>
                    <dd>
                      <strong>{recipientName || "—"}</strong>
                      <span>{recipientEmail}</span>
                    </dd>
                  </div>
                  <div>
                    <dt>{repeat ? "First invoice" : "Issued"}</dt>
                    <dd>
                      <strong>{repeat && startDate !== dates.today ? dayLabel(startDate) : "Today"}</strong>
                      <span>{repeat ? "Then " + (cadence?.sentence ?? "") : dayLabel(dates.today)}</span>
                    </dd>
                  </div>
                  <div>
                    <dt>
                      Due
                      <button type="button" className="crm-square-edit" aria-label="Change due date" onClick={() => setStep(2)}>
                        <Pencil aria-hidden="true" />
                      </button>
                    </dt>
                    <dd>
                      {repeat ? (
                        <>
                          <strong>{payWithin === "0" ? "On receipt" : `${payWithin} days`}</strong>
                          <span>{payWithin === "0" ? "Each time it's sent" : "After each is sent"}</span>
                        </>
                      ) : (
                        <>
                          <strong>{dayLabel(dueDate)}</strong>
                          <span>{dueDate === dates.today ? "Due today" : `In ${daysBetween(dates.today, dueDate)} days`}</span>
                        </>
                      )}
                    </dd>
                  </div>
                </dl>

                <div className="crm-square-paper-items">
                  <div className="crm-square-paper-row is-head">
                    <span>
                      Description
                      <button type="button" className="crm-square-edit" aria-label="Change items" onClick={() => setStep(1)}>
                        <Pencil aria-hidden="true" />
                      </button>
                    </span>
                    <span>Amount</span>
                  </div>
                  {lines.map((line) => {
                    const cents = parseMoneyToCents(line.unitPrice) ?? 0;
                    const quantity = Number(line.quantity) || 1;
                    return (
                      <div key={line.key} className="crm-square-paper-row">
                        <span>
                          {line.name || "Item"}
                          {quantity > 1 ? (
                            <small>
                              {quantity} × {formatMoney(cents, currency)}
                            </small>
                          ) : null}
                        </span>
                        <span>{formatMoney(cents * quantity, currency)}</span>
                      </div>
                    );
                  })}
                  <div className="crm-square-paper-row is-total">
                    <span>{repeat && cadence ? `Total ${cadence.sentence}` : "Total due"}</span>
                    <strong>{formatMoney(totalCents, currency)}</strong>
                  </div>
                </div>

                <label className="crm-square-paper-note">
                  <span>Note to {recipientName.trim().split(/\s+/)[0] || "the customer"}</span>
                  <textarea
                    rows={2}
                    maxLength={1000}
                    value={message}
                    onChange={(event) => setMessage(event.target.value)}
                    placeholder="Optional — e.g. Thanks for your business!"
                  />
                </label>

                <footer className="crm-square-paper-foot">
                  <span>
                    <Lock aria-hidden="true" /> {recipientName.trim().split(/\s+/)[0] || "Your customer"} pays online by card through Square
                  </span>
                  {repeat ? null : (
                    <label className="crm-square-attach">
                      <Paperclip aria-hidden="true" />
                      {file ? file.name : "Attach a PDF"}
                      <input
                        type="file"
                        accept="application/pdf,.pdf"
                        onChange={(event) => chooseFile(event.target.files?.[0] ?? null)}
                      />
                    </label>
                  )}
                </footer>
              </article>
              {repeat && startDate === dates.today && !editingPlan ? (
                <p className="crm-square-hint">The first invoice goes out the moment you start billing.</p>
              ) : null}
            </>
          ) : null}
        </div>

        {problem ? (
          <p className="crm-field-span crm-square-form-error" role="alert">
            {problem}
          </p>
        ) : null}
        <footer>
          {step > 0 ? (
            <button className="crm-button-secondary" type="button" onClick={() => setStep((step - 1) as Step)}>
              Back
            </button>
          ) : (
            <button className="crm-button-secondary" type="button" onClick={onClose}>
              Cancel
            </button>
          )}
          {step === 3 && !repeat ? (
            <button
              className="crm-button-secondary"
              type="button"
              disabled={busy}
              onClick={() => {
                saveAsDraft.current = true;
                formRef.current?.requestSubmit();
              }}
            >
              Save draft
            </button>
          ) : null}
          {step === 0 && !typingNew && !whoDone ? null : (
            <button className="crm-button-primary" type="submit" disabled={busy}>
              {step < 3
                ? "Continue"
                : busy
                  ? "Working…"
                  : editingPlan
                    ? "Save changes"
                    : repeat
                      ? `Start billing ${formatMoney(totalCents, currency)}`
                      : `Send ${formatMoney(totalCents, currency)}`}
            </button>
          )}
        </footer>
      </form>
    </Modal>
  );
}
