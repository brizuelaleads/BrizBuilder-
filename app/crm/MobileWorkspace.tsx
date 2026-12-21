"use client";

import { useState, useSyncExternalStore } from "react";
import { CalendarDays, ChartNoAxesCombined, CheckCheck, ChevronRight, CreditCard, House, LayoutGrid, Phone, PhoneMissed, UsersRound } from "lucide-react";
import type { CrmAppointment, CrmContact, CrmCall, CrmLead, CrmTask } from "../../db/crm";
import type { NavItem, View } from "../CrmApp";
import { money } from "./ui";
import { formatLeadPhone } from "./RecordCards";

const phoneQuery = "(max-width: 640px)";
function subscribe(listener: () => void) {
  const media = window.matchMedia(phoneQuery);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}
export function usePhoneLayout() {
  return useSyncExternalStore(subscribe, () => window.matchMedia(phoneQuery).matches, () => false);
}

export type Panel = "jobs" | "tools" | "performance" | "today";
type Go = (view: View, panel?: Panel) => void;
const customers: View[] = ["leads", "contacts", "companies", "pipeline"];
const communications: View[] = ["calls", "conversations"];
const groups: [string, View[]][] = [
  ["Business", ["payments", "reports", "ads", "tasks"]],
  ["Marketing", ["reviews", "seo", "websites", "social", "forms", "funnels"]],
  ["Setup", ["connections", "phone-system", "automations", "ai", "custom-data"]],
  ["Workspace", ["clients", "team", "onboarding", "audit", "settings"]],
];
export function MobileDock({ view, panel, count, go, inert }: {
  view: View; panel: Panel; count: number; go: Go; inert: boolean;
}) {
  const tabs = [
    { label: "Dashboard", icon: House, active: view === "dashboard" && panel !== "tools", open: () => go("dashboard") },
    { label: "Customers", icon: UsersRound, active: customers.includes(view), open: () => go("leads") },
    { label: "Calls", icon: Phone, active: communications.includes(view), open: () => go("calls") },
    { label: "Calendar", icon: CalendarDays, active: view === "calendar", open: () => go("calendar") },
  ];
  tabs.push({ label: "Tools", icon: LayoutGrid, active: !tabs.some(t => t.active), open: () => go("dashboard", "tools") });
  return <nav className="mw mw-dock" inert={inert} aria-label="Mobile quick navigation">
    {tabs.map(({ label, icon: Icon, active, open }) => <button key={label} onClick={open} aria-current={active ? "page" : undefined}>
      <Icon aria-hidden="true" />{label}
      {label === "Calls" && count > 0 && <em aria-label={count + " need follow-up"}>{count > 99 ? "99+" : count}</em>}
    </button>)}
  </nav>;
}

export function MobileSections({ items, view, panel, go }: { panel: Panel; items: NavItem[]; view: View; go: Go }) {
  if (view === "dashboard" && panel !== "tools") {
    return <nav className="mw mw-sections" aria-label="Dashboard views">
      <button aria-current={panel === "today" ? "page" : undefined} onClick={() => go("dashboard")}>Today</button>
      <button aria-current={panel === "jobs" ? "page" : undefined} onClick={() => go("dashboard", "jobs")}>Jobs</button>
      <button aria-current={panel === "performance" ? "page" : undefined} onClick={() => go("dashboard", "performance")}>Performance</button>
    </nav>;
  }
  const ids = customers.includes(view) ? customers : communications.includes(view) ? communications : [];
  const links = ids.filter(id => items.some(item => item.id === id));
  if (links.length < 2) return null;
  return <nav className="mw mw-sections" aria-label="Related pages">{links.map(id =>
    <button key={id} aria-current={id === view ? "page" : undefined} onClick={() => go(id)}>
      {id === "conversations" ? "Messages" : items.find(item => item.id === id)?.label}
    </button>)}</nav>;
}

export function MobileTools({ items, go }: { items: NavItem[]; go: Go }) {
  const available = items.filter(item => !item.preview && !item.comingSoon);
  const sections: [string, NavItem[]][] = groups.map(([label, ids]) => [
    label, ids.flatMap(id => available.filter(item => item.id === id)),
  ]);
  sections.push(["Previews", items.filter(item => item.preview || item.comingSoon)]);
  return <div className="mw mw-page">
    {sections.map(([label, links]) => links.length || label === "Business" ? <section key={label}>
      <h2>{label}</h2>
      <div className="mw-tools">
        {links.map(item => <button key={item.id} onClick={() => go(item.id)}>
          {item.icon}<span>{item.label}{item.comingSoon && <small>Coming soon</small>}</span><ChevronRight />
        </button>)}
        {label === "Business" && <button onClick={() => go("dashboard", "performance")}><ChartNoAxesCombined /><span>Performance</span><ChevronRight /></button>}
      </div>
    </section> : null)}
  </div>;
}

function stamp(value: string, now: Date) {
  const date = new Date(value);
  const clock = date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  if (date.toDateString() === now.toDateString()) return clock;
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  if (date.toDateString() === tomorrow.toDateString()) return "Tomorrow · " + clock;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" }) + " · " + clock;
}

export function isTaskDue(task: CrmTask, end: Date) {
  return !["COMPLETED","CANCELED","CANCELLED"].includes(task.status)
    && Boolean(task.dueAt && Date.parse(task.dueAt) <= end.getTime());
}

export function MobileToday({ jobs, contacts, linked, book, openCalls, calls, leads, tasks, bookings, now, go, openLead, showCall, callBack, canBill, canSeeTasks, multi, business, openDate, openTask }: {
  jobs: boolean; contacts: CrmContact[]; linked: boolean;
  book?: (lead?: CrmLead) => void; openCalls: () => void;
  calls: CrmCall[]; leads: CrmLead[]; tasks: CrmTask[]; bookings: CrmAppointment[];
  now: Date; go: Go; openLead: (lead: CrmLead) => void; showCall: (id: string) => void;
  callBack: (call: CrmCall, name: string) => Promise<void>; canBill: boolean; canSeeTasks: boolean;
  multi: boolean; business: (id: string) => string; openDate: (visit: CrmAppointment) => void; openTask: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [allVisits, setAllVisits] = useState(false);
  const [busy, setBusy] = useState(false);
  const [recentCall, setRecentCall] = useState("");
  const prefix = (id: string) => multi ? business(id) + " · " : "";
  const pending = calls.slice().sort((a,b) => (b.startedAt ?? "").localeCompare(a.startedAt ?? ""));
  const person = (call: CrmCall) => {
    const lead = leads.find(l => l.id === call.leadId);
    return call.customerName?.trim() || (lead && [lead.firstName, lead.lastName].join(" ").trim()) || (call.customerPhone ? formatLeadPhone(call.customerPhone) : "Unknown caller");
  };
  const first = pending[0];
  const end = new Date(now);
  end.setHours(23,59,59,999);
  const pendingLeadIds = new Set(pending.map(call => call.leadId));
  const bookedLeadIds = new Set(bookings.filter(a => !["CANCELED","CANCELLED","NO_SHOW"].includes(a.status) && Date.parse(a.endsAt) > now.getTime()).map(a => a.leadId));
  const dueTasks = canSeeTasks ? tasks.filter(t => isTaskDue(t, end)) : [];
  const rows = [
    ...pending.slice(1).map(c => ({
      id: "call-" + c.id, name: person(c), text: prefix(c.clientId) + "Missed call", time: c.startedAt, order: 0, action: () => showCall(c.id),
    })),
    ...leads.flatMap(l => {
      const due = l.nextFollowUpAt && Date.parse(l.nextFollowUpAt) <= now.getTime() && !["WON","LOST","SPAM","UNRESPONSIVE"].includes(l.status);
      if (!due && (l.status !== "NEW" || l.lastContactedAt || pendingLeadIds.has(l.id) || bookedLeadIds.has(l.id))) return [];
      return [{ id: "lead-" + l.id, name: [l.firstName,l.lastName].join(" ").trim() || "New inquiry",
        text: prefix(l.clientId) + (due ? "Follow-up overdue" : "New lead") + (l.serviceRequested ? " · " + l.serviceRequested : ""),
        time: due ? l.nextFollowUpAt : l.createdAt, order: due ? 1 : 2, action: () => openLead(l) }];
    }),
    ...dueTasks
      .map(t => ({ id: "task-" + t.id, name: t.title, text: prefix(t.clientId) + (Date.parse(t.dueAt!) < now.getTime() ? "Task overdue" : "Due today"),
        time: t.dueAt, order: Date.parse(t.dueAt!) < now.getTime() ? 1 : 3, action: () => openTask(t.id) })),
  ].sort((a,b) => a.order - b.order || (a.time ?? "").localeCompare(b.time ?? ""));
  const upcoming = bookings.filter(a => !["COMPLETED","CANCELED","CANCELLED","NO_SHOW"].includes(a.status) && Date.parse(a.endsAt) > now.getTime())
    .sort((a,b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  const next = upcoming.slice(0, 2);
  const remaining = upcoming.filter(a => Date.parse(a.startsAt) <= end.getTime()).length;
  async function startCall() {
    if (busy) return;
    setBusy(true);
    try {
      await callBack(first, person(first));
      setRecentCall(first.id);
    } catch { /* The workspace displays the mutation error. */ }
    finally { setBusy(false); }
  }
  if (jobs) {
    const waiting = leads.filter(l => !bookedLeadIds.has(l.id) && ["NEW","CONTACTED","QUALIFIED","ESTIMATE_SENT"].includes(l.status));
    const estimates = waiting.filter(l => l.status === "ESTIMATE_SENT");
    const inquiries = waiting.filter(l => l.status !== "ESTIMATE_SENT");
    const contactIds = new Set(contacts.map(c => c.id));
    const renderLead = (l: CrmLead) => <div className="mw-job" key={l.id}>
      <button onClick={() => openLead(l)}>
        <span><b>{l.firstName} {l.lastName}</b><small>{prefix(l.clientId)}{l.serviceRequested || "View inquiry"}</small>
          {l.estimatedValueCents > 0 && <small>{money(l.estimatedValueCents)} estimate</small>}</span>
        <ChevronRight />
      </button>
      {book && contactIds.has(l.contactId) && <button onClick={() => book(l)} aria-label={"Schedule " + l.firstName + " " + l.lastName}>Schedule</button>}
    </div>;
    return <div className="mw mw-page">
      <section>
        <div className="mw-line"><h2>Scheduled visits</h2>{book && <button onClick={() => book()}>Book visit <ChevronRight /></button>}</div>
        <div className="mw-list">
          {(allVisits ? upcoming : next).map(a => <button key={a.id} onClick={() => openDate(a)}>
            <span><b>{a.contactName || a.serviceType}</b><small>{prefix(a.clientId)}{a.serviceType}</small>
              {a.address && <small>{a.address}</small>}{a.assignedEmployee && <small>Assigned to {a.assignedEmployee}</small>}</span>
            <time>{stamp(a.startsAt, now).replace(" · ", "\n")}</time>
          </button>)}
          {upcoming.length > 2 && <button className="mw-expand" aria-expanded={allVisits} onClick={() => setAllVisits(!allVisits)}>{allVisits ? "Show fewer visits" : "Show all " + upcoming.length + " visits"}</button>}
          {!upcoming.length && <p className="mw-empty">No upcoming visits.</p>}
        </div>
      </section>
      <section><h2>Estimates sent <span>{estimates.length}</span></h2>
        {estimates.length ? <div className="mw-jobs">{estimates.map(renderLead)}</div> : <p>No estimates awaiting a reply.</p>}
      </section>
      <section><h2>Open inquiries <span>{inquiries.length}</span></h2>
        {inquiries.length ? <div className="mw-jobs">{inquiries.map(renderLead)}</div> : <p>No unscheduled inquiries.</p>}
      </section>
    </div>;
  }
  return <div className="mw mw-page">
    <section className="mw-overview">
      <h2>{now.toLocaleDateString("en-US", { weekday:"long", month:"long", day:"numeric" })}</h2>
      <div className="mw-totals">
        <button onClick={() => go("calendar")}><b>{remaining}</b>Bookings left</button>
        <button onClick={openCalls}><b>{pending.length}</b>Calls to return</button>
        {canSeeTasks && <button onClick={() => dueTasks.length ? openTask(dueTasks[0].id) : go("tasks")}><b>{dueTasks.length}</b>Tasks due</button>}
      </div>
      {(book || canBill) && <div className="mw-shortcuts">
        {book && <button onClick={() => book?.()}><CalendarDays />Book appointment</button>}
        {canBill && <button onClick={() => go("payments")}><CreditCard />{linked ? "Invoices" : "Payments"}</button>}
      </div>}
    </section>
    <section>
      <div className="mw-line"><h2>Needs attention <span>{rows.length + (first ? 1 : 0)}</span></h2>
        {canSeeTasks && <button onClick={() => go("tasks")}>Tasks <ChevronRight /></button>}</div>
      {first && <div className="mw-focus">
        <div className="mw-line"><strong><PhoneMissed /> Missed call</strong><small>{first.startedAt && stamp(first.startedAt, now)}</small></div>
        <h3>{person(first)}</h3>
        <p>{prefix(first.clientId)}{formatLeadPhone(first.customerPhone) || "Number unavailable"}</p>
        <div className="mw-actions">
          {first.customerPhone && recentCall !== first.id && <button onClick={startCall} disabled={busy}><Phone />{busy ? "Calling…" : "Call back"}</button>}
          <button onClick={() => showCall(first.id)}>{recentCall === first.id ? "Review call" : "Details"}</button>
        </div>
      </div>}
      {rows.length > 0 && <div className="mw-list">
        {rows.slice(0,expanded ? rows.length : 3).map(row => <button key={row.id} onClick={row.action}>
          <span><b>{row.name}</b><small>{row.text}</small></span><ChevronRight />
        </button>)}
        {rows.length > 3 && <button className="mw-expand" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? "Show less" : "Show " + (rows.length - 3) + " more"}</button>}
      </div>}
      {!first && !rows.length && <p className="mw-empty"><CheckCheck /> No pending follow-ups in this workspace.</p>}
    </section>
    <section>
      <div className="mw-line"><h2>Up next</h2><button onClick={() => go("calendar")}>Calendar <ChevronRight /></button></div>
      <div className="mw-list">
        {next.map(a => <button key={a.id} onClick={() => openDate(a)}>
          <span><b>{a.contactName || a.serviceType}</b><small>{prefix(a.clientId)}{a.serviceType}</small></span>
          <time>{stamp(a.startsAt,now).replace(" · ", "\n")}</time>
        </button>)}
        {!next.length && <p className="mw-empty">No upcoming appointments.</p>}
      </div>
    </section>
  </div>;
}
