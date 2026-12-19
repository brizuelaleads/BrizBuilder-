import type { CrmAppointment, CrmLead, CrmMetaAdInsight } from "../../../db/crm";
import type { SquareWorkspace } from "../../../db/supabase-square";

const day = 86_400_000;
export const studio = "val-studio-demo";
const name = "Val’s Studio";
const campaigns = [
  ["123450", "678900", "New client offer", "First visit"],
  ["123451", "678901", "Studio color", "Winter balayage"],
];

// Dates relative to last Monday. Prices are fictional service values in cents.
const journeys = [
  ["Jessica", "Lane", "Signature haircut", 0, 2, 0, 8500, 45],
  ["Maria", "Rivera", "Full highlights", 4, 5, 0, 22000, 120],
  ["Ashley", "Reed", "Color refresh", 3, 4, -7, 14500, 60],
  ["Jennifer", "Kim", "Blowout", 1, 1, null, 5000, 30],
  ["Sarah", "Bennett", "Hair treatment", 5, 3, null, 9500, 60],
  ["Emily", "Cruz", "Balayage", 2, 0, 0, 26500, 150],
] as const;

export function studioData(now: number) {
  const monday = new Date(now);
  monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7 - 7);
  monday.setUTCHours(15, 0, 0, 0);
  const iso = (ms: number) => new Date(ms).toISOString();
  const leads: CrmLead[] = journeys.map(([firstName, lastName, serviceRequested, days, hours, clickDay, amount, minutes], i) => {
    const booked = +monday + days * day + hours * 3600000;
    const createdAt = iso(booked - 600000);
    const [campaign, ad] = campaigns[i % 2];
    const start = now + (i + 1) * day;
    return {
      id: "lead" + i, clientId: studio, clientName: name, contactId: "contact" + i, firstName, lastName,
      email: firstName.toLowerCase() + "@example.com", phone: null, address: null, city: null, state: null, zip: null,
      stageId: "booked", stageName: "Appointment booked", stageColor: "#655ad9", serviceRequested,
      message: "", source: clickDay !== null ? "Website" : i === 4 ? "Google organic" : "Square",
      status: "APPOINTMENT_BOOKED", createdAt, updatedAt: iso(booked), firstContactedAt: createdAt,
      campaign: null, metaCampaignId: clickDay === null ? null : campaign, metaAdId: clickDay === null ? null : ad,
      metaAdsetId: null, leadScore: 85, tags: ["Demo"], estimatedValueCents: amount, finalRevenueCents: 0,
      appointmentDate: iso(start), appointmentStatus: "confirmed", appointmentStart: iso(start),
      appointmentEnd: iso(start + minutes * 60000), appointmentTimeZone: "America/Chicago",
      consentStatus: "unknown", assignedUser: null, lostReason: null, lastContactedAt: null, nextFollowUpAt: null,
      bookingTouch: {
        click: clickDay === null ? undefined : { at: +monday + clickDay * day, campaign, ad },
        google: i >= 4 ? { at: booked - 1800000, organic: true } : undefined,
      },
    };
  });
  const appointments: CrmAppointment[] = leads.map((lead, i) => ({
    id: "square:demo" + i, clientId: studio, clientName: name, source: "square", leadId: lead.id,
    contactId: lead.contactId, contactName: lead.firstName + " " + lead.lastName, serviceType: lead.serviceRequested,
    status: "CONFIRMED", bookedAt: lead.updatedAt, startsAt: lead.appointmentStart!, endsAt: lead.appointmentEnd!,
    valueCents: lead.estimatedValueCents, valueCurrency: "USD", metaStatus: "sent", notes: "", address: null, assignedEmployee: null,
  }));
  const insights: CrmMetaAdInsight[] = campaigns.flatMap(([campaignId, adId, campaignName, adName], j) =>
    Array.from({ length: 28 }, (_, i) => ({
      clientId: studio, campaignId, adId, campaignName, adName, adsetId: "88888" + j,
      date: iso(now - i * day).slice(0, 10), impressions: 180 + i * 3, clicks: 4 + i % 5,
      landingPageViews: 3 + i % 5, spendCents: 450 + i * 3 + j * 50, schedules: [3, 6].includes(i) ? 1 : 0,
      scheduleValueCents: [3, 6].includes(i) ? [8500, 22000][j] : 0,
    })));
  const square: SquareWorkspace = {
    scope: "client", configured: true, missingSettings: [], environment: "sandbox", webhookReady: false,
    canConnect: false, canInvoice: false, canEditServices: false, lastMessage: null,
    connection: { merchantName: name, environment: "sandbox", currency: "USD", status: "connected",
      locationName: "Austin", connectedAt: iso(now - 45 * day), lastError: null, lastCheckedAt: iso(now) },
    bookings: { counts: { confirmed: 6, missed: 0, cancelled: 0, pending: 0, failed: 0 }, locationName: "Austin",
      since: iso(now - 45 * day), pricesReadable: true, metaSharing: true, lastChecked: iso(now), paused: false, issue: null },
    invoices: [], recipients: [], readyToInvoice: [], savedItems: [], recurringPlans: [],
    totals: { outstandingCents: 0, overdueCents: 0, paidLast30DaysCents: 0 },
  };
  return { leads, appointments, insights, square };
}
