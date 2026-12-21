"use client";

import { useState, type ReactNode } from "react";
import { SlidersHorizontal, Ellipsis, Download, LayoutGrid, List, Search } from "lucide-react";
import { BusinessMark } from "./ui";
import s from "./RecordCards.module.css";

export function Directory({
  name,
  query,
  search,
  count,
  filters,
  download,
  renderList,
  children,
}: {
  name: string;
  query: string;
  search: (value: string) => void;
  count: number;
  filters?: ReactNode;
  download?: () => void;
  renderList?: () => ReactNode;
  children: ReactNode;
}) {
  const [options, setOptions] = useState(false);
  const [list, setList] = useState(Boolean(renderList));
  return (
    <div className={s.directory + " crm-records"}>
      <div className={s.bar} data-directory={name} data-expanded={options}>
        <label className={s.search}>
          <Search aria-hidden="true" />
          <input
            type="search"
            aria-label={"Search " + name}
            placeholder={"Search " + name}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <button type="button" className="mw-options" aria-label="Filters and layout" aria-expanded={options} onClick={() => setOptions(!options)}><SlidersHorizontal /></button>
        {filters}
        <small aria-live="polite">
          {count.toLocaleString()} {count === 1 ? "result" : "results"}
        </small>
        {download && (
          <button type="button" aria-label="Export CSV" title="Export CSV" disabled={!count} onClick={download}>
            <Download aria-hidden="true" />
            <span>Export CSV</span>
          </button>
        )}
        <div className={s.toggle} role="group" aria-label="Layout">
          <button type="button" aria-label="Card view" title="Card view" aria-pressed={!list} onClick={() => setList(false)}>
            <LayoutGrid />
          </button>
          <button type="button" aria-label="List view" title="List view" aria-pressed={list} onClick={() => setList(true)}>
            <List />
          </button>
        </div>
      </div>
      <section className={s.grid} aria-label={name} data-list={list}>
        {list && renderList && count ? renderList() : children}
      </section>
    </div>
  );
}

export function Identity({
  name,
  subtitle,
  status,
  tone = "neutral",
  logo,
  open,
}: {
  name: string;
  subtitle: string;
  status: string;
  tone?: string;
  logo?: string | null;
  open?: () => void;
}) {
  const hue = Array.from(name).reduce((n, ch) => n + ch.charCodeAt(0), 0) % 5;
  return (
    <header className={s.identity}>
      <span className={s.mark} data-hue={hue} data-business={logo !== undefined}>
        <BusinessMark name={name} logoUrl={logo} />
      </span>
      <div className={s.name}>
        {open ? (
          <button type="button" title={name} onClick={open}>
            {name}
          </button>
        ) : (
          <strong title={name}>{name}</strong>
        )}
        <small title={subtitle}>{subtitle}</small>
      </div>
      <span className={s.status} data-tone={tone} title={status}>
        {status === "Appointment booked" ? "Booked" : status}
      </span>
    </header>
  );
}

export function Metrics({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className={s.metrics}>
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function humanLabel(text: string) {
  return text
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/^./, (c) => c.toUpperCase());
}

export function MoreActions({ name, children }: { name: string; children: ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div
      className={s.more}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setExpanded(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          setExpanded(false);
          event.currentTarget.querySelector("button")?.focus();
        }
      }}
    >
      <button
        type="button"
        aria-label={"More actions for " + name}
        title="More actions"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        <Ellipsis aria-hidden="true" />
      </button>
      {expanded && (
        <div className={s.menu} onMouseDown={(event) => event.preventDefault()} onClick={() => setExpanded(false)}>
          {children}
        </div>
      )}
    </div>
  );
}

export function matchesPhone(phone: string | null, query: string) {
  const digits = query.replace(/\D/g, "");
  return Boolean(phone && digits && /^[+()\d.\s-]+$/.test(query) && phone.replace(/\D/g, "").includes(digits));
}

export function formatLeadPhone(value: string | null) {
  if (!value) return "Not provided";
  const digits = value.replace(/\D/gu, "");
  const local = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  if (local.length === 10) {
    return `(${local.slice(0, 3)}) ${local.slice(3, 6)}-${local.slice(6)}`;
  }
  return value;
}
