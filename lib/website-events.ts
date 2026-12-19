// The website snippet's tiny vocabulary: a visit, or a click on a booking
// link, from an anonymous browser-made visitor id, tagged with the paid source
// the visitor arrived from. Nothing else is accepted or stored.

export const WEBSITE_EVENT_TYPES = ["page_view", "booking_click"] as const;
export const AD_PLATFORMS = ["meta", "google", "tiktok", "microsoft", "other"] as const;

export type WebsiteEventType = (typeof WEBSITE_EVENT_TYPES)[number];
export type AdPlatform = (typeof AD_PLATFORMS)[number];

export type WebsiteEvent = {
  type: WebsiteEventType;
  visitorId: string;
  adPlatform: AdPlatform | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function parseWebsiteEvent(raw: unknown): WebsiteEvent | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const input = raw as Record<string, unknown>;
  const type = WEBSITE_EVENT_TYPES.find((value) => value === input.t);
  const visitorId = typeof input.v === "string" && UUID.test(input.v) ? input.v.toLowerCase() : null;
  if (!type || !visitorId) return null;
  if (input.p != null && !AD_PLATFORMS.some((value) => value === input.p)) return null;
  return {
    type,
    visitorId,
    adPlatform: (AD_PLATFORMS.find((value) => value === input.p) ?? null),
  };
}

/** The tag a business pastes into every page of its website. */
export function visitTrackingSnippet(baseUrl: string, websiteId: string) {
  return `<script src="${baseUrl}/bb-visits.js" data-site="${websiteId}" data-endpoint="${baseUrl}/api/website-events/${websiteId}" defer></script>`;
}
