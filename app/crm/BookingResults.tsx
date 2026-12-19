"use client";

import { useMemo, useState } from "react";
import { CalendarCheck, Plus, Trash2 } from "lucide-react";
import type {
  CrmAdSpendEntry,
  CrmAppointment,
  CrmMetaAdInsight,
  CrmWebsiteDay,
} from "../../db/crm";
import { buildBookingFunnel } from "../../lib/booking-funnel";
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

type Tile = {
  label: string;
  value: string | null;
  note: string;
  fix?: { label: string; onClick: () => void };
  tone?: "good" | "bad";
};

export function BookingResults({
  insights,
  appointments,
  websiteDays,
  spendEntries,
  rangeStart,
  rangeLabel,
  metaAdsConnected,
  metaSharing,
  hasSquareBookings,
  selectedClientId,
  canManage,
  mutate,
  onOpenConnections,
  onOpenWebsites,
}: {
  insights: CrmMetaAdInsight[];
  appointments: CrmAppointment[];
  websiteDays: CrmWebsiteDay[];
  spendEntries: CrmAdSpendEntry[];
  rangeStart: string | null;
  rangeLabel: string;
  metaAdsConnected: boolean;
  metaSharing: boolean;
  hasSquareBookings: boolean;
  selectedClientId: string;
  canManage: boolean;
  mutate: (payload: Record<string, unknown>, success: string) => Promise<unknown>;
  onOpenConnections: () => void;
  onOpenWebsites: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const [platform, setPlatform] = useState("google");
  const [spentOn, setSpentOn] = useState(() => {
    // Today on the owner's own calendar, not in UTC.
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  });
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");

  const funnel = useMemo(
    () =>
      buildBookingFunnel({
        insights,
        spendEntries,
        websiteDays,
        appointments,
        rangeStart,
        metaAdsConnected,
        metaSharing,
      }),
    [insights, spendEntries, websiteDays, appointments, rangeStart, metaAdsConnected, metaSharing],
  );

  const spendInRange = spendEntries.filter((entry) => rangeStart == null || entry.spentOn >= rangeStart);
  const { spend, visitors, attempts, confirmed, verified } = funnel;
  const deliveries = appointments.filter(
    (appointment) => appointment.metaStatus && (rangeStart == null || (appointment.bookedAt ?? "") >= rangeStart),
  );
  const sentToMeta = deliveries.filter((appointment) => appointment.metaStatus === "sent").length;
  const refusedByMeta = deliveries.filter((appointment) => appointment.metaStatus === "failed").length;
  const spendParts = [
    ...(spend.metaCents ? [`Meta ${money(spend.metaCents)}`] : []),
    ...spend.other.map((row) => `${PLATFORM_NAMES[row.platform] ?? row.platform} ${money(row.cents)}`),
  ];
  const verifiedFix =
    funnel.verifiedMissing === "meta_not_connected"
      ? { label: "Connect Meta Ads", onClick: onOpenConnections }
      : funnel.verifiedMissing === "sharing_off"
        ? { label: "Turn on booking sharing", onClick: onOpenConnections }
        : undefined;
  const verifiedReason =
    funnel.verifiedMissing === "meta_not_connected"
      ? "Needs a Meta ad account connected"
      : funnel.verifiedMissing === "sharing_off"
        ? "Send bookings to Meta's Conversions API to verify them"
        : "";

  const tiles: Tile[] = [
    {
      label: "Advertising spend",
      value: spend.totalCents || metaAdsConnected || spendInRange.length ? money(spend.totalCents) : null,
      note: spendParts.length > 1 ? spendParts.join(" · ") : spendParts.length ? `${spendParts[0].split(" ")[0]} ads` : "No ad spend recorded",
      fix: !metaAdsConnected && !spendInRange.length ? { label: "Connect Meta Ads", onClick: onOpenConnections } : undefined,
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
      label: "Total confirmed appointments",
      value: whole(confirmed.total),
      note: [
        confirmed.online ? `${whole(confirmed.online)} booked online` : null,
        confirmed.canceled ? `${whole(confirmed.canceled)} canceled` : null,
        confirmed.noShows ? `${whole(confirmed.noShows)} no-show${confirmed.noShows === 1 ? "" : "s"}` : null,
        pct(funnel.rates.attemptToConfirmed) ? `${pct(funnel.rates.attemptToConfirmed)} of attempts` : null,
      ]
        .filter(Boolean)
        .join(" · ") || (hasSquareBookings ? "From Square online bookings" : "From your CRM calendar"),
    },
    {
      label: "Verified ad-generated bookings",
      value: verified ? whole(verified.bookings) : null,
      note: verified
        ? `Credited to your ads by Meta (Conversions API)${sentToMeta ? ` · ${whole(sentToMeta)} bookings sent` : ""}${refusedByMeta ? ` · ${whole(refusedByMeta)} refused` : ""}`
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
      label: "Verified ad-generated revenue",
      value: verified && verified.revenueCents != null ? money(verified.revenueCents) : null,
      note: verified
        ? verified.revenueCents == null
          ? "Meta got no service prices. Allow price access in Payments → Square"
          : "Booked service prices of verified bookings"
        : verifiedReason,
    },
    {
      label: "Return on ad spend",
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

  const singleClient = selectedClientId !== "all";

  return (
    <section className={`crm-panel ${styles.panel}`} aria-labelledby="crm-booking-results-title">
      <header className={styles.head}>
        <div className="crm-dashboard-widget-heading">
          <CalendarCheck aria-hidden="true" />
          <h3 id="crm-booking-results-title">Bookings from ads</h3>
        </div>
        <small>{rangeLabel}</small>
      </header>

      <dl className={styles.grid}>
        {tiles.map((tile) => (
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
          Confirmed appointments include every booking, from ads or not. Only bookings Meta matched to
          someone who saw or clicked an ad count as verified.
          {confirmed.online && confirmed.withoutValue
            ? ` ${whole(confirmed.withoutValue)} of ${whole(confirmed.online)} online bookings have no price yet.`
            : confirmed.online
              ? ` Online bookings are worth ${money(confirmed.bookedValueCents)} at their service prices.`
              : ""}
        </p>
        {canManage ? (
          singleClient ? (
            <button type="button" className="crm-button-secondary" onClick={() => setAdding((open) => !open)}>
              <Plus aria-hidden="true" />
              Add other ad spend
            </button>
          ) : (
            <small>Pick one business in the header to add spend from Google, TikTok and others.</small>
          )
        ) : null}
      </div>

      {adding && singleClient && canManage ? (
        <form
          className={styles.form}
          onSubmit={async (event) => {
            event.preventDefault();
            const amountCents = Math.round(Number(amount.replace(/[$,\s]/g, "")) * 100);
            try {
              await mutate(
                { action: "add_ad_spend", clientId: selectedClientId, platform, spentOn, amountCents, note },
                "Ad spend added.",
              );
              setAmount("");
              setNote("");
            } catch {
              // The CRM already shows the reason; the typed values stay put.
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
            <input value={note} maxLength={120} onChange={(event) => setNote(event.target.value)} placeholder="Optional" />
          </label>
          <button type="submit" className="crm-button-primary">
            Save spend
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
                      void mutate({ action: "delete_ad_spend", id: entry.id }, "Spend removed.").catch(() => {})
                    }
                  >
                    <Trash2 aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </form>
      ) : null}
    </section>
  );
}
