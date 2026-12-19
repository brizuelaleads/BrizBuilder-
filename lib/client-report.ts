import type { CrmAppointment, CrmLead, CrmMetaAdInsight, CrmWebsiteDay, CrmAdSpendEntry } from "../db/crm";
import type { SquareInvoiceView } from "../db/supabase-square";
import { attributeBookings } from "./booking-attribution.ts";

export const dayKey = (date: Date) =>
  [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
const shift = (date: Date, days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
const serial = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
export type PeriodKind = "this-week" | "last-week" | "last-month" | "this-month" | "7" | "30" | "custom";
export type Period = { start: Date; end: Date; label: string; short: string; toDate: boolean };
export function reportPeriods(kind: PeriodKind, now: Date, from: string, to: string) {
  const today = shift(now, 0);
  let end = shift(today, 1),
    start = shift(end, -30);
  if (kind === "custom") {
    start = new Date(from + "T00:00:00");
    end = shift(new Date(to + "T00:00:00"), 1);
    if (!(start < end && end <= shift(today, 1))) throw new Error("Select a valid date range through today.");
  } else if (kind === "7") start = shift(end, -7);
  else if (kind.endsWith("week")) {
    start = shift(today, -((today.getDay() + 6) % 7));
    if (kind === "last-week") {
      end = start;
      start = shift(start, -7);
    }
  } else if (kind.endsWith("month")) {
    start = new Date(today.getFullYear(), today.getMonth(), 1);
    if (kind === "last-month") {
      end = start;
      start = new Date(start.getFullYear(), start.getMonth() - 1, 1);
    }
  }
  const days = serial(end) - serial(start);
  const month = kind.endsWith("month");
  const prev = month ? new Date(start.getFullYear(), start.getMonth() - 1, 1) : shift(start, kind === "this-week" ? -7 : -days);
  const format = (date: Date, year: boolean) =>
    date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: year ? "numeric" : undefined });
  function period(start: Date, end: Date, short: string, toDate = false): Period {
    const last = shift(end, -1);
    return { start, end, short, toDate, label: format(start, start.getFullYear() !== last.getFullYear()) + " – " + format(last, true) };
  }
  return {
    current: period(start, end, "this period", kind.startsWith("this")),
    previous: period(prev, kind.startsWith("this") && shift(prev, days) < start ? shift(prev, days) : start, "prior period"),
  };
}

export type ReportInput = {
  leads: CrmLead[];
  appointments: CrmAppointment[];
  metaAdInsights: CrmMetaAdInsight[];
  websiteDays: CrmWebsiteDay[];
  spendEntries: CrmAdSpendEntry[];
  selectedClientId: string;
  sharing: boolean;
  squareLinked: boolean;
  invoices: SquareInvoiceView[] | null;
};
export function reportDetails(period: Period, input: ReportInput) {
  const { start, end } = period;
  const { leads, appointments, metaAdInsights, selectedClientId, invoices } = input;
  const from = dayKey(start),
    to = dayKey(end);
  const inDays = (d: string) => d >= from && d < to;
  const inside = (s: string | null) => !!s && Date.parse(s) >= +start && Date.parse(s) < +end;
  const scope = (row: { clientId: string }) => selectedClientId === "all" || row.clientId === selectedClientId;
  const ads = metaAdInsights.filter((a) => scope(a) && inDays(a.date));
  const manual = input.spendEntries.filter((a) => scope(a) && inDays(a.spentOn));
  const traffic = input.websiteDays.filter((a) => scope(a) && inDays(a.date));
  const journeys = attributeBookings(appointments, leads, metaAdInsights, selectedClientId, start.toISOString(), +end - 1);
  const tracked = journeys.filter((r) => r.credit === "Tracked");
  const available = input.squareLinked || journeys.length > 0;
  const services = new Map<string, { name: string; count: number; tracked: number; priced: number; value: number }>();
  const value = (a: CrmAppointment) => (a.valueCurrency && a.valueCurrency !== "USD" ? null : (a.valueCents ?? null));
  let priced = 0,
    booked = 0;
  for (const { booking, credit } of journeys) {
    const name = booking.serviceType || "Unspecified service";
    const row = services.get(name) ?? { name, count: 0, tracked: 0, priced: 0, value: 0 };
    row.count++;
    if (credit === "Tracked") row.tracked++;
    const price = value(booking);
    if (price !== null) {
      row.priced++;
      row.value += price;
      priced++;
      booked += price;
    }
    services.set(name, row);
  }
  const invoiceRows = invoices?.filter((i) => i.currency === "USD" && i.status === "paid" && inside(i.paidAt)) ?? [];
  const collected = invoices ? invoiceRows.reduce((sum, i) => sum + i.paidCents, 0) : null;
  const meta = ads.reduce((sum, a) => sum + a.schedules, 0);
  const metaSpend = ads.reduce((sum, a) => sum + a.spendCents, 0);
  const manualSpend = manual.reduce((sum, a) => sum + a.amountCents, 0);
  const spend = ads.length || manual.length ? metaSpend + manualSpend : null;
  const days = serial(end) - serial(start);
  const step = Math.max(1, Math.ceil(days / 31));
  const points = Array.from({ length: Math.ceil(days / step) }, (_, i) => ({
    start: shift(start, i * step),
    last: shift(start, Math.min(days - 1, (i + 1) * step - 1)),
    leads: 0,
    bookings: 0,
    spend: 0,
    collected: 0,
  }));
  const at = (d: Date) => points[Math.floor((serial(d) - serial(start)) / step)];
  for (const lead of leads) if (scope(lead) && inside(lead.createdAt)) at(new Date(lead.createdAt)).leads++;
  for (const r of journeys) at(new Date(r.booked)).bookings++;
  for (const i of invoiceRows) at(new Date(i.paidAt!)).collected += i.paidCents;
  for (const a of ads) at(new Date(a.date + "T00:00:00")).spend += a.spendCents;
  for (const a of manual) at(new Date(a.spentOn + "T00:00:00")).spend += a.amountCents;
  return {
    journeys,
    services: [...services.values()].sort((a, b) => b.count - a.count || b.value - a.value),
    priced,
    booked: priced ? booked : null,
    count: available ? journeys.length : null,
    tracked: available ? tracked.length : null,
    meta: ads.length && (input.sharing || meta) ? meta : null,
    costPerTracked: ads.length && tracked.length ? Math.round(metaSpend / tracked.length) : null,
    visitors: traffic.length ? traffic.reduce((n, d) => n + d.visitors, 0) : null,
    attempts: traffic.length ? traffic.reduce((n, d) => n + d.bookingAttempts, 0) : null,
    spend,
    manualSpend,
    invoiceRows,
    collected,
    points,
    step,
    otherCurrency: invoices?.some((i) => i.currency !== "USD" && inside(i.paidAt)),
    clicks: ads.length ? ads.reduce((n, a) => n + a.clicks, 0) : null,
  };
}
export type Details = ReturnType<typeof reportDetails>;
export function reportCsv(rows: string[][]) {
  return (
    "\uFEFF" +
    rows
      .map((row) =>
        row
          .map((cell) => '"' + (/^\s*[=+@-]/.test(cell) && !/^[-+]?[0-9]+%$/.test(cell) ? "'" + cell : cell).replaceAll('"', '""') + '"')
          .join(","),
      )
      .join("\r\n")
  );
}
