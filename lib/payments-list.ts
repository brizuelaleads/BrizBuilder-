// What the Payments table and drawer say about each invoice: its state in one
// word, the date that matters for that state, and the one thing to do next.
// Everything here is read from the stored invoice. A step is only offered when
// BrizBuilder can actually do it, and nothing here starts a payment.

const DAY_MS = 86_400_000;

export type PaymentInvoice = {
  id: string;
  invoiceNumber: string | null;
  title: string;
  recipientName: string;
  recipientEmail: string;
  amountCents: number;
  paidCents: number;
  dueDate: string;
  status: string;
  publicUrl: string | null;
  lastError: string | null;
  createdAt: string;
  sentAt: string | null;
  paidAt: string | null;
  actionable: boolean;
  recurringPlanId: string | null;
};

export type PaymentGroup = "paid" | "pending" | "overdue" | "failed" | "draft" | "refunded" | "canceled";
export type PaymentNext = "send" | "review" | "copy_link" | "view_balance";

export type PaymentState = {
  group: PaymentGroup;
  label: string;
  /** Paid is quiet, waiting is neutral, and only a problem asks to be seen. */
  tone: "quiet" | "neutral" | "alert";
  needsAttention: boolean;
  balanceCents: number;
  /** The date that matters for this state. Due dates are calendar days. */
  date: { verb: "Paid" | "Due" | "Created"; value: string; calendarDay: boolean };
  daysLate: number;
  next: PaymentNext | null;
};

const LABELS: Record<string, [PaymentGroup, string]> = {
  paid: ["paid", "Paid"],
  unpaid: ["pending", "Unpaid"],
  scheduled: ["pending", "Scheduled"],
  partially_paid: ["pending", "Partly paid"],
  payment_pending: ["pending", "Processing"],
  draft: ["draft", "Draft"],
  failed: ["failed", "Failed"],
  refunded: ["refunded", "Refunded"],
  partially_refunded: ["refunded", "Partly refunded"],
  canceled: ["canceled", "Canceled"],
};

const dayNumber = (day: string) => Math.floor(Date.parse(`${day.slice(0, 10)}T00:00:00Z`) / DAY_MS);

export function paymentState(invoice: PaymentInvoice, today: string, canAct: boolean): PaymentState {
  const [group, label] = LABELS[invoice.status] ?? ["pending", "Unknown"];
  const overdue =
    ["unpaid", "partially_paid"].includes(invoice.status) && Boolean(invoice.dueDate) && invoice.dueDate < today;
  const open = group === "pending";
  const failed = group === "failed" || Boolean(invoice.lastError && group !== "paid");
  const next: PaymentNext | null = failed
    ? "review"
    : group === "draft"
      ? canAct && invoice.actionable ? "send" : null
      : overdue && invoice.publicUrl
        ? "copy_link"
        : invoice.status === "partially_paid"
          ? "view_balance"
          : null;
  return {
    group: overdue ? "overdue" : group,
    label: overdue ? "Overdue" : label,
    tone: overdue || failed ? "alert" : group === "paid" || group === "refunded" || group === "canceled" ? "quiet" : "neutral",
    needsAttention: overdue || failed || group === "draft",
    balanceCents: open ? Math.max(0, invoice.amountCents - invoice.paidCents) : 0,
    date:
      group === "paid" && invoice.paidAt
        ? { verb: "Paid", value: invoice.paidAt, calendarDay: false }
        : open && invoice.dueDate
          ? { verb: "Due", value: invoice.dueDate, calendarDay: true }
          : { verb: "Created", value: invoice.createdAt, calendarDay: false },
    daysLate: overdue ? dayNumber(today) - dayNumber(invoice.dueDate) : 0,
    next,
  };
}

export type PaymentFilter =
  | "all"
  | "attention"
  | "paid"
  | "pending"
  | "overdue"
  | "draft"
  | "partial"
  | "failed"
  | "refunded"
  | "canceled"
  | "recurring";

export function matchesFilter(invoice: PaymentInvoice, state: PaymentState, filter: PaymentFilter): boolean {
  switch (filter) {
    case "all":
      return true;
    case "attention":
      return state.needsAttention;
    case "partial":
      return invoice.status === "partially_paid";
    case "failed":
      return state.next === "review";
    case "recurring":
      return invoice.recurringPlanId != null;
    default:
      return state.group === filter;
  }
}

/** Every word has to match a customer, email, description, invoice ID or amount. */
export function matchesSearch(invoice: PaymentInvoice, query: string): boolean {
  const text = [invoice.recipientName, invoice.recipientEmail, invoice.title, invoice.invoiceNumber, invoice.id]
    .join(" ")
    .toLowerCase();
  const amount = (invoice.amountCents / 100).toFixed(2);
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => {
      if (text.includes(word.replace(/^#/, ""))) return true;
      const number = word.replace(/[$,]/g, "");
      return /^\d+(\.\d{0,2})?$/.test(number) && amount.startsWith(number);
    });
}

export type PaymentEvent = { label: string; at: string | null; calendarDay?: boolean; kind: "done" | "next" | "problem" };

/** The history BrizBuilder really holds. A step with no stored time shows none. */
export function paymentTimeline(invoice: PaymentInvoice, state: PaymentState): PaymentEvent[] {
  const events: PaymentEvent[] = [{ label: "Created", at: invoice.createdAt, kind: "done" }];
  if (invoice.sentAt) events.push({ label: `Sent to ${invoice.recipientEmail}`, at: invoice.sentAt, kind: "done" });
  if (invoice.status === "partially_paid") events.push({ label: "Part of it was paid", at: null, kind: "done" });
  if (invoice.status === "payment_pending") events.push({ label: "Payment is processing", at: null, kind: "next" });
  if (invoice.paidAt) events.push({ label: "Paid in full", at: invoice.paidAt, kind: "done" });
  if (state.group === "overdue") events.push({ label: "Became overdue", at: invoice.dueDate, calendarDay: true, kind: "problem" });
  else if (state.group === "pending") events.push({ label: "Payment due", at: invoice.dueDate, calendarDay: true, kind: "next" });
  if (state.group === "refunded" || state.group === "canceled") events.push({ label: state.label, at: null, kind: "done" });
  if (state.next === "review") events.push({ label: invoice.status === "failed" ? "Did not send" : "Square reported a problem", at: null, kind: "problem" });
  return events;
}

/**
 * Change from the period before, as a whole percent. Null when there is nothing
 * fair to compare with: no money then, or records that start partway through.
 */
export function changePercent(current: number, previous: number, recordsFrom: string | null, previousStart: string): number | null {
  if (previous <= 0 || !recordsFrom || recordsFrom.slice(0, 10) > previousStart) return null;
  return Math.round(((current - previous) / previous) * 100);
}
