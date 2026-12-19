import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDownUp, CalendarDays, Clock3, Ellipsis, Settings2, Inbox, Search, SlidersHorizontal, TriangleAlert } from "lucide-react";
import type { CrmAppointment, CrmLead } from "../../../db/crm";
import type { SquareWorkspace } from "../../../db/supabase-square";
import { invoiceDisplayState } from "../../../lib/square-core";
import { Badge, dateTime, shortDate } from "../ui";
import { Drawer } from "./Drawer";
import { openStatuses } from "./PaymentsMoney";
import s from "./Payments.module.css";

type Job = SquareWorkspace["readyToInvoice"][number];
type Invoice = SquareWorkspace["invoices"][number];
type Entry = {
  id: string;
  kind: string;
  name: string;
  email?: string | null;
  description: string;
  detail: string;
  amount: number | null;
  currency?: string | null;
  status: string;
  date: string;
  label: string;
  warning?: boolean;
  invoice?: Invoice;
  booking?: CrmAppointment;
  job?: Job;
};
type Props = {
  data: SquareWorkspace;
  leads: CrmLead[];
  appointments: CrmAppointment[];
  client: boolean;
  recurring: ReactNode;
  today: string;
  jump: { filter: string; id: number };
  actions: (invoice: Invoice) => ReactNode;
  settings: () => void;
  bookingSettings: () => void;
  newInvoice?: () => void;
  bill: (job: Job) => void;
};

function records({ data, leads, appointments, today, client }: Props) {
  const rows: Entry[] = [];
  if (data.canInvoice)
    for (const invoice of data.invoices) {
      const state = invoiceDisplayState(invoice.status, invoice.dueDate, today);
      rows.push({
        id: "i" + invoice.id,
        kind: "Invoices",
        name: invoice.recipientName,
        email: invoice.recipientEmail,
        description: invoice.title,
        detail:
          (invoice.recurringPlanId ? "Recurring invoice" : "Invoice") +
          (invoice.invoiceNumber ? " #" + invoice.invoiceNumber : ""),
        amount: invoice.amountCents,
        currency: invoice.currency,
        status: state.overdue ? "Overdue" : state.label,
        date: invoice.status === "paid" && invoice.paidAt ? invoice.paidAt : invoice.createdAt,
        label: invoice.status === "paid" && invoice.paidAt ? "Paid" : "Created",
        warning: state.overdue || !!invoice.lastError || invoice.status === "failed",
        invoice,
      });
    }
  if (!client) return rows;
  for (const booking of appointments) {
    if (booking.source !== "square") continue;
    const status = booking.status.toUpperCase();
    rows.push({
      id: "b" + booking.id,
      kind: "Online bookings",
      name: booking.contactName,
      description:
        booking.serviceType === "Square online booking"
          ? "Appointment · " + dateTime(booking.startsAt)
          : booking.serviceType || "Appointment",
      detail: "Online booking",
      amount: booking.valueCents ?? null,
      status:
        (
          {
            CONFIRMED: "Confirmed",
            CANCELED: "Canceled",
            CANCELLED: "Canceled",
            NO_SHOW: "No-show",
            PENDING: "Waiting",
            FAILED: "Failed",
          } as Record<string, string>
        )[status] || booking.status,
      date: booking.bookedAt || booking.startsAt,
      label: booking.bookedAt ? "Booked" : "Appointment",
      booking,
      warning: status === "FAILED",
    });
  }
  const ready = new Map(data.canInvoice ? data.readyToInvoice.map((j) => [j.leadId, j]) : []);
  const addJob = (id: string, job?: Job, lead?: CrmLead) =>
    rows.push({
      id: "j" + id,
      kind: "Won jobs",
      name: job?.name || [lead?.firstName, lead?.lastName].join(" ").trim() || "Customer",
      email: job?.email || lead?.email,
      description: lead?.serviceRequested || job?.service || "Services",
      detail: "Won job",
      amount: lead?.finalRevenueCents || null,
      status: job ? "Ready to invoice" : "Won",
      date: job?.wonAt || lead?.createdAt || "",
      label: job ? "Updated" : "Lead created",
      job,
    });
  for (const lead of leads)
    if (lead.status === "WON") {
      addJob(lead.id, ready.get(lead.id), lead);
      ready.delete(lead.id);
    }
  for (const [id, job] of ready) addJob(id, job);
  return rows;
}

const missing = (row: Entry) => row.booking && row.status === "Confirmed" && row.amount === null;
const match = (row: Entry, status: string) =>
  !status ||
  (status === "Outstanding" && openStatuses.has(row.invoice?.status ?? "")) ||
  (status === "Missing price" && missing(row)) ||
  row.status === status;
const tabFor = (status: string) =>
  status === "Recurring"
    ? status
    : status === "Ready to invoice"
      ? "Won jobs"
      : status === "Missing price"
        ? "Online bookings"
        : status
          ? "Invoices"
          : "All activity";

export function Activity(props: Props) {
  const { data, client, recurring, jump, actions, bill, settings, bookingSettings, newInvoice } = props;
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    if (jump.id) section.current?.scrollIntoView({ block: "start" });
  }, [jump.id]);
  const [tab, setTab] = useState(tabFor(jump.filter));
  const [status, setStatus] = useState(jump.filter === "Recurring" ? "" : jump.filter);
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState(Boolean(status));
  const [from, setFrom] = useState("");
  const [until, setUntil] = useState("");
  const [sort, setSort] = useState("Newest");
  const [count, setCount] = useState(25);
  const [selected, select] = useState("");
  const rows = records(props);
  const row = rows.find((r) => r.id === selected);
  const tabs = [
    "All activity",
    ...(data.canInvoice ? ["Invoices"] : []),
    ...(client ? ["Online bookings", "Won jobs"] : []),
    ...(recurring ? ["Recurring"] : []),
  ];
  const subset = rows.filter((r) => tab === tabs[0] || r.kind === tab);
  const statuses = new Set([
    ...subset.map((r) => r.status),
    ...(subset.some(missing) ? ["Missing price"] : []),
    ...(data.canInvoice && ["Invoices", tabs[0]].includes(tab) ? ["Outstanding", "Overdue"] : []),
    ...(status ? [status] : []),
  ]);
  const terms = query.toLowerCase().trim().split(/\s+/);
  const visible = subset
    .filter((r) => {
      const text = [r.name, r.email, r.description, r.detail, r.status].join(" ").toLowerCase();
      const date = Date.parse(r.date);
      return (
        terms.every((t) => text.includes(t)) &&
        match(r, status) &&
        (!from || date >= Date.parse(from + "T00:00")) &&
        (!until || date < Date.parse(until + "T23:59:59.999") + 1)
      );
    })
    .sort((a, b) =>
      sort === "Highest"
        ? (b.amount ?? -1) - (a.amount ?? -1)
        : sort === "Customer"
          ? a.name.localeCompare(b.name)
          : (Date.parse(b.date) - Date.parse(a.date)) * (sort === "Oldest" ? -1 : 1),
    );
  const missingCount = rows.filter(missing).length;
  const sync = data.bookings;
  const change = (name: string, filter = "") => {
    setTab(name);
    setQuery("");
    setStatus(filter);
    setFrom("");
    setUntil("");
    setFilters(!!filter);
    setCount(25);
  };
  const filtered = !!(status || from || until || query);
  const cash = (amount: number | null, currency?: string | null) =>
    amount == null
      ? "—"
      : new Intl.NumberFormat("en-US", {
          style: "currency",
          currency: currency || data.connection?.currency || "USD",
        }).format(amount / 100);
  return (
    <section ref={section} className={s.activity} aria-label="Financial activity">
      <div className={s.toolbar}>
        <select
          className={s.viewPicker}
          aria-label="Activity view"
          value={tab}
          onChange={(e) => change(e.target.value)}
        >
          {tabs.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <div className={s.tabs}>
          {tabs.map((t) => (
            <button key={t} aria-pressed={tab === t} onClick={() => change(t)}>
              {t}
            </button>
          ))}
        </div>
        {tab !== "Recurring" && (
          <div className={s.tools}>
            <label className={s.search}>
              <Search />
              <input
                type="search"
                placeholder="Search activity"
                aria-label="Search activity"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <button className={s.control} aria-expanded={filters} onClick={() => setFilters(!filters)}>
              <SlidersHorizontal />
              Filters{status || from || until ? " •" : ""}
            </button>
            <label className={s.sort}>
              <ArrowDownUp />
              <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort activity">
                {["Newest", "Oldest", "Highest", "Customer"].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
          </div>
        )}
      </div>
      {tab === "Recurring" ? (
        recurring
      ) : (
        <>
          {filters && (
            <div className={s.filters}>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                aria-label="Filter by status"
              >
                <option value="">All statuses</option>
                {[...statuses].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
              <label>
                From <input value={from} max={until} type="date" onChange={(e) => setFrom(e.target.value)} />
              </label>
              <label>
                To <input value={until} min={from} type="date" onChange={(e) => setUntil(e.target.value)} />
              </label>
              <button onClick={() => change(tab)}>Reset</button>
            </div>
          )}
          {client && (tab === "Online bookings" || tab === tabs[0]) && (
            <>
              {!!missingCount && status !== "Missing price" && (
                <div className={s.alert}>
                  <TriangleAlert />
                  {missingCount} confirmed booking{missingCount === 1 ? " needs" : "s need"} a price.
                  <button onClick={() => change("Online bookings", "Missing price")}>Review</button>
                </div>
              )}
              {sync && (sync.issue || sync.paused || !!sync.counts?.failed || tab === "Online bookings") && (
                <div className={s.alert}>
                  {sync.paused ? "Sync paused" : sync.issue ? "Sync needs attention" : "Booking sync"}
                  {sync.counts
                    ? " · " + sync.counts.pending + " waiting · " + sync.counts.failed + " failed"
                    : ""}
                  <button onClick={bookingSettings}>Manage sync</button>
                </div>
              )}
            </>
          )}
          {visible.length ? (
            <>
              <table className={s.table}>
                <thead>
                  <tr>
                    {["Customer", "Description", "Amount", "Status", "Date", ""].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visible.slice(0, count).map((r) => (
                    <tr key={r.id} onClick={() => select(r.id)}>
                      <td>
                        <div className={s.person}>
                          <i aria-hidden="true">
                            {r.name
                              .split(/\s+/)
                              .slice(0, 2)
                              .map((n) => n[0])
                              .join("")
                              .toUpperCase()}
                          </i>
                          <div>
                            <b>{r.name}</b>
                            <small>{r.email || r.booking?.assignedEmployee}</small>
                          </div>
                        </div>
                      </td>
                      <td>
                        {r.description}
                        <small>{r.detail}</small>
                      </td>
                      <td>
                        <b className={missing(r) ? s.warn : ""}>
                          {missing(r) ? "No price" : cash(r.amount, r.currency)}
                        </b>
                        {r.invoice &&
                          r.invoice.paidCents > 0 &&
                          r.invoice.paidCents < r.invoice.amountCents && (
                            <small>{cash(r.invoice.paidCents, r.currency)} paid</small>
                          )}
                      </td>
                      <td className={r.warning ? s.warn : ""}>{r.status}</td>
                      <td>
                        {shortDate(r.date)}
                        <small>{r.label}</small>
                      </td>
                      <td>
                        <button aria-haspopup="dialog" aria-label={"Details and actions for " + r.name}>
                          <Ellipsis />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {visible.length > count && (
                <button className={s.control} onClick={() => setCount(count + 25)}>
                  Show more ({visible.length - count})
                </button>
              )}
            </>
          ) : (
            <div className={s.empty}>
              <Inbox />
              <b>
                {filtered
                  ? "No matching activity"
                  : "No " + (tab === tabs[0] ? "activity" : tab.toLowerCase()) + " yet"}
              </b>
              <span>
                {filtered
                  ? "Try another search or date range."
                  : tab === "Won jobs"
                    ? "Mark a lead as won to see it here."
                    : tab === "Online bookings"
                      ? "New Square bookings appear here after sync."
                      : "Track invoices and payment updates here."}
              </span>
              {filtered ? (
                <button onClick={() => change(tab)}>Clear filters</button>
              ) : (
                tab !== "Won jobs" && (
                  <button onClick={tab === "Online bookings" ? bookingSettings : newInvoice ?? settings}>
                    {tab === "Online bookings" ? "Booking settings" : newInvoice ? "New invoice" : "Square settings"}
                  </button>
                )
              )}
            </div>
          )}
        </>
      )}
      {row && (
        <Drawer title={row.detail} onClose={() => select("")}>
          {row.booking ? (
            <div className={s.bookingDetail}>
              <div className={s.bookingCard}>
                <div className={s.bookingCustomer}>
                  <span aria-hidden="true">
                    {row.name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase()}
                  </span>
                  <div>
                    <h3>{row.name || "Square customer"}</h3>
                    <p>{row.booking.serviceType === "Square online booking"
                      ? "Square booking"
                      : row.booking.serviceType || "Appointment"}</p>
                  </div>
                  <Badge tone={row.status === "Confirmed" ? "green" : row.warning ? "red" : "neutral"}>
                    {row.status}
                  </Badge>
                </div>
                <dl>
                  <div>
                    <dt><CalendarDays aria-hidden="true" />Appointment</dt>
                    <dd>{dateTime(row.booking.startsAt)}</dd>
                  </div>
                  {row.booking.bookedAt && (
                    <div>
                      <dt><Clock3 aria-hidden="true" />Booked</dt>
                      <dd>{dateTime(row.booking.bookedAt)}</dd>
                    </div>
                  )}
                  {row.booking.metaStatus && (
                    <div><dt>Meta sharing</dt><dd>{row.booking.metaStatus}</dd></div>
                  )}
                </dl>
              </div>
              <div className={s.bookingCard}>
                <dl>
                  <div>
                    <dt>Service price</dt>
                    <dd>{row.amount === null ? "Unavailable" : cash(row.amount, row.currency)}</dd>
                  </div>
                  <div>
                    <dt>Payment</dt>
                    <dd>Unverified</dd>
                  </div>
                </dl>
                {missing(row) && (
                  <div className={s.priceNotice}>
                    <TriangleAlert aria-hidden="true" />
                    <p>{sync && !sync.pricesReadable
                      ? "An owner can allow price access in Square online bookings."
                      : "Check the service price in Square, then retry sync."}</p>
                  </div>
                )}
              </div>
              <button
                className={s.control}
                onClick={() => {
                  select("");
                  bookingSettings();
                }}
              >
                <Settings2 aria-hidden="true" /> Booking settings
              </button>
            </div>
          ) : (
            <div className={s.details}>
              <h3>{row.name}</h3>
              {row.email}
              <strong>{cash(row.amount, row.currency)}</strong>
              <p>
                {row.description} · {row.status}
              </p>
              <p>
                {row.label} {dateTime(row.date)}
              </p>
              {row.invoice && (
                <>
                  <p>
                    Due {shortDate(row.invoice.dueDate + "T12:00:00")} ·{" "}
                    {cash(row.invoice.paidCents, row.currency)} paid
                  </p>
                  {row.invoice.lineItems.map((line, i) => (
                    <p key={i}>
                      {line.quantity} × {line.name} · {cash(line.unitCents, row.currency)} each
                    </p>
                  ))}
                  {row.invoice.attachmentName && <p>Attachment · {row.invoice.attachmentName}</p>}
                  {row.invoice.lastError && <p role="alert">{row.invoice.lastError}</p>}
                  <div
                    className={s.actions}
                    onClick={(e) => {
                      if ((e.target as HTMLElement).closest("button,a")) select("");
                    }}
                  >
                    {actions(row.invoice)}
                  </div>
                </>
              )}
              {row.kind === "Won jobs" && <p>Job value does not confirm payment.</p>}
              {row.job && row.amount === null && !!row.job.valueCents && (
                <p>Suggested invoice amount · {cash(row.job.valueCents)}</p>
              )}
              {row.job && newInvoice && (
                <button
                  className={s.primary}
                  onClick={() => {
                    select("");
                    bill(row.job!);
                  }}
                >
                  Review invoice
                </button>
              )}
            </div>
          )}
        </Drawer>
      )}
    </section>
  );
}
