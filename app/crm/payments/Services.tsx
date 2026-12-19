"use client";
import { workspaceFetch as fetch } from "../../workspace-fetch";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, Pencil, Search } from "lucide-react";
import type { Service } from "../../../lib/square-services";
import type { SquareWorkspace } from "../../../db/supabase-square";
import s from "./Services.module.css";

type Variation = Service["variations"][number];
type Selection = { item: Service; option: Variation };

function price(option: Variation) {
  if (option.amount === null || !option.currency) return null;
  const format = new Intl.NumberFormat("en-US", { style: "currency", currency: option.currency });
  const digits = format.resolvedOptions().maximumFractionDigits ?? 2;
  const scale = 10 ** digits;
  const value = option.amount / scale;
  return { scale, display: format.format(value), input: value.toFixed(digits) };
}

export function Services({ data, clientId, connectHref, close }: {
  data: SquareWorkspace;
  clientId: string;
  connectHref: string;
  close: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [items, setItems] = useState<Service[]>([]);
  const [query, setQuery] = useState({ search: "", cursor: "" });
  const [next, setNext] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [selection, select] = useState<Selection | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const readable = data.bookings?.pricesReadable;
  const money = selection && price(selection.option);

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: "start" });
  }, [selection]);

  useEffect(() => {
    if (!readable) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ scope: "client", view: "services", clientId, ...query });
    async function load() {
      try {
        const response = await fetch("/api/square?" + params, { cache: "no-store", signal: controller.signal });
        const body = await response.json();
        if (!response.ok || !Array.isArray(body.services)) throw new Error(body.error || "Could not load services.");
        if (controller.signal.aborted) return;
        setItems(previous => query.cursor ? [...previous, ...body.services] : body.services);
        setNext(body.cursor || "");
      } catch (reason) {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not load services.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [clientId, query, readable]);

  function loadPage(search: string, cursor = "") {
    select(null);
    setError("");
    setMessage("");
    setLoading(true);
    if (!cursor) setItems([]);
    setQuery({ search, cursor });
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selection || saving) return;
    const { item, option } = selection;
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name")).trim();
    const minutes = form.get("minutes") ? Number(form.get("minutes")) : null;
    const amount = money && form.has("price") ? Math.round(Number(form.get("price")) * money.scale) : option.amount;
    if (!name) return setError("Enter a service name.");
    if (name === item.name && minutes === option.minutes && amount === option.amount)
      return setError("Change a field before saving.");
    setError("");
    setSaving(true);
    try {
      const response = await fetch("/api/square", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_service", scope: "client", clientId, id: item.id, version: item.version,
          variationId: option.id, variationVersion: option.version,
          ...(name !== item.name && { name }),
          ...(amount !== option.amount && { amount }),
          ...(minutes !== option.minutes && { minutes }),
        }),
      });
      const body = await response.json();
      if (!response.ok || body.service?.id !== item.id)
        throw new Error(body.error || "Reload services to confirm the change in Square.");
      setItems(previous => previous.map(entry => entry.id === item.id ? body.service : entry));
      setMessage("Saved " + body.service.name + (body.demo ? " in this demo." : " in Square."));
      select(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Reload services to check the change.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className={s.catalog} aria-label="Square services">
      <button type="button" className={s.back} disabled={saving} onClick={close}>
        <ArrowLeft size={16} aria-hidden="true" /> Back to Payments
      </button>
      <div className={s.header}>
        <div>
          <h2 ref={heading} tabIndex={-1}>{selection ? "Edit service" : "Services"}</h2>
          <p>{["Square", data.connection?.merchantName, data.bookings?.locationName,
            data.environment !== "production" && "Sandbox"].filter(Boolean).join(" \u00b7 ")}</p>
        </div>
        {readable && !selection && (
          <form className={s.search} onSubmit={event => {
            event.preventDefault();
            loadPage(String(new FormData(event.currentTarget).get("search")).trim());
          }}>
            <input type="search" name="search" aria-label="Search services" placeholder="Search services"
              defaultValue={query.search} maxLength={255} />
            <button type="submit" aria-label="Search"><Search size={16} /></button>
          </form>
        )}
      </div>
      <div className={s.body}>
        {!data.canEditServices && (
          <div className={s.box}>
            <p>{!readable ? "Square catalog access is needed to view services." : "Services are read-only."}
              {" "}Only owners can edit services. Enabling editing grants BrizBuilder permission to update the Square catalog.</p>
            {data.canConnect && <div className={s.actions}>
              {!readable && <a href={connectHref + "&purpose=bookings"}>Allow read access</a>}
              <a href={connectHref + "&purpose=services"}>Enable editing in Square</a>
            </div>}
          </div>
        )}
        {message && <p role="status">{message}</p>}
        {error && <div role="alert">{error} <button type="button" onClick={() => loadPage(query.search)}>Reload services</button></div>}
        {selection ? (
          <form className={`${s.box} ${s.editor}`} onSubmit={save} aria-busy={saving}>
            <label>Service name
              <input disabled={saving} required name="name" maxLength={255} defaultValue={selection.item.name} />
            </label>
            <strong>{selection.option.name || "Standard variation"}</strong>
            {money && !selection.option.override ? (
              <label>Price ({selection.option.currency})
                <input disabled={saving} required type="number" name="price" inputMode="decimal" min="0"
                  step={1 / money.scale} defaultValue={money.input} />
              </label>
            ) : <p>Manage {selection.option.override ? "location-specific" : "variable"} pricing in Square.</p>}
            <label>Duration in minutes
              <input disabled={saving} type="number" name="minutes" min="1" max="1440" step="1"
                required={selection.option.minutes !== null} defaultValue={selection.option.minutes ?? ""} />
            </label>
            <p>The name applies to all variations. Price and duration apply to this variation.
              Changes affect every Square location using these settings.</p>
            <div className={s.actions}>
              <button type="button" disabled={saving} onClick={() => { select(null); setError(""); }}>Cancel</button>
              <button type="submit" disabled={saving}>{saving ? "Saving…" : "Save to Square"}</button>
            </div>
          </form>
        ) : readable && (
          <>
            <div className={s.grid}>
              {items.map(item => (
                <div className={s.box} key={item.id}>
                  <strong>{item.name}</strong>
                  {item.variations.map(option => (
                    <div className={s.option} key={option.id}>
                      <div>{option.name || "Standard"}
                        <p>{option.override ? "Location pricing" : price(option)?.display ?? "Variable price"}
                          {option.minutes !== null && " · " + option.minutes + " min"}</p>
                      </div>
                      {data.canEditServices && <button type="button" disabled={loading}
                        aria-label={"Edit " + item.name + " " + option.name}
                        onClick={() => { select({ item, option }); setError(""); setMessage(""); }}>
                        <Pencil size={14} /> Edit
                      </button>}
                    </div>
                  ))}
                </div>
              ))}
            </div>
            {loading ? <p role="status">Loading services…</p> : !error && (
              next ? <button type="button" onClick={() => loadPage(query.search, next)}>Load more</button>
                : items.length === 0 && <p>{query.search ? "No matching services." : "No services at this location."}</p>
            )}
          </>
        )}
      </div>
    </section>
  );
}
