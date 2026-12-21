"use client";

import { useMemo, useState, type MouseEvent } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Trash2 } from "lucide-react";
import type { CrmLead } from "../../db/crm";
import { BusinessMark, dateTime, money, shortDate } from "./ui";
import { formatLeadPhone, humanLabel, MoreActions } from "./RecordCards";
import cards from "./RecordCards.module.css";
import s from "./LeadList.module.css";

const nameOf = (lead: CrmLead) => [lead.firstName, lead.lastName].filter(Boolean).join(" ") || "Unnamed lead";
const valueOf = (lead: CrmLead) => (lead.status === "WON" ? lead.finalRevenueCents : lead.estimatedValueCents);
const columns = [
  { title: "Lead", key: "person", read: nameOf },
  { title: "Client", key: "client", read: (lead: CrmLead) => lead.clientName },
  { title: "Service", key: "service", read: (lead: CrmLead) => lead.serviceRequested },
  { title: "Source", key: "source", read: (lead: CrmLead) => lead.source },
  { title: "Status", key: "state", read: (lead: CrmLead) => lead.status },
  { title: "Value", key: "value", read: valueOf },
  { title: "Created", key: "created", read: (lead: CrmLead) => Date.parse(lead.createdAt) },
] as const;
type Column = (typeof columns)[number];

export function LeadList({
  leads,
  open,
  remove,
  tone,
}: {
  leads: CrmLead[];
  open: (lead: CrmLead) => void;
  remove: (event: MouseEvent, lead: CrmLead) => Promise<void>;
  tone: (status: string) => string;
}) {
  const [sort, setSort] = useState<{ column: Column; descending: boolean }>({ column: columns[6], descending: true });
  const ordered = useMemo(() => {
    const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });
    return [...leads].sort((a, b) => {
      const x = sort.column.read(a),
        y = sort.column.read(b);
      const difference = typeof x === "number" && typeof y === "number" ? x - y : collator.compare(String(x), String(y));
      return sort.descending ? -difference : difference;
    });
  }, [leads, sort]);
  return (
    <div className={s.frame}>
      <table aria-label="Leads" className={s.table}>
        <thead>
          <tr>
            {columns.map((column) => {
              const active = sort.column.key === column.key;
              const Icon = active ? (sort.descending ? ArrowDown : ArrowUp) : ArrowUpDown;
              return (
                <th
                  key={column.key}
                  scope="col"
                  className={s[column.key]}
                  aria-sort={active ? (sort.descending ? "descending" : "ascending") : undefined}
                >
                  <button
                    type="button"
                    onClick={() =>
                      setSort({
                        column,
                        descending: active ? !sort.descending : column.key === "value" || column.key === "created",
                      })
                    }
                  >
                    {column.title}
                    <Icon aria-hidden="true" />
                  </button>
                </th>
              );
            })}
            <th scope="col" className={s.actions} aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {ordered.map((lead) => {
            const name = nameOf(lead);
            const phone = lead.phone
              ? formatLeadPhone(lead.phone)
              : lead.email || (lead.source === "Square" ? "Square customer" : "No contact method");
            const status = humanLabel(lead.status);
            return (
              <tr
                key={lead.id}
                onClick={(event) => {
                  if (!(event.target as Element).closest("button,[data-actions]") && !window.getSelection()?.toString()) open(lead);
                }}
              >
                <td className={s.person}>
                  <button type="button" className={s.contact} onClick={() => open(lead)} aria-label={"Open lead for " + name}>
                    <span className={cards.mark} data-hue={name.charCodeAt(0) % 5}>
                      <BusinessMark name={name} />
                    </span>
                    <span className={s.label}>
                      <strong title={name}>{name}</strong>
                      <small title={phone}>{phone}</small>
                    </span>
                  </button>
                </td>
                <td className={s.client}>
                  <span title={lead.clientName}>{lead.clientName}</span>
                </td>
                <td className={s.service}>
                  <span title={lead.serviceRequested}>{lead.serviceRequested || "—"}</span>
                  <small title={lead.clientName}>{lead.clientName}</small>
                  {lead.phone && !["WON","LOST","SPAM"].includes(lead.status) &&
                    <a className="mw-contact" href={"tel:" + lead.phone.replace(/[^0-9+]/g, "")} aria-label={"Call " + name} onClick={event => event.stopPropagation()}>Call</a>}
                </td>
                <td className={s.source}>
                  <span title={lead.source}>{lead.source || "—"}</span>
                </td>
                <td className={s.state}>
                  <span className={cards.status} title={status} data-tone={tone(lead.status)}>
                    {lead.status === "APPOINTMENT_BOOKED" ? "Booked" : status}
                  </span>
                </td>
                <td className={s.value} title={lead.status === "WON" ? "Won revenue" : "Estimated value"}>
                  {money(valueOf(lead))}
                </td>
                <td className={s.created} title={dateTime(lead.createdAt)}>
                  {shortDate(lead.createdAt)}
                </td>
                <td className={s.actions} data-actions="">
                  <MoreActions name={name}>
                    <button type="button" onClick={() => open(lead)}>
                      View lead
                    </button>
                    <button type="button" className="danger" onClick={(event) => void remove(event, lead)}>
                      <Trash2 size={14} />
                      Delete lead
                    </button>
                  </MoreActions>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
