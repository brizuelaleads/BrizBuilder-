"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  SlidersHorizontal,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCheck,
  ChevronRight,
  Clock3,
  Phone,
  PhoneCall,
  PhoneMissed,
  PhoneIncoming,
  Search,
  UserRound,
  X,
} from "lucide-react";
import type { CrmCall, CrmClient, CrmLead, CrmPhoneNumber } from "../../db/crm";
import { callNeedsFollowUp, isAnsweredCall, isInboundCall, isMissedCall } from "../../lib/call-attention";
import { CallTranscriptCard } from "./CallTranscriptCard";
import { formatLeadPhone as phone, matchesPhone, humanLabel } from "./RecordCards";
import cards from "./RecordCards.module.css";
import s from "./CallsView.module.css";

type Mutate = (input: Record<string, unknown>, success: string) => Promise<unknown>;
type Filter = "all" | "missed" | "answered" | "pending";

function timestamp(call: CrmCall) {
  return Date.parse(call.startedAt ?? "") || 0;
}
function when(call: CrmCall, full = false) {
  if (!timestamp(call)) return "Unknown time";
  return new Date(timestamp(call)).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: full ? "numeric" : undefined,
    hour: "numeric",
    minute: "2-digit",
  });
}
function duration(seconds: number | null) {
  if (seconds == null || seconds < 0) return "—";
  return seconds >= 60 ? Math.floor(seconds / 60) + "m " + (seconds % 60) + "s" : seconds + "s";
}
function initials(name: string) {
  return name
    .split(/\s+/)
    .map((word) => word[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}
function status(call: CrmCall) {
  return isMissedCall(call)
    ? "Missed"
    : isAnsweredCall(call)
      ? "Answered"
      : humanLabel(call.status.replaceAll("-", " ")) || "Unknown";
}
function Direction({ call }: { call: CrmCall }) {
  return (
    <span className={s.direction}>
      {isInboundCall(call) ? (
        <>
          <ArrowDownLeft />
          Inbound
        </>
      ) : (
        <>
          <ArrowUpRight />
          Outbound
        </>
      )}
    </span>
  );
}
function Details({ children, close }: { children: React.ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      className={s.drawer}
      ref={ref}
      aria-label="Call details"
      onCancel={close}
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div className={s.body}>
        <header>
          <strong>Call details</strong>
          <button type="button" aria-label="Close call details" onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

export function CallsView({
  initialCallId, pendingFirst,
  calls,
  allCalls,
  leads,
  clients,
  phoneNumbers,
  mutate,
  onOpenLead,
}: {
  initialCallId?: string | null;
  pendingFirst?: boolean;
  calls: CrmCall[];
  allCalls: CrmCall[];
  leads: CrmLead[];
  clients: CrmClient[];
  phoneNumbers: CrmPhoneNumber[];
  mutate: Mutate;
  onOpenLead: (lead: CrmLead) => void;
}) {
  const [options, setOptions] = useState(false);
  const [filter, setFilter] = useState<Filter>(pendingFirst ? "pending" : "all");
  const [query, setQuery] = useState("");
  const [direction, setDirection] = useState("all");
  const [line, setLine] = useState("");
  const [sort, setSort] = useState("recent");
  const [selectedId, setSelectedId] = useState<string | null>(initialCallId ?? null);
  const [busy, setBusy] = useState<{ id: string; action: "call" | "handle" } | null>(null);
  const [error, setError] = useState("");
  const rows = useMemo(() => {
    const people = new Map(leads.map((lead) => [lead.id, lead]));
    const numbers = new Map(phoneNumbers.map((number) => [number.id, number]));
    const businesses = new Map(clients.map((client) => [client.id, client.businessName]));
    return calls
      .map((call) => {
        const lead = people.get(call.leadId ?? "");
        const number = numbers.get(call.businessPhoneNumberId ?? "");
        const business = businesses.get(call.clientId);
        const name = call.customerName?.trim() || (lead && [lead.firstName, lead.lastName].join(" ").trim()) || "Unknown caller";
        const digits = number?.phoneNumber || call.trackingPhoneNumber || call.businessPhoneNumber;
        const label = number?.displayName || business || "Business line";
        const key = JSON.stringify([call.clientId, number?.id || digits]);
        return { call, name, lead, business, digits, label, key, pending: callNeedsFollowUp(call, allCalls) };
      })
      .sort((a, b) => timestamp(b.call) - timestamp(a.call));
  }, [calls, allCalls, clients, leads, phoneNumbers]);
  type Row = (typeof rows)[number];
  const selected = rows.find((row) => row.call.id === selectedId);
  const lines = new Map(rows.map((row) => [row.key, row.label + " · " + phone(row.digits)]));
  const activeLine = lines.has(line) ? line : "";
  const answered = rows.filter(({ call }) => isAnsweredCall(call));
  const times = answered.map(({ call }) => call.durationSeconds).filter((v): v is number => v != null && v >= 0);
  const average = times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : null;
  const rate = rows.length ? Math.round((answered.length / rows.length) * 100) : null;
  const metrics = [
    { key: "all", title: "All calls", count: rows.length, Icon: PhoneCall },
    { key: "answered", title: "Answered", count: answered.length, Icon: PhoneIncoming },
    { key: "missed", title: "Missed", count: rows.filter(({ call }) => isMissedCall(call)).length, Icon: PhoneMissed },
    { key: "pending", title: "Needs follow-up", count: rows.filter((row) => row.pending).length, Icon: Clock3 },
  ] as const;
  const term = query.trim().toLowerCase();
  const visible = rows.filter(({ call, name, business, lead, label, digits, key, pending }) => {
    if (
      (filter === "missed" && !isMissedCall(call)) ||
      (filter === "answered" && !isAnsweredCall(call)) ||
      (filter === "pending" && !pending)
    )
      return false;
    if (direction !== "all" && isInboundCall(call) !== (direction === "inbound")) return false;
    if (activeLine && key !== activeLine) return false;
    return (
      !term ||
      [name, label, business, lead?.firstName, lead?.lastName, call.sourceName, call.source]
        .join(" ")
        .toLowerCase()
        .includes(term) ||
      matchesPhone(call.customerPhone, term) ||
      matchesPhone(digits, term)
    );
  });
  if (sort === "old") visible.reverse();
  if (sort === "long") visible.sort((a, b) => (b.call.durationSeconds ?? -1) - (a.call.durationSeconds ?? -1));
  const filtered = !!(term || activeLine || direction !== "all" || filter !== "all");
  function reset() {
    setQuery("");
    setLine("");
    setDirection("all");
    setFilter("all");
  }
  function openLead(lead: CrmLead) {
    setSelectedId(null);
    onOpenLead(lead);
  }
  async function run({ call, name }: Row, action: "call" | "handle") {
    if (busy) return;
    setBusy({ id: call.id, action });
    setError("");
    try {
      if (action === "call")
        await mutate({ action: "place_outbound_call", callId: call.id }, "Calling " + name + " from the number they contacted.");
      else await mutate({ action: "mark_call_handled", callId: call.id }, "Missed call marked handled.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The call could not be updated.");
    } finally {
      setBusy(null);
    }
  }
  function callback(row: Row) {
    const starting = busy?.id === row.call.id && busy.action === "call";
    return (
      <button
        className={s.callback}
        type="button"
        aria-label={"Call back " + row.name}
        title={"Call back " + row.name}
        disabled={!row.call.customerPhone || !!busy}
        onClick={() => void run(row, "call")}
      >
        <Phone />
        <span>{starting ? "Calling…" : "Call back"}</span>
      </button>
    );
  }
  const alert = error ? (
    <p role="alert" className="crm-inline-error">
      {error}
    </p>
  ) : null;
  return (
    <div className="crm-view crm-records">
      <div className={cards.directory + " " + s.calls}>
        <section className={s.summary} aria-label="Filter by call status">
          {metrics.map(({ key, title, count, Icon }) => (
            <button
              type="button"
              key={key}
              aria-pressed={filter === key}
              data-kind={key}
              onClick={() => setFilter(filter === key ? "all" : key)}
            >
              <Icon />
              <span>{key === "pending" ? <><span className="mw-short-label">Follow-up</span><span className="mw-long-label">{title}</span></> : title}</span>
              <strong>
                {count}
                {key === "answered" && rate != null && <small> ({rate}%)</small>}
              </strong>
            </button>
          ))}
          <div className="mw-call-average">
            <span>Avg. duration</span>
            <strong>{duration(average)}</strong>
            <small>{rate != null ? rate + "% answered" : "No calls"}</small>
          </div>
        </section>
        <div className={s.tools} data-call-tools="" data-expanded={options}>
          <label>
            <Search />
            <input
              type="search"
              aria-label="Search calls"
              placeholder="Search calls"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <button type="button" className="mw-options" aria-label="Call filters and sorting" aria-expanded={options} onClick={() => setOptions(!options)}><SlidersHorizontal /></button>
          <select aria-label="Call direction" value={direction} onChange={(e) => setDirection(e.target.value)}>
            <option value="all">All directions</option>
            <option value="inbound">Inbound</option>
            <option value="outbound">Outbound</option>
          </select>
          {lines.size > 1 && (
            <select aria-label="Business number" value={activeLine} onChange={(e) => setLine(e.target.value)}>
              <option value="">All numbers</option>
              {[...lines].map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          )}
          <small aria-live="polite">
            {visible.length} {visible.length === 1 ? "result" : "results"}
          </small>
          {filtered && (
            <button type="button" onClick={reset}>
              Clear filters
            </button>
          )}
          <select aria-label="Sort calls" value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="recent">Newest first</option>
            <option value="old">Oldest first</option>
            <option value="long">Longest first</option>
          </select>
        </div>
        {!selected && alert}

        <div className={s.panel}>
          {visible.length ? (
            <table aria-label="Call history">
              <thead>
                <tr>
                  <th className={s.caller}>Caller</th>
                  <th className={s.route}>Direction</th>
                  <th className={s.state}>Status</th>
                  <th className={s.line}>Business number</th>
                  <th className={s.date}>Date & time</th>
                  <th className={s.length}>Duration</th>
                  <th className={s.actions} aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => {
                  const { call, name, lead, label, digits, pending } = row;
                  const show = () => setSelectedId(call.id);
                  return (
                    <tr
                      key={call.id}
                      onClick={(e) => {
                        if (!(e.target as Element).closest("button") && !window.getSelection()?.toString()) show();
                      }}
                    >
                      <td className={s.caller}>
                        <div>
                          <button type="button" aria-label={"Open call with " + name} onClick={show}>
                            <span className={cards.mark} data-hue={name.charCodeAt(0) % 5}>
                              <span>{initials(name)}</span>
                            </span>
                            <span className={s.identity}>
                              <strong title={name}>{name}</strong>
                              <small>{phone(call.customerPhone)}</small>
                            </span>
                          </button>
                          {lead && (
                            <button
                              type="button"
                              className={s.lead}
                              title={"Open lead for " + name}
                              aria-label={"Open lead for " + name}
                              onClick={() => openLead(lead)}
                            >
                              <UserRound />
                            </button>
                          )}
                        </div>
                      </td>
                      <td className={s.route}>
                        <Direction call={call} />
                      </td>
                      <td className={s.state}>
                        <span
                          className={cards.status}
                          data-tone={isMissedCall(call) ? "red" : isAnsweredCall(call) ? "green" : "blue"}
                        >
                          {status(call)}
                        </span>
                        {isMissedCall(call) && (
                          <small data-pending={pending}>
                            {pending ? "Needs follow-up" : call.handledAt ? "Handled" : "Reconnected"}
                          </small>
                        )}
                      </td>
                      <td className={s.line}>
                        <strong title={label}>{label}</strong>
                        <small>{phone(digits)}</small>
                      </td>
                      <td className={s.date} title={when(call, true)}>
                        {when(call)}
                      </td>
                      <td className={s.length}>{duration(call.durationSeconds)}</td>
                      <td className={s.actions}>
                        <div>
                          {callback(row)}
                          <ChevronRight />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <div className={s.empty}>
              <PhoneCall />
              <strong>{filtered ? "No matching calls" : "No calls in this period"}</strong>
              {filtered ? (
                <button type="button" onClick={reset}>
                  Show all calls
                </button>
              ) : (
                <span>Try a longer date range or check your connected numbers.</span>
              )}
            </div>
          )}
        </div>
      </div>
      {selected && (
        <Details close={() => setSelectedId(null)}>
          <div className={s.profile}>
            <span>{initials(selected.name)}</span>
            <div>
              <h2>{selected.name}</h2>
              <p>{phone(selected.call.customerPhone)}</p>
            </div>
          </div>
          <div className={s.buttons}>
            {callback(selected)}
            {selected.pending && (
              <button type="button" disabled={!!busy} onClick={() => void run(selected, "handle")}>
                <CheckCheck />
                {busy?.action === "handle" ? "Saving…" : "Mark handled"}
              </button>
            )}
          </div>
          {alert}
          <dl>
            <div>
              <dt>Direction</dt>
              <dd>
                <Direction call={selected.call} />
              </dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd>
                {status(selected.call)}
                {isMissedCall(selected.call) &&
                  (selected.pending ? " · Needs follow-up" : selected.call.handledAt ? " · Handled" : " · Reconnected")}
              </dd>
            </div>
            <div>
              <dt>Business number</dt>
              <dd>
                {selected.label}
                <small>{phone(selected.digits)}</small>
              </dd>
            </div>
            <div>
              <dt>Source</dt>
              <dd>{selected.call.sourceName || selected.call.source || "Unknown"}</dd>
            </div>
            <div>
              <dt>Business</dt>
              <dd>{selected.business || "Unknown"}</dd>
            </div>
            <div>
              <dt>Associated lead</dt>
              <dd>
                {selected.lead ? (
                  <button type="button" onClick={() => selected.lead && openLead(selected.lead)}>
                    {selected.lead.firstName} {selected.lead.lastName}
                    <ChevronRight />
                  </button>
                ) : (
                  "No lead linked"
                )}
              </dd>
            </div>
          </dl>
          <CallTranscriptCard
            call={selected.call}
            clientId={selected.call.clientId}
            customerInitials={initials(selected.name)}
            eyebrow="Call history"
          />
        </Details>
      )}
    </div>
  );
}
