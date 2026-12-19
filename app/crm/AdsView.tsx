"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import {
  ArrowRight,
  CalendarDays,
  CircleCheck,
  Settings2,
  Search,
  ChartColumn,
  Plus,
  ArrowDownUp,
  ChevronRight,
  CircleMinus,
  Layers,
  Megaphone,
  PlugZap,
  Route,
  TriangleAlert,
  X,
  type LucideIcon,
} from "lucide-react";
import type {
  CrmAdSpendEntry,
  CrmAppointment,
  CrmClient,
  CrmLead,
  CrmMetaAdInsight,
  CrmMetaAdsBackfill,
  CrmProviderConnection,
  CrmWebsiteDay,
} from "../../db/crm";
import { BookingResults, SpendEditor, platformSpendNote } from "./BookingResults";
import { Attribution } from "./Attribution";
import { RevenueOverview } from "./RevenueOverview";
import { buildAdsMoney } from "../../lib/ads-money";
import { buildBookingFunnel } from "../../lib/booking-funnel";
import layout from "./AdsLayout.module.css";
import { buildAdsReport, type AdsReportAd, type AdsReportCampaign } from "../../lib/meta-ads-report";
import { DAY_MS, timestamp } from "./dashboard-charts";
import { Badge } from "./ui";

// The URL parameters an ad must carry for a click to be traceable. Written out
// here rather than assembled, so what the operator copies is the literal text
// in the source.
const URL_PARAMETERS =
  "utm_source=meta&utm_medium=paid&utm_campaign={{campaign.id}}" + "&utm_term={{adset.id}}&utm_content={{ad.id}}";

const RANGE_LABELS: Record<string, string> = {
  "7": "Last 7 days",
  "30": "Last 30 days",
  "90": "Last 90 days",
  all: "All time",
};

// One accent for the largest lead source.
const SOURCE_COLORS = ["var(--crm-accent)", "#64748b", "#94a3b8", "#b0bbc9", "#cbd5e1"];

const LEAD_STATUS_LABELS: Record<string, string> = {
  NEW: "New",
  CONTACTED: "Contacted",
  QUALIFIED: "Qualified",
  APPOINTMENT_BOOKED: "Booked",
  ESTIMATE_SENT: "Estimate sent",
  WON: "Won",
  LOST: "Lost",
  SPAM: "Spam",
  UNRESPONSIVE: "No response",
};

function ratio(value: number | null) {
  return value == null ? "—" : `${value.toFixed(1)}x`;
}

function percent(value: number | null) {
  return value == null ? "—" : `${(value * 100).toFixed(2)}%`;
}

/** A share of a step; null when there is nothing to take a share of. */
function share(part: number, whole: number) {
  if (whole <= 0) return null;
  const value = (part / whole) * 100;
  return `${value >= 10 || value === 0 ? Math.round(value) : value.toFixed(1)}%`;
}

/**
 * Exact dollars: ad decisions turn on the difference between $1,213 and
 * $1,000, which a compact "$1K" hides. Under $10 keeps its cents, so a cost
 * per click reads $1.27 rather than $1.
 */
function dollars(cents: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 0,
    maximumFractionDigits: Math.abs(cents) < 1000 ? 2 : 0,
  }).format(cents / 100);
}

/** A cost with no denominator reads as unknown, never as zero. */
function cost(value: number | null) {
  return value == null ? "—" : dollars(value);
}

function count(value: number) {
  return value.toLocaleString();
}

function plural(value: number, one: string, many = `${one}s`) {
  return `${count(value)} ${value === 1 ? one : many}`;
}

/** "$6.49" for a 6.49x return: what came back for each dollar spent. */
function backPerDollar(roas: number | null) {
  return roas == null ? "—" : `$${roas.toFixed(2)}`;
}

type ReturnTone = "green" | "red" | "neutral";

/**
 * Whether the revenue traced to the ads exceeded what they cost. A plain
 * statement of the two numbers, not a judgement of the campaign: below 1x
 * means the recorded revenue has not yet covered the spend.
 */
function returnVerdict(roas: number | null): {
  tone: ReturnTone;
  label: string;
  icon: LucideIcon;
} {
  if (roas == null) return { tone: "neutral", label: "Not enough results yet", icon: CircleMinus };
  if (roas >= 1) return { tone: "green", label: "Attributed value covers spend", icon: CircleCheck };
  return { tone: "red", label: "Attributed value below spend", icon: TriangleAlert };
}

function Verdict({ roas }: { roas: number | null }) {
  const verdict = returnVerdict(roas);
  const Icon = verdict.icon;
  return (
    <span className={`crm-ads-verdict is-${verdict.tone}`}>
      <Icon aria-hidden="true" />
      {verdict.label}
    </span>
  );
}

function SnippetBox() {
  const [copied, setCopied] = useState(false);
  return (
    <div className="crm-ads-snippet">
      <code>{URL_PARAMETERS}</code>
      <button
        type="button"
        className="crm-button-secondary"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(URL_PARAMETERS);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 2000);
          } catch {
            // Clipboard access can be refused. The text is selectable, so this
            // is a convenience rather than the only way to get it.
            setCopied(false);
          }
        }}
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

/** One step from seeing an ad to becoming a customer. */
function JourneyStep({
  label,
  value,
  each,
  rate,
}: {
  label: string;
  value: number | null;
  each?: number | null;
  rate?: string | null;
}) {
  return (
    <li className="crm-ads-step">
      <strong>{value == null ? "—" : count(value)}</strong>
      <span>{label}</span>
      {rate !== undefined ? (
        <em className="crm-ads-step-rate" title="Share of the step before">
          <ArrowRight aria-hidden="true" />
          {rate ?? "—"}
        </em>
      ) : (
        <em className="crm-ads-step-rate is-blank" aria-hidden="true" />
      )}
      <small>{each === undefined ? "" : each == null ? "No cost yet" : `${dollars(each)} each`}</small>
    </li>
  );
}

type DayPoint = { label: string; spendCents: number; clicks: number; leads: number; bookings: number };

function isoDay(ms: number) {
  return new Date(ms).toISOString().slice(0, 10);
}

function shortDate(key: string) {
  return new Date(`${key}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/**
 * Spend and Meta-ad leads per day across the selected range. Ranges longer
 * than about six weeks are grouped into weeks so each bar stays readable.
 * Days with no spend are kept as empty bars: a gap is information.
 */
function dailySeries(
  insights: CrmMetaAdInsight[],
  adLeads: CrmLead[],
  rangeStart: string | null,
  earliestSpendDate: string | null,
  openedAt: number,
): { points: DayPoint[]; byWeek: boolean } {
  const endKey = isoDay(openedAt);
  const startKey = rangeStart ?? earliestSpendDate ?? isoDay(openedAt - 29 * DAY_MS);
  const start = timestamp(startKey);
  const end = timestamp(endKey);
  if (!start || !end || start > end) return { points: [], byWeek: false };

  const days = Math.floor((end - start) / DAY_MS) + 1;
  const byWeek = days > 45;
  const size = byWeek ? 7 : 1;
  const buckets = Math.ceil(days / size);
  const points: DayPoint[] = Array.from({ length: buckets }, (_, index) => {
    const from = isoDay(start + index * size * DAY_MS);
    const to = isoDay(Math.min(end, start + ((index + 1) * size - 1) * DAY_MS));
    return {
      label: from === to ? shortDate(from) : `${shortDate(from)} – ${shortDate(to)}`,
      spendCents: 0,
      clicks: 0,
      leads: 0,
      bookings: 0,
    };
  });
  const bucketOf = (key: string) => {
    const at = timestamp(key);
    if (!at || at < start || at > end + DAY_MS - 1) return -1;
    return Math.min(buckets - 1, Math.floor((at - start) / DAY_MS / size));
  };
  for (const insight of insights) {
    const index = bucketOf(insight.date);
    if (index >= 0) {
      points[index].spendCents += insight.spendCents;
      points[index].clicks += insight.clicks;
      points[index].bookings += insight.schedules;
    }
  }
  for (const lead of adLeads) {
    const at = timestamp(lead.createdAt);
    const index = at ? bucketOf(isoDay(at)) : -1;
    if (index >= 0) points[index].leads += 1;
  }
  return { points, byWeek };
}

type Metric = "spendCents" | "clicks" | "leads" | "bookings";

function DailyChart({
  points,
  byWeek,
  byMeta,
  totals,
  bookings,
  known,
}: {
  points: DayPoint[];
  byWeek: boolean;
  byMeta: boolean;
  totals: ReturnType<typeof buildAdsReport>["totals"];
  bookings: number;
  known: boolean;
}) {
  const [metric, setMetric] = useState<Metric>("spendCents");
  const [active, setActive] = useState<number | null>(null);
  const result = byMeta ? "bookings" : "leads";
  const columns: { key: Metric; label: string; value: number }[] = [
    { key: "spendCents", label: "Meta spend", value: totals.spendCents },
    { key: "clicks", label: "Clicks", value: totals.clicks },
    { key: result, label: byMeta ? "Verified bookings" : "Leads", value: byMeta ? bookings : totals.leads },
  ];
  const selected = columns.find((c) => c.key === metric) ?? columns[0];
  const peak = Math.max(0, ...points.map((p) => p[selected.key]));
  const current = active == null ? null : points[active];
  const format = (key: Metric, value: number) => (key === "spendCents" ? dollars(value) : count(value));
  const axis = Array.from(new Set([0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(t * (points.length - 1)))));
  return (
    <div className={layout.analytics}>
      <div className={layout.metrics} role="group" aria-label="Chart metric">
        {columns.map((c) => (
          <button key={c.key} aria-pressed={selected.key === c.key} onClick={() => setMetric(c.key)}>
            <span>{c.label}</span>
            <strong>{known ? format(c.key, c.value) : "—"}</strong>
          </button>
        ))}
      </div>
      {known && points.length > 0 ? (
        <div className={layout.chart}>
          <div className={layout.scale}>
            <span>{format(selected.key, peak)}</span>
            <span>0</span>
          </div>
          <div
            className={layout.plot}
            role="slider"
            tabIndex={0}
            aria-label={selected.label + " by " + (byWeek ? "week" : "day")}
            aria-valuemin={0}
            aria-valuemax={points.length - 1}
            aria-valuenow={current ? active! : points.length - 1}
            aria-valuetext={
              (current ?? points[points.length - 1]).label +
              " · " +
              format(selected.key, (current ?? points[points.length - 1])[selected.key])
            }
            onFocus={() => setActive(points.length - 1)}
            onBlur={() => setActive(null)}
            onPointerLeave={() => setActive(null)}
            onKeyDown={(e) => {
              const i = active ?? points.length - 1;
              const next = (
                {
                  ArrowLeft: i - 1,
                  ArrowDown: i - 1,
                  ArrowRight: i + 1,
                  ArrowUp: i + 1,
                  Home: 0,
                  End: points.length - 1,
                } as Record<string, number>
              )[e.key];
              if (next != null) {
                e.preventDefault();
                setActive(Math.min(points.length - 1, Math.max(0, next)));
              }
            }}
          >
            {points.map((p, i) => (
              <span
                key={i}
                data-active={active === i}
                onPointerEnter={() => setActive(i)}
                onClick={() => setActive(i)}
              >
                <i
                  style={{
                    height: p[selected.key] && peak ? Math.max(2, (p[selected.key] / peak) * 100) + "%" : "0",
                  }}
                />
              </span>
            ))}
            {current && active != null && (
              <output
                className={layout.tip}
                style={{ left: "clamp(85px," + ((active + 0.5) / points.length) * 100 + "%,100% - 85px)" }}
              >
                <b>{current.label}</b>
                {columns.map((c) => (
                  <span key={c.key}>
                    {c.label} <strong>{format(c.key, current[c.key])}</strong>
                  </span>
                ))}
              </output>
            )}
            {!peak && <small>No {selected.label.toLowerCase()} in this period</small>}
          </div>
          <div className={layout.axis}>
            {axis.map((i) => (
              <span key={i}>{points[i].label.split(" – ")[0]}</span>
            ))}
          </div>
          <table className="sr-only">
            <caption>Meta performance by {byWeek ? "week" : "day"}</caption>
            <thead>
              <tr>
                <th>Date</th>
                {columns.map((c) => (
                  <th key={c.key}>{c.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {points.map((p, i) => (
                <tr key={i}>
                  <th>{p.label}</th>
                  {columns.map((c) => (
                    <td key={c.key}>{format(c.key, p[c.key])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className={layout.blank}>
          <ChartColumn />
          No Meta ad data yet
        </div>
      )}
    </div>
  );
}

const CLOSED_STATUSES = ["LOST", "SPAM", "UNRESPONSIVE"];

function leadTone(status: string) {
  if (status === "WON") return "green" as const;
  return CLOSED_STATUSES.includes(status) ? ("red" as const) : ("blue" as const);
}

/** Won first, then still open, then closed; newest first within each. */
function orderLeads(leads: CrmLead[]) {
  const rank = (lead: CrmLead) => (lead.status === "WON" ? 0 : CLOSED_STATUSES.includes(lead.status) ? 2 : 1);
  return [...leads].sort((a, b) => rank(a) - rank(b) || timestamp(b.createdAt) - timestamp(a.createdAt));
}

/** A list of leads, each a row that opens the lead: name, then status. */
function LeadList({ leads, onOpenLead }: { leads: CrmLead[]; onOpenLead: (lead: CrmLead) => void }) {
  return (
    <ul className="crm-ads-campaign-leads">
      {orderLeads(leads).map((lead) => (
        <li key={lead.id}>
          <button type="button" onClick={() => onOpenLead(lead)}>
            <strong>
              {lead.firstName} {lead.lastName}
            </strong>
            {lead.status === "WON" ? (
              <span className="crm-ads-lead-value">{dollars(lead.finalRevenueCents)}</span>
            ) : null}
            <Badge tone={leadTone(lead.status)}>
              {LEAD_STATUS_LABELS[lead.status] ?? lead.status.replaceAll("_", " ")}
            </Badge>
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * One campaign, kept to what a business owner needs at a glance: did it pay,
 * then each ad with one line of numbers and the people it brought in.
 */
function CampaignDrawer({
  campaign,
  metaResults,
  leads,
  onOpenLead,
  onClose,
}: {
  campaign: AdsReportCampaign;
  /** Verified bookings by campaign and ad id, for a business judged on those. */
  metaResults?: Map<string, MetaResults>;
  leads: CrmLead[];
  onOpenLead: (lead: CrmLead) => void;
  onClose: () => void;
}) {
  const booked = metaResults ? (metaResults.get(campaign.campaignId) ?? NO_RESULTS) : null;
  const earnedCents = booked ? booked.revenueCents : campaign.revenueCents;
  const earnedRoas = booked ? returnOf(earnedCents, campaign.spendCents) : campaign.roas;
  // Escape closes, as every other panel in the CRM does.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const ads: AdsReportAd[] = campaign.adsets
    .flatMap((adset) => adset.ads)
    .sort((a, b) => b.spendCents - a.spendCents);
  const withLeads = ads.filter((ad) => ad.costPerLeadCents != null);
  const bestAdId =
    withLeads.length > 1
      ? withLeads.reduce((best, ad) =>
          (ad.costPerLeadCents ?? Infinity) < (best.costPerLeadCents ?? Infinity) ? ad : best,
        ).adId
      : null;

  // Each lead under the ad its click carried ({{ad.id}} in utm_content). A
  // lead that carried the campaign but no known ad is listed on its own,
  // never guessed onto an ad.
  const adIds = new Set(ads.map((ad) => ad.adId));
  const leadsByAd = new Map<string, CrmLead[]>();
  const leadsWithoutAd: CrmLead[] = [];
  for (const lead of leads) {
    if (lead.metaAdId && adIds.has(lead.metaAdId)) {
      const list = leadsByAd.get(lead.metaAdId) ?? [];
      list.push(lead);
      leadsByAd.set(lead.metaAdId, list);
    } else {
      leadsWithoutAd.push(lead);
    }
  }

  return (
    <div
      className="crm-ads-drawer-layer"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="crm-ads-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={`Campaign details for ${campaign.campaignName}`}
      >
        <header>
          <div>
            <p>CAMPAIGN</p>
            <h3>{campaign.campaignName}</h3>
          </div>
          <button type="button" onClick={onClose} aria-label="Close campaign" title="Close campaign">
            <X aria-hidden="true" />
          </button>
        </header>

        <div className="crm-ads-drawer-body">
          {/* Did it pay: three numbers and a verdict. */}
          <section className="crm-ads-drawer-intro" aria-label="Campaign summary">
            <dl>
              <div>
                <dt>Spent</dt>
                <dd>{dollars(campaign.spendCents)}</dd>
              </div>
              <div>
                <dt>{booked ? "Booked value" : "Won value"}</dt>
                <dd>{cost(booked ? bookingValue(booked) : earnedCents)}</dd>
              </div>
              <div>
                <dt>Back per $1</dt>
                <dd>{backPerDollar(earnedRoas)}</dd>
              </div>
            </dl>
            <Verdict roas={earnedRoas} />
          </section>

          {/* Each ad: one line of numbers, then who it brought in. */}
          <section aria-label="Ads in this campaign">
            <h4>Ads</h4>
            {ads.length === 0 ? (
              <p className="crm-ads-quiet">No ads ran in this range.</p>
            ) : (
              <ol className="crm-ads-ad-list">
                {ads.map((ad) => {
                  const adLeads = leadsByAd.get(ad.adId) ?? [];
                  const adBooked = metaResults ? (metaResults.get(ad.adId) ?? NO_RESULTS) : null;
                  return (
                    <li key={ad.adId} className="crm-ads-ad">
                      <div className="crm-ads-ad-head">
                        <strong>{ad.adName}</strong>
                        {ad.adId === bestAdId ? <em className="crm-ads-best">Cheapest leads</em> : null}
                      </div>
                      <p className="crm-ads-ad-line">
                        {adBooked ? (
                          <>
                            {dollars(ad.spendCents)} spent, {plural(adBooked.bookings, "verified booking")},{" "}
                            {cost(bookingValue(adBooked))} booked
                          </>
                        ) : (
                          <>
                            {dollars(ad.spendCents)} spent · {plural(ad.leads, "lead")} · {count(ad.won)} won
                          </>
                        )}
                      </p>
                      {adBooked ? null : adLeads.length ? (
                        <LeadList leads={adLeads} onOpenLead={onOpenLead} />
                      ) : (
                        <p className="crm-ads-quiet">No leads from this ad yet.</p>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </section>

          {leadsWithoutAd.length ? (
            <section aria-label="Leads from this campaign">
              <h4>Ad not tracked</h4>
              <p className="crm-ads-quiet crm-ads-drawer-note">
                These came from this campaign, but we can&apos;t tell which ad.
              </p>
              <LeadList leads={leadsWithoutAd} onOpenLead={onOpenLead} />
            </section>
          ) : !metaResults && leads.length === 0 ? (
            <p className="crm-ads-quiet">No leads from this campaign yet.</p>
          ) : null}
        </div>
      </section>
    </div>
  );
}

type MetaResults = { bookings: number; revenueCents: number };
const NO_RESULTS: MetaResults = { bookings: 0, revenueCents: 0 };

const bookingValue = (result: MetaResults) =>
  result.bookings && !result.revenueCents ? null : result.revenueCents;
const returnOf = (revenueCents: number, spendCents: number) =>
  revenueCents > 0 && spendCents > 0 ? revenueCents / spendCents : null;

export function AdsView({
  initialAttribution = false,
  attributionLeads,
  attributionInsights,
  leads,
  appointments,
  metaAdInsights,
  providerConnections,
  metaAdsBackfills,
  clients,
  selectedClientId,
  range,
  generatedAt,
  onOpenLead,
  onOpenConnections,
  websiteDays = [],
  adSpendEntries = [],
  metaBookingSharing = [],
  canManage = false,
  mutate,
  onOpenWebsites,
}: {
  initialAttribution?: boolean;
  attributionLeads?: CrmLead[];
  attributionInsights?: CrmMetaAdInsight[];
  leads: CrmLead[];
  appointments: CrmAppointment[];
  metaAdInsights: CrmMetaAdInsight[];
  providerConnections: Pick<CrmProviderConnection, "provider" | "isActive" | "isLinked" | "currency">[];
  metaAdsBackfills: CrmMetaAdsBackfill[];
  clients: Pick<CrmClient, "monthlyAdBudgetCents">[];
  selectedClientId: string;
  range: string;
  generatedAt: string;
  onOpenLead: (lead: CrmLead) => void;
  onOpenConnections: () => void;
  websiteDays?: CrmWebsiteDay[];
  adSpendEntries?: CrmAdSpendEntry[];
  metaBookingSharing?: Array<{ clientId: string; enabled: boolean }>;
  canManage?: boolean;
  mutate?: (payload: Record<string, unknown>, success: string) => Promise<unknown>;
  onOpenWebsites?: () => void;
}) {
  const [attributionOpen, setAttributionOpen] = useState(initialAttribution);
  const [selection, setSelection] = useState<{ clientId: string; campaignId: string } | null>(null);
  const openCampaignId = selection?.clientId === selectedClientId ? selection.campaignId : null;
  const [backfillDismissed, setBackfillDismissed] = useState(false);

  const connected = providerConnections.some(
    (connection) => connection.provider === "meta_ads" && (connection.isActive || connection.isLinked),
  );

  // Read the clock once on mount: it is impure, and a boundary that drifted
  // mid-session would make the "older spend is missing" notice come and go on
  // its own.
  const [openedAt] = useState(() => Date.now());
  const rangeStart = useMemo(() => {
    const days = Number(range);
    if (range === "all" || !Number.isFinite(days) || days <= 0) return null;
    return new Date(openedAt - days * 86_400_000).toISOString().slice(0, 10);
  }, [range, openedAt]);

  const report = useMemo(
    () =>
      buildAdsReport({
        insights: metaAdInsights,
        leads: leads.map((lead) => ({
          id: lead.id,
          metaCampaignId: lead.metaCampaignId,
          metaAdsetId: lead.metaAdsetId,
          metaAdId: lead.metaAdId,
          status: lead.status,
          finalRevenueCents: lead.finalRevenueCents,
        })),
        connected,
        rangeStart,
      }),
    [metaAdInsights, leads, connected, rangeStart],
  );

  const backfill = metaAdsBackfills.find((run) => selectedClientId === "all" || run.clientId === selectedClientId);
  const currency = providerConnections.find((connection) => connection.provider === "meta_ads")?.currency;
  const leadsByCampaign = useMemo(() => {
    const grouped = new Map<string, CrmLead[]>();
    for (const lead of leads) {
      if (!lead.metaCampaignId) continue;
      const list = grouped.get(lead.metaCampaignId) ?? [];
      list.push(lead);
      grouped.set(lead.metaCampaignId, list);
    }
    return grouped;
  }, [leads]);

  // The campaign that returned the most per dollar, named only when there is
  // more than one to compare.
  const bestCampaignId = useMemo(() => {
    const ranked = report.campaigns.filter((c) => c.roas != null);
    if (ranked.length < 2) return null;
    return ranked.reduce((best, c) => ((c.roas ?? 0) > (best.roas ?? 0) ? c : best)).campaignId;
  }, [report.campaigns]);

  // Day by day, counting only leads the report credits to a campaign, so the
  // chart's leads add up to the Leads tile.
  const daily = useMemo(() => {
    const campaignIds = new Set(report.campaigns.map((c) => c.campaignId));
    const adLeads = leads.filter((lead) => lead.metaCampaignId && campaignIds.has(lead.metaCampaignId));
    return dailySeries(metaAdInsights, adLeads, rangeStart, report.earliestSpendDate, openedAt);
  }, [leads, metaAdInsights, rangeStart, report.campaigns, report.earliestSpendDate, openedAt]);

  const openCampaign = openCampaignId ? report.campaigns.find((c) => c.campaignId === openCampaignId) : undefined;

  const rangeLabel = RANGE_LABELS[range] ?? `Last ${range} days`;
  const totals = report.totals;
  const generatedAtTimestamp = timestamp(generatedAt);

  // Until Meta has reported anything, its figures read as a dash: a zero would
  // look like a result.
  const hasMetaData = metaAdInsights.length > 0;

  // Spend and visits are loaded for ninety days, so "All time" is held to the
  // same ninety: every figure in these cards covers the same dates.
  const panelRangeStart = rangeStart ?? new Date(openedAt - 90 * DAY_MS).toISOString().slice(0, 10);
  const panelRangeLabel = rangeStart ? rangeLabel : "Last 90 days";
  const sharing = metaBookingSharing.some(
    (row) => row.enabled && (selectedClientId === "all" || row.clientId === selectedClientId),
  );
  const funnel = useMemo(
    () =>
      buildBookingFunnel({
        insights: metaAdInsights,
        spendEntries: adSpendEntries,
        websiteDays,
        appointments,
        rangeStart: panelRangeStart,
        metaAdsConnected: connected,
        metaSharing: sharing,
      }),
    [metaAdInsights, adSpendEntries, websiteDays, appointments, panelRangeStart, connected, sharing],
  );
  const money = useMemo(
    () =>
      buildAdsMoney({
        leads,
        appointments,
        spend: [
          ...metaAdInsights.map((row) => ({ date: row.date, cents: row.spendCents })),
          ...adSpendEntries.map((row) => ({ date: row.spentOn, cents: row.amountCents })),
        ],
        spendKnown: hasMetaData || adSpendEntries.length > 0,
        rangeStart: panelRangeStart,
        now: openedAt,
      }),
    [leads, appointments, metaAdInsights, adSpendEntries, hasMetaData, panelRangeStart, openedAt],
  );
  const spendNote = platformSpendNote(funnel.spend);

  // What the ads earned. Leads that carry a campaign are counted by their won
  // revenue. A business whose customers book online has no such leads, so there
  // it is the bookings Meta verified; otherwise this card would say the ads
  // earned nothing while the booking card says they paid off.
  const verified = funnel.verified;
  const byMeta = totals.leads === 0 && verified != null && verified.bookings > 0;
  const paid = byMeta
    ? {
        byMeta,
        bookings: verified.bookings,
        spendCents: funnel.spend.metaCents,
        revenueCents: verified.revenueCents ?? 0,
        roas: verified.roas,
      }
    : { byMeta, bookings: 0, spendCents: totals.spendCents, revenueCents: totals.revenueCents, roas: totals.roas };
  // The same bookings by campaign and by ad, under their own Meta ids.
  const metaResults = new Map<string, MetaResults>();
  if (byMeta)
    for (const row of metaAdInsights) {
      if (row.date < panelRangeStart) continue;
      for (const id of [row.campaignId, row.adId]) {
        const sum = metaResults.get(id) ?? NO_RESULTS;
        metaResults.set(id, {
          bookings: sum.bookings + row.schedules,
          revenueCents: sum.revenueCents + row.scheduleValueCents,
        });
      }
    }
  const eachOf = (n: number) => (n > 0 ? Math.round(funnel.spend.metaCents / n) : null);
  const metaDays = websiteDays.filter((day) => day.date >= panelRangeStart && day.adPlatform === "meta");
  const metaAttempts = websiteDays.length ? metaDays.reduce((sum, day) => sum + day.bookingAttempts, 0) : null;

  // Ads' share of everything the Revenue card counts.
  const allRevenueCents = money.revenueCents ?? 0;
  const adRevenueShare =
    allRevenueCents > 0 && paid.revenueCents > 0
      ? Math.min(100, Math.round((paid.revenueCents / allRevenueCents) * 100))
      : null;

  // Spend over the last 30 days against a monthly budget is a fair comparison;
  // 7 or 90 days against a month is not, so the percentage is only stated for
  // the 30-day view. The real figure is shown, overspend included.
  const budgetCents = clients.reduce((sum, client) => sum + client.monthlyAdBudgetCents, 0);
  const budgetComparable = budgetCents > 0 && range === "30";
  const budgetUsedPercent =
    budgetComparable && totals.spendCents ? Math.round((totals.spendCents / budgetCents) * 100) : 0;
  const budgetText = !budgetCents
    ? "No monthly budget set"
    : budgetComparable && metaAdInsights.length
      ? `${budgetUsedPercent}% of ${dollars(budgetCents)} monthly budget`
      : `${dollars(budgetCents)} monthly budget`;

  // Appointments and lead sources for the same range: where the ads sit in
  // the whole picture.
  const activeAppointments = appointments.filter(
    (appointment) => !["CANCELED", "CANCELLED"].includes(appointment.status),
  );
  // The same count as the booking card, so the two never disagree.
  const appointmentsBooked = funnel.confirmed.total;
  const todayKey = new Date(generatedAtTimestamp).toDateString();
  const appointmentsToday = activeAppointments.filter(
    (appointment) => new Date(timestamp(appointment.startsAt)).toDateString() === todayKey,
  ).length;
  const sourceCounts = new Map<string, number>();
  for (const lead of leads) {
    const label = lead.source.trim() || "Unattributed";
    sourceCounts.set(label, (sourceCounts.get(label) ?? 0) + 1);
  }
  const sortedSources = [...sourceCounts.entries()].sort((a, b) => b[1] - a[1]);
  const otherSources = sortedSources.slice(4).reduce((sum, [, n]) => sum + n, 0);
  const sourceEntries: Array<[string, number]> = otherSources
    ? [...sortedSources.slice(0, 4), ["Other sources", otherSources]]
    : sortedSources.slice(0, 4);
  const totalSourceLeads = sourceEntries.reduce((sum, [, n]) => sum + n, 0);
  const sources = sourceEntries.map(([label, n], index) => ({
    label,
    count: n,
    percent: totalSourceLeads ? Math.round((n / totalSourceLeads) * 100) : 0,
    color: SOURCE_COLORS[index % SOURCE_COLORS.length],
  }));

  // Businesses that take appointments get the booking results, whether or
  // not a Meta ad account is connected.
  const takesBookings = appointments.length > 0 || websiteDays.length > 0 || paid.byMeta;
  const bookingResults = takesBookings ? (
    <BookingResults
      funnel={funnel}
      appointments={appointments}
      spendEntries={adSpendEntries}
      rangeStart={panelRangeStart}
      rangeLabel={panelRangeLabel}
      metaAdsConnected={connected}
      hasSquareBookings={appointments.some((appointment) => appointment.source === "square")}
      onOpenConnections={onOpenConnections}
      onOpenWebsites={onOpenWebsites ?? onOpenConnections}
    />
  ) : null;

  const [view, setView] = useState("Campaigns");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("All campaigns");
  const [sort, setSort] = useState("Spend");
  const [spending, setSpending] = useState<string | null>(null);
  const rows = report.campaigns.map((campaign) => {
    const booked = paid.byMeta ? (metaResults.get(campaign.campaignId) ?? NO_RESULTS) : null;
    const value = booked ? bookingValue(booked) : campaign.revenueCents;
    const results = booked ? booked.bookings : campaign.leads;
    const roas = booked ? returnOf(booked.revenueCents, campaign.spendCents) : campaign.roas;
    const perResult = booked
      ? results
        ? Math.round(campaign.spendCents / results)
        : null
      : campaign.costPerLeadCents;
    return { campaign, results, roas, perResult, value };
  });
  const terms = search.trim().toLowerCase().split(/\s+/);
  const visible = rows
    .filter(({ campaign, results, roas }) => {
      if (filter === "No results" && results) return false;
      if (filter === "Below 1x" && (roas == null || roas >= 1)) return false;
      if (filter === "1x or higher" && (roas == null || roas < 1)) return false;
      if (!search.trim()) return true;
      const names = [
        campaign.campaignName,
        campaign.campaignId,
        ...campaign.adsets.flatMap((set) => set.ads.map((ad) => ad.adName)),
      ]
        .join(" ")
        .toLowerCase();
      return terms.every((term) => names.includes(term));
    })
    .sort((a, b) => {
      switch (sort) {
        case "Return":
          return (b.roas ?? -1) - (a.roas ?? -1);
        case "Results":
          return b.results - a.results;
        case "Cost per result":
          return (a.perResult ?? Infinity) - (b.perResult ?? Infinity);
        case "Name":
          return a.campaign.campaignName.localeCompare(b.campaign.campaignName);
        default:
          return b.campaign.spendCents - a.campaign.spendCents;
      }
    });
  const addSpend = canManage && mutate && selectedClientId !== "all";
  const resultCost = paid.byMeta ? (verified?.costPerBookingCents ?? null) : totals.costPerLeadCents;
  if (attributionOpen) return (
    <Attribution key={selectedClientId} appointments={appointments} leads={attributionLeads ?? leads}
      insights={attributionInsights ?? metaAdInsights} clientId={selectedClientId}
      start={panelRangeStart} range={panelRangeLabel} now={Math.max(openedAt, generatedAtTimestamp || 0)}
      meta={hasMetaData ? verified?.bookings ?? null : null} back={() => setAttributionOpen(false)}
      websites={canManage ? onOpenWebsites : undefined} parameters={URL_PARAMETERS} />
  );
  const attributed = paid.byMeta ? (verified?.revenueCents ?? null) : hasMetaData ? totals.revenueCents : null;
  return (
    <div className={`crm-view crm-dashboard-view crm-ads-view ${layout.root}`}>
      <div className={layout.top}>
        <h2>
          Meta Ads{" "}
          <small>
            {rangeLabel}
            {currency && currency !== "USD" ? " · " + currency : ""}
          </small>
        </h2>
        <div className={layout.controls}>
          <button onClick={() => setAttributionOpen(true)}><Route /> Attribution</button>
          <button onClick={onOpenConnections}>
            <Settings2 />
            {connected ? "Settings" : "Connect Meta"}
          </button>
          {addSpend && (
            <button className={layout.primary} onClick={() => setSpending(selectedClientId)}>
              <Plus />
              Add spend
            </button>
          )}
        </div>
      </div>
      {report.disconnected && hasMetaData && (
        <div className={layout.alert} role="status">
          <PlugZap />
          Meta Ads is not connected right now. Figures stop at the last sync.
          <button onClick={onOpenConnections}>Reconnect</button>
        </div>
      )}
      {report.setupState === "missing_url_parameters" && !paid.byMeta && (
        <details className={layout.warning}>
          <summary>
            {plural(report.unattributedLeads, "lead")} without campaign tracking <span>Tracking setup</span>
          </summary>
          <p>Paste these URL parameters into Ads Manager to trace future leads to their campaigns.</p>
          <SnippetBox />
        </details>
      )}
      {!hasMetaData && connected && backfill?.status === "running" ? (
        <div className={layout.alert} role="status">
          <CalendarDays />
          Backfilling history. {backfill.daysDone} of {backfill.daysTotal} days synced.
        </div>
      ) : report.backfillAvailable && !backfillDismissed ? (
        <div className={layout.alert} role="status">
          <CalendarDays />
          Older spend is missing.{" "}
          {report.earliestSpendDate ? "History starts " + shortDate(report.earliestSpendDate) + "." : ""}
          <button onClick={onOpenConnections}>Backfill history</button>
          <button aria-label="Dismiss" onClick={() => setBackfillDismissed(true)}>
            <X />
          </button>
        </div>
      ) : null}
      <section className={layout.overview} aria-label="Meta performance">
        <DailyChart
          key={range}
          points={daily.points}
          byWeek={daily.byWeek}
          byMeta={paid.byMeta}
          totals={totals}
          bookings={paid.bookings}
          known={hasMetaData}
        />
        <aside className={layout.summary}>
          <div>
            <span>Return on ad spend</span>
            <strong className={paid.roas != null && paid.roas < 1 ? layout.low : undefined}>
              {ratio(paid.roas)}
            </strong>
            <small>
              {paid.byMeta
                ? attributed == null
                  ? "Booking prices unavailable"
                  : "Meta-verified bookings"
                : "Campaign-linked won jobs"}
            </small>
          </div>
          <dl>
            <div>
              <dt>{paid.byMeta ? "Booked value" : "Won value"}</dt>
              <dd>{cost(attributed)}</dd>
            </div>
            <div>
              <dt>{paid.byMeta ? "Cost per booking" : "Cost per lead"}</dt>
              <dd>{cost(resultCost)}</dd>
            </div>
            <div>
              <dt>Cost per click</dt>
              <dd>{cost(totals.cpcCents)}</dd>
            </div>
          </dl>
          <div className={layout.budget}>
            <span>{budgetText}</span>
            {budgetComparable && hasMetaData && (
              <span className={`crm-ads-budget${budgetUsedPercent > 100 ? " is-over" : ""}`} aria-hidden="true">
                <span style={{ width: `${Math.min(100, budgetUsedPercent)}%` } as CSSProperties} />
              </span>
            )}
          </div>
        </aside>
      </section>
      <section className={layout.workspace} aria-label="Ad reporting">
        <div className={layout.toolbar}>
          <div className={layout.tabs}>
            {["Campaigns", "Funnel", "Business totals"].map((tab) => (
              <button key={tab} aria-pressed={view === tab} onClick={() => setView(tab)}>
                {tab}
              </button>
            ))}
          </div>
          {view === "Campaigns" && rows.length > 0 && (
            <div className={layout.controls}>
              <label className={layout.search}>
                <Search />
                <input
                  type="search"
                  aria-label="Search campaigns and ads"
                  placeholder="Search campaigns"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>
              <select aria-label="Filter campaigns" value={filter} onChange={(e) => setFilter(e.target.value)}>
                {["All campaigns", "No results", "Below 1x", "1x or higher"].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
              <label className={layout.sort} title={"Sort by " + sort}>
                <ArrowDownUp />
                <select aria-label="Sort campaigns" value={sort} onChange={(e) => setSort(e.target.value)}>
                  {["Spend", "Results", "Cost per result", "Return", "Name"].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </div>
        {view === "Campaigns" ? (
          visible.length ? (
            <table className={layout.table} aria-label="Meta campaigns">
              <thead>
                <tr>
                  <th>Campaign</th>
                  <th>Spend</th>
                  <th>{paid.byMeta ? "Verified bookings" : "Leads"}</th>
                  {!paid.byMeta && (
                    <>
                      <th>Booked jobs</th>
                      <th>Won customers</th>
                    </>
                  )}
                  <th>{paid.byMeta ? "Booked value" : "Won value"}</th>
                  <th>Return</th>
                  <th aria-label="Details" />
                </tr>
              </thead>
              <tbody>
                {visible.map(({ campaign, results, roas, value, perResult }) => {
                  const verdict = returnVerdict(roas);
                  return (
                    <tr
                      key={campaign.campaignId}
                      onClick={() => setSelection({ clientId: selectedClientId, campaignId: campaign.campaignId })}
                    >
                      <td>
                        <button aria-haspopup="dialog">{campaign.campaignName}</button>
                        <small>
                          {count(campaign.impressions)} impressions · {count(campaign.clicks)} clicks
                          {campaign.ctr != null ? " · " + percent(campaign.ctr) + " CTR" : ""}
                        </small>
                      </td>
                      <td data-label="Spend">{dollars(campaign.spendCents)}</td>
                      <td data-label={paid.byMeta ? "Verified bookings" : "Leads"}>
                        {count(results)}
                        <small>{perResult == null ? "—" : cost(perResult) + " each"}</small>
                      </td>
                      {!paid.byMeta && (
                        <>
                          <td data-label="Booked jobs">
                            {count(campaign.booked)}
                            <small>
                              {campaign.costPerBookedCents == null
                                ? "—"
                                : cost(campaign.costPerBookedCents) + " each"}
                            </small>
                          </td>
                          <td data-label="Won customers">
                            {count(campaign.won)}
                            <small>
                              {campaign.costPerWonCents == null ? "—" : cost(campaign.costPerWonCents) + " each"}
                            </small>
                          </td>
                        </>
                      )}
                      <td data-label={paid.byMeta ? "Booked value" : "Won value"}>{cost(value)}</td>
                      <td
                        data-label="Return"
                        title={verdict.label}
                        className={verdict.tone === "red" ? layout.low : undefined}
                      >
                        <b>{ratio(roas)}</b>
                        <span className="sr-only">, {verdict.label}</span>
                        {campaign.campaignId === bestCampaignId && <small>Best return</small>}
                      </td>
                      <td aria-hidden="true">
                        <ChevronRight />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <div className={layout.empty}>
              <Megaphone />
              <b>{rows.length ? "No matches" : hasMetaData ? "No campaigns in this range" : "No campaigns yet"}</b>
              <span>
                {rows.length
                  ? "Try another campaign name or filter."
                  : connected
                    ? "Try a wider date range or check your sync."
                    : "Connect Meta to see spend and results by campaign."}
              </span>
              {rows.length ? (
                <button
                  onClick={() => {
                    setFilter("All campaigns");
                    setSearch("");
                  }}
                >
                  Clear filters
                </button>
              ) : (
                <button onClick={onOpenConnections}>{connected ? "Check sync" : "Connect Meta"}</button>
              )}
            </div>
          )
        ) : view === "Funnel" ? (
          <div className={layout.funnel}>
            <section className="crm-panel crm-ads-journey">
              <header>
                <div className="crm-dashboard-widget-heading">
                  <Route aria-hidden="true" />
                  <h3>{paid.byMeta ? "From ad to booking" : "From ad to customer"}</h3>
                </div>
              </header>
              {paid.byMeta ? (
                // Bookings go through the calendar, so the path follows the visitor
                // there. Meta counts the bookings; the rest is ad clicks and visits.
                <ol>
                  <JourneyStep label="saw your ads" value={totals.impressions} />
                  <JourneyStep
                    label="clicked"
                    value={totals.clicks}
                    rate={percent(totals.ctr)}
                    each={totals.cpcCents}
                  />
                  <JourneyStep
                    label="opened your website"
                    value={funnel.metaLandingPageViews}
                    rate={share(funnel.metaLandingPageViews, totals.clicks)}
                    each={eachOf(funnel.metaLandingPageViews)}
                  />
                  <JourneyStep
                    label="started booking"
                    value={metaAttempts}
                    rate={share(metaAttempts ?? 0, funnel.metaLandingPageViews)}
                    each={eachOf(metaAttempts ?? 0)}
                  />
                  <JourneyStep
                    label="booked"
                    value={paid.bookings}
                    rate={share(paid.bookings, metaAttempts ?? 0)}
                    each={eachOf(paid.bookings)}
                  />
                </ol>
              ) : (
                <ol>
                  <JourneyStep label="saw your ads" value={hasMetaData ? totals.impressions : null} />
                  <JourneyStep
                    label="clicked"
                    value={hasMetaData ? totals.clicks : null}
                    rate={percent(totals.ctr)}
                    each={totals.cpcCents}
                  />
                  <JourneyStep
                    label="became leads"
                    value={hasMetaData ? totals.leads : null}
                    rate={share(totals.leads, totals.clicks)}
                    each={totals.costPerLeadCents}
                  />
                  <JourneyStep
                    label="booked a job"
                    value={hasMetaData ? totals.booked : null}
                    rate={share(totals.booked, totals.leads)}
                    each={totals.costPerBookedCents}
                  />
                  <JourneyStep
                    label="became customers"
                    value={hasMetaData ? totals.won : null}
                    rate={share(totals.won, totals.booked)}
                    each={totals.costPerWonCents}
                  />
                </ol>
              )}
              {!paid.byMeta && report.unattributedLeads ? (
                <p className="crm-ads-footnote">
                  {plural(report.unattributedLeads, "other lead")}{" "}
                  {report.unattributedLeads === 1 ? "has" : "have"} no matching Meta campaign.
                </p>
              ) : null}
            </section>

            {bookingResults}
          </div>
        ) : (
          <div className={layout.business}>
            <RevenueOverview data={money} rangeLabel={panelRangeLabel} spendNote={spendNote} />
            <section className="crm-panel crm-ads-glance">
              <header>
                <div className="crm-dashboard-widget-heading">
                  <Layers aria-hidden="true" />
                  <h3>Acquisition sources</h3>
                </div>
              </header>
              <div className="crm-ads-glance-body">
                <div className="crm-ads-glance-stat">
                  <span>Ads&apos; share of revenue</span>
                  <strong>{adRevenueShare == null ? "—" : `${adRevenueShare}%`}</strong>
                  <small>
                    {adRevenueShare == null
                      ? attributed == null
                        ? "Ad value unavailable"
                        : allRevenueCents > 0
                          ? "None traced to an ad yet"
                          : "No revenue in this range"
                      : `${dollars(paid.revenueCents)} of ${dollars(allRevenueCents)}`}
                  </small>
                </div>
                <div className="crm-ads-glance-stat">
                  <span>Appointments booked</span>
                  <strong>{count(appointmentsBooked)}</strong>
                  <small>
                    {appointmentsBooked
                      ? appointmentsToday
                        ? `${appointmentsToday} today`
                        : "None today"
                      : "No appointments booked"}
                  </small>
                </div>
                <div className="crm-ads-sources">
                  <span>
                    {totalSourceLeads === 1
                      ? "Where your 1 lead came from"
                      : `Where all ${plural(totalSourceLeads, "lead")} came from`}
                  </span>
                  {sources.length ? (
                    <>
                      <span
                        className="crm-ads-sources-bar"
                        role="img"
                        aria-label={sources.map((s) => `${s.label} ${s.percent}%`).join(", ")}
                      >
                        {sources.map((source) => (
                          <span
                            key={source.label}
                            style={
                              {
                                width: `${(source.count / totalSourceLeads) * 100}%`,
                                background: source.color,
                              } as CSSProperties
                            }
                          />
                        ))}
                      </span>
                      <ul>
                        {sources.map((source) => (
                          <li key={source.label}>
                            <i style={{ background: source.color }} aria-hidden="true" />
                            <span>{source.label}</span>
                            <strong>{source.percent}%</strong>
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : (
                    <small>No lead source data yet</small>
                  )}
                </div>
              </div>
            </section>
          </div>
        )}
      </section>
      {spending === selectedClientId && addSpend && (
        <SpendEditor
          key={selectedClientId}
          selectedClientId={selectedClientId}
          spendEntries={adSpendEntries}
          rangeStart={panelRangeStart}
          mutate={mutate}
          onClose={() => setSpending(null)}
        />
      )}
      {openCampaign ? (
        <CampaignDrawer
          campaign={openCampaign}
          metaResults={paid.byMeta ? metaResults : undefined}
          leads={leadsByCampaign.get(openCampaign.campaignId) ?? []}
          onOpenLead={onOpenLead}
          onClose={() => setSelection(null)}
        />
      ) : null}
    </div>
  );
}
