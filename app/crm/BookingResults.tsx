"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarCheck, X, Trash2 } from "lucide-react";
import type { CrmAdSpendEntry, CrmAppointment } from "../../db/crm";
import type { BookingFunnel } from "../../lib/booking-funnel";
import styles from "./BookingResults.module.css";

// The booking results for service businesses whose customers book online:
// the eight figures an owner asks about, each with where it comes from, and
// an honest dash with the fix when a source is not set up yet.

const PLATFORM_NAMES: Record<string, string> = {
  meta: "Meta",
  google: "Google",
  tiktok: "TikTok",
  microsoft: "Microsoft",
  nextdoor: "Nextdoor",
  yelp: "Yelp",
  other: "Other",
};

/** Whole dollars, with cents only under $1,000 where they matter ($15.63). */
function money(cents: number) {
  const digits = Math.abs(cents) < 100_000 && cents % 100 !== 0 ? 2 : 0;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(cents / 100);
}

function whole(value: number) {
  return value.toLocaleString();
}

function pct(value: number | null) {
  if (value == null) return null;
  const n = value * 100;
  return `${n >= 10 || n === 0 ? Math.round(n) : n.toFixed(1)}%`;
}

/** Where the ad spend went, such as "Meta $400 and Google $100". */
export function platformSpendNote(spend: BookingFunnel["spend"]) {
  const parts = [
    ...(spend.metaCents ? [["Meta", spend.metaCents] as const] : []),
    ...spend.other.map((row) => [PLATFORM_NAMES[row.platform] ?? row.platform, row.cents] as const),
  ];
  if (!parts.length) return "No ad spend recorded";
  if (parts.length === 1) return `${parts[0][0]} ads`;
  return parts.map(([name, cents]) => `${name} ${money(cents)}`).join(", ");
}

type Tile = {
  label: string;
  value: string | null;
  note: string;
  fix?: { label: string; onClick: () => void };
  tone?: "good" | "bad";
};

export function BookingResults({
  funnel,
  appointments,
  spendEntries,
  rangeStart,
  rangeLabel,
  metaAdsConnected,
  hasSquareBookings,
  onOpenConnections,
  onOpenWebsites,
}: {
  funnel: BookingFunnel;
  appointments: CrmAppointment[];
  spendEntries: CrmAdSpendEntry[];
  rangeStart: string | null;
  rangeLabel: string;
  metaAdsConnected: boolean;
  hasSquareBookings: boolean;
  onOpenConnections: () => void;
  onOpenWebsites: () => void;
}) {
  const spendInRange = spendEntries.filter((entry) => rangeStart == null || entry.spentOn >= rangeStart);
  const { spend, visitors, attempts, confirmed, verified } = funnel;
  const deliveries = appointments.filter(
    (appointment) => appointment.metaStatus && (rangeStart == null || (appointment.bookedAt ?? "") >= rangeStart),
  );
  const sentToMeta = deliveries.filter((appointment) => appointment.metaStatus === "sent").length;
  const refusedByMeta = deliveries.filter((appointment) => appointment.metaStatus === "failed").length;
  const verifiedFix =
    funnel.verifiedMissing === "sharing_off"
      ? { label: "Turn on booking sharing", onClick: onOpenConnections }
      : undefined;
  const verifiedReason =
    funnel.verifiedMissing === "meta_not_connected"
      ? "No Meta ad data yet"
      : funnel.verifiedMissing === "sharing_off"
        ? "Booking sharing is off"
        : "";

  const tiles: Tile[] = [
    {
      label: "Advertising spend",
      value: spend.totalCents || metaAdsConnected || spendInRange.length ? money(spend.totalCents) : null,
      note: platformSpendNote(spend),
    },
    {
      label: "Website visitors",
      value: visitors ? whole(visitors.total) : null,
      note: visitors
        ? visitors.fromAds
          ? `${whole(visitors.fromAds)} from ads (${visitors.byPlatform.map((row) => `${PLATFORM_NAMES[row.platform] ?? row.platform} ${whole(row.count)}`).join(", ")})`
          : "None from ads yet"
        : funnel.metaLandingPageViews
          ? `Meta counted ${whole(funnel.metaLandingPageViews)} ad landing page views`
          : "Add the visit counter to the website",
      fix: visitors ? undefined : { label: "Get the code", onClick: onOpenWebsites },
    },
    {
      label: "Booking attempts",
      value: attempts ? whole(attempts.total) : null,
      note: attempts
        ? `Clicked through to the calendar${pct(funnel.rates.visitorToAttempt) ? ` · ${pct(funnel.rates.visitorToAttempt)} of visitors` : ""}${attempts.fromAds ? ` · ${whole(attempts.fromAds)} from ads` : ""}`
        : "Counted by the same visit counter",
    },
    {
      label: "Confirmed appointments",
      value: whole(confirmed.total),
      note:
        [
          confirmed.online ? `${whole(confirmed.online)} booked online` : null,
          confirmed.canceled ? `${whole(confirmed.canceled)} canceled` : null,
          confirmed.noShows ? `${whole(confirmed.noShows)} no-show${confirmed.noShows === 1 ? "" : "s"}` : null,
          pct(funnel.rates.attemptToConfirmed) ? `${pct(funnel.rates.attemptToConfirmed)} of attempts` : null,
        ]
          .filter(Boolean)
          .join(" · ") || (hasSquareBookings ? "From Square online bookings" : "From your CRM calendar"),
    },
    {
      label: "Meta-verified bookings",
      value: verified ? whole(verified.bookings) : null,
      note: verified
        ? `Matched to Meta ads${sentToMeta ? ` · ${whole(sentToMeta)} bookings sent` : ""}${refusedByMeta ? ` · ${whole(refusedByMeta)} refused` : ""}`
        : verifiedReason,
      fix: verifiedFix,
    },
    {
      label: "Cost per verified booking",
      value: verified?.costPerBookingCents != null ? money(verified.costPerBookingCents) : null,
      note: verified
        ? verified.bookings
          ? "Meta spend ÷ verified bookings"
          : "No verified bookings yet"
        : verifiedReason,
    },
    {
      label: "Verified booking value",
      value: verified && verified.revenueCents != null ? money(verified.revenueCents) : null,
      note: verified
        ? verified.revenueCents == null
          ? "Allow price access in Payments → Square settings"
          : "Booked service prices of verified bookings"
        : verifiedReason,
    },
    {
      label: "Booking return on spend",
      value: verified?.roas != null ? `${verified.roas.toFixed(1)}x` : null,
      note:
        verified?.roas != null
          ? verified.roas >= 1
            ? `Every $1 on Meta brought back $${verified.roas.toFixed(2)}`
            : `Every $1 on Meta brought back $${verified.roas.toFixed(2)}, less than it cost`
          : verified
            ? "Needs verified revenue and spend"
            : verifiedReason,
      tone: verified?.roas != null ? (verified.roas >= 1 ? "good" : "bad") : undefined,
    },
  ];

  return (
    <section className={`crm-panel ${styles.panel}`} aria-labelledby="crm-booking-results-title">
      <header className={styles.head}>
        <div className="crm-dashboard-widget-heading">
          <CalendarCheck aria-hidden="true" />
          <h3 id="crm-booking-results-title">Website and booking activity</h3>
        </div>
        <small>{rangeLabel}</small>
      </header>

      <dl className={styles.grid}>
        {tiles
          .filter((_, index) => verified || index < 5)
          .map((tile) => (
            <div key={tile.label} className={styles.tile}>
              <dt>{tile.label}</dt>
              <dd className={tile.tone === "good" ? styles.good : tile.tone === "bad" ? styles.bad : undefined}>
                {tile.value ?? "—"}
              </dd>
              <dd className={styles.note}>
                {tile.note}
                {tile.fix && tile.value == null ? (
                  <>
                    {" "}
                    <button type="button" className={styles.fix} onClick={tile.fix.onClick}>
                      {tile.fix.label}
                    </button>
                  </>
                ) : null}
              </dd>
            </div>
          ))}
      </dl>

      <div className={styles.foot}>
        <p>
          Confirmed appointments include all sources. Meta verifies bookings after an ad view or click.
          {confirmed.online && confirmed.withoutValue
            ? ` ${whole(confirmed.withoutValue)} of ${whole(confirmed.online)} online bookings have no price yet.`
            : confirmed.online
              ? ` Online bookings are worth ${money(confirmed.bookedValueCents)} at their service prices.`
              : ""}
        </p>
      </div>
    </section>
  );
}

export function SpendEditor({
  selectedClientId,
  spendEntries,
  rangeStart,
  mutate,
  onClose,
}: {
  selectedClientId: string;
  spendEntries: CrmAdSpendEntry[];
  rangeStart: string;
  mutate: (payload: Record<string, unknown>, success: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const [platform, setPlatform] = useState("google");
  const [spentOn, setSpentOn] = useState(() => {
    // Today on the owner's own calendar, not in UTC.
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  });
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");

  const spendInRange = spendEntries.filter(
    (entry) => entry.clientId === selectedClientId && entry.spentOn >= rangeStart,
  );

  return (
    <dialog
      ref={ref}
      className={styles.editor}
      onCancel={onClose}
      aria-label="Other ad spend"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div>
        <header>
          <h3>Other ad spend</h3>
          <button type="button" aria-label="Close" onClick={onClose}>
            <X />
          </button>
        </header>
        <p>Meta spend syncs automatically. Add costs from other platforms here.</p>
        {error && <p role="alert">{error}</p>}
        <form
          className={styles.form}
          onSubmit={async (event) => {
            event.preventDefault();
            if (saving) return;
            setSaving(true);
            setError("");
            const amountCents = Math.round(Number(amount.replace(/[$,\s]/g, "")) * 100);
            try {
              await mutate(
                { action: "add_ad_spend", clientId: selectedClientId, platform, spentOn, amountCents, note },
                "Ad spend added.",
              );
              setAmount("");
              setNote("");
            } catch {
              setError("Could not save this entry. Check the amount and date.");
            } finally {
              setSaving(false);
            }
          }}
        >
          <label>
            Platform
            <select value={platform} onChange={(event) => setPlatform(event.target.value)}>
              {Object.entries(PLATFORM_NAMES)
                .filter(([key]) => key !== "meta")
                .map(([key, name]) => (
                  <option key={key} value={key}>
                    {name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Date spent
            <input type="date" value={spentOn} onChange={(event) => setSpentOn(event.target.value)} required />
          </label>
          <label>
            Amount
            <input
              inputMode="decimal"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="250.00"
              required
            />
          </label>
          <label>
            Note
            <input
              value={note}
              maxLength={120}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Optional"
            />
          </label>
          <button type="submit" disabled={saving} className="crm-button-primary">
            {saving ? "Saving…" : "Save spend"}
          </button>
          {spendInRange.length ? (
            <ul className={styles.entries}>
              {spendInRange.map((entry) => (
                <li key={entry.id}>
                  <span>
                    {entry.spentOn} · {PLATFORM_NAMES[entry.platform] ?? entry.platform}
                    {entry.note ? ` · ${entry.note}` : ""}
                  </span>
                  <strong>{money(entry.amountCents)}</strong>
                  <button
                    type="button"
                    aria-label={`Remove ${money(entry.amountCents)} ${PLATFORM_NAMES[entry.platform] ?? entry.platform} spend`}
                    onClick={() =>
                      window.confirm("Remove this spend entry?") &&
                      void mutate({ action: "delete_ad_spend", id: entry.id }, "Spend removed.").catch(() =>
                        setError("Could not remove this entry."),
                      )
                    }
                  >
                    <Trash2 aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </form>
      </div>
    </dialog>
  );
}
