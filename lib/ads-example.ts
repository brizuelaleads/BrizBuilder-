// Made-up figures for "See an example" on the Ads tab. They are built in the
// browser when someone asks for them, never saved, never sent anywhere, and
// never mixed with a business's own numbers: the example replaces the whole
// tab, under a banner that says so.

const DAY_MS = 86_400_000;
const DAYS = 31;
const CLIENT = "example";
const PRICE_CENTS = 10_000;

const ADS = [
  { campaign: 1, ad: 1, name: "Before and after photo", spend: 20_400, seen: 16_400, clicks: 480, landed: 410, leads: 18, booked: 15 },
  { campaign: 1, ad: 2, name: "Studio video", spend: 11_600, seen: 9_800, clicks: 260, landed: 215, leads: 10, booked: 7 },
  { campaign: 2, ad: 3, name: "Open times this week", spend: 18_000, seen: 14_800, clicks: 410, landed: 355, leads: 13, booked: 10 },
];
const CAMPAIGNS: Record<number, string> = { 1: "Example: New client offer", 2: "Example: Book this week" };
const OTHER_SOURCES = [
  { source: "Google", leads: 18, won: 13 },
  { source: "Instagram", leads: 12, won: 8 },
  { source: "Referral", leads: 10, won: 7 },
];
const CANCELED = 4;

/** Splits a whole number over the days unevenly, adding back up to it exactly. */
function spread(total: number, seed: number) {
  const weights = Array.from({ length: DAYS }, (_, day) => 1 + 0.45 * Math.sin(day * 1.7 + seed) + 0.25 * Math.sin(day * 0.9));
  const sum = weights.reduce((a, b) => a + b, 0);
  let running = 0;
  let given = 0;
  return weights.map((weight) => {
    running += weight;
    const upTo = Math.round((running / sum) * total);
    const part = upTo - given;
    given = upTo;
    return part;
  });
}

/** The day each of `total` things happened on, as day numbers. */
function daysOf(total: number, seed: number) {
  return spread(total, seed).flatMap((n, day) => Array.from({ length: n }, () => day));
}

export function buildAdsExample(now: number) {
  const dayKey = (day: number) => new Date(now - (DAYS - 1 - day) * DAY_MS).toISOString().slice(0, 10);
  const at = (day: number) => new Date(now - (DAYS - 1 - day) * DAY_MS).toISOString();

  const insights = ADS.flatMap((ad) => {
    const spend = spread(ad.spend, ad.ad);
    const seen = spread(ad.seen, ad.ad);
    const clicks = spread(ad.clicks, ad.ad);
    const landed = spread(ad.landed, ad.ad);
    const booked = spread(ad.booked, ad.ad);
    return spend.map((spendCents, day) => ({
      clientId: CLIENT,
      date: dayKey(day),
      campaignId: `example-campaign-${ad.campaign}`,
      campaignName: CAMPAIGNS[ad.campaign],
      adsetId: `example-adset-${ad.campaign}`,
      adId: `example-ad-${ad.ad}`,
      adName: ad.name,
      spendCents,
      impressions: seen[day],
      clicks: clicks[day],
      landingPageViews: landed[day],
      schedules: booked[day],
      scheduleValueCents: booked[day] * PRICE_CENTS,
    }));
  });

  let person = 0;
  const lead = (day: number, source: string, won: boolean, ad?: (typeof ADS)[number]) => {
    person += 1;
    return {
      id: `example-lead-${person}`, clientId: CLIENT, clientName: "Example", contactId: `example-contact-${person}`,
      firstName: "Sample", lastName: `customer ${person}`, phone: null, email: null, address: null, city: null,
      state: null, zip: null, stageId: "example", stageName: won ? "Won" : "Contacted", stageColor: "#9ca3af",
      serviceRequested: "Appointment", message: "", source, campaign: ad ? CAMPAIGNS[ad.campaign] : null,
      metaCampaignId: ad ? `example-campaign-${ad.campaign}` : null,
      metaAdsetId: ad ? `example-adset-${ad.campaign}` : null,
      metaAdId: ad ? `example-ad-${ad.ad}` : null,
      status: won ? "WON" : "CONTACTED", assignedUser: null, estimatedValueCents: PRICE_CENTS,
      finalRevenueCents: won ? PRICE_CENTS : 0, appointmentDate: null, appointmentStatus: won ? "completed" : "none",
      appointmentStart: null, appointmentEnd: null, appointmentTimeZone: null, leadScore: 0, tags: [] as string[],
      consentStatus: "unknown", lostReason: null, lastContactedAt: null, firstContactedAt: null, nextFollowUpAt: null,
      createdAt: at(day), updatedAt: at(day),
    };
  };
  const leads = [
    ...ADS.flatMap((ad) => daysOf(ad.leads, ad.ad).map((day, i) => lead(day, "Meta Ads", i < ad.booked, ad))),
    ...OTHER_SOURCES.flatMap((row, n) => daysOf(row.leads, n + 5).map((day, i) => lead(day, row.source, i < row.won))),
  ];

  const appointment = (day: number, n: number, status: string) => ({
    source: "square" as const, bookedAt: at(day), valueCents: PRICE_CENTS,
    metaStatus: status === "CONFIRMED" ? ("sent" as const) : null,
    id: `example-appointment-${status}-${n}`, clientId: CLIENT, clientName: "Example", leadId: null,
    contactId: `example-contact-${n}`, contactName: "Sample customer", assignedEmployee: null, serviceType: "Appointment",
    startsAt: new Date(now - (DAYS - 4 - day) * DAY_MS).toISOString(),
    endsAt: new Date(now - (DAYS - 4 - day) * DAY_MS + 3_600_000).toISOString(),
    address: null, notes: "", status,
  });
  const appointments = [
    ...daysOf(72, 3).map((day, n) => appointment(day, n, "CONFIRMED")),
    ...daysOf(CANCELED, 8).map((day, n) => appointment(day, n, "CANCELED")),
  ];

  const fromAds = { visitors: spread(980, 1), attempts: spread(88, 1) };
  const others = { visitors: spread(1_420, 6), attempts: spread(98, 6) };
  const websiteDays = [["meta", fromAds] as const, ["none", others] as const].flatMap(([adPlatform, counts]) =>
    counts.visitors.map((visitors, day) => ({
      clientId: CLIENT, date: dayKey(day), adPlatform, visitors, bookingAttempts: counts.attempts[day],
    })),
  );

  return { insights, leads, appointments, websiteDays, generatedAt: new Date(now).toISOString(), monthlyAdBudgetCents: 60_000 };
}
