"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { ArrowDownRight, Download, ArrowUpRight, CalendarDays, Check, Copy, Minus, Printer } from "lucide-react";
import type { CrmAppointment, CrmClient, CrmLead, CrmMetaAdInsight, CrmPhoneCall } from "../../db/crm";
import { BOOKED_STATUSES as AD_BOOKED_STATUSES, buildAdsReport } from "../../lib/meta-ads-report";
import { timestamp } from "./dashboard-charts";
import { dayKey, reportPeriods, reportDetails, reportCsv, type Period, type PeriodKind, type ReportInput } from "../../lib/client-report";
import { BookingRows, CreditSummary, Trend, useReportInvoices, money, num } from "./ReportDetails";
import s from "./Reports.module.css";

const PERIODS: Array<{ id: PeriodKind; label: string }> = [
  { id: "7", label: "Last 7 days" },
  { id: "30", label: "Last 30 days" },
  { id: "last-month", label: "Last month" },
  { id: "this-month", label: "This month" },
  { id: "last-week", label: "Last week" },
  { id: "this-week", label: "This week" },
  { id: "custom", label: "Custom dates" },
];

// "Booked" means the same here as on the Ads tab and the dashboard.
const BOOKED_STATUSES: readonly string[] = AD_BOOKED_STATUSES;
const STATUS_ORDER = ["NEW", "CONTACTED", "QUALIFIED", "APPOINTMENT_BOOKED", "ESTIMATE_SENT", "WON", "LOST", "UNRESPONSIVE", "SPAM"];
const STATUS_LABELS: Record<string, string> = {
  NEW: "New",
  CONTACTED: "Contacted",
  QUALIFIED: "Qualified",
  APPOINTMENT_BOOKED: "Appointment booked",
  ESTIMATE_SENT: "Estimate sent",
  WON: "Won",
  LOST: "Lost",
  SPAM: "Spam",
  UNRESPONSIVE: "No response",
};
// The Dashboard's lead-source colours, so a source reads the same everywhere.
const SOURCE_COLORS = ["#18b65d", "#ff7a2f", "#6947ff", "#4d8fff", "#9ca3af"];

const dollars = money;
const count = (value: number) => value.toLocaleString();
const plural = (value: number, one: string, many = `${one}s`) => `${count(value)} ${value === 1 ? one : many}`;
const backPerDollar = (roas: number | null) => (roas == null ? "—" : `$${roas.toFixed(2)}`);
const costOrDash = (cents: number | null) => (cents == null ? "—" : dollars(cents));

function isMissedCall(call: CrmPhoneCall) {
  const status = call.status.toLowerCase().replaceAll("_", "-");
  return status.includes("missed") || ["no-answer", "busy", "failed", "canceled", "cancelled"].includes(status);
}

/** Everything the report says about one period. */
function summarize(
  period: Period,
  leads: CrmLead[],
  appointments: CrmAppointment[],
  phoneCalls: CrmPhoneCall[],
  insights: CrmMetaAdInsight[],
) {
  const from = period.start.getTime();
  const to = period.end.getTime();
  const inPeriod = (value: string | null) => {
    const at = timestamp(value);
    return at >= from && at < to;
  };
  const periodLeads = leads.filter((lead) => inPeriod(lead.createdAt));
  const won = periodLeads.filter((lead) => lead.status === "WON");
  const fromKey = dayKey(period.start);
  const toKey = dayKey(period.end);
  const periodInsights = insights.filter((insight) => insight.date >= fromKey && insight.date < toKey);
  const ads = buildAdsReport({
    insights: periodInsights,
    leads: periodLeads.map((lead) => ({
      id: lead.id,
      metaCampaignId: lead.metaCampaignId,
      metaAdsetId: lead.metaAdsetId,
      metaAdId: lead.metaAdId,
      status: lead.status,
      finalRevenueCents: lead.finalRevenueCents,
    })),
    connected: true,
  });
  const inboundCalls = phoneCalls.filter((call) => inPeriod(call.startedAt) && call.direction.toLowerCase() !== "outbound");
  const missedCalls = inboundCalls.filter(isMissedCall).length;
  return {
    leads: periodLeads,
    won,
    leadCount: periodLeads.length,
    booked: periodLeads.filter((lead) => BOOKED_STATUSES.includes(lead.status)).length,
    wonCount: won.length,
    revenueCents: won.reduce((sum, lead) => sum + lead.finalRevenueCents, 0),
    appointments: appointments.filter(
      (appointment) => inPeriod(appointment.startsAt) && !["CANCELED", "CANCELLED"].includes(appointment.status.toUpperCase()),
    ).length,
    calls: inboundCalls.length,
    answeredCalls: inboundCalls.length - missedCalls,
    missedCalls,
    hasSpend: periodInsights.length > 0,
    ads,
  };
}

type Tone = "good" | "bad" | "flat";

/** How a number moved since the period before, in words as well as colour. */
function change(now: number | null, before: number | null, lowerIsBetter = false): { text: string; tone: Tone; up: boolean | null } {
  if (now == null || before == null) return { text: "—", tone: "flat", up: null };
  if (before === 0) return { text: now === 0 ? "No change" : "New", tone: "flat", up: null };
  const pct = Math.round(((now - before) / before) * 100);
  if (pct === 0) return { text: "No change", tone: "flat", up: null };
  const up = pct > 0;
  return { text: `${up ? "+" : "−"}${Math.abs(pct)}%`, tone: (lowerIsBetter ? !up : up) ? "good" : "bad", up };
}

/** "Up 25% from September", in words, with an arrow and a colour. */
function Change({
  now,
  before,
  short,
  lowerIsBetter = false,
}: {
  now: number | null;
  before: number | null;
  short: string;
  lowerIsBetter?: boolean;
}) {
  const moved = change(now, before, lowerIsBetter);
  if (moved.text === "—") return <span className="crm-rpt-change">Nothing to compare yet</span>;
  if (moved.up == null) {
    return (
      <span className="crm-rpt-change">
        <Minus aria-hidden="true" />
        {moved.text === "New" ? `None in ${short}` : `Same as ${short}`}
      </span>
    );
  }
  const Icon = moved.up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`crm-rpt-change is-${moved.tone}`}>
      <Icon aria-hidden="true" />
      {moved.up ? "Up" : "Down"} {moved.text.slice(1)} from {short}
    </span>
  );
}

/** One headline number, as a dashboard card. */
function Kpi({ label, value, note, children }: { label: string; value: string; note?: string; children?: React.ReactNode }) {
  return (
    <article className={s.kpi}>
      <span>{label}</span>
      <strong>{value}</strong>
      {children ?? <span className="crm-rpt-change">{note}</span>}
    </article>
  );
}

function subscribeNotes(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

function readNotes(key: string) {
  try {
    return window.localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

export function ReportsView({
  demo = false,
  generatedAt,
  websiteDays,
  spendEntries,
  sharing,
  squareLinked,
  canReadPayments,
  openLead,
  openPayments,
  leads,
  clients,
  metaAdInsights,
  appointments,
  phoneCalls,
  selectedClientId,
  organizationName,
}: {
  demo?: boolean;
  generatedAt: string;
  websiteDays: ReportInput["websiteDays"];
  spendEntries: ReportInput["spendEntries"];
  sharing: boolean;
  squareLinked: boolean;
  canReadPayments: boolean;
  openLead: (id: string) => void;
  openPayments: () => void;
  leads: CrmLead[];
  clients: CrmClient[];
  metaAdInsights: CrmMetaAdInsight[];
  appointments: CrmAppointment[];
  phoneCalls: CrmPhoneCall[];
  selectedClientId: string;
  organizationName: string;
}) {
  const [kind, setKind] = useState<PeriodKind>("30");
  const [tab, setTab] = useState("Overview");
  const [nameScope, setNameScope] = useState<string | null>(null);
  const includeNames = nameScope === selectedClientId;
  const [copied, setCopied] = useState<"idle" | "done" | "failed">("idle");
  const now = useMemo(() => new Date(generatedAt), [generatedAt]);
  const [custom, setCustom] = useState(() => {
    const range = reportPeriods("30", now, "", "");
    return { from: dayKey(range.current.start), to: dayKey(now) };
  });
  const [draft, setDraft] = useState(custom);
  const [editing, setEditing] = useState(false);
  const { current, previous } = useMemo(() => reportPeriods(kind, now, custom.from, custom.to), [kind, now, custom]);
  const invoices = useReportInvoices(canReadPayments && selectedClientId !== "all" && squareLinked ? selectedClientId : null);
  const invoiceData = invoices.data?.canInvoice ? invoices.data.invoices : null;
  const [d, prior] = useMemo(() => {
    const input = {
      leads,
      appointments,
      metaAdInsights,
      websiteDays,
      spendEntries,
      sharing,
      squareLinked,
      selectedClientId,
      invoices: invoiceData,
    };
    return [reportDetails(current, input), reportDetails(previous, input)];
  }, [
    leads,
    appointments,
    metaAdInsights,
    websiteDays,
    spendEntries,
    sharing,
    squareLinked,
    selectedClientId,
    invoiceData,
    current,
    previous,
  ]);
  const coverage = [
    ...(invoices.error ? ["Square collections unavailable."] : []),
    ...(invoiceData && invoiceData.length >= 200
      ? ["Only the latest 200 Square invoices are available. Older payments may be missing."]
      : []),
    ...(d.otherCurrency || prior.otherCurrency ? ["Only USD invoice payments are included."] : []),
    ...(now.getTime() - +previous.start > 90 * 86400000 ? ["Ad and website history older than 90 days may be incomplete."] : []),
    ...(d.journeys.length > d.priced ? ["Missing USD prices excluded from booked value · " + (d.journeys.length - d.priced)] : []),
  ];
  const t = useMemo(
    () => summarize(current, leads, appointments, phoneCalls, metaAdInsights),
    [current, leads, appointments, phoneCalls, metaAdInsights],
  );
  const p = useMemo(
    () => summarize(previous, leads, appointments, phoneCalls, metaAdInsights),
    [previous, leads, appointments, phoneCalls, metaAdInsights],
  );

  const client = clients.find((c) => c.id === selectedClientId);
  const allBusinesses = !client && clients.length !== 1;
  const businessName = client?.businessName ?? (clients.length === 1 ? clients[0].businessName : "All businesses");

  // Notes for this business and period, kept in this browser so a half-written
  // report survives a reload. They print with the report.
  const notesKey = `brizbuilder:report-notes:${selectedClientId}:${kind}:${dayKey(current.start)}${kind === "custom" ? ":" + custom.to : ""}`;
  const stored = useSyncExternalStore(
    subscribeNotes,
    () => (demo ? "" : readNotes(notesKey)),
    () => "",
  );
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const notes = drafts[notesKey] ?? stored;
  const saveNotes = (value: string) => {
    setDrafts((existing) => ({ ...existing, [notesKey]: value }));
    try {
      if (!demo) window.localStorage.setItem(notesKey, value);
    } catch {
      // Storage unavailable: the notes still print from this page.
    }
  };

  const adTotals = t.ads.totals;
  const prevAdTotals = p.ads.totals;
  const hasAds = t.hasSpend || p.hasSpend || adTotals.leads > 0;

  const sources = Object.entries(
    t.leads.reduce<Record<string, { leads: number; won: number; revenue: number }>>(
      (acc, lead) => {
        const key = lead.source.trim() || "Unknown";
        const row = acc[key] ?? { leads: 0, won: 0, revenue: 0 };
        row.leads += 1;
        if (lead.status === "WON") {
          row.won += 1;
          row.revenue += lead.finalRevenueCents;
        }
        acc[key] = row;
        return acc;
      },
      Object.create(null) as Record<string, { leads: number; won: number; revenue: number }>,
    ),
  )
    .sort((a, b) => b[1].leads - a[1].leads)
    .map(([name, row], index) => ({ name, ...row, color: SOURCE_COLORS[Math.min(index, SOURCE_COLORS.length - 1)] }));

  const stages = STATUS_ORDER.map((status) => ({
    status,
    count: t.leads.filter((lead) => lead.status === status).length,
  })).filter((stage) => stage.count > 0);

  const wonJobs = [...t.won].sort((a, b) => b.finalRevenueCents - a.finalRevenueCents);
  const generated = now.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  const hasBreakdown = Boolean(t.leadCount || d.count || t.ads.campaigns.length);
  const leadPeak = Math.max(1, ...d.points.map((point) => point.leads));
  const periodTitle = `${current.label}${current.toDate ? " (so far)" : ""}`;

  const headline = [
    t.leadCount
      ? plural(t.leadCount, "new lead") +
        " came in. " +
        plural(t.wonCount, "job") +
        " won from those leads totaled " +
        dollars(t.revenueCents) +
        "."
      : "No new leads were recorded.",
    d.count !== null ? plural(d.count, "confirmed Square booking") + " · " + d.tracked + " with a matched Meta click." : "",
    d.collected !== null ? "Paid Square invoices totaled " + money(d.collected) + "." : "",
  ]
    .filter(Boolean)
    .join(" ");
  function comparison(label: string, a: number | null, b: number | null, format = money, lower = false) {
    return { label, now: format(a), before: format(b), moved: change(a, b, lower) };
  }

  // One table drives the printed key results.
  const keyRows: Array<{ label: string; now: string; before: string; moved: ReturnType<typeof change> }> = [
    { label: "New leads", now: count(t.leadCount), before: count(p.leadCount), moved: change(t.leadCount, p.leadCount) },
    { label: "Booked jobs", now: count(t.booked), before: count(p.booked), moved: change(t.booked, p.booked) },
    { label: "Jobs won", now: count(t.wonCount), before: count(p.wonCount), moved: change(t.wonCount, p.wonCount) },
    { label: "Revenue won", now: dollars(t.revenueCents), before: dollars(p.revenueCents), moved: change(t.revenueCents, p.revenueCents) },
    { label: "Appointments", now: count(t.appointments), before: count(p.appointments), moved: change(t.appointments, p.appointments) },
    comparison("Online bookings", d.count, prior.count, num),
    comparison("Booked service value", d.booked, prior.booked),
    comparison("Tracked bookings", d.tracked, prior.tracked, num),
    comparison("Meta-reported bookings", d.meta, prior.meta, num),
    comparison("Cost per tracked booking", d.costPerTracked, prior.costPerTracked, money, true),
    comparison("Website visitors by day", d.visitors, prior.visitors, num),
    comparison("Booking attempts", d.attempts, prior.attempts, num),
    comparison("Total ad spend", d.spend, prior.spend),
    comparison("Missed calls", t.missedCalls, p.missedCalls, num, true),
    ...(invoiceData ? [comparison("Paid Square invoices", d.collected, prior.collected)] : []),
    ...(t.calls || p.calls
      ? [{ label: "Calls received", now: count(t.calls), before: count(p.calls), moved: change(t.calls, p.calls) }]
      : []),
    ...(hasAds
      ? [
          {
            label: "Ad spend",
            now: money(t.hasSpend ? adTotals.spendCents : null),
            before: money(p.hasSpend ? prevAdTotals.spendCents : null),
            moved: change(t.hasSpend ? adTotals.spendCents : null, p.hasSpend ? prevAdTotals.spendCents : null),
          },
          {
            label: "Leads from ads",
            now: count(adTotals.leads),
            before: count(prevAdTotals.leads),
            moved: change(adTotals.leads, prevAdTotals.leads),
          },
          {
            label: "Cost per lead",
            now: costOrDash(adTotals.costPerLeadCents),
            before: costOrDash(prevAdTotals.costPerLeadCents),
            moved: change(adTotals.costPerLeadCents, prevAdTotals.costPerLeadCents, true),
          },
          {
            label: "Back per $1 on ads",
            now: backPerDollar(adTotals.roas),
            before: backPerDollar(prevAdTotals.roas),
            moved: change(adTotals.roas, prevAdTotals.roas),
          },
        ]
      : []),
  ];

  function download() {
    const csv = reportCsv([
      ["Business", businessName, demo ? "Demo · Sample data" : ""],
      ["Metric", current.label, previous.label, "Change"],
      ...keyRows.map((row) => [row.label, row.now, row.before, row.moved.text]),
      ...coverage.map((note) => [note]),
      [],
      ["Service", "Confirmed bookings", "Tracked bookings", "Booked service value"],
      ...d.services.map((row) => [row.name, String(row.count), String(row.tracked), money(row.priced ? row.value : null)]),
      [],
      ["Meta campaign", "Ad spend", "Leads", "Cost per lead", "Jobs won", "Revenue won"],
      ...t.ads.campaigns.map((c) => [
        c.campaignName,
        money(c.spendCents),
        String(c.leads),
        money(c.costPerLeadCents),
        String(c.won),
        money(c.revenueCents),
      ]),
      [],
      ["From", "Through", "New leads", "Online bookings", "Total ad spend", "Collected"],
      ...d.points.map((p) => [
        dayKey(p.start),
        dayKey(p.last),
        String(p.leads),
        d.count === null ? "" : String(p.bookings),
        d.spend === null ? "" : money(p.spend),
        invoiceData ? money(p.collected) : "",
      ]),
    ]);
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    link.download = businessName.replace(/[^a-z0-9]+/gi, "-") + "-" + dayKey(current.start) + ".csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  async function copySummary() {
    const lines = [
      ...(demo ? ["Demo · Sample data"] : []),
      `${businessName} — ${periodTitle} report`,
      "",
      headline,
      ...coverage,
      "Booked service prices and won jobs are separate from invoice collections.",
      "",
      ...keyRows.map((row) => `${row.label}: ${row.now} (${previous.label}: ${row.before})`),
      ...(sources.length ? ["", "Lead sources", ...sources.slice(0, 5).map((row) => `- ${row.name}: ${row.leads}`)] : []),
      ...(notes.trim() ? ["", notes.trim()] : []),
      "",
      `Prepared by ${organizationName} · ${generated}`,
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied("done");
    } catch {
      setCopied("failed");
    }
    window.setTimeout(() => setCopied("idle"), 2500);
  }

  return (
    <div className="crm-view crm-dashboard-view crm-report-view crm-rpt-view">
      {/* ===================== Screen: a simple dashboard ===================== */}
      <div className="crm-rpt-screen">
        <div className={s.root}>
          <div className={s.toolbar}>
            <div>
              <h2>Performance report</h2>
              <p>
                {current.label} <span>vs {previous.label}</span>
              </p>
            </div>
            <div className={s.actions}>
              <label className={s.range}>
                <CalendarDays size={15} />
                <select
                  aria-label="Report period"
                  value={editing ? "custom" : kind}
                  onChange={(e) => {
                    const value = e.target.value as PeriodKind;
                    setEditing(value === "custom");
                    if (value !== "custom") setKind(value);
                    else setDraft(custom);
                  }}
                >
                  {PERIODS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
              {kind === "custom" && !editing && (
                <button
                  onClick={() => {
                    setDraft(custom);
                    setEditing(true);
                  }}
                >
                  Edit dates
                </button>
              )}
              <button disabled={invoices.loading} onClick={() => void copySummary()}>
                {copied === "done" ? <Check /> : <Copy />}
                {copied === "done" ? "Copied" : copied === "failed" ? "Copy failed" : "Copy summary"}
              </button>
              <button disabled={invoices.loading} onClick={download} aria-label="Download report CSV">
                <Download /> CSV
              </button>
              <button className={s.primary} disabled={invoices.loading} onClick={() => window.print()}>
                <Printer /> Save PDF
              </button>
            </div>
          </div>
          {editing && (
            <form
              className={s.actions}
              onSubmit={(event) => {
                event.preventDefault();
                setCustom(draft);
                setKind("custom");
                setEditing(false);
              }}
            >
              <label>
                From{" "}
                <input
                  type="date"
                  required
                  value={draft.from}
                  max={draft.to || dayKey(now)}
                  onChange={(e) => setDraft({ ...draft, from: e.target.value })}
                />
              </label>
              <label>
                Through{" "}
                <input
                  type="date"
                  required
                  value={draft.to}
                  min={draft.from}
                  max={dayKey(now)}
                  onChange={(e) => setDraft({ ...draft, to: e.target.value })}
                />
              </label>
              <button className={s.primary}>Apply dates</button>
              <button type="button" onClick={() => setEditing(false)}>
                Cancel
              </button>
            </form>
          )}
          {allBusinesses && <p>Combined report. Select one sub-account to include its invoices or prepare a client copy.</p>}
          <nav className={s.tabs} aria-label="Report sections">
            {["Overview", "Bookings", "Advertising", "Payments"].map((name) => (
              <button key={name} aria-pressed={tab === name} onClick={() => setTab(name)}>
                {name}
              </button>
            ))}
            <label className={s.names}>
              <input type="checkbox" checked={includeNames} onChange={(e) => setNameScope(e.target.checked ? selectedClientId : null)} />
              Include customer names in PDF
            </label>
          </nav>
          {coverage.map((note) => (
            <p key={note}>{note}</p>
          ))}
          {invoices.error && (
            <p role="alert">
              {invoices.error}{" "}
              <button className={s.link} onClick={invoices.retry}>
                Retry
              </button>
            </p>
          )}
          {tab === "Overview" && (
            <>
              <section className={s.metrics} aria-label="Headline numbers">
                <Kpi label="New leads" value={count(t.leadCount)}>
                  <Change now={t.leadCount} before={p.leadCount} short={previous.short} />
                </Kpi>
                <Kpi label="Jobs won" value={count(t.wonCount)}>
                  <Change now={t.wonCount} before={p.wonCount} short={previous.short} />
                </Kpi>
                <Kpi label="Revenue won" value={dollars(t.revenueCents)}>
                  <Change now={t.revenueCents} before={p.revenueCents} short={previous.short} />
                </Kpi>
                <Kpi
                  label="Back per $1 on ads"
                  value={backPerDollar(adTotals.roas)}
                  note={!t.hasSpend ? "No spend data" : !adTotals.spendCents ? "No spend" : "No linked sales"}
                >
                  {adTotals.roas != null ? <Change now={adTotals.roas} before={prevAdTotals.roas} short={previous.short} /> : undefined}
                </Kpi>
              </section>

              <div className={s.split}>
                <Trend key={current.label + selectedClientId} detail={d} prior={prior} />
                <CreditSummary detail={d} open={() => setTab("Bookings")} />
              </div>
              <div className={s.pair}>
                <section className={s.panel}>
                  <header>
                    <h3>Lead sources</h3>
                    <small>{plural(t.leadCount, "lead")}</small>
                  </header>
                  {sources.length ? (
                    <div className={s.scroll}>
                      <table>
                        <thead>
                          <tr>
                            <th>Source</th>
                            <th>Leads</th>
                            <th>Won</th>
                            <th>Revenue won</th>
                          </tr>
                        </thead>
                        <tbody>
                          {sources.map((row) => (
                            <tr key={row.name}>
                              <td>
                                {row.name}
                                <i className={s.meter} style={{ width: (row.leads / t.leadCount) * 100 + "%" }} />
                              </td>
                              <td>{row.leads}</td>
                              <td>{row.won}</td>
                              <td>{money(row.revenue)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className={s.empty}>No leads recorded.</p>
                  )}
                </section>
                <section className={s.panel}>
                  <header>
                    <h3>Jobs won</h3>
                    <small>{money(t.revenueCents)}</small>
                  </header>
                  {wonJobs.map((l) => (
                    <div className={s.line} key={l.id}>
                      <button className={s.link} onClick={() => openLead(l.id)}>
                        {l.firstName} {l.lastName}
                      </button>
                      <small>{l.serviceRequested}</small>
                      <strong>{money(l.finalRevenueCents)}</strong>
                    </div>
                  ))}
                  {!wonJobs.length && <p className={s.empty}>No wins recorded for these leads.</p>}
                  <p>Based on leads created during the selected period and their current status.</p>
                </section>
              </div>
              <section className={s.panel}>
                <header>
                  <h3>Period comparison</h3>
                  <small>As of {generated}</small>
                </header>
                <div className={s.scroll}>
                  <table>
                    <thead>
                      <tr>
                        <th>Measure</th>
                        <th>{current.label}</th>
                        <th>{previous.label}</th>
                        <th>Change</th>
                      </tr>
                    </thead>
                    <tbody>
                      {keyRows.map((row) => (
                        <tr key={row.label}>
                          <td>{row.label}</td>
                          <td>{row.now}</td>
                          <td>{row.before}</td>
                          <td data-tone={row.moved.tone}>{row.moved.text}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p>Appointments use the scheduled date. Online bookings use the date booked. A dash means the figure is unavailable.</p>
              </section>
            </>
          )}
          {tab === "Bookings" && (
            <>
              <div className={s.metrics}>
                <Kpi label="Online bookings" value={num(d.count)} note="Confirmed in Square" />
                <Kpi label="Booked value" value={money(d.booked)} note={d.priced + " with a USD price"} />
                <Kpi label="Tracked bookings" value={num(d.tracked)} note="Seven-day click window" />
                <Kpi label="Meta reported" value={num(d.meta)} note="Platform attribution" />
              </div>
              <div className={s.split}>
                <section className={s.panel}>
                  <header>
                    <h3>Service performance</h3>
                    <small>Booked prices</small>
                  </header>
                  {d.services.length ? (
                    <div className={s.scroll}>
                      <table>
                        <thead>
                          <tr>
                            <th>Service</th>
                            <th>Bookings</th>
                            <th>Tracked</th>
                            <th>Value</th>
                          </tr>
                        </thead>
                        <tbody>
                          {d.services.map((row) => (
                            <tr key={row.name}>
                              <td>{row.name}</td>
                              <td>{row.count}</td>
                              <td>{row.tracked}</td>
                              <td>{money(row.priced ? row.value : null)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className={s.empty}>No confirmed Square bookings.</p>
                  )}
                  <p>Service prices do not confirm payment. Meta uses its own attribution rules.</p>
                </section>
                <CreditSummary detail={d} />
              </div>
              <BookingRows key={selectedClientId} detail={d} open={openLead} />
            </>
          )}
          {tab === "Advertising" && (
            <>
              <div className={s.metrics}>
                <Kpi label="Total ad spend" value={money(d.spend)} note={money(d.manualSpend) + " entered manually"} />
                <Kpi label="Meta clicks" value={num(d.clicks)} note="All reported clicks" />
                <Kpi label="Cost per tracked booking" value={money(d.costPerTracked)} note="Meta spend only" />
                <Kpi label="Back per $1 on ads" value={backPerDollar(adTotals.roas)} note="Won revenue linked to Meta" />
              </div>
              <section className={s.panel}>
                <header>
                  <h3>Meta campaigns</h3>
                  <small>Excludes manual spend</small>
                </header>
                {t.ads.campaigns.length ? (
                  <div className={s.scroll}>
                    <table>
                      <thead>
                        <tr>
                          <th>Campaign</th>
                          <th>Spend</th>
                          <th>Leads</th>
                          <th>Cost / lead</th>
                          <th>Won</th>
                          <th>Revenue won</th>
                        </tr>
                      </thead>
                      <tbody>
                        {t.ads.campaigns.map((c) => (
                          <tr key={c.campaignId}>
                            <td>{c.campaignName}</td>
                            <td>{money(c.spendCents)}</td>
                            <td>{c.leads}</td>
                            <td>{money(c.costPerLeadCents)}</td>
                            <td>{c.won}</td>
                            <td>{money(c.revenueCents)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className={s.empty}>No campaigns recorded in this period.</p>
                )}
                <p>Return uses revenue from won leads linked to a Meta campaign, divided by reported Meta spend.</p>
              </section>
              <div className={s.pair}>
                <section className={s.panel}>
                  <header>
                    <h3>Website activity</h3>
                  </header>
                  <div className={s.line}>
                    Daily visitors added together<strong>{num(d.visitors)}</strong>
                  </div>
                  <div className={s.line}>
                    Booking attempts<strong>{num(d.attempts)}</strong>
                  </div>
                  <div className={s.line}>
                    Confirmed Square bookings<strong>{num(d.count)}</strong>
                  </div>
                  <p>A returning visitor can count on multiple days. Square includes bookings from other channels.</p>
                </section>
                <section className={s.panel}>
                  <header>
                    <h3>Booking credit</h3>
                  </header>
                  <div className={s.line}>
                    Matched Meta clicks<strong>{num(d.tracked)}</strong>
                  </div>
                  <div className={s.line}>
                    Meta reported<strong>{num(d.meta)}</strong>
                  </div>
                  <p>These counts may overlap. Each uses a different attribution method.</p>
                  <button className={s.link} onClick={() => setTab("Bookings")}>
                    Review customer journeys
                  </button>
                </section>
              </div>
            </>
          )}
          {tab === "Payments" && (
            <>
              <div className={s.metrics}>
                <Kpi
                  label="Collected"
                  value={money(d.collected)}
                  note={invoiceData ? plural(d.invoiceRows.length, "paid invoice") : "Square invoices"}
                />
                <Kpi label="Booked value" value={money(d.booked)} note="Service prices only" />
                <Kpi label="Revenue won" value={money(t.revenueCents)} note="From leads created in range" />
                <Kpi label="Total ad spend" value={money(d.spend)} note="Meta and manual entries" />
              </div>
              {invoiceData && invoices.data && (
                <section className={s.panel}>
                  <header>
                    <h3>Outstanding invoices</h3>
                    <small>Current balances across all dates</small>
                  </header>
                  <div className={s.line}>
                    Still due<strong>{money(invoices.data.totals.outstandingCents)}</strong>
                  </div>
                  <div className={s.line}>
                    Of which overdue<strong>{money(invoices.data.totals.overdueCents)}</strong>
                  </div>
                </section>
              )}
              <section className={s.panel}>
                <header>
                  <h3>Paid Square invoices</h3>
                  {canReadPayments && (
                    <button className={s.link} onClick={openPayments}>
                      Open Payments
                    </button>
                  )}
                </header>
                <p>Collections use the paid date. A job can also have a booking and an invoice, so these amounts are kept separate.</p>
                {d.invoiceRows.length ? (
                  <div className={s.scroll}>
                    <table>
                      <thead>
                        <tr>
                          <th>Invoice</th>
                          <th>Customer</th>
                          <th>Paid on</th>
                          <th>Collected</th>
                        </tr>
                      </thead>
                      <tbody>
                        {d.invoiceRows.map((i) => (
                          <tr key={i.id}>
                            <td>
                              {i.title}
                              <small>{i.invoiceNumber}</small>
                            </td>
                            <td>{i.recipientName}</td>
                            <td>{new Date(i.paidAt!).toLocaleDateString("en-US")}</td>
                            <td>{money(i.paidCents)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className={s.empty}>
                    {invoices.loading
                      ? "Loading Square invoices…"
                      : selectedClientId === "all"
                        ? "Select a sub-account for invoice details."
                        : !canReadPayments
                          ? "Invoice details require Payments access."
                          : !invoiceData
                            ? "Invoice data unavailable."
                            : "No paid USD invoices in this period."}
                  </p>
                )}
              </section>
            </>
          )}
          <section className={s.panel}>
            <header>
              <h3>Notes for the client</h3>
              <small>Included in the summary and PDF</small>
            </header>
            <textarea
              value={notes}
              onChange={(e) => saveNotes(e.target.value)}
              rows={3}
              aria-label="Notes for this report"
              placeholder="What changed this period, and what will you do next?"
            />
          </section>
        </div>
      </div>

      {/* ===================== Print: a formal report ===================== */}
      <article className="crm-rpt-print" aria-hidden="true">
        <header className="crm-rpt-letterhead">
          <strong>
            <i aria-hidden="true">
              <b />
              <b />
              <b />
            </i>
            {organizationName}
          </strong>
          <span>{demo ? "Sample data · " : ""}Performance report</span>
        </header>
        <section className="crm-rpt-title">
          <div>
            <h1>{businessName}</h1>
            <p>{periodTitle}</p>
          </div>
          <span>Prepared {generated}</span>
        </section>
        <div className="crm-rpt-highlights">
          <div>
            <span>New leads</span>
            <strong>{count(t.leadCount)}</strong>
          </div>
          <div>
            <span>Online bookings</span>
            <strong>{num(d.count)}</strong>
          </div>
          <div>
            <span>Revenue won</span>
            <strong>{money(t.revenueCents)}</strong>
          </div>
          <div>
            <span>{d.collected !== null ? "Collected" : "Total ad spend"}</span>
            <strong>{money(d.collected ?? d.spend)}</strong>
          </div>
        </div>
        {t.leadCount > 0 && (
          <section className="crm-rpt-activity">
            <h2>
              Lead activity{" "}
              <small>
                {d.step === 1 ? "By day" : "Per " + d.step + " days"} · {plural(t.wonCount, "job")} won
              </small>
            </h2>
            <div className="crm-rpt-plot">
              {d.points.map((point) => (
                <div key={+point.start}>
                  {point.leads > 0 && <span>{point.leads}</span>}
                  <i style={{ height: (point.leads / leadPeak) * 100 + "%" }} />
                </div>
              ))}
            </div>
            <div className="crm-rpt-dates">
              {d.points
                .filter(
                  (_, index, all) => index === 0 || index === all.length - 1 || (all.length > 5 && index === Math.floor(all.length / 2)),
                )
                .map((point) => (
                  <span key={+point.start}>
                    {(point === d.points[d.points.length - 1] ? point.last : point.start).toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                    })}
                  </span>
                ))}
            </div>
          </section>
        )}
        <section className="crm-rpt-psection crm-rpt-results">
          <h2>
            Period comparison <small>A dash means data is unavailable</small>
          </h2>
          <table className="crm-rpt-ptable">
            <thead>
              <tr>
                <th>Measure</th>
                <th>{current.label}</th>
                <th>{previous.label}</th>
                <th>Change</th>
              </tr>
            </thead>
            <tbody>
              {keyRows.map((row) => (
                <tr key={row.label}>
                  <td>{row.label === "Ad spend" ? "Meta ad spend" : row.label}</td>
                  <td>{row.now}</td>
                  <td>{row.before}</td>
                  <td className={`is-${row.moved.tone}`}>{row.moved.text}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <p className="crm-rpt-disclosure">
          Revenue won comes from leads created in this period. Collected payments reflect paid Square invoices. Service prices, won revenue
          and collections can overlap.
        </p>
        {coverage.map((note) => (
          <p className="crm-rpt-disclosure" key={note}>
            {note}
          </p>
        ))}

        {hasBreakdown && (
          <div className={includeNames && wonJobs.length ? "crm-rpt-detail crm-rpt-compact" : "crm-rpt-detail"}>
            <header className="crm-rpt-letterhead">
              <strong>{businessName}</strong>
              <span>
                {demo ? "Sample data · " : ""}
                {current.label}
              </span>
            </header>
            <h1 className="crm-rpt-detail-title">Leads &amp; bookings</h1>
            {d.count !== null && d.count > 0 && (
              <section className="crm-rpt-credit">
                <strong>
                  {num(d.tracked)} of {num(d.count)}
                </strong>
                <div>
                  <b>Square bookings with a matched Meta ad click</b>
                  <p>
                    BrizBuilder checks the seven days before each booking.{" "}
                    {d.meta !== null
                      ? "Meta reported " + plural(d.meta, "booking") + " using its own attribution rules."
                      : "Meta’s booking count is unavailable."}
                  </p>
                </div>
              </section>
            )}
            <div className="crm-rpt-pcols">
              <section className="crm-rpt-psection">
                <h2>Lead sources</h2>
                {sources.length ? (
                  <table className="crm-rpt-ptable">
                    <thead>
                      <tr>
                        <th>Source</th>
                        <th>Leads</th>
                        <th>Won</th>
                        <th>Revenue</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sources.map((s) => (
                        <tr key={s.name}>
                          <td>
                            {s.name}
                            <i className="crm-rpt-mini" style={{ width: (s.leads / t.leadCount) * 100 + "%" }} />
                          </td>
                          <td>{count(s.leads)}</td>
                          <td>{count(s.won)}</td>
                          <td>{dollars(s.revenue)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p>No leads came in this period.</p>
                )}
              </section>
              <section className="crm-rpt-psection">
                <h2>Current lead status</h2>
                {stages.length ? (
                  <table className="crm-rpt-ptable">
                    <thead>
                      <tr>
                        <th>Status</th>
                        <th>Leads</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stages.map((stage) => (
                        <tr key={stage.status}>
                          <td>
                            {STATUS_LABELS[stage.status] ?? stage.status}
                            <i className="crm-rpt-mini" style={{ width: (stage.count / t.leadCount) * 100 + "%" }} />
                          </td>
                          <td>{count(stage.count)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p>No leads came in this period.</p>
                )}
              </section>
            </div>

            {hasAds && t.ads.campaigns.length ? (
              <section className="crm-rpt-psection">
                <h2>
                  Meta campaigns <small>Excludes manual spend</small>
                </h2>
                <table className="crm-rpt-ptable">
                  <thead>
                    <tr>
                      <th>Campaign</th>
                      <th>Spend</th>
                      <th>Leads</th>
                      <th>Cost per lead</th>
                      <th>Won</th>
                      <th>Revenue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {t.ads.campaigns.map((campaign) => (
                      <tr key={campaign.campaignId}>
                        <td>{campaign.campaignName}</td>
                        <td>{dollars(campaign.spendCents)}</td>
                        <td>{count(campaign.leads)}</td>
                        <td>{costOrDash(campaign.costPerLeadCents)}</td>
                        <td>{count(campaign.won)}</td>
                        <td>{dollars(campaign.revenueCents)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td>Total</td>
                      <td>{dollars(adTotals.spendCents)}</td>
                      <td>{count(adTotals.leads)}</td>
                      <td>{costOrDash(adTotals.costPerLeadCents)}</td>
                      <td>{count(adTotals.won)}</td>
                      <td>{dollars(adTotals.revenueCents)}</td>
                    </tr>
                  </tfoot>
                </table>
              </section>
            ) : null}

            {includeNames && wonJobs.length ? (
              <section className="crm-rpt-psection">
                <h2>Jobs won</h2>
                <table className="crm-rpt-ptable crm-rpt-customers">
                  <thead>
                    <tr>
                      <th>Customer</th>
                      <th>Service</th>
                      <th>Source</th>
                      <th>Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {wonJobs.map((lead) => (
                      <tr key={lead.id}>
                        <td>
                          {lead.firstName} {lead.lastName}
                        </td>
                        <td>{lead.serviceRequested || "—"}</td>
                        <td>{lead.source || "—"}</td>
                        <td>{dollars(lead.finalRevenueCents)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={3}>Total</td>
                      <td>{dollars(t.revenueCents)}</td>
                    </tr>
                  </tfoot>
                </table>
              </section>
            ) : null}

            {d.services.length > 0 && (
              <section className="crm-rpt-psection">
                <h2>
                  Square services <small>Confirmed bookings · service prices only</small>
                </h2>
                <table className="crm-rpt-ptable">
                  <thead>
                    <tr>
                      <th>Service</th>
                      <th>Bookings</th>
                      <th>Tracked</th>
                      <th>Service value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.services.map((row) => (
                      <tr key={row.name}>
                        <td>{row.name}</td>
                        <td>{row.count}</td>
                        <td>{row.tracked}</td>
                        <td>{money(row.priced ? row.value : null)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            )}
          </div>
        )}
        {notes.trim() ? (
          <section className="crm-rpt-psection">
            <h2>Notes and next steps</h2>
            <p className="crm-rpt-pnotes">{notes}</p>
          </section>
        ) : null}

        <footer className="crm-rpt-pfoot">
          <span>
            Total ad spend includes manual entries. Return per dollar uses Meta spend and revenue from won leads linked to Meta campaigns.
          </span>
          <span>Prepared by {organizationName}</span>
        </footer>
      </article>
    </div>
  );
}
