import { linkAppointmentRows, appointmentDetailsPatch, appointmentTimePatch, projectLeadAppointment, leadCorrectionPatch, manualProvenance } from "../lib/lead-corrections";
import type { ChatGPTUser } from "../app/chatgpt-auth";
import { MAIN_ADMIN_EMAIL } from "../app/auth-config";
import { getSupabaseAdminClient } from "../lib/supabase/server";
import { squareEnvironment } from "../lib/square";
import {
  createInviteTokenAndSendEmail,
  ensureSupabaseInviteProfile,
  requestPasswordResetEmail,
  sendNewTeamMemberAlertIfPractical,
  sendPasswordChangedAlert,
} from "../lib/system-auth";
import { getAiConnectorRuntime } from "../lib/ai-connector/config";
import {
  buildGoogleAuthorizationUrl,
  decryptGoogleSecret,
  encryptGoogleSecret,
  exchangeGoogleAuthorizationCode,
  getGoogleBusinessRuntimeStatus,
  listGoogleBusinessReviews,
  listGoogleBusinessLocations,
  deleteGoogleBusinessReviewReply,
  getGoogleBusinessListing,
  updateGoogleBusinessListing,
  getGoogleBusinessPerformance,
  searchGoogleBusinessCategories,
  parseGoogleLocationUpdate,
  updateGoogleBusinessLocation,
  uploadGoogleBusinessMedia,
  deleteGoogleBusinessMedia,
  refreshGoogleAccessToken,
  updateGoogleBusinessReviewReply,
  type GoogleBusinessLocation,
} from "../lib/google-business";
import { verifyGoogleCalendarAccess } from "../lib/google-calendar";
import { googleCalendarAuthorizationScopes, hasGoogleCalendarScope, shouldUseOwnedGoogleCalendarScope } from "../lib/google-calendar-scopes";
import { readRuntimeValue } from "../lib/supabase/env";
import { disconnectStoredGoogleAccess } from "../lib/google-disconnect-store";
import {
  GOOGLE_CALENDAR_APPOINTMENT_FIELDS,
  googleCalendarAppointmentFromRow,
  syncGoogleCalendarWithLead,
  syncLeadStatusToGoogleCalendar,
  syncStoredAppointmentToGoogleCalendar,
} from "../lib/google-calendar-store";
import {
  assertCallRailAccountId,
  assertCallRailCompanyId,
  encryptCallRailSecret,
  ensureCallRailWebhookIntegration,
  getCallRailAccount,
  getCallRailCompany,
  getCallRailRuntimeStatus,
  getCallRailWebhookBaseUrl,
  listCallRailAccounts,
  getCallRailCall,
  getCallRailRecording,
  listCallRailCompanies,
  restoreCallRailWebhookIntegration,
  signDniCredential,
  type CallRailAccount,
  type CallRailCompany,
} from "../lib/callrail";
import {
  checkCallRailConnection,
  loadCallRailApiAccess,
  purgeAbandonedCallRailSetup,
  removeCallRailWebhooksForClient,
} from "../lib/callrail-store";
import {
  buildCallRailWebhookUrls,
  createCallRailWebhookPathId,
  isCallRailWebhookPathId,
} from "../lib/callrail-webhook";
import {
  callRailIngestionFlags,
  isSingleAffectedRow,
} from "../lib/callrail-ingestion-state";
import { reconcileCallRailIngestion } from "../lib/callrail-ingestion";
import { answeredFromCallStatus } from "../lib/call-attention";
import {
  DNI_EXCHANGE_PARAM,
  DNI_EXCHANGE_TTL_MS,
  isCallRailScriptUrl,
} from "../lib/callrail-dni";
import { buildAppLink } from "../lib/system-tokens";
import {
  encryptMetaSecret,
  getMetaConversionsRuntimeStatus,
  normalizeAttribution,
  verifyMetaDataset,
} from "../lib/meta-conversions";
import { dispatchMetaConversion } from "../lib/meta-conversions-store";
import {
  getMetaAdsRuntimeStatus,
  listMetaAdAccounts,
  normalizeAdAccountId,
  verifyMetaAdAccount,
} from "../lib/meta-ads";
import { syncMetaAdsForClient } from "../lib/meta-ads-sync";
import {
  advanceMetaAdsBackfill,
  cancelMetaAdsBackfill,
  startMetaAdsBackfill,
} from "../lib/meta-ads-backfill";
import { readBookingTouch } from "../lib/booking-attribution";
import {
  metaAdIdFromAttribution,
  metaAdsetIdFromAttribution,
  metaCampaignIdFromAttribution,
} from "../lib/meta-ads-ids";
import {
  resolveWonValueCents,
  wonValueCustomData,
} from "../lib/meta-conversion-value";
import { formatMetaErrorDetail } from "../lib/meta-redaction";
import {
  buildTwilioConnectUrl,
  checkTwilioConnectedAccount,
  configureTwilioNumber,
  getTwilioConnectStatus,
  getTwilioRuntimeStatus,
  getTwilioVisibleBalance,
  listTwilioNumbers,
  purchaseTwilioNumber,
  renderMessageTemplate,
  searchTwilioNumbers,
  sendTwilioMessage,
  TwilioMessageDeliveryUnknownError,
} from "../lib/twilio";
import {
  buildStripeConnectUrl,
  checkStripeConnectedAccount,
  createStripeAccountSession,
  deauthorizeStripeAccount,
  exchangeStripeConnectCode,
  getStripeConnectStatus,
  getStripeRuntimeStatus,
  type StripeWebhookEvent,
} from "../lib/stripe";
import {
  executeWorkflow,
  runPublishedWorkflowsForEvent,
  validateWorkflowGraph,
  type WorkflowGraph,
} from "../lib/workflow-engine";
import type {
  CrmAction,
  CrmAppointment,
  CrmAuditLog,
  CrmBootstrap,
  CrmCall,
  CrmClient,
  CrmCompany,
  CrmContact,
  CrmFeatureFlag,
  CrmLead,
  CrmNote,
  CrmPermission,
  CrmRole,
  CrmStage,
  CrmTask,
  CrmWebsite,
  CrmPhoneConfig,
  CrmPhoneCall,
  CrmPhoneNumber,
  CrmConversation,
  CrmMessage,
  CrmAutomationRule,
  CrmAutomationRun,
  CrmProviderConnection,
  CrmMetaAdInsight,
  CrmMetaAdsBackfill,
  CrmAiAuthorization,
  CrmAiActivity,
  CrmWorkflow,
  CrmWorkflowRun,
  CrmGoogleProfile,
  CrmReviewRequest,
  CrmReviewSettings,
  CrmSquareStatus,
  CrmTeamMember,
  CrmTheme,
} from "./crm";
import { CRM_THEMES } from "./crm";
import { DEFAULT_CRM_BACKDROP, DEFAULT_CRM_BACKDROP_BLUR, isCrmBackdrop, isCrmBackdropBlur, type CrmBackdrop, type CrmBackdropBlur } from "./theme";
import type { TenantBranding } from "./branding";
import { resolveBranding } from "./branding";
import { saveClientBranding } from "./supabase-branding";
import { subscriptionCountForEmail } from "./supabase-push";
import { hostBasedRoutingEnabled, tenantRootDomains } from "../lib/tenant-host";
import { placeOutboundCall } from "../lib/outbound-calls";
import {
  dispatchPushEvent,
  maybeNotifyHotLead,
  newLeadEvent,
  pushConfigured,
  vapidPublicKey,
} from "../lib/push-notifications";

type TenantContext = {
  organizationId: string;
  organizationName: string;
  email: string;
  name: string;
  role: CrmRole;
  clientId: string | null;
  accessibleClientIds: string[] | null;
};

export type SupabaseTenantContext = TenantContext;

// Supabase relation payloads are dynamic until generated database types are added.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRecord = Record<string, any>;

const ORGANIZATION_ID = "00000000-0000-4000-8000-000000000001";
const ORGANIZATION_NAME = "LB Marketing";
const PIPELINE_ID = "00000000-0000-4000-8000-000000000101";

const STAGES = [
  {
    id: "00000000-0000-4000-8000-000000000201",
    name: "New",
    slug: "new",
    color: "#60a5fa",
    position: 1,
    is_won: false,
    is_lost: false,
  },
  {
    id: "00000000-0000-4000-8000-000000000202",
    name: "Attempting Contact",
    slug: "attempting-contact",
    color: "#818cf8",
    position: 2,
    is_won: false,
    is_lost: false,
  },
  {
    id: "00000000-0000-4000-8000-000000000203",
    name: "Contacted",
    slug: "contacted",
    color: "#f59e0b",
    position: 3,
    is_won: false,
    is_lost: false,
  },
  {
    id: "00000000-0000-4000-8000-000000000204",
    name: "Qualified",
    slug: "qualified",
    color: "#a855f7",
    position: 4,
    is_won: false,
    is_lost: false,
  },
  {
    id: "00000000-0000-4000-8000-000000000205",
    name: "Appointment Booked",
    slug: "appointment-booked",
    color: "#06b6d4",
    position: 5,
    is_won: false,
    is_lost: false,
  },
  {
    id: "00000000-0000-4000-8000-000000000206",
    name: "Estimate Sent",
    slug: "estimate-sent",
    color: "#22c55e",
    position: 6,
    is_won: false,
    is_lost: false,
  },
  {
    id: "00000000-0000-4000-8000-000000000207",
    name: "Won",
    slug: "won",
    color: "#16a34a",
    position: 7,
    is_won: true,
    is_lost: false,
  },
  {
    id: "00000000-0000-4000-8000-000000000208",
    name: "Lost",
    slug: "lost",
    color: "#ef4444",
    position: 8,
    is_won: false,
    is_lost: true,
  },
];

const fullAccessPermissions: CrmPermission[] = [
  "clients.manage",
  "clients.delete",
  "contacts.write",
  "contacts.import",
  "companies.write",
  "opportunities.write",
  "tasks.write",
  "appointments.write",
  "calendar.connect",
  "websites.manage",
  "call_tracking.manage",
  "profiles.manage",
  "profiles.connect",
  "reviews.read",
  "reviews.reply",
  "reviews.request",
  "reviews.settings.manage",
  "phone_system.manage",
  "billing.read_shared",
  "payments.manage",
  "messages.write",
  "social.plan",
  "social.review",
  "automations.manage",
  "ai_connector.manage",
  "custom_data.manage",
  "team.manage",
  "audit.read",
  "feature_flags.manage",
  "reports.read",
];

const lbAdminPermissions: CrmPermission[] = [
  "clients.manage",
  "contacts.write",
  "contacts.import",
  "companies.write",
  "opportunities.write",
  "tasks.write",
  "appointments.write",
  "calendar.connect",
  "websites.manage",
  "call_tracking.manage",
  "profiles.manage",
  "profiles.connect",
  "reviews.read",
  "reviews.reply",
  "reviews.request",
  "reviews.settings.manage",
  "messages.write",
  "social.plan",
  "social.review",
  "automations.manage",
  "audit.read",
  "reports.read",
];

const lbTeamMemberPermissions: CrmPermission[] = [
  "contacts.write",
  "contacts.import",
  "companies.write",
  "opportunities.write",
  "tasks.write",
  "appointments.write",
  "messages.write",
  "social.plan",
];

const rolePermissions: Record<CrmRole, CrmPermission[]> = {
  LB_OWNER: fullAccessPermissions,
  LB_ADMIN: lbAdminPermissions,
  LB_TEAM_MEMBER: lbTeamMemberPermissions,
  SUPER_ADMIN: fullAccessPermissions,
  AGENCY_OWNER: fullAccessPermissions,
  AGENCY_ADMIN: lbAdminPermissions,
  AGENCY_MEMBER: lbTeamMemberPermissions,
  CLIENT_OWNER: [
    // Their own Google listing, linked from Onboarding. Running it stays with
    // profiles.manage, which is the agency's.
    "profiles.connect",
    "contacts.write",
    "contacts.import",
    "companies.write",
    "opportunities.write",
    "tasks.write",
    "appointments.write",
    "calendar.connect",
    "websites.manage",
    "call_tracking.manage",
    "reviews.read",
    "reviews.reply",
    "reviews.request",
    "reviews.settings.manage",
    "messages.write",
    "social.plan",
    "social.review",
    "team.manage",
  ],
  CLIENT_MANAGER: [
    "contacts.write",
    "contacts.import",
    "companies.write",
    "opportunities.write",
    "tasks.write",
    "appointments.write",
    "calendar.connect",
    "websites.manage",
    "reviews.read",
    "reviews.reply",
    "reviews.request",
    "reviews.settings.manage",
    "messages.write",
    "social.plan",
    "social.review",
  ],
  CLIENT_EMPLOYEE: [
    "contacts.write",
    "companies.write",
    "opportunities.write",
    "tasks.write",
    "appointments.write",
    "reviews.read",
    "messages.write",
  ],
};

// Minimum bar for a password anyone can actually be handed. Kept simple and
// length-led rather than composition rules, which push people toward
// predictable substitutions.
const MIN_PASSWORD_LENGTH = 12;

function assertUsablePassword(password: string) {
  if (password.length < MIN_PASSWORD_LENGTH)
    throw new Error(
      `Use at least ${MIN_PASSWORD_LENGTH} characters for the password.`,
    );
  if (password.length > 200) throw new Error("That password is too long.");
  if (!/\S/.test(password)) throw new Error("Enter a real password.");
}

// Roles an agency admin may grant through the invite UI. SUPER_ADMIN and
// AGENCY_OWNER are deliberately excluded so an invite can never escalate
// someone past the person sending it.
const INVITABLE_ROLES: readonly CrmRole[] = [
  "LB_ADMIN",
  "LB_TEAM_MEMBER",
  "CLIENT_OWNER",
  "CLIENT_MANAGER",
  "CLIENT_EMPLOYEE",
];

function supabase() {
  return getSupabaseAdminClient();
}

function googleProfileRuntime() {
  return {
    configured: getGoogleBusinessRuntimeStatus().ready,
  };
}

function nullable(value: unknown): string | null {
  return value === null || value === undefined || value === ""
    ? null
    : String(value);
}

function requireText(value: unknown, label: string, max = 200): string {
  if (typeof value !== "string" || !value.trim())
    throw new Error(`${label} is required.`);
  return value.trim().slice(0, max);
}

function optionalText(value: unknown, max = 500): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  return value.trim().slice(0, max);
}

// Non-secret CallRail connection state for the Connections card. Everything
// here is safe to return to an authenticated tenant user; the API key lives
// only in callrail_credentials and never reaches this object.
//
// setupStatus distinguishes "connected but no company chosen yet" from a
// working connection, so a half-finished setup reads as a next step rather
// than as a failure.
// How far back a person-triggered recovery looks by default, and the most
// it will accept. Wide enough to reach a call the schedule missed while a
// fix was being written; not so wide that one press walks a year of calls.
const DEFAULT_CALLRAIL_RECOVERY_DAYS = 1;
const MAX_CALLRAIL_RECOVERY_DAYS = 30;
// One press asks CallRail about at most this many calls. High enough to
// cover a trial account outright, low enough that it cannot become a
// long unattended walk of somebody's whole history.
const MAX_CALLRAIL_MEDIA_REFRESH = 200;

function callRailPublicConfig(
  account: CallRailAccount | null,
  company: CallRailCompany | null,
  ingestion: {
    enabled?: boolean;
    configured?: boolean;
    events?: string[];
  } = {},
) {
  return {
    setupStatus: !account ? "needs_account" : !company ? "needs_company" : "ready",
    accountId: account?.id ?? null,
    accountName: account?.name ?? null,
    // Recorded now because HIPAA accounts return expiring recording URLs that
    // must never be stored, and the recording work needs to know before it
    // starts rather than after.
    hipaaAccount: account?.hipaaAccount ?? null,
    companyId: company?.id ?? null,
    companyName: company?.name ?? null,
    companyTimeZone: company?.timeZone ?? null,
    dniActive: company?.dniActive ?? null,
    // Stored so the install snippet can be generated without another API call,
    // and so it survives for the Websites module after setup is finished.
    scriptUrl: company?.scriptUrl ?? null,
    // CallScribe being switched on for a company is not the same claim as the
    // subscription permitting transcript retrieval through the API. The field
    // name says what the flag actually proves so no consumer can overstate it.
    callScribeEnabled: company?.callScribeEnabled ?? null,
    callIngestionEnabled: ingestion.enabled === true,
    callIngestionConfigured: ingestion.configured === true,
    // Off while still configured is the stranded-cleanup state. Named
    // here rather than left for each reader to infer, because the card
    // offers a different action in it.
    callIngestionCleanupPending:
      ingestion.enabled !== true && ingestion.configured === true,
    callIngestionEvents: ingestion.events ?? [],
  };
}

// Cleanup for a setup that was started and never finished.
//
// Takes the client the caller has already been authorized for, never
// context.clientId and never the whole organization: `call_tracking.manage` is
// held by client owners, so a sweep with organization reach would let one
// business delete another's row and appear in its audit trail. The audit entry
// names only the client actually cleaned up.
//
// Called from the CallRail actions so it happens without a scheduler. An
// organization-wide sweep, for clients nobody ever revisits, belongs to a
// trusted scheduled process or an agency-admin-only action — deliberately not
// to this path.
/**
 * Names the other client already using a CallRail company, or null when the
 * company is free.
 *
 * A unique index enforces this in the database. This exists so the operator
 * sees which business already holds the company instead of a raw constraint
 * violation, and so the conflict is detected before anything is written.
 */
async function callRailCompanyConflict(
  organizationId: string,
  clientId: string,
  companyId: string,
): Promise<string | null> {
  const rows = await assertOk(
    supabase()
      .from("callrail_credentials")
      .select("client_id")
      .eq("organization_id", organizationId)
      .eq("company_id", companyId)
      .neq("client_id", clientId)
      .limit(1),
  );
  const other = Array.isArray(rows) ? rows[0] : null;
  if (!other) return null;
  const owner = await assertOk(
    supabase()
      .from("clients")
      .select("business_name")
      .eq("id", String(other.client_id))
      .eq("organization_id", organizationId)
      .maybeSingle(),
  );
  return owner?.business_name ? String(owner.business_name) : "another business";
}

async function purgeAbandonedCallRailSetupForClient(
  context: TenantContext,
  clientId: string,
) {
  const purged = await purgeAbandonedCallRailSetup(
    context.organizationId,
    clientId,
  );
  if (!purged) return;
  await audit(
    context,
    "provider.abandoned_setup_cleared",
    "provider_connection",
    null,
    { provider: "callrail" },
    clientId,
  );
}

const DEFAULT_REVIEW_SMS_TEMPLATE =
  "Hi {{first_name}}, thank you for choosing {{business_name}}. Would you share your honest experience? {{review_link}} Reply STOP to opt out.";
const DEFAULT_REVIEW_FOLLOW_UP_TEMPLATE =
  "A quick reminder from {{business_name}}: if you have a moment, you can share your honest experience here: {{review_link}} Reply STOP to opt out.";

function boundedInteger(
  value: unknown,
  label: string,
  minimum: number,
  maximum: number,
) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new Error(`${label} must be between ${minimum} and ${maximum}.`);
  }
  return parsed;
}

function reviewTemplate(value: unknown, label: string) {
  const template = requireText(value, label, 1500);
  if (!template.includes("{{review_link}}")) {
    throw new Error(`${label} must include {{review_link}}.`);
  }
  if (!template.includes("{{business_name}}")) {
    throw new Error(`${label} must include {{business_name}}.`);
  }
  if (!/\bSTOP\b/i.test(template)) {
    throw new Error(`${label} must tell the customer they can reply STOP.`);
  }
  if (
    /\b(?:discount|gift(?:\s+card)?|reward|coupon|cash|compensation)\b/i.test(
      template,
    ) ||
    /\b(?:5\s*[- ]?star|five\s*[- ]?star|only if|if you (?:were|are|'re) (?:happy|satisfied))\b/i.test(
      template,
    )
  ) {
    throw new Error(
      `${label} must be neutral and cannot offer rewards, request a specific rating, or ask only happy customers.`,
    );
  }
  return template;
}

function quietHour(value: unknown, label: string) {
  const entry = requireText(value, label, 5);
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(entry)) {
    throw new Error(`${label} must use a 24-hour time such as 20:00.`);
  }
  return entry;
}

function notificationEmails(value: unknown) {
  const raw = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(/[\s,;]+/)
      : [];
  const emails = [...new Set(raw.map((entry) => String(entry).trim().toLowerCase()).filter(Boolean))];
  if (emails.length > 20) throw new Error("Add no more than 20 notification emails.");
  for (const email of emails) {
    if (email.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error(`Enter a valid notification email: ${email.slice(0, 80)}`);
    }
  }
  return emails;
}

function minutesInTimeZone(timeZone: string, date = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(date);
    const hour = Number(parts.find((part) => part.type === "hour")?.value);
    const minute = Number(parts.find((part) => part.type === "minute")?.value);
    if (Number.isInteger(hour) && Number.isInteger(minute)) return hour * 60 + minute;
  } catch {
    throw new Error(
      "This business has an invalid time zone. Fix the client profile before sending review requests.",
    );
  }
  throw new Error(
    "BrizBuilder could not confirm the business's local time. Try again later.",
  );
}

function isWithinQuietHours(current: number, start: string, end: string) {
  const toMinutes = (value: string) => {
    const [hour, minute] = value.split(":").map(Number);
    return hour * 60 + minute;
  };
  const startMinutes = toMinutes(start);
  const endMinutes = toMinutes(end);
  if (startMinutes === endMinutes) return false;
  return startMinutes < endMinutes
    ? current >= startMinutes && current < endMinutes
    : current >= startMinutes || current < endMinutes;
}

function normalizeDomain(value: unknown): string {
  const raw = requireText(value, "Website domain", 240);
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (!url.hostname.includes(".")) throw new Error("invalid");
    return url.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    throw new Error("Enter a valid website domain, such as example.com.");
  }
}

function normalizeGoogleReviewUrl(value: unknown): string | null {
  const raw = optionalText(value, 500);
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (
      url.protocol !== "https:" ||
      url.port ||
      url.username ||
      url.password
    ) {
      throw new Error("invalid");
    }
    const hostname = url.hostname.toLowerCase();
    const path = url.pathname;
    const isGoogleReviewPage =
      hostname === "g.page" &&
      /^\/(?:r\/[A-Za-z0-9_-]+|[A-Za-z0-9][A-Za-z0-9_-]{0,127})\/review\/?$/.test(
        path,
      );
    const isGoogleMapsShortLink =
      hostname === "maps.app.goo.gl" &&
      /^\/[A-Za-z0-9_-]{4,256}\/?$/.test(path);
    const placeId = url.searchParams.get("placeid") ?? "";
    const isGoogleWriteReviewLink =
      hostname === "search.google.com" &&
      path === "/local/writereview" &&
      /^[A-Za-z0-9:_-]{8,256}$/.test(placeId);
    const googleMapsHosts = [
      "google.com",
      "www.google.com",
      "maps.google.com",
    ];
    const cid = url.searchParams.get("cid") ?? "";
    const isGoogleMapsCidLink =
      googleMapsHosts.includes(hostname) &&
      path === "/maps" &&
      /^\d{1,30}$/.test(cid);
    const isGoogleMapsPlaceLink =
      ["google.com", "www.google.com"].includes(hostname) &&
      /^\/maps\/place\/[^/]+(?:\/.*)?$/.test(path);
    if (
      !isGoogleReviewPage &&
      !isGoogleMapsShortLink &&
      !isGoogleWriteReviewLink &&
      !isGoogleMapsCidLink &&
      !isGoogleMapsPlaceLink
    ) {
      throw new Error("invalid");
    }
    return url.toString();
  } catch {
    throw new Error("Paste the HTTPS Google review link from the client's Business Profile.");
  }
}

function cents(value: unknown): number {
  const amount = Number(value ?? 0);
  if (!Number.isFinite(amount) || amount < 0 || amount > 100000000)
    throw new Error("Enter a valid amount.");
  return Math.round(amount);
}

function requirePermission(context: TenantContext, permission: CrmPermission) {
  if (!rolePermissions[context.role].includes(permission))
    throw new Error("Forbidden");
}

/** The same question requirePermission asks, without the throw. */
function hasPermission(context: TenantContext, permission: CrmPermission) {
  return rolePermissions[context.role].includes(permission);
}

function requireAgencyAdministrator(context: TenantContext) {
  requirePermission(context, "clients.delete");
}

function serviceAreas(value: unknown): string[] {
  if (Array.isArray(value))
    return value.filter((item): item is string => typeof item === "string");
  if (typeof value === "string")
    return value
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 30);
  return [];
}

function tags(value: unknown): string[] {
  if (Array.isArray(value))
    return value.filter((item): item is string => typeof item === "string");
  if (typeof value === "string")
    return value
      .split(/[;,]/)
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 20);
  return [];
}

function phoneNumber(
  value: unknown,
  label: string,
  required = false,
): string | null {
  const text = optionalText(value, 30);
  if (!text) {
    if (required) throw new Error(`${label} is required.`);
    return null;
  }
  const normalized = text.replace(/[\s().-]/g, "");
  if (!/^\+[1-9]\d{7,14}$/.test(normalized))
    throw new Error(
      `${label} must include the country code, for example +13125550123.`,
    );
  return normalized;
}

function nestedOne<T extends AnyRecord>(
  value: T | T[] | null | undefined,
): T | null {
  return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
}

async function assertOk<T>(
  promise: PromiseLike<{ data: T; error: { message: string } | null }>,
): Promise<T> {
  const { data, error } = await promise;
  if (error) throw new Error(error.message);
  return data;
}

function requireRow<T>(row: T, message: string): NonNullable<T> {
  if (!row) throw new Error(message);
  return row as NonNullable<T>;
}

async function ensureSupabaseBaseline() {
  await assertOk(
    supabase().from("organizations").upsert(
      {
        id: ORGANIZATION_ID,
        name: ORGANIZATION_NAME,
        slug: "lb-marketing",
        status: "active",
      },
      { onConflict: "id" },
    ),
  );

  await assertOk(
    supabase().from("pipelines").upsert(
      {
        id: PIPELINE_ID,
        organization_id: ORGANIZATION_ID,
        client_id: null,
        name: "Default Service Pipeline",
        is_default: true,
      },
      { onConflict: "id" },
    ),
  );

  await assertOk(
    supabase()
      .from("pipeline_stages")
      .upsert(
        STAGES.map((stage) => ({
          ...stage,
          organization_id: ORGANIZATION_ID,
          pipeline_id: PIPELINE_ID,
        })),
        { onConflict: "id" },
      ),
  );
}

function normalizeCrmRole(value: unknown): CrmRole {
  if (value === "SUPER_ADMIN" || value === "AGENCY_OWNER") return "LB_OWNER";
  if (value === "AGENCY_ADMIN") return "LB_ADMIN";
  if (value === "AGENCY_MEMBER") return "LB_TEAM_MEMBER";
  return Object.prototype.hasOwnProperty.call(rolePermissions, String(value))
    ? (String(value) as CrmRole)
    : "CLIENT_OWNER";
}

function isLbOwner(role: CrmRole) {
  return role === "LB_OWNER" || role === "SUPER_ADMIN" || role === "AGENCY_OWNER";
}

function isClientRole(role: CrmRole) {
  return role === "CLIENT_OWNER" || role === "CLIENT_MANAGER" || role === "CLIENT_EMPLOYEE";
}

const clientRoles = ["CLIENT_OWNER", "CLIENT_MANAGER", "CLIENT_EMPLOYEE"] as const;

async function saveAdminSubAccounts(
  context: TenantContext,
  profileId: string,
  clientIds: string[],
) {
  requireAgencyAdministrator(context);
  await assertOk(supabase().rpc("assign_admin_sub_accounts", {
    p_organization_id: context.organizationId,
    p_profile_id: profileId,
    p_client_ids: clientIds,
    p_actor_email: context.email,
  }));
}

function adminSubAccountIds(input: unknown, required = false) {
  if (!Array.isArray(input) || input.length > 100)
    throw new Error("Select the sub-accounts this admin can access.");
  const ids = [...new Set(input.map((id) => requireText(id, "Sub-account", 100)))];
  if (required && !ids.length) throw new Error("Select at least one sub-account.");
  return ids;
}

async function assignedClientIdsForProfile(profileId: string, organizationId: string, role: CrmRole) {
  const assignments = supabase()
    .from("client_members")
    .select("client_id")
    .eq("organization_id", organizationId)
    .eq("profile_id", profileId)
    .eq("status", "active");
  if (role === "LB_ADMIN") assignments.eq("role", "AGENCY_ADMIN");
  const rows = await assertOk(assignments);
  return [...new Set(((rows ?? []) as AnyRecord[]).map((row) => String(row.client_id)))];
}

function clientAccessList(context: TenantContext) {
  return context.clientId ? [context.clientId] : context.accessibleClientIds;
}

function applyClientScope<T extends { eq: (column: string, value: string) => T; in: (column: string, values: string[]) => T }>(
  context: TenantContext,
  builder: T,
  column = "client_id",
): T {
  const clientIds = clientAccessList(context);
  if (!clientIds) return builder;
  if (clientIds.length === 1) return builder.eq(column, clientIds[0]);
  return builder.in(column, clientIds.length ? clientIds : ["__no_client_access__"]);
}
async function getTenantContext(user: ChatGPTUser): Promise<TenantContext> {
  await ensureSupabaseBaseline();
  const email = user.email.trim().toLowerCase();

  if (email === MAIN_ADMIN_EMAIL.trim().toLowerCase()) {
    return {
      organizationId: ORGANIZATION_ID,
      organizationName: ORGANIZATION_NAME,
      email,
      name: user.displayName,
      role: "LB_OWNER",
      clientId: null,
      accessibleClientIds: null,
    };
  }

  const profile = await assertOk(
    supabase()
      .from("profiles")
      .select("id,email,display_name,status")
      .eq("email", email)
      .eq("status", "active")
      .maybeSingle(),
  );
  if (!profile?.id) throw new Error("Forbidden");

  const agencyMembership = await assertOk(
    supabase()
      .from("organization_members")
      .select("role,organizations(id,name)")
      .eq("profile_id", profile.id)
      .eq("status", "active")
      .limit(1)
      .maybeSingle(),
  );
  if (agencyMembership?.role) {
    const organization = nestedOne(agencyMembership.organizations);
    const organizationId = String(organization?.id ?? ORGANIZATION_ID);
    const role = normalizeCrmRole(agencyMembership.role);
    const assignedClientIds = await assignedClientIdsForProfile(String(profile.id), organizationId, role);
    const accessibleClientIds = isLbOwner(role) ? null : assignedClientIds;
    if (accessibleClientIds?.length === 0)
      throw new Error("Forbidden");
    return {
      organizationId,
      organizationName: ORGANIZATION_NAME,
      email,
      name: String(profile.display_name ?? user.displayName),
      role,
      clientId: null,
      accessibleClientIds,
    };
  }

  const clientMembership = await assertOk(
    supabase()
      .from("client_members")
      .select(
        "role,client_id,clients(id,business_name,organization_id,organizations(id,name))",
      )
      .eq("profile_id", profile.id)
      .eq("status", "active")
      .in("role", clientRoles)
      .limit(1)
      .maybeSingle(),
  );
  const client = nestedOne(clientMembership?.clients);
  if (!client?.id) throw new Error("Forbidden");

  return {
    organizationId: String(client.organization_id ?? ORGANIZATION_ID),
    organizationName: ORGANIZATION_NAME,
    email,
    name: String(profile.display_name ?? user.displayName),
    role: normalizeCrmRole(clientMembership?.role ?? "CLIENT_OWNER"),
    clientId: String(client.id),
    accessibleClientIds: [String(client.id)],
  };
}

async function requireClient(context: TenantContext, clientId: string) {
  const clientIds = clientAccessList(context);
  if (clientIds && !clientIds.includes(clientId))
    throw new Error("Forbidden");
  const client = await assertOk(
    supabase()
      .from("clients")
      .select(
        "id,organization_id,business_name,industry,website,phone,email,address,city,state,zip,status",
      )
      .eq("id", clientId)
      .eq("organization_id", context.organizationId)
      .neq("status", "archived")
      .maybeSingle(),
  );
  if (!client) throw new Error("Client not found.");
  return client;
}

const UNLINKED_PROVIDER_STATUSES = new Set([
  "disconnected",
  "not_connected",
  "revoked",
]);

function providerAccountStatus(row: AnyRecord | null | undefined) {
  const config =
    row?.public_config && typeof row.public_config === "object"
      ? row.public_config
      : {};
  return nullable(config.accountStatus)?.toLowerCase() ?? null;
}

function providerIsLinked(row: AnyRecord | null | undefined) {
  if (!row || row.disconnected_at) return false;
  const status = String(row.status ?? "not_connected").toLowerCase();
  // Calendar links the primary calendar without fetching an external account ID.
  if (row.provider === GOOGLE_CALENDAR_PROVIDER)
    return status === "connected" || status === "attention";
  return Boolean(row.external_account_id) && !UNLINKED_PROVIDER_STATUSES.has(status);
}

function providerIsActive(row: AnyRecord | null | undefined) {
  return (
    providerIsLinked(row) &&
    String(row?.status ?? "").toLowerCase() === "connected" &&
    (row?.provider === GOOGLE_CALENDAR_PROVIDER || providerAccountStatus(row) === "active")
  );
}

type StripeAccountSummary = Awaited<
  ReturnType<typeof checkStripeConnectedAccount>
>;

function stripeConnectionStatus(account: StripeAccountSummary) {
  return account.isEnabled ? "connected" : "needs_attention";
}

function stripePublicConfig(
  account: StripeAccountSummary,
  livemode: boolean,
) {
  return {
    accountStatus: account.isEnabled ? "active" : account.setupStatus,
    accountType: "Stripe Standard account",
    setupStatus: account.setupStatus,
    currency: account.currency,
    country: account.country,
    chargesEnabled: account.chargesEnabled,
    payoutsEnabled: account.payoutsEnabled,
    detailsSubmitted: account.detailsSubmitted,
    currentlyDueCount: account.currentlyDueCount,
    pastDueCount: account.pastDueCount,
    pendingVerificationCount: account.pendingVerificationCount,
    disabledReason: account.disabledReason,
    currentDeadline: account.currentDeadline,
    livemode,
  };
}

function stripeFriendlyStatus(account: StripeAccountSummary) {
  if (account.setupStatus === "ready") return null;
  if (account.setupStatus === "setup_required")
    return "Finish the secure Stripe setup steps in BrizBuilder.";
  if (account.setupStatus === "under_review")
    return "Stripe is reviewing the information that was submitted.";
  if (account.setupStatus === "payments_ready")
    return "Card payments are ready. Stripe still needs a payout update.";
  if (account.setupStatus === "action_required")
    return "Stripe needs an update before all payment tools can work.";
  return "Stripe is connected, but payment tools are not ready yet.";
}

function isStripeFinancialOwner(context: TenantContext) {
  return (
    context.role === "LB_OWNER" ||
    context.role === "SUPER_ADMIN" ||
    context.role === "AGENCY_OWNER" ||
    context.role === "CLIENT_OWNER"
  );
}

async function requireActiveTwilioConnection(
  context: TenantContext,
  clientId: string,
) {
  const connection = await assertOk(
    supabase()
      .from("provider_connections")
      .select(
        "id,status,external_account_id,disconnected_at,public_config",
      )
      .eq("organization_id", context.organizationId)
      .eq("client_id", clientId)
      .eq("provider", "twilio")
      .maybeSingle(),
  );
  if (!connection || !providerIsLinked(connection))
    throw new Error(
      "Connect the customer's Twilio account before using Communications.",
    );
  if (!providerIsActive(connection))
    throw new Error(
      "The connected Twilio account is not active. Refresh its status or fix the account in Twilio before using Communications.",
    );
  return connection;
}

async function stateHash(value: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

// How long a send reservation stays valid. Comfortably longer than the five
// second Meta request timeout, short enough that a Worker killed mid-send frees
// the lead within one working minute rather than blocking it indefinitely.
const PURCHASE_CLAIM_TTL_MS = 60_000;

/**
 * Reports a won lead to Meta so ad delivery optimizes for people who become
 * customers rather than people who fill in forms — the signal only the CRM
 * holds, because only the CRM knows what happened after the click.
 *
 * Driven by state rather than by the transition, so entering an amount on a
 * deal that was already won still sends the conversion. A won deal with no
 * amount waits: Meta rejects a Purchase with no value, so there is nothing
 * useful to send until someone types one.
 *
 * Sends at most once per lead, ever. purchase_sent_at is the permanent record
 * and is written only after Meta confirms it recorded the event, so a refusal
 * leaves the lead retryable rather than silently closed.
 *
 * Never blocks or fails the update that triggered it. Returns a warning for the
 * authenticated admin when Meta refused, so a silent rejection cannot go
 * unnoticed — the deal is already saved by then.
 */
async function reconcileLeadPurchase(
  organizationId: string,
  clientId: string,
  leadId: string,
): Promise<string | null> {
  try {
    const lead = await assertOk(
      supabase()
        .from("leads")
        .select(
          "status,meta_eligible,purchase_sent_at,purchase_pending_since,contact_id,attribution,final_revenue_cents,estimated_value_cents",
        )
        .eq("id", leadId)
        .eq("organization_id", organizationId)
        .maybeSingle(),
    );
    if (!lead) return null;
    // Attribution first, before any side effect. A lead Meta did not produce
    // never gets a pending marker, never claims a send, and never dispatches —
    // it stays entirely outside this machinery. The decision was made at
    // capture and the database refuses to let anything revise it.
    if (!lead.meta_eligible) return null;
    // Already reported. Nothing reopens this — a corrected amount must never
    // produce a second conversion for the same customer.
    if (lead.purchase_sent_at) return null;
    if (String(lead.status) !== "WON") return null;

    const valueCents = resolveWonValueCents(
      lead.final_revenue_cents,
      lead.estimated_value_cents,
    );
    if (valueCents === null) {
      // Won, but nobody has typed an amount yet. Record that it is waiting and
      // send nothing: a valueless Purchase is rejected by Meta anyway.
      if (!lead.purchase_pending_since) {
        await assertOk(
          supabase()
            .from("leads")
            .update({ purchase_pending_since: new Date().toISOString() })
            .eq("id", leadId)
            .eq("organization_id", organizationId)
            .select("id"),
        );
      }
      return null;
    }

    // Reserve the send. A single conditional update is the whole concurrency
    // control: two simultaneous saves race here and exactly one wins, because
    // the loser's WHERE no longer matches. The claim carries a unique id so a
    // request can only release its own, and expires by age so a Worker that
    // dies mid-send cannot strand the lead.
    const claimId = crypto.randomUUID();
    const now = new Date();
    const staleBefore = new Date(
      now.getTime() - PURCHASE_CLAIM_TTL_MS,
    ).toISOString();
    const claimed = await assertOk(
      supabase()
        .from("leads")
        .update({
          purchase_claimed_at: now.toISOString(),
          purchase_claim_id: claimId,
        })
        .eq("id", leadId)
        .eq("organization_id", organizationId)
        .eq("status", "WON")
        .is("purchase_sent_at", null)
        .or(
          `purchase_claimed_at.is.null,purchase_claimed_at.lt.${staleBefore}`,
        )
        .select("id"),
    );
    // Someone else holds a live claim, or the lead was reported in between.
    if (!Array.isArray(claimed) || claimed.length !== 1) return null;

    const contact = lead.contact_id
      ? await assertOk(
          supabase()
            .from("contacts")
            .select("first_name,last_name,email,phone,city,state,zip")
            .eq("id", lead.contact_id)
            .eq("organization_id", organizationId)
            .maybeSingle(),
        )
      : null;
    const outcome = await dispatchMetaConversion({
      organizationId,
      clientId,
      eventName: "Purchase",
      // Distinct from the Lead event id so Meta records a second, later
      // conversion for this person instead of deduplicating it against the
      // original form submission.
      eventId: `won-${leadId}`,
      actionSource: "system_generated",
      identity: {
        email: contact?.email ? String(contact.email) : null,
        phone: contact?.phone ? String(contact.phone) : null,
        firstName: contact?.first_name ? String(contact.first_name) : null,
        lastName: contact?.last_name ? String(contact.last_name) : null,
        city: contact?.city ? String(contact.city) : null,
        state: contact?.state ? String(contact.state) : null,
        zip: contact?.zip ? String(contact.zip) : null,
      },
      // The stored attribution already carries the click id captured at form
      // submission, so a conversion days later still matches the right ad.
      attribution: normalizeAttribution(lead.attribution),
      // event_source and lead_event_source identify this as a CRM-originated
      // conversion. Note they do not by themselves enable Meta's Qualified
      // Leads optimization, which additionally requires the lead to have come
      // from a Lead Ads instant form and carry its Meta lead id.
      customData: {
        event_source: "crm",
        lead_event_source: "BrizBuilder",
        ...wonValueCustomData(valueCents),
      },
    });

    if (outcome.attempted && outcome.ok) {
      // Meta confirmed it recorded exactly one event. Only now is the lead
      // closed to further sends, and only if nothing else closed it first.
      await assertOk(
        supabase()
          .from("leads")
          .update({
            purchase_sent_at: new Date().toISOString(),
            // Recorded, so no longer waiting. Clearing this in the same write
            // keeps the two from ever both being set.
            purchase_pending_since: null,
          })
          .eq("id", leadId)
          .eq("organization_id", organizationId)
          .is("purchase_sent_at", null)
          .select("id"),
      );
    }
    // Release the reservation either way, matched on this request's own claim
    // id so a expired-and-retaken claim belonging to another request is left
    // alone. A rejection therefore leaves the lead pending and retryable.
    await assertOk(
      supabase()
        .from("leads")
        .update({ purchase_claimed_at: null, purchase_claim_id: null })
        .eq("id", leadId)
        .eq("organization_id", organizationId)
        .eq("purchase_claim_id", claimId)
        .select("id"),
    );

    if (!outcome.attempted || outcome.ok) return null;
    const summary =
      "The deal was saved, but Meta did not accept the Purchase conversion.";
    // A transport failure leaves nothing to report beyond the fact of it.
    if (!outcome.detail) {
      return `${summary} BrizBuilder could not reach Meta. The deal is recorded; the conversion was not, and it will be retried on the next save.`;
    }
    return formatMetaErrorDetail(summary, outcome.detail);
  } catch {
    // Ad reporting must never break a pipeline update. A claim left behind by
    // a throw here expires on age rather than stranding the lead.
    return null;
  }
}

export async function beginSupabaseTwilioConnect(
  user: ChatGPTUser,
  clientId: string,
) {
  const context = await getTenantContext(user);
  requirePermission(context, "phone_system.manage");
  await requireClient(context, clientId);
  if (!getTwilioConnectStatus().ready)
    throw new Error(
      "BrizBuilder's Twilio Connect app needs to be configured first.",
    );
  const state = `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll(
    "-",
    "",
  );
  const connectUrl = await buildTwilioConnectUrl(state);
  await assertOk(
    supabase()
      .from("provider_authorization_states")
      .insert({
        organization_id: context.organizationId,
        client_id: clientId,
        provider: "twilio",
        state_hash: await stateHash(state),
        requested_by_email: context.email,
        expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
      }),
  );
  return connectUrl;
}

export async function finishSupabaseTwilioConnect(
  state: string,
  accountSid: string,
) {
  if (!/^AC[0-9a-f]{32}$/i.test(accountSid))
    throw new Error("Twilio did not return a valid customer account.");
  const now = new Date().toISOString();
  const authorization = await assertOk(
    supabase()
      .from("provider_authorization_states")
      .select("*")
      .eq("provider", "twilio")
      .eq("state_hash", await stateHash(state))
      .is("used_at", null)
      .gt("expires_at", now)
      .maybeSingle(),
  );
  if (!authorization)
    throw new Error(
      "This connection request expired. Start again from BrizBuilder.",
    );
  const account = await checkTwilioConnectedAccount(accountSid);
  const accountStatus = String(account.status ?? "unknown").toLowerCase();
  const isAccountActive = accountStatus === "active";
  const existingPhoneConfig = await assertOk(
    supabase()
      .from("phone_system_configs")
      .select("provider_account_sid")
      .eq("organization_id", authorization.organization_id)
      .eq("client_id", authorization.client_id)
      .maybeSingle(),
  );
  const accountChanged = Boolean(
    existingPhoneConfig &&
      String(existingPhoneConfig.provider_account_sid ?? "") !== account.sid,
  );
  await assertOk(
    supabase()
      .from("provider_connections")
      .upsert(
        {
          organization_id: authorization.organization_id,
          client_id: authorization.client_id,
          provider: "twilio",
          status: isAccountActive ? "connected" : "inactive",
          billing_owner: "customer",
          external_account_id: account.sid,
          external_account_name: account.name,
          scopes: ["get-all", "post-all"],
          public_config: {
            accountStatus,
            accountType: account.accountType,
            currency: account.currency,
            todaySpend: account.today.spend,
            monthSpend: account.month.spend,
            monthCalls: account.month.calls,
            monthMessages: account.month.messages,
          },
          connected_by_email: authorization.requested_by_email,
          connected_at: now,
          disconnected_at: null,
          last_health_check_at: now,
          last_error: isAccountActive
            ? null
            : `Twilio account is ${accountStatus}.`,
          updated_at: now,
        },
        { onConflict: "organization_id,client_id,provider" },
      ),
  );
  await Promise.all([
    assertOk(
      supabase()
        .from("provider_authorization_states")
        .update({ used_at: now })
        .eq("id", authorization.id),
    ),
    assertOk(
      supabase()
        .from("phone_system_configs")
        .upsert(
          {
            organization_id: authorization.organization_id,
            client_id: authorization.client_id,
            provider: "twilio",
            provider_account_sid: account.sid,
            provider_status: isAccountActive ? "connected" : "inactive",
            ...((accountChanged || !isAccountActive) && {
              missed_call_text_enabled: false,
            }),
            ...(accountChanged && {
              phone_number_sid: null,
              phone_number: null,
              messaging_service_sid: null,
            }),
            updated_at: now,
          },
          { onConflict: "organization_id,client_id" },
        ),
    ),
  ]);
  return String(authorization.client_id);
}

export async function beginSupabaseStripeConnect(
  user: ChatGPTUser,
  clientId: string,
) {
  const context = await getTenantContext(user);
  requirePermission(context, "payments.manage");
  const client = await requireClient(context, clientId);
  if (!getStripeConnectStatus().ready)
    throw new Error(
      "BrizBuilder's Stripe Connect app needs to be configured first.",
    );
  const state = `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll(
    "-",
    "",
  );
  const connectUrl = buildStripeConnectUrl(state, {
    businessName: client.business_name,
    industry: client.industry,
    website: client.website,
    phone: client.phone,
    email: client.email,
    address: client.address,
    city: client.city,
    state: client.state,
    zip: client.zip,
  });
  await assertOk(
    supabase()
      .from("provider_authorization_states")
      .insert({
        organization_id: context.organizationId,
        client_id: clientId,
        provider: "stripe",
        state_hash: await stateHash(state),
        requested_by_email: context.email,
        expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
      }),
  );
  return connectUrl;
}

export async function cancelSupabaseStripeConnect(state: string) {
  if (!/^[A-Za-z0-9]{40,200}$/.test(state)) return;
  await assertOk(
    supabase()
      .from("provider_authorization_states")
      .update({ used_at: new Date().toISOString() })
      .eq("provider", "stripe")
      .eq("state_hash", await stateHash(state))
      .is("used_at", null),
  );
}

export async function finishSupabaseStripeConnect(state: string, code: string) {
  if (!/^[A-Za-z0-9]{40,200}$/.test(state))
    throw new Error("This connection request is invalid. Start again.");
  if (!/^ac_[A-Za-z0-9_]{8,500}$/.test(code))
    throw new Error("Stripe did not return a valid authorization code.");
  const now = new Date().toISOString();
  const authorization = await assertOk(
    supabase()
      .from("provider_authorization_states")
      .update({ used_at: now })
      .eq("provider", "stripe")
      .eq("state_hash", await stateHash(state))
      .is("used_at", null)
      .gt("expires_at", now)
      .select("*")
      .maybeSingle(),
  );
  if (!authorization)
    throw new Error(
      "This connection request expired. Start again from BrizBuilder.",
    );

  const initiatingContext = await getTenantContext({
    displayName: String(authorization.requested_by_email),
    email: String(authorization.requested_by_email),
    fullName: null,
  });
  if (
    initiatingContext.organizationId !== String(authorization.organization_id)
  )
    throw new Error("Forbidden");
  requirePermission(initiatingContext, "payments.manage");
  await requireClient(initiatingContext, String(authorization.client_id));

  const { accountId, livemode } = await exchangeStripeConnectCode(code);
  try {
    const [account, duplicate, current] = await Promise.all([
      checkStripeConnectedAccount(accountId),
      assertOk(
        supabase()
          .from("provider_connections")
          .select("id,organization_id,client_id")
          .eq("provider", "stripe")
          .eq("external_account_id", accountId)
          .is("disconnected_at", null)
          .neq("client_id", authorization.client_id)
          .limit(1)
          .maybeSingle(),
      ),
      assertOk(
        supabase()
          .from("provider_connections")
          .select("id,external_account_id,disconnected_at")
          .eq("organization_id", authorization.organization_id)
          .eq("client_id", authorization.client_id)
          .eq("provider", "stripe")
          .maybeSingle(),
      ),
    ]);
    if (duplicate)
      throw new Error(
        "This Stripe account is already connected to another BrizBuilder business.",
      );
    if (
      current?.external_account_id &&
      !current.disconnected_at &&
      current.external_account_id !== accountId
    )
      throw new Error(
        "Disconnect the current Stripe account before connecting a different one.",
      );

    await assertOk(
      supabase()
        .from("provider_connections")
        .upsert(
          {
            organization_id: authorization.organization_id,
            client_id: authorization.client_id,
            provider: "stripe",
            status: stripeConnectionStatus(account),
            billing_owner: "customer",
            external_account_id: account.id,
            external_account_name: account.name,
            scopes: ["read_write"],
            livemode,
            public_config: stripePublicConfig(account, livemode),
            connected_by_email: authorization.requested_by_email,
            connected_at: now,
            disconnected_at: null,
            last_health_check_at: now,
            last_error: stripeFriendlyStatus(account),
            updated_at: now,
          },
          { onConflict: "organization_id,client_id,provider" },
        ),
    );
    await audit(
      initiatingContext,
      "stripe.connected",
      "provider_connection",
      null,
      { livemode, setupStatus: account.setupStatus },
      String(authorization.client_id),
    );
    return String(authorization.client_id);
  } catch (error) {
    try {
      await deauthorizeStripeAccount(accountId);
    } catch {
      // A signed deauthorization webhook and the health check provide cleanup
      // if Stripe accepted OAuth but a later local persistence step failed.
    }
    throw error;
  }
}

export async function createSupabaseStripeAccountSession(
  user: ChatGPTUser,
  clientId: string,
) {
  const context = await getTenantContext(user);
  requirePermission(context, "payments.manage");
  if (!isStripeFinancialOwner(context)) throw new Error("Forbidden");
  await requireClient(context, clientId);
  if (!getStripeRuntimeStatus().embeddedConfigured)
    throw new Error("Stripe's secure account tools are not available yet.");

  const connection = await assertOk(
    supabase()
      .from("provider_connections")
      .select(
        "id,status,external_account_id,disconnected_at,livemode",
      )
      .eq("organization_id", context.organizationId)
      .eq("client_id", clientId)
      .eq("provider", "stripe")
      .maybeSingle(),
  );
  if (
    !connection ||
    !providerIsLinked(connection) ||
    ["disconnecting", "deauthorization_pending", "revoked"].includes(
      String(connection.status).toLowerCase(),
    )
  )
    throw new Error("Connect this business's Stripe account first.");

  if (typeof connection.livemode !== "boolean")
    throw new Error("Reconnect Stripe before opening the secure account tools.");

  const capabilities = {
    paymentsRead: true,
    payoutsRead: true,
    onboarding: true,
    accountManagement: true,
    refunds: true,
    disputes: true,
    payouts: true,
    instantPayouts: false,
  };
  const session = await createStripeAccountSession(
    String(connection.external_account_id),
    capabilities,
    connection.livemode,
  );
  await audit(
    context,
    "stripe.account_session.created",
    "provider_connection",
    String(connection.id),
    {
      livemode: connection.livemode,
      components: Object.entries(session.capabilities)
        .filter(([, enabled]) => enabled)
        .map(([name]) => name),
    },
    clientId,
  );
  return session;
}

const STRIPE_WEBHOOK_EVENTS = new Set([
  "account.updated",
  "account.application.deauthorized",
]);

function stripeWebhookAccountId(event: StripeWebhookEvent) {
  const objectId = event.data?.object?.id;
  const accountId =
    typeof event.account === "string"
      ? event.account
      : typeof objectId === "string"
        ? objectId
        : "";
  if (!/^acct_[A-Za-z0-9]{8,}$/.test(accountId))
    throw new Error("Stripe event is missing a connected account.");
  return accountId;
}

export async function handleSupabaseStripeWebhook(event: StripeWebhookEvent) {
  const accountId = stripeWebhookAccountId(event);
  const claimed = await assertOk(
    supabase().rpc("claim_provider_webhook_event", {
      p_provider: "stripe",
      p_event_id: event.id,
      p_event_type: event.type,
      p_external_account_id: accountId,
      p_livemode: event.livemode,
    }),
  );
  if (!claimed) return { duplicate: true };

  try {
    const connections = await assertOk(
      supabase()
        .from("provider_connections")
        .select("id,organization_id,client_id")
        .eq("provider", "stripe")
        .eq("external_account_id", accountId)
        .eq("livemode", event.livemode)
        .is("disconnected_at", null),
    );
    const matched = (connections ?? []) as AnyRecord[];
    const now = new Date().toISOString();

    if (
      event.type === "account.application.deauthorized" &&
      matched.length
    ) {
      await Promise.all(
        matched.map((connection) =>
          assertOk(
            supabase()
              .from("provider_connections")
              .update({
                status: "revoked",
                external_account_id: null,
                disconnected_at: now,
                last_health_check_at: now,
                last_error:
                  "This business disconnected BrizBuilder from inside Stripe.",
                updated_at: now,
              })
              .eq("id", connection.id)
              .eq("organization_id", connection.organization_id)
              .eq("client_id", connection.client_id),
          ),
        ),
      );
    } else if (event.type === "account.updated" && matched.length) {
      const account = await checkStripeConnectedAccount(accountId);
      await Promise.all(
        matched.map((connection) =>
          assertOk(
            supabase()
              .from("provider_connections")
              .update({
                status: stripeConnectionStatus(account),
                external_account_name: account.name,
                public_config: stripePublicConfig(account, event.livemode),
                last_health_check_at: now,
                last_error: stripeFriendlyStatus(account),
                updated_at: now,
              })
              .eq("id", connection.id)
              .eq("organization_id", connection.organization_id)
              .eq("client_id", connection.client_id)
              .eq("livemode", event.livemode),
          ),
        ),
      );
    }

    if (matched.length && STRIPE_WEBHOOK_EVENTS.has(event.type)) {
      await assertOk(
        supabase().from("audit_events").insert(
          matched.map((connection) => ({
            organization_id: connection.organization_id,
            client_id: connection.client_id,
            actor_email: "stripe-webhook",
            action:
              event.type === "account.updated"
                ? "stripe.account.updated"
                : "stripe.deauthorized",
            record_type: "provider_connection",
            record_id: connection.id,
            metadata: {
              eventId: event.id,
              livemode: event.livemode,
            },
          })),
        ),
      );
    }
    await assertOk(
      supabase()
        .from("provider_webhook_events")
        .update({
          status: STRIPE_WEBHOOK_EVENTS.has(event.type)
            ? "processed"
            : "ignored",
          processed_at: now,
          last_error: null,
          updated_at: now,
        })
        .eq("provider", "stripe")
        .eq("event_id", event.id),
    );
    return {
      processed: STRIPE_WEBHOOK_EVENTS.has(event.type),
      matched: matched.length,
    };
  } catch (error) {
    await assertOk(
      supabase()
        .from("provider_webhook_events")
        .update({
          status: "failed",
          last_error: "Stripe webhook processing failed.",
          updated_at: new Date().toISOString(),
        })
        .eq("provider", "stripe")
        .eq("event_id", event.id),
    );
    throw error;
  }
}

const GOOGLE_BUSINESS_PROVIDER = "google_business_profile";
const GOOGLE_CALENDAR_PROVIDER = "google_calendar";

class GoogleConnectionDisconnectedError extends Error {
  constructor() {
    super("Connect this business's Google account first.");
    this.name = "GoogleConnectionDisconnectedError";
  }
}

function safeIntegrationError(error: unknown) {
  return error instanceof Error
    ? error.message.slice(0, 500)
    : "Google Business Profile request failed.";
}

function missingGoogleCalendarCredentialTable(error: unknown) {
  const value = error as { code?: unknown; message?: unknown } | null;
  const code = String(value?.code ?? "");
  const message = String(value?.message ?? "");
  return code === "42P01" || code === "PGRST205" ||
    (message.includes("google_calendar_credentials") &&
      (message.includes("does not exist") || message.includes("schema cache")));
}

async function saveGoogleCalendarCredential(values: AnyRecord) {
  const write = (table: string) => supabase().from(table).upsert(values, {
    onConflict: "organization_id,client_id",
  });
  const preferred = await write("google_calendar_credentials");
  if (!preferred.error) return;
  if (!missingGoogleCalendarCredentialTable(preferred.error)) {
    throw new Error(preferred.error.message);
  }
  await assertOk(write("google_business_credentials"));
}

async function googleCredential(
  organizationId: string,
  clientId: string,
) {
  return assertOk(
    supabase()
      .from("google_business_credentials")
      .select(
        "id,refresh_token_ciphertext,refresh_token_iv,scopes,connected_by_email",
      )
      .eq("organization_id", organizationId)
      .eq("client_id", clientId)
      .maybeSingle(),
  );
}

async function syncAppointmentToGoogleCalendar(
  organizationId: string,
  clientId: string,
  appointment: Parameters<typeof syncStoredAppointmentToGoogleCalendar>[2],
) {
  const sync = await syncStoredAppointmentToGoogleCalendar(
    organizationId,
    clientId,
    appointment,
  );
  return sync.action === "failed" ? "Appointment saved. Google Calendar could not be updated." : null;
}

async function authorizedGoogleLocations(
  organizationId: string,
  clientId: string,
) {
  const [credential, profile] = await Promise.all([
    googleCredential(organizationId, clientId),
    assertOk(
      supabase()
        .from("google_business_profiles")
        .select("status")
        .eq("organization_id", organizationId)
        .eq("client_id", clientId)
        .maybeSingle(),
    ),
  ]);
  if (!credential) {
    throw new Error("Connect this business's Google account first.");
  }
  if (String(profile?.status ?? "").toLowerCase() === "disconnected") {
    throw new GoogleConnectionDisconnectedError();
  }
  const refreshToken = await decryptGoogleSecret({
    ciphertext: String(credential.refresh_token_ciphertext),
    iv: String(credential.refresh_token_iv),
  }, organizationId, clientId);
  const tokens = await refreshGoogleAccessToken(refreshToken);
  return listGoogleBusinessLocations(tokens.accessToken);
}

export async function getSupabaseGooglePerformance(user: ChatGPTUser, clientId: string, rangeDays: number) {
  const context = await getTenantContext(user);
  requirePermission(context, "profiles.manage");
  const { accessToken, locationResourceName } = await authorizedGoogleReviewContext(context, clientId);
  return getGoogleBusinessPerformance(accessToken, locationResourceName, rangeDays);
}

export async function searchSupabaseGoogleCategories(user: ChatGPTUser, clientId: string, query: string, regionCode: string) {
  const context = await getTenantContext(user);
  requirePermission(context, "profiles.manage");
  const { accessToken } = await authorizedGoogleReviewContext(context, clientId);
  return searchGoogleBusinessCategories(accessToken, query, regionCode);
}

export async function uploadSupabaseGoogleMedia(
  user: ChatGPTUser,
  clientId: string,
  file: { bytes: ArrayBuffer; type: string },
  category: string,
) {
  const context = await getTenantContext(user);
  requirePermission(context, "profiles.manage");
  const authorized = await authorizedGoogleReviewContext(context, clientId);
  const media = await uploadGoogleBusinessMedia(authorized.accessToken, authorized.accountResourceName, authorized.locationResourceName, file, category);
  await audit(context, "google_profile.media_uploaded", "google_business_profile", null, { category, type: file.type, bytes: file.bytes.byteLength }, clientId);
  return media;
}

export async function deleteSupabaseGoogleMedia(user: ChatGPTUser, clientId: string, mediaName: string) {
  const context = await getTenantContext(user);
  requirePermission(context, "profiles.manage");
  const authorized = await authorizedGoogleReviewContext(context, clientId);
  await deleteGoogleBusinessMedia(authorized.accessToken, authorized.accountResourceName, authorized.locationResourceName, mediaName);
  await audit(context, "google_profile.media_deleted", "google_business_profile", null, {}, clientId);
  return { deleted: true };
}

export async function getSupabaseGoogleListing(user: ChatGPTUser, clientId: string) {
  const context = await getTenantContext(user);
  requirePermission(context, "profiles.manage");
  const { accessToken, accountResourceName, locationResourceName } = await authorizedGoogleReviewContext(context, clientId);
  return getGoogleBusinessListing(accessToken, accountResourceName, locationResourceName);
}

async function authorizedGoogleReviewContext(
  context: TenantContext,
  clientId: string,
) {
  await requireClient(context, clientId);
  const [credential, profile] = await Promise.all([
    googleCredential(context.organizationId, clientId),
    assertOk(
      supabase()
        .from("google_business_profiles")
        .select("status,account_id,location_id")
        .eq("organization_id", context.organizationId)
        .eq("client_id", clientId)
        .maybeSingle(),
    ),
  ]);
  if (!credential || !profile) {
    throw new Error("Connect this business's Google account first.");
  }
  if (String(profile.status).toLowerCase() !== "connected") {
    throw new Error("Choose an active Google Business Profile location first.");
  }
  const accountResourceName = requireText(
    profile.account_id,
    "Google account",
    240,
  );
  const locationResourceName = requireText(
    profile.location_id,
    "Google location",
    240,
  );
  const refreshToken = await decryptGoogleSecret(
    {
      ciphertext: String(credential.refresh_token_ciphertext),
      iv: String(credential.refresh_token_iv),
    },
    context.organizationId,
    clientId,
  );
  const tokens = await refreshGoogleAccessToken(refreshToken);
  return {
    accessToken: tokens.accessToken,
    accountResourceName,
    locationResourceName,
  };
}

export async function getSupabaseGoogleReviews(
  user: ChatGPTUser,
  clientId: string,
  pageToken?: string | null,
) {
  const context = await getTenantContext(user);
  requirePermission(context, "reviews.read");
  const authorized = await authorizedGoogleReviewContext(context, clientId);
  return listGoogleBusinessReviews(
    authorized.accessToken,
    authorized.accountResourceName,
    authorized.locationResourceName,
    pageToken,
  );
}

async function saveGoogleLocation(
  organizationId: string,
  clientId: string,
  location: GoogleBusinessLocation,
  connectedAt?: string,
) {
  const existing = await assertOk(
    supabase()
      .from("google_business_profiles")
      .select("account_id,location_id,google_review_url,connected_at")
      .eq("organization_id", organizationId)
      .eq("client_id", clientId)
      .maybeSingle(),
  );
  const now = new Date().toISOString();
  const sameLocation = Boolean(
    existing?.account_id === location.accountResourceName &&
      existing?.location_id === location.locationResourceName,
  );
  await assertOk(
    supabase()
      .from("google_business_profiles")
      .upsert(
        {
          organization_id: organizationId,
          client_id: clientId,
          status: "connected",
          account_id: location.accountResourceName,
          account_name: location.accountName,
          location_name: location.businessName,
          location_id: location.locationResourceName,
          business_name: location.businessName,
          address: location.address,
          phone: location.phone,
          website: location.website,
          primary_category: location.primaryCategory,
          google_review_url: sameLocation
            ? (existing?.google_review_url ?? location.reviewUrl ?? null)
            : (location.reviewUrl ?? null),
          last_synced_at: now,
          connected_at: sameLocation
            ? (existing?.connected_at ?? connectedAt ?? now)
            : (connectedAt ?? now),
          last_error: null,
          updated_at: now,
        },
        { onConflict: "organization_id,client_id" },
      ),
  );
}

async function markGoogleProfileAttention(
  organizationId: string,
  clientId: string,
  message: string,
  connectedAt?: string,
) {
  const now = new Date().toISOString();
  await assertOk(
    supabase()
      .from("google_business_profiles")
      .upsert(
        {
          organization_id: organizationId,
          client_id: clientId,
          status: "attention",
          connected_at: connectedAt ?? now,
          last_error: message.slice(0, 500),
          updated_at: now,
        },
        { onConflict: "organization_id,client_id" },
      ),
  );
}

function knownCrmRole(value: unknown): CrmRole | null {
  if (
    typeof value !== "string" ||
    !Object.prototype.hasOwnProperty.call(rolePermissions, value)
  ) {
    return null;
  }
  return normalizeCrmRole(value);
}

async function revalidateGoogleCallbackAuthorization(
  authorization: AnyRecord,
): Promise<TenantContext> {
  const organizationId = String(authorization.organization_id ?? "");
  const clientId = String(authorization.client_id ?? "");
  const email = String(authorization.requested_by_email ?? "")
    .trim()
    .toLowerCase();
  if (!organizationId || !clientId || !email) {
    throw new Error(
      "This Google connection request is invalid. Start again from BrizBuilder.",
    );
  }
  const requiredPermission: CrmPermission =
    String(authorization.provider ?? "") === GOOGLE_CALENDAR_PROVIDER
      ? "calendar.connect"
      : "profiles.connect";

  const [organization, client] = await Promise.all([
    assertOk(
      supabase()
        .from("organizations")
        .select("id,name")
        .eq("id", organizationId)
        .eq("status", "active")
        .maybeSingle(),
    ),
    assertOk(
      supabase()
        .from("clients")
        .select("id,business_name")
        .eq("id", clientId)
        .eq("organization_id", organizationId)
        .eq("status", "active")
        .is("archived_at", null)
        .maybeSingle(),
    ),
  ]);
  if (!organization || !client) {
    throw new Error(
      "This business is no longer active. Start again from BrizBuilder.",
    );
  }

  if (email === MAIN_ADMIN_EMAIL) {
    if (organizationId !== ORGANIZATION_ID) throw new Error("Forbidden");
    const context: TenantContext = {
      organizationId,
      organizationName: String(organization.name ?? ORGANIZATION_NAME),
      email,
      name: email,
      role: "LB_OWNER",
      clientId: null,
      accessibleClientIds: null,
    };
    requirePermission(context, requiredPermission);
    return context;
  }

  const profile = await assertOk(
    supabase()
      .from("profiles")
      .select("id,display_name")
      .eq("email", email)
      .eq("status", "active")
      .maybeSingle(),
  );
  if (!profile?.id) throw new Error("Forbidden");

  const [organizationMembership, clientMembership] = await Promise.all([
    assertOk(
      supabase()
        .from("organization_members")
        .select("role")
        .eq("organization_id", organizationId)
        .eq("profile_id", profile.id)
        .eq("status", "active")
        .maybeSingle(),
    ),
    assertOk(
      supabase()
        .from("client_members")
        .select("role")
        .eq("organization_id", organizationId)
        .eq("client_id", clientId)
        .eq("profile_id", profile.id)
        .eq("status", "active")
        .maybeSingle(),
    ),
  ]);

  const agencyRole = knownCrmRole(organizationMembership?.role);
  if (agencyRole && ["LB_OWNER", "LB_ADMIN", "LB_TEAM_MEMBER"].includes(agencyRole)) {
    const assignedClientIds = await assignedClientIdsForProfile(
      String(profile.id),
      organizationId,
      agencyRole,
    );
    const accessibleClientIds = isLbOwner(agencyRole) ? null : assignedClientIds;
    const context: TenantContext = {
      organizationId,
      organizationName: String(organization.name ?? ORGANIZATION_NAME),
      email,
      name: String(profile.display_name ?? email),
      role: agencyRole,
      clientId: null,
      accessibleClientIds,
    };
    await requireClient(context, clientId);
    requirePermission(context, requiredPermission);
    return context;
  }

  const clientRole = knownCrmRole(clientMembership?.role);
  if (
    clientRole &&
    ["CLIENT_OWNER", "CLIENT_MANAGER", "CLIENT_EMPLOYEE"].includes(clientRole)
  ) {
    const context: TenantContext = {
      organizationId,
      organizationName: String(organization.name ?? ORGANIZATION_NAME),
      email,
      name: String(profile.display_name ?? email),
      role: clientRole,
      clientId,
      accessibleClientIds: [clientId],
    };
    requirePermission(context, requiredPermission);
    return context;
  }

  throw new Error("Forbidden");
}

export async function beginSupabaseGoogleConnect(
  user: ChatGPTUser,
  clientId: string,
) {
  const context = await getTenantContext(user);
  requirePermission(context, "profiles.connect");
  await requireClient(context, clientId);
  if (!getGoogleBusinessRuntimeStatus().ready) {
    throw new Error(
      "BrizBuilder's Google Business Profile connection needs to be configured first.",
    );
  }
  const state = `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll(
    "-",
    "",
  );
  const now = new Date();
  await assertOk(
    supabase()
      .from("provider_authorization_states")
      .delete()
      .eq("provider", GOOGLE_BUSINESS_PROVIDER)
      .lt("expires_at", now.toISOString()),
  );
  await assertOk(
    supabase()
      .from("provider_authorization_states")
      .insert({
        organization_id: context.organizationId,
        client_id: clientId,
        provider: GOOGLE_BUSINESS_PROVIDER,
        state_hash: await stateHash(state),
        requested_by_email: context.email,
        expires_at: new Date(now.getTime() + 15 * 60_000).toISOString(),
      }),
  );
  return buildGoogleAuthorizationUrl(state);
}

export async function beginSupabaseGoogleCalendarConnect(
  user: ChatGPTUser,
  clientId: string,
) {
  const context = await getTenantContext(user);
  requirePermission(context, "calendar.connect");
  await requireClient(context, clientId);
  if (!getGoogleBusinessRuntimeStatus().ready) {
    throw new Error(
      "BrizBuilder's Google Calendar connection needs to be configured first.",
    );
  }
  const state =
    `calendar_${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll(
      "-",
      "",
    );
  const now = new Date();
  await assertOk(
    supabase()
      .from("provider_authorization_states")
      .delete()
      .eq("provider", GOOGLE_CALENDAR_PROVIDER)
      .lt("expires_at", now.toISOString()),
  );
  await assertOk(
    supabase()
      .from("provider_authorization_states")
      .insert({
        organization_id: context.organizationId,
        client_id: clientId,
        provider: GOOGLE_CALENDAR_PROVIDER,
        state_hash: await stateHash(state),
        requested_by_email: context.email,
        expires_at: new Date(now.getTime() + 15 * 60_000).toISOString(),
      }),
  );
  // Keep Calendar consent separate from Business Profile and existing grants.
  const useOwnedScope = shouldUseOwnedGoogleCalendarScope(
    clientId,
    readRuntimeValue("GOOGLE_CALENDAR_OWNED_SCOPE_ENABLED"),
    readRuntimeValue("GOOGLE_CALENDAR_OWNED_REVIEW_CLIENT_IDS"),
  );
  return buildGoogleAuthorizationUrl(state, googleCalendarAuthorizationScopes(useOwnedScope), false);
}

export async function finishSupabaseGoogleConnect(
  state: string,
  code: string,
) {
  if (!state || state.length < 40 || !code) {
    throw new Error("Google did not return a valid connection request.");
  }
  const now = new Date().toISOString();
  const authorization = await assertOk(
    supabase()
      .from("provider_authorization_states")
      .select("*")
      .eq("provider", GOOGLE_BUSINESS_PROVIDER)
      .eq("state_hash", await stateHash(state))
      .is("used_at", null)
      .gt("expires_at", now)
      .maybeSingle(),
  );
  if (!authorization) {
    throw new Error(
      "This Google connection request expired. Start again from BrizBuilder.",
    );
  }
  try {
    const callbackContext = await revalidateGoogleCallbackAuthorization(
      authorization,
    );
    const consumed = await assertOk(
      supabase()
        .from("provider_authorization_states")
        .update({ used_at: now })
        .eq("id", authorization.id)
        .is("used_at", null)
        .select("id")
        .maybeSingle(),
    );
    if (!consumed) {
      throw new Error(
        "This Google connection request was already used. Start again from BrizBuilder.",
      );
    }

    const tokens = await exchangeGoogleAuthorizationCode(code, state);
    const refreshToken = tokens.refreshToken;
    if (!refreshToken) {
      throw new Error(
        "Google did not grant fresh offline access. Remove BrizBuilder from your Google Account permissions, then connect again.",
      );
    }
    const organizationId = String(authorization.organization_id);
    const clientId = String(authorization.client_id);
    const encrypted = await encryptGoogleSecret(
      refreshToken,
      organizationId,
      clientId,
    );
    await assertOk(
      supabase()
        .from("google_business_credentials")
        .upsert(
          {
            organization_id: authorization.organization_id,
            client_id: authorization.client_id,
            refresh_token_ciphertext: encrypted.ciphertext,
            refresh_token_iv: encrypted.iv,
            scopes: tokens.scopes,
            connected_by_email: callbackContext.email,
            updated_at: now,
          },
          { onConflict: "organization_id,client_id" },
        ),
    );

    let locations: GoogleBusinessLocation[];
    try {
      locations = await listGoogleBusinessLocations(tokens.accessToken);
    } catch (error) {
      const message = safeIntegrationError(error);
      await markGoogleProfileAttention(organizationId, clientId, message, now);
      await audit(
        callbackContext,
        "google_profile.authorized",
        "google_business_profile",
        clientId,
        { locationCount: 0, status: "attention" },
        clientId,
      );
      return {
        clientId,
        status: "attention" as const,
        message,
      };
    }

    if (locations.length === 1) {
      await saveGoogleLocation(organizationId, clientId, locations[0], now);
    } else {
      const message = locations.length
        ? "Choose the Google Business Profile location to manage."
        : "Google did not return any Business Profile locations for this account.";
      await markGoogleProfileAttention(organizationId, clientId, message, now);
    }

    await audit(
      callbackContext,
      "google_profile.authorized",
      "google_business_profile",
      clientId,
      { locationCount: locations.length },
      clientId,
    );
    return {
      clientId,
      status:
        locations.length === 1 ? ("connected" as const) : ("select" as const),
      message: null,
    };
  } finally {
    await assertOk(
      supabase()
        .from("provider_authorization_states")
        .delete()
        .eq("id", authorization.id),
    );
  }
}

export async function finishSupabaseGoogleCalendarConnect(
  state: string,
  code: string,
) {
  if (!state.startsWith("calendar_") || state.length < 48 || !code) {
    throw new Error("Google did not return a valid Calendar connection.");
  }
  const now = new Date().toISOString();
  const authorization = await assertOk(
    supabase()
      .from("provider_authorization_states")
      .select("*")
      .eq("provider", GOOGLE_CALENDAR_PROVIDER)
      .eq("state_hash", await stateHash(state))
      .is("used_at", null)
      .gt("expires_at", now)
      .maybeSingle(),
  );
  if (!authorization) {
    throw new Error(
      "This Google Calendar connection expired. Start again from BrizBuilder.",
    );
  }
  try {
    const callbackContext = await revalidateGoogleCallbackAuthorization(
      authorization,
    );
    const consumed = await assertOk(
      supabase()
        .from("provider_authorization_states")
        .update({ used_at: now })
        .eq("id", authorization.id)
        .is("used_at", null)
        .select("id")
        .maybeSingle(),
    );
    if (!consumed) {
      throw new Error(
        "This Google Calendar connection was already used. Start again from BrizBuilder.",
      );
    }

    const tokens = await exchangeGoogleAuthorizationCode(code, state);
    const refreshToken = tokens.refreshToken;
    if (!refreshToken) {
      throw new Error(
        "Google did not grant fresh offline access. Remove BrizBuilder from your Google Account permissions, then connect again.",
      );
    }
    if (!hasGoogleCalendarScope(tokens.scopes)) {
      throw new Error("Google Calendar permission was not granted.");
    }
    await verifyGoogleCalendarAccess(tokens.accessToken);

    const organizationId = String(authorization.organization_id);
    const clientId = String(authorization.client_id);
    const encrypted = await encryptGoogleSecret(
      refreshToken,
      organizationId,
      clientId,
    );
    await saveGoogleCalendarCredential({
      organization_id: authorization.organization_id,
      client_id: authorization.client_id,
      refresh_token_ciphertext: encrypted.ciphertext,
      refresh_token_iv: encrypted.iv,
      scopes: tokens.scopes,
      connected_by_email: callbackContext.email,
      updated_at: now,
    });

    const upcomingAppointments = await assertOk(
      supabase()
        .from("appointments")
        .select(GOOGLE_CALENDAR_APPOINTMENT_FIELDS)
        .eq("organization_id", organizationId)
        .eq("client_id", clientId)
        .neq("status", "CANCELED")
        .gte("ends_at", now)
        .order("starts_at", { ascending: true })
        .limit(10),
    );
    const syncResults = await Promise.allSettled(
      (upcomingAppointments ?? []).map((appointment) => syncGoogleCalendarWithLead(
        tokens.accessToken,
        organizationId,
        clientId,
        googleCalendarAppointmentFromRow(appointment),
        now,
      )),
    );
    const failedSyncs = syncResults.filter(
      (result) => result.status === "rejected",
    ).length;
    await assertOk(
      supabase()
        .from("provider_connections")
        .upsert(
          {
            organization_id: organizationId,
            client_id: clientId,
            provider: GOOGLE_CALENDAR_PROVIDER,
            status: failedSyncs ? "attention" : "connected",
            billing_owner: "customer",
            external_account_name: "Primary Google Calendar",
            scopes: tokens.scopes,
            public_config: {
              calendarId: "primary",
              syncDirection: "brizbuilder_to_google",
            },
            connected_by_email: callbackContext.email,
            connected_at: now,
            disconnected_at: null,
            last_health_check_at: now,
            last_error: failedSyncs
              ? `${failedSyncs} existing appointment${failedSyncs === 1 ? "" : "s"} could not be synced.`
              : null,
            updated_at: now,
          },
          { onConflict: "organization_id,client_id,provider" },
        ),
    );
    await audit(
      callbackContext,
      "google_calendar.authorized",
      "provider_connection",
      clientId,
      {
        backfilledAppointments: syncResults.length - failedSyncs,
        failedSyncs,
      },
      clientId,
    );
    return {
      clientId,
      status: "calendar_connected" as const,
      message: failedSyncs
        ? "Google Calendar connected, but some existing appointments need attention."
        : null,
    };
  } finally {
    await assertOk(
      supabase()
        .from("provider_authorization_states")
        .delete()
        .eq("id", authorization.id),
    );
  }
}

export async function listSupabaseGoogleLocations(
  user: ChatGPTUser,
  clientId: string,
) {
  const context = await getTenantContext(user);
  requirePermission(context, "profiles.connect");
  await requireClient(context, clientId);
  try {
    return await authorizedGoogleLocations(context.organizationId, clientId);
  } catch (error) {
    if (!(error instanceof GoogleConnectionDisconnectedError)) {
      await markGoogleProfileAttention(
        context.organizationId,
        clientId,
        safeIntegrationError(error),
      );
    }
    throw error;
  }
}

export async function selectSupabaseGoogleLocation(
  user: ChatGPTUser,
  clientId: string,
  accountResourceName: string,
  locationResourceName: string,
) {
  const context = await getTenantContext(user);
  requirePermission(context, "profiles.connect");
  await requireClient(context, clientId);
  const locations = await authorizedGoogleLocations(
    context.organizationId,
    clientId,
  );
  const selected = locations.find(
    (location) =>
      location.accountResourceName === accountResourceName &&
      location.locationResourceName === locationResourceName,
  );
  if (!selected) {
    throw new Error(
      "That Google location is no longer available. Reload the list and try again.",
    );
  }
  await saveGoogleLocation(context.organizationId, clientId, selected);
  await audit(
    context,
    "google_profile.location_selected",
    "google_business_profile",
    clientId,
    {
      accountResourceName: selected.accountResourceName,
      locationResourceName: selected.locationResourceName,
    },
    clientId,
  );
  return { connected: true };
}

export async function refreshSupabaseGoogleProfile(
  user: ChatGPTUser,
  clientId: string,
) {
  const context = await getTenantContext(user);
  requirePermission(context, "profiles.manage");
  await requireClient(context, clientId);
  const profile = await assertOk(
    supabase()
      .from("google_business_profiles")
      .select("account_id,location_id")
      .eq("organization_id", context.organizationId)
      .eq("client_id", clientId)
      .maybeSingle(),
  );
  if (!profile?.account_id || !profile?.location_id) {
    throw new Error("Choose a Google Business Profile location first.");
  }
  try {
    const locations = await authorizedGoogleLocations(
      context.organizationId,
      clientId,
    );
    const selected = locations.find(
      (location) =>
        location.accountResourceName === profile.account_id &&
        location.locationResourceName === profile.location_id,
    );
    if (!selected) {
      throw new Error(
        "The connected Google location is no longer available to this Google account.",
      );
    }
    await saveGoogleLocation(context.organizationId, clientId, selected);
    return { refreshed: true };
  } catch (error) {
    if (!(error instanceof GoogleConnectionDisconnectedError)) {
      await markGoogleProfileAttention(
        context.organizationId,
        clientId,
        safeIntegrationError(error),
      );
    }
    throw error;
  }
}

export async function disconnectSupabaseGoogleProfile(
  user: ChatGPTUser,
  clientId: string,
  source: "profile" | "calendar" = "profile",
) {
  const context = await getTenantContext(user);
  requirePermission(context, source === "calendar" ? "calendar.connect" : "profiles.connect");
  await requireClient(context, clientId);
  const result = await disconnectStoredGoogleAccess(context.organizationId, clientId, source);
  await audit(context, "google.disconnected", "provider_connection", clientId,
    {
      googleRevocationConfirmed: result.googleRevocationConfirmed,
      calendarAppointmentsRemoved: result.calendarAppointmentsRemoved,
    }, clientId);
  return result;
}

/**
 * Audio for one call, for somebody entitled to hear it.
 *
 * Three things are established before CallRail is contacted, in this order:
 * who the caller is, which client they are allowed to act for, and whether the
 * call they named belongs to that client. The third is what stops one client
 * reading another's recordings by guessing a call id — the row is looked up
 * inside the tenant, never looked up first and checked afterwards.
 *
 * A call that is not this tenant's is reported as not found, exactly as an id
 * that never existed would be. Saying "forbidden" would confirm it exists.
 */
export async function getSupabaseCallRailRecording(
  user: ChatGPTUser,
  input: { clientId: string; callId: string; range?: string | null },
): Promise<Response | null> {
  const context = await getTenantContext(user);
  // The permission to hear a call is the permission to work the lead it
  // belongs to, not the permission to configure CallRail. call_tracking.manage
  // governs the connection — the API key, the webhooks — and is held by
  // owners and admins. A manager or an employee can see the lead and the
  // contact, so refusing them the recording and the transcript would hide
  // part of a record they are already reading.
  requirePermission(context, "opportunities.write");
  const clientId = requireText(input.clientId, "Client", 100);
  // The real boundary: which clients this person may act for at all.
  await requireClient(context, clientId);

  const callId = requireText(input.callId, "Call", 100);
  const row = await assertOk(
    supabase()
      .from("callrail_calls")
      .select("callrail_call_id,recording_available")
      .eq("organization_id", context.organizationId)
      .eq("client_id", clientId)
      .eq("callrail_call_id", callId)
      .maybeSingle(),
  );
  // Not this client's call, or not a call at all. One answer for both.
  if (!row) throw new Error("Not found");
  // Ingestion recorded that CallRail had nothing. Asking anyway would spend a
  // request to be told the same.
  if (row.recording_available !== true) return null;

  const access = await loadCallRailApiAccess(context.organizationId, clientId);
  if (!access.accountId) return null;
  return getCallRailRecording(
    access.accountId,
    String(row.callrail_call_id),
    access.apiKey,
    input.range,
  );
}

export async function getSupabaseTwilioVisibleBalance(
  user: ChatGPTUser,
  clientId: string,
  bypassCache = false,
) {
  const context = await getTenantContext(user);
  requirePermission(context, "billing.read_shared");
  await requireClient(context, clientId);
  const connection = await assertOk(
    supabase()
      .from("provider_connections")
      .select("external_account_id,status,disconnected_at")
      .eq("organization_id", context.organizationId)
      .eq("client_id", clientId)
      .eq("provider", "twilio")
      .maybeSingle(),
  );
  if (!connection || !providerIsLinked(connection))
    throw new Error("Connect the customer's Twilio account first.");
  return getTwilioVisibleBalance(
    String(connection.external_account_id),
    bypassCache,
  );
}

export async function revokeSupabaseTwilioConnection(accountSid: string) {
  if (!accountSid) return;
  const now = new Date().toISOString();
  const found = await assertOk(
    supabase()
      .from("provider_connections")
      .select("client_id")
      .eq("provider", "twilio")
      .eq("external_account_id", accountSid)
      .maybeSingle(),
  );
  if (!found) return;
  await Promise.all([
    assertOk(
      supabase()
        .from("provider_connections")
        .update({
          status: "revoked",
          disconnected_at: now,
          last_error: "Authorization was revoked in Twilio.",
          updated_at: now,
        })
        .eq("external_account_id", accountSid),
    ),
    assertOk(
      supabase()
        .from("phone_system_configs")
        .update({
          provider_status: "revoked",
          missed_call_text_enabled: false,
          updated_at: now,
        })
        .eq("client_id", found.client_id),
    ),
  ]);
}

async function audit(
  context: TenantContext,
  action: string,
  recordType: string,
  recordId: string | null,
  metadata: Record<string, unknown> = {},
  clientId: string | null = context.clientId,
) {
  await assertOk(
    supabase().from("audit_events").insert({
      organization_id: context.organizationId,
      client_id: clientId,
      actor_email: context.email,
      action,
      record_type: recordType,
      record_id: recordId,
      metadata,
    }),
  );
}

// Remote connectors use the same tenant and role checks as the dashboard, but
// they fail closed and never use the D1 fallback.
export async function getSupabaseTenantContext(
  user: ChatGPTUser,
): Promise<SupabaseTenantContext> {
  return getTenantContext(user);
}

export function supabaseRoleHasPermission(
  context: SupabaseTenantContext,
  permission: CrmPermission,
): boolean {
  return rolePermissions[context.role].includes(permission);
}

export async function requireSupabaseClientAccess(
  context: SupabaseTenantContext,
  clientId: string,
): Promise<void> {
  await requireClient(context, clientId);
}

export async function writeSupabaseAuditEvent(
  context: SupabaseTenantContext,
  action: string,
  recordType: string,
  recordId: string | null,
  metadata: Record<string, unknown> = {},
  clientId: string | null = context.clientId,
): Promise<void> {
  await audit(context, action, recordType, recordId, metadata, clientId);
}

async function passwordActionMember(
  context: TenantContext,
  memberId: string,
  scope: "client" | "agency",
): Promise<{ profileId: string; email: string }> {
  let member: AnyRecord | null = null;
  if (scope === "client") {
    const lookup = supabase()
      .from("client_members")
      .select("profile_id,profiles(email)")
      .eq("id", memberId)
      .eq("organization_id", context.organizationId);
    member = await assertOk(applyClientScope(context, lookup).maybeSingle());
  } else {
    requireAgencyAdministrator(context);
    member = await assertOk(
      supabase()
        .from("organization_members")
        .select("profile_id,profiles(email)")
        .eq("id", memberId)
        .eq("organization_id", context.organizationId)
        .maybeSingle(),
    );
  }
  const profile = nestedOne(member?.profiles) ?? {};
  const email = String(profile.email ?? "").trim().toLowerCase();
  const profileId = member?.profile_id ? String(member.profile_id) : "";
  if (!profileId || !email) throw new Error("Team member not found.");
  return { profileId, email };
}

function mapClient(row: AnyRecord): CrmClient {
  return {
    id: String(row.id),
    businessName: String(row.business_name),
    industry: String(row.industry),
    website: nullable(row.website),
    phone: nullable(row.phone),
    email: nullable(row.email),
    address: nullable(row.address),
    city: String(row.city ?? ""),
    state: String(row.state ?? ""),
    zip: String(row.zip ?? ""),
    timeZone: String(row.time_zone ?? "America/Chicago"),
    status: String(row.status),
    monthlyAdBudgetCents: Number(row.monthly_ad_budget_cents ?? 0),
    assignedAccountManager: nullable(row.assigned_account_manager),
    serviceAreas: serviceAreas(row.service_areas),
    notes: String(row.notes ?? ""),
    createdAt: String(row.created_at),
  };
}

function mapContact(row: AnyRecord): CrmContact {
  return {
    id: String(row.id),
    clientId: String(row.client_id),
    firstName: String(row.first_name),
    lastName: String(row.last_name ?? ""),
    phone: nullable(row.phone),
    email: nullable(row.email),
    address: nullable(row.address),
    city: nullable(row.city),
    state: nullable(row.state),
    zip: nullable(row.zip),
    tags: tags(row.tags),
    marketingConsent: String(row.marketing_consent ?? "unknown"),
    lastInteractionAt: nullable(row.last_interaction_at),
    lifetimeValueCents: Number(row.lifetime_value_cents ?? 0),
    createdAt: String(row.created_at),
  };
}

function mapCompany(row: AnyRecord): CrmCompany {
  return {
    id: String(row.id),
    clientId: String(row.client_id),
    name: String(row.name),
    industry: nullable(row.industry),
    website: nullable(row.website),
    phone: nullable(row.phone),
    email: nullable(row.email),
    address: nullable(row.address),
    city: nullable(row.city),
    state: nullable(row.state),
    zip: nullable(row.zip),
    tags: tags(row.tags),
    notes: String(row.notes ?? ""),
    contactCount: 0,
    createdAt: String(row.created_at),
  };
}

function mapLead(row: AnyRecord): CrmLead {
  const contact = nestedOne(row.contacts) ?? {};
  const client = nestedOne(row.clients) ?? {};
  const stage = nestedOne(row.pipeline_stages) ?? {};
  return {
    id: String(row.id),
    clientId: String(row.client_id),
    clientName: String(client.business_name ?? "Client"),
    contactId: String(row.contact_id ?? ""),
    firstName: String(contact.first_name ?? ""),
    lastName: String(contact.last_name ?? ""),
    phone: nullable(contact.phone),
    email: nullable(contact.email),
    address: nullable(contact.address),
    city: nullable(contact.city),
    state: nullable(contact.state),
    zip: nullable(contact.zip),
    stageId: String(row.stage_id ?? ""),
    stageName: String(stage.name ?? "New"),
    stageColor: String(stage.color ?? "#60a5fa"),
    serviceRequested: String(row.service_requested),
    message: String(row.message ?? ""),
    source: String(row.source ?? "Manual"),
    campaign: nullable(row.campaign),
    metaCampaignId: metaCampaignIdFromAttribution(row.attribution),
    bookingTouch: readBookingTouch(row.attribution?.bookingTouch, Date.parse(row.first_contacted_at ?? row.created_at)),
    metaAdsetId: metaAdsetIdFromAttribution(row.attribution),
    metaAdId: metaAdIdFromAttribution(row.attribution),
    status: String(row.status ?? "NEW"),
    assignedUser: nullable(row.assigned_user),
    estimatedValueCents: Number(row.estimated_value_cents ?? 0),
    finalRevenueCents: Number(row.final_revenue_cents ?? 0),
    appointmentDate: nullable(row.appointment_date),
    appointmentStatus: String(row.appointment_status ?? "none"),
    appointmentStart: nullable(row.appointment_start),
    appointmentEnd: nullable(row.appointment_end),
    appointmentTimeZone: nullable(row.appointment_timezone),
    leadScore: Number(row.lead_score ?? 50),
    tags: tags(row.tags),
    consentStatus: String(row.consent_status ?? "unknown"),
    lostReason: nullable(row.lost_reason),
    lastContactedAt: nullable(row.last_contacted_at),
    firstContactedAt: nullable(row.first_contacted_at),
    nextFollowUpAt: nullable(row.next_follow_up_at),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapWebsite(row: AnyRecord): CrmWebsite {
  const analytics =
    row.analytics && typeof row.analytics === "object"
      ? (row.analytics as Record<string, unknown>)
      : {};
  return {
    id: String(row.id),
    clientId: String(row.client_id),
    name: String(row.name),
    domain: nullable(row.domain),
    status: String(row.status ?? "connected"),
    platform: String(analytics.platform ?? "other"),
    leadCaptureEnabled: analytics.leadCaptureEnabled !== false,
    lastLeadAt: nullable(analytics.lastLeadAt),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapPhoneConfig(row: AnyRecord): CrmPhoneConfig {
  return {
    id: String(row.id),
    clientId: String(row.client_id),
    provider: String(row.provider ?? "twilio"),
    phoneNumber: nullable(row.phone_number),
    forwardingNumber: nullable(row.forwarding_number),
    ringTimeoutSeconds: Number(row.ring_timeout_seconds ?? 20),
    voicemailEnabled: Boolean(row.voicemail_enabled),
    missedCallTextEnabled: Boolean(row.missed_call_text_enabled),
    missedCallMessage: String(row.missed_call_message ?? ""),
    cooldownMinutes: Number(row.cooldown_minutes ?? 20),
    providerStatus: String(row.provider_status ?? "not_configured"),
    a2pStatus: String(row.a2p_status ?? "not_started"),
    lastTestedAt: nullable(row.last_tested_at),
  };
}

function mapPhoneNumber(row: AnyRecord): CrmPhoneNumber {
  return {
    id: String(row.id),
    clientId: String(row.client_id),
    connectionId: nullable(row.connection_id),
    provider: String(row.provider),
    phoneNumber: String(row.normalized_phone_number ?? row.phone_number),
    displayName: String(row.display_name ?? row.phone_number),
    purpose: nullable(row.purpose),
    isActive: row.is_active !== false,
    isDefault: row.is_default === true,
  };
}

function mapPhoneCall(row: AnyRecord): CrmPhoneCall {
  return {
    id: String(row.id),
    clientId: String(row.client_id),
    contactId: nullable(row.contact_id),
    fromNumber: String(row.from_number),
    toNumber: String(row.to_number),
    status: String(row.status),
    direction: String(row.direction),
    durationSeconds:
      row.duration_seconds == null ? null : Number(row.duration_seconds),
    startedAt: String(row.started_at),
    missedCallTextSentAt: nullable(row.missed_call_text_sent_at),
  };
}

function mapUnifiedCall(row: AnyRecord): CrmCall {
  const direction = nullable(row.direction);
  const status = String(row.status ?? "unknown");
  const answered =
    typeof row.answered === "boolean"
      ? row.answered
      : answeredFromCallStatus(status);
  const provider = String(row.provider ?? "twilio").toLowerCase();
  const providerCallId = String(row.provider_call_id ?? row.provider_call_sid ?? "");
  return {
    id: String(row.id),
    clientId: String(row.client_id),
    contactId: nullable(row.contact_id),
    leadId: nullable(row.lead_id),
    provider,
    providerConnectionId: nullable(row.provider_connection_id),
    providerCallId,
    businessPhoneNumberId: nullable(row.business_phone_number_id),
    status,
    callrailCallId: provider === "callrail" ? providerCallId : "",
    direction,
    answered,
    durationSeconds:
      row.duration_seconds == null ? null : Number(row.duration_seconds),
    startedAt: nullable(row.started_at),
    endedAt: nullable(row.ended_at),
    trackingPhoneNumber: nullable(row.business_phone ?? row.to_number),
    businessPhoneNumber: nullable(row.business_phone ?? row.from_number),
    customerPhone: nullable(
      row.customer_phone ??
        (direction?.toLowerCase() === "outbound" ? row.to_number : row.from_number),
    ),
    customerName: nullable(row.customer_name),
    source: nullable(row.source),
    sourceName: nullable(row.source_name),
    medium: nullable(row.medium),
    campaign: nullable(row.campaign),
    classification: nullable(row.classification),
    callSummary: nullable(row.call_summary),
    transcript: nullable(row.transcript),
    recordingAvailable: row.recording_available === true,
    recordingDurationSeconds:
      row.recording_duration_seconds == null
        ? null
        : Number(row.recording_duration_seconds),
    ingestStatus: null,
    transcriptStatus: nullable(row.transcript_status),
    appointmentStatus: null,
    handledAt: nullable(row.handled_at),
    handledByCallId: nullable(row.handled_by_call_id),
  };
}

function mapConversation(row: AnyRecord): CrmConversation {
  const contact = nestedOne(row.contacts) ?? {};
  return {
    id: String(row.id),
    clientId: String(row.client_id),
    contactId: String(row.contact_id),
    contactName:
      `${contact.first_name ?? ""} ${contact.last_name ?? ""}`.trim() ||
      String(contact.phone ?? "Unknown contact"),
    contactPhone: nullable(contact.phone),
    status: String(row.status ?? "open"),
    unreadCount: Number(row.unread_count ?? 0),
    lastMessageAt: nullable(row.last_message_at),
  };
}

function mapMessage(row: AnyRecord): CrmMessage {
  return {
    id: String(row.id),
    clientId: String(row.client_id),
    conversationId: String(row.conversation_id),
    contactId: String(row.contact_id),
    direction: String(row.direction),
    body: String(row.body),
    status: String(row.status),
    automationKey: nullable(row.automation_key),
    createdAt: String(row.created_at),
  };
}

function mapAutomationRule(row: AnyRecord): CrmAutomationRule {
  return {
    id: String(row.id),
    clientId: String(row.client_id),
    name: String(row.name),
    triggerKey: String(row.trigger_key),
    enabled: Boolean(row.enabled),
    config: row.config && typeof row.config === "object" ? row.config : {},
    updatedAt: String(row.updated_at),
  };
}

function mapAutomationRun(row: AnyRecord): CrmAutomationRun {
  return {
    id: String(row.id),
    clientId: String(row.client_id),
    ruleId: nullable(row.rule_id),
    triggerEventId: String(row.trigger_event_id),
    status: String(row.status),
    error: nullable(row.error),
    startedAt: String(row.started_at),
    completedAt: nullable(row.completed_at),
  };
}

/**
 * How far back the bootstrap carries daily ad rows.
 *
 * Ninety days covers every range the dashboard offers with room for a
 * month-over-month comparison. Older spend stays in the table for reports that
 * ask for it; it is simply not shipped on every page load.
 */
function metaInsightsWindowStart(): string {
  const start = new Date();
  start.setUTCDate(start.getUTCDate() - 90);
  return start.toISOString().slice(0, 10);
}

function mapMetaAdInsight(row: AnyRecord): CrmMetaAdInsight {
  return {
    clientId: String(row.client_id),
    date: String(row.date_start),
    campaignId: String(row.campaign_id ?? ""),
    campaignName: String(row.campaign_name ?? ""),
    adsetId: String(row.adset_id ?? ""),
    adId: String(row.ad_id ?? ""),
    adName: String(row.ad_name ?? ""),
    spendCents: Number(row.spend_cents ?? 0),
    impressions: Number(row.impressions ?? 0),
    clicks: Number(row.clicks ?? 0),
    landingPageViews: Number(row.landing_page_views ?? 0),
    schedules: Number(row.schedules ?? 0),
    scheduleValueCents: Number(row.schedule_value_cents ?? 0),
  };
}

const AD_SPEND_PLATFORMS = new Set(["google", "tiktok", "microsoft", "nextdoor", "yelp", "other"]);

/**
 * The Ads tab's booking figures that live outside the main bootstrap tables.
 * Each read fails on its own: an environment that has not run the booking
 * funnel migration still loads, with these sections empty.
 */
async function loadBookingFunnelData(
  context: TenantContext,
): Promise<Pick<CrmBootstrap, "websiteDays" | "adSpendEntries" | "metaBookingSharing">> {
  // Same tenant scoping as the bootstrap's own query helper.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const scoped = <T>(table: string, select = "*") =>
    applyClientScope(
      context,
      supabase().from(table).select(select).eq("organization_id", context.organizationId),
    );
  const since = metaInsightsWindowStart();
  const [days, spend, sharing] = await Promise.all([
    assertOk(
      scoped<AnyRecord>("website_event_days", "client_id,day,ad_platform,visitors,booking_attempts")
        .gte("day", since)
        .order("day", { ascending: false })
        .limit(5000),
    ).catch(() => [] as AnyRecord[]),
    assertOk(
      scoped<AnyRecord>("ad_spend_entries", "id,client_id,platform,spent_on,amount_cents,note")
        .gte("spent_on", since)
        .order("spent_on", { ascending: false })
        .limit(2000),
    ).catch(() => [] as AnyRecord[]),
    assertOk(
      scoped<AnyRecord>("meta_conversion_credentials", "client_id,share_square_bookings"),
    ).catch(() => [] as AnyRecord[]),
  ]);
  return {
    websiteDays: ((days ?? []) as AnyRecord[]).map((row) => ({
      clientId: String(row.client_id),
      date: String(row.day),
      adPlatform: String(row.ad_platform ?? "none"),
      visitors: Number(row.visitors ?? 0),
      bookingAttempts: Number(row.booking_attempts ?? 0),
    })),
    adSpendEntries: ((spend ?? []) as AnyRecord[])
      .filter((row) => AD_SPEND_PLATFORMS.has(String(row.platform)))
      .map((row) => ({
        id: String(row.id),
        clientId: String(row.client_id),
        platform: String(row.platform),
        spentOn: String(row.spent_on),
        amountCents: Number(row.amount_cents ?? 0),
        note: nullable(row.note),
      })),
    metaBookingSharing: ((sharing ?? []) as AnyRecord[]).map((row) => ({
      clientId: String(row.client_id),
      enabled: row.share_square_bookings === true,
    })),
  };
}

function mapMetaAdsBackfill(row: AnyRecord): CrmMetaAdsBackfill {
  const status = String(row.status ?? "running");
  return {
    clientId: String(row.client_id),
    runId: String(row.id),
    status: (["running", "completed", "failed", "canceled"].includes(status)
      ? status
      : "running") as CrmMetaAdsBackfill["status"],
    since: String(row.requested_since ?? ""),
    until: String(row.requested_until ?? ""),
    daysTotal: Number(row.days_total ?? 0),
    daysDone: Number(row.days_done ?? 0),
    rowsWritten: Number(row.rows_written ?? 0),
    lastError: nullable(row.last_error),
    startedAt: String(row.started_at ?? ""),
    finishedAt: nullable(row.finished_at),
  };
}

function mapProviderConnection(row: AnyRecord): CrmProviderConnection {
  const publicConfig =
    row.public_config && typeof row.public_config === "object"
      ? (row.public_config as Record<string, unknown>)
      : {};
  const isLinked = providerIsLinked(row);
  return {
    id: String(row.id),
    clientId: String(row.client_id),
    provider: String(row.provider),
    status: String(row.status),
    isLinked,
    isActive: providerIsActive(row),
    billingOwner: String(row.billing_owner ?? "customer"),
    accountLabel: nullable(row.external_account_name),
    accountStatus: providerAccountStatus(row),
    accountType: nullable(publicConfig.accountType),
    mode: nullable(publicConfig.mode),
    setupStatus: nullable(publicConfig.setupStatus),
    companyName: nullable(publicConfig.companyName),
    dniActive:
      typeof publicConfig.dniActive === "boolean"
        ? publicConfig.dniActive
        : null,
    callScribeEnabled:
      typeof publicConfig.callScribeEnabled === "boolean"
        ? publicConfig.callScribeEnabled
        : null,
    scriptUrl: nullable(publicConfig.scriptUrl),
    callIngestionEnabled:
      typeof publicConfig.callIngestionEnabled === "boolean"
        ? publicConfig.callIngestionEnabled
        : null,
    callIngestionConfigured:
      typeof publicConfig.callIngestionConfigured === "boolean"
        ? publicConfig.callIngestionConfigured
        : null,
    callIngestionCleanupPending:
      typeof publicConfig.callIngestionCleanupPending === "boolean"
        ? publicConfig.callIngestionCleanupPending
        : null,
    callIngestionEvents: Array.isArray(publicConfig.callIngestionEvents)
      ? publicConfig.callIngestionEvents.map(String)
      : [],
    chargesEnabled:
      typeof publicConfig.chargesEnabled === "boolean"
        ? publicConfig.chargesEnabled
        : null,
    payoutsEnabled:
      typeof publicConfig.payoutsEnabled === "boolean"
        ? publicConfig.payoutsEnabled
        : null,
    detailsSubmitted:
      typeof publicConfig.detailsSubmitted === "boolean"
        ? publicConfig.detailsSubmitted
        : null,
    currentlyDueCount:
      publicConfig.currentlyDueCount == null
        ? null
        : Number(publicConfig.currentlyDueCount),
    pastDueCount:
      publicConfig.pastDueCount == null
        ? null
        : Number(publicConfig.pastDueCount),
    pendingVerificationCount:
      publicConfig.pendingVerificationCount == null
        ? null
        : Number(publicConfig.pendingVerificationCount),
    disabledReason: nullable(publicConfig.disabledReason),
    currentDeadline: nullable(publicConfig.currentDeadline),
    country: nullable(publicConfig.country),
    livemode: typeof row.livemode === "boolean" ? row.livemode : null,
    balance: null,
    balanceStatus: isLinked ? "shared" : "unavailable",
    currency: nullable(publicConfig.currency),
    todaySpend: publicConfig.todaySpend == null ? null : Number(publicConfig.todaySpend),
    monthSpend: publicConfig.monthSpend == null ? null : Number(publicConfig.monthSpend),
    monthCalls: publicConfig.monthCalls == null ? null : Number(publicConfig.monthCalls),
    monthMessages: publicConfig.monthMessages == null ? null : Number(publicConfig.monthMessages),
    scopes: Array.isArray(row.scopes) ? row.scopes.map(String) : [],
    connectedAt: nullable(row.connected_at),
    disconnectedAt: nullable(row.disconnected_at),
    lastHealthCheckAt: nullable(row.last_health_check_at),
    lastError: nullable(row.last_error),
  };
}

function redactSharedBalance(
  connection: CrmProviderConnection,
  canReadSharedBilling: boolean,
) {
  if (canReadSharedBilling) return connection;
  return {
    ...connection,
    balance: null,
    balanceStatus: connection.isLinked ? "restricted" : "unavailable",
  };
}

function mapWorkflow(row: AnyRecord, versions: AnyRecord[]): CrmWorkflow {
  const version = versions.find(
    (item) =>
      String(item.workflow_id) === String(row.id) &&
      Number(item.version) === Number(row.current_version),
  );
  const graph = validateWorkflowGraph(version?.graph).graph;
  return {
    id: String(row.id),
    clientId: String(row.client_id),
    name: String(row.name),
    description: String(row.description ?? ""),
    status: String(row.status),
    triggerKey: String(row.trigger_key),
    currentVersion: Number(row.current_version ?? 1),
    publishedVersion:
      row.published_version == null ? null : Number(row.published_version),
    graph,
    updatedAt: String(row.updated_at),
  };
}

function mapWorkflowRun(row: AnyRecord): CrmWorkflowRun {
  return {
    id: String(row.id),
    clientId: String(row.client_id),
    workflowId: String(row.workflow_id),
    version: Number(row.version),
    triggerKey: String(row.trigger_key),
    status: String(row.status),
    isTest: Boolean(row.is_test),
    error: nullable(row.error),
    startedAt: String(row.started_at),
    completedAt: nullable(row.completed_at),
  };
}

/**
 * Whether this person has an Onboarding tab, and whether it is waiting on them.
 * Undefined hides the tab, including while the tables are not migrated yet.
 */
async function onboardingState(context: TenantContext): Promise<CrmBootstrap["onboarding"]> {
  const isClient = Boolean(context.clientId);
  if (isClient
    ? !["CLIENT_OWNER", "CLIENT_MANAGER"].includes(context.role)
    : !rolePermissions[context.role].includes("clients.manage"))
    return undefined;
  const request = supabase()
    .from("client_onboardings")
    .select("client_done_at")
    .eq("organization_id", context.organizationId)
    .is("finished_at", null);
  const { data, error } = await (isClient ? request.eq("client_id", context.clientId!) : request).limit(1);
  if (error) {
    console.error("Onboarding is unavailable.", error.message);
    return undefined;
  }
  if (!isClient) return { waitingOnClient: false };
  return data.length ? { waitingOnClient: !data[0].client_done_at } : undefined;
}

export async function getSupabaseCrmBootstrap(
  user: ChatGPTUser,
): Promise<CrmBootstrap> {
  const context = await getTenantContext(user);

  // The generic documents the expected row shape until generated Supabase types are available.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const query = <T>(table: string, select = "*", clientColumn = "client_id") => {
    const builder = supabase()
      .from(table)
      .select(select)
      .eq("organization_id", context.organizationId);
    return applyClientScope(context, builder, clientColumn);
  };
  const allowedClientIds = clientAccessList(context);
  const onboardingRequest = onboardingState(context);
  const stageQuery = supabase()
    .from("pipeline_stages")
    .select(allowedClientIds ? "*,pipelines!inner(client_id)" : "*")
    .eq("organization_id", context.organizationId)
    .order("position");
  if (allowedClientIds) {
    stageQuery.or(`client_id.is.null,client_id.in.(${allowedClientIds.join(",")})`, {
      referencedTable: "pipelines",
    });
  }

  const [
    clients,
    contacts,
    companies,
    websites,
    leads,
    stages,
    tasks,
    appointments,
    notes,
    auditEvents,
    phoneConfigs,
    phoneNumbers,
    phoneCalls,
    conversations,
    messages,
    automationRules,
    automationRuns,
    providerConnections,
    aiAuthorizations,
    aiActivityEvents,
    googleProfiles,
    googleCredentialRefs,
    reviewRequests,
    reviewSettings,
    callrailCalls,
    workflows,
    workflowVersions,
    workflowRuns,
    metaAdInsights,
    metaAdsBackfills,
  ] = await Promise.all([
    assertOk(
      query<AnyRecord>("clients", "*", "id")
        .neq("status", "archived")
        .order("business_name"),
    ),
    assertOk(
      query<AnyRecord>("contacts")
        .is("archived_at", null)
        .order("created_at", { ascending: false }),
    ),
    assertOk(
      query<AnyRecord>("companies").is("archived_at", null).order("name"),
    ),
    assertOk(
      query<AnyRecord>("websites").order("updated_at", { ascending: false }),
    ),
    assertOk(
      query<AnyRecord>(
        "leads",
        "*,clients(business_name),contacts(first_name,last_name,phone,email,address,city,state,zip),pipeline_stages(name,color,slug)",
      )
        .is("archived_at", null)
        .order("created_at", { ascending: false }),
    ),
    assertOk(stageQuery),
    assertOk(
      query<AnyRecord>("tasks").order("due_at", {
        ascending: true,
        nullsFirst: false,
      }),
    ),
    assertOk(
      query<AnyRecord>(
        "appointments",
        "*,clients(business_name),contacts(first_name,last_name)",
      ).order("starts_at", { ascending: true }),
    ),
    assertOk(
      query<AnyRecord>("notes")
        .order("created_at", { ascending: false })
        .limit(200),
    ),
    rolePermissions[context.role].includes("audit.read")
      ? assertOk(
          query<AnyRecord>("audit_events")
            .order("created_at", { ascending: false })
            .limit(150),
        )
      : Promise.resolve([]),
    assertOk(
      query<AnyRecord>("phone_system_configs").order("updated_at", {
        ascending: false,
      }),
    ),
    assertOk(
      query<AnyRecord>(
        "phone_numbers",
        "id,client_id,connection_id,provider,phone_number,normalized_phone_number," +
          "display_name,purpose,is_active,is_default",
      ).order("display_name"),
    ).catch((error) => {
      console.error("Phone number registry is not migrated yet.", error);
      return [] as AnyRecord[];
    }),
    assertOk(
      query<AnyRecord>(
        "phone_calls",
        "id,client_id,contact_id,lead_id,provider_call_sid,provider," +
          "provider_connection_id,provider_call_id,business_phone_number_id," +
          "direction,from_number,to_number,status,answered,duration_seconds," +
          "started_at,ended_at,customer_phone,business_phone,customer_name," +
          "source,source_name,medium,campaign,classification,call_summary," +
          "transcript,transcript_status,recording_available," +
          "recording_duration_seconds,handled_at,handled_by_call_id," +
          "missed_call_text_sent_at",
      )
        .order("started_at", { ascending: false })
        .limit(500),
    ).catch((error) => {
      console.error("Unified phone call fields are not migrated yet.", error);
      return assertOk(
        query<AnyRecord>(
          "phone_calls",
          "id,client_id,contact_id,lead_id,provider_call_sid,direction," +
            "from_number,to_number,status,duration_seconds,started_at,ended_at," +
            "recording_url,missed_call_text_sent_at",
        )
          .order("started_at", { ascending: false })
          .limit(500),
      );
    }),
    assertOk(
      query<AnyRecord>(
        "conversations",
        "*,contacts(first_name,last_name,phone)",
      )
        .order("last_message_at", { ascending: false, nullsFirst: false })
        .limit(200),
    ),
    assertOk(
      query<AnyRecord>("messages")
        .order("created_at", { ascending: true })
        .limit(500),
    ),
    assertOk(
      query<AnyRecord>("automation_rules").order("updated_at", {
        ascending: false,
      }),
    ),
    assertOk(
      query<AnyRecord>("automation_runs")
        .order("started_at", { ascending: false })
        .limit(200),
    ),
    assertOk(
      query<AnyRecord>("provider_connections").order("updated_at", {
        ascending: false,
      }),
    ),
    rolePermissions[context.role].includes("ai_connector.manage")
      ? (() => {
          let builder = supabase()
            .from("ai_authorizations")
            .select("*,ai_oauth_clients(client_name)")
            .eq("organization_id", context.organizationId)
            .order("connected_at", { ascending: false })
            .limit(100);
          if (context.clientId) {
            builder = builder.contains("allowed_client_ids", [context.clientId]);
          }
          return assertOk(builder).catch((error) => {
            console.error("AI connector tables are not migrated yet.", error);
            return [] as AnyRecord[];
          });
        })()
      : Promise.resolve([] as AnyRecord[]),
    rolePermissions[context.role].includes("ai_connector.manage")
      ? (() => {
          let builder = supabase()
            .from("audit_events")
            .select("id,client_id,action,record_id,metadata,created_at")
            .eq("organization_id", context.organizationId)
            .like("action", "ai.%")
            .order("created_at", { ascending: false })
            .limit(100);
          if (context.clientId) builder = builder.eq("client_id", context.clientId);
          return assertOk(builder);
        })()
      : Promise.resolve([] as AnyRecord[]),
    assertOk(
      query<AnyRecord>("google_business_profiles").order("updated_at", {
        ascending: false,
      }),
    ).catch((error) => {
      console.error("Google Business Profile table is not migrated yet.", error);
      return [] as AnyRecord[];
    }),
    rolePermissions[context.role].includes("profiles.connect")
      ? assertOk(
          query<AnyRecord>("google_business_credentials", "client_id"),
        ).catch((error) => {
          console.error("Google credential table is not migrated yet.", error);
          return [] as AnyRecord[];
        })
      : Promise.resolve([] as AnyRecord[]),
    assertOk(
      query<AnyRecord>(
        "review_requests",
        // Two foreign keys reach contacts (contact_id, and the tenant-scoped
        // organization_id+client_id+contact_id one), so PostgREST needs the
        // embed named or it refuses the whole query.
        "*,contacts!review_requests_contact_id_fkey(first_name,last_name)",
      )
        .order("created_at", { ascending: false })
        .limit(250),
    ).catch((error) => {
      console.error("Reviews workspace tables are not migrated yet.", error);
      return [] as AnyRecord[];
    }),
    assertOk(
      query<AnyRecord>("review_settings").order("updated_at", {
        ascending: false,
      }),
    ).catch((error) => {
      console.error("Review settings table is not migrated yet.", error);
      return [] as AnyRecord[];
    }),
    // Tenant scope comes from `query`, which pins the organization and applies
    // the caller's client scope. A call is never loaded outside it.
    //
    // Gated on the same permission as the recording route, so a transcript
    // and a summary cannot arrive by a route the audio would be refused on.
    !hasPermission(context, "opportunities.write")
      ? Promise.resolve([] as AnyRecord[])
      : assertOk(
      query<AnyRecord>(
        "callrail_calls",
        "id,client_id,contact_id,lead_id,callrail_call_id,direction,answered," +
          "duration_seconds,started_at,ended_at,tracking_phone_number,business_phone_number," +
          "customer_phone_e164,customer_name,source,source_name,medium,campaign," +
          "classification,call_summary,transcript,transcript_status,appointment_status," +
          "recording_available,recording_duration_seconds,ingest_status",
      )
        .order("started_at", { ascending: false })
        .limit(500),
    ).catch((error) => {
      console.error("CallRail call tables are not migrated yet.", error);
      return [] as AnyRecord[];
    }),
    assertOk(
      query<AnyRecord>("workflows").order("updated_at", { ascending: false }),
    ),
    assertOk(
      query<AnyRecord>("workflow_versions").order("version", {
        ascending: false,
      }),
    ),
    assertOk(
      query<AnyRecord>("workflow_runs")
        .order("started_at", { ascending: false })
        .limit(200),
    ),
    // Ninety days of daily ad rows: enough for every range the dashboard
    // offers, small enough to ship in the bootstrap alongside everything else.
    // Wrapped in its own catch like the other late tables, so an environment
    // that has not run the migration still loads the rest of the workspace.
    assertOk(
      query<AnyRecord>(
        "meta_ad_insights",
        "client_id,date_start,campaign_id,campaign_name,adset_id,ad_id,ad_name," +
          "spend_cents,impressions,clicks,landing_page_views,schedules,schedule_value_cents",
      )
        .gte("date_start", metaInsightsWindowStart())
        .order("date_start", { ascending: false })
        .limit(5000),
    ).catch((error) => {
      console.error("Meta Ads insight tables are not migrated yet.", error);
      return [] as AnyRecord[];
    }),
    // Newest first; the mapper keeps one per client, so a finished run stays
    // visible until a new one replaces it.
    assertOk(
      query<AnyRecord>(
        "meta_ads_backfill_runs",
        "id,client_id,status,requested_since,requested_until,days_total," +
          "days_done,rows_written,last_error,started_at,finished_at",
      )
        .order("started_at", { ascending: false })
        .limit(200),
    ).catch((error) => {
      console.error("Meta Ads backfill table is not migrated yet.", error);
      return [] as AnyRecord[];
    }),
  ]);

  const clientRows = (clients ?? []) as AnyRecord[];
  const contactRows = (contacts ?? []) as AnyRecord[];
  const companyRows = (companies ?? []) as AnyRecord[];
  const websiteRows = (websites ?? []) as AnyRecord[];
  const leadRows = (leads ?? []) as AnyRecord[];
  const stageRows = (stages ?? []) as AnyRecord[];
  const taskRows = (tasks ?? []) as AnyRecord[];
  const appointmentRows = linkAppointmentRows((appointments ?? []) as AnyRecord[], leadRows.map(mapLead));
  const noteRows = (notes ?? []) as AnyRecord[];
  const phoneNumberRows = (phoneNumbers ?? []) as AnyRecord[];
  const phoneCallRows = (phoneCalls ?? []) as AnyRecord[];
  const callRows = (callrailCalls ?? []) as AnyRecord[];
  const auditRows = (auditEvents ?? []) as AnyRecord[];
  const providerConnectionRows = (providerConnections ?? []) as AnyRecord[];
  const aiAuthorizationRows = (aiAuthorizations ?? []) as AnyRecord[];
  const aiActivityRows = (aiActivityEvents ?? []) as AnyRecord[];
  const googleProfileRows = (googleProfiles ?? []) as AnyRecord[];
  const reviewRequestRows = (reviewRequests ?? []) as AnyRecord[];
  const reviewSettingRows = (reviewSettings ?? []) as AnyRecord[];
  const googleCredentialClientIds = new Set(
    ((googleCredentialRefs ?? []) as AnyRecord[]).map((row) =>
      String(row.client_id),
    ),
  );
  const normalizedCalls = phoneCallRows.map(mapUnifiedCall);
  const normalizedCallKeys = new Set(
    normalizedCalls.map((call) => `${call.provider}:${call.providerCallId}`),
  );
  // During a rolling deployment the projection migration may not have copied
  // every historical CallRail row yet. Keep those calls visible once, then the
  // normalized row naturally wins after the trigger catches up.
  for (const row of callRows) {
    const providerCallId = String(row.callrail_call_id);
    if (normalizedCallKeys.has(`callrail:${providerCallId}`)) continue;
    normalizedCalls.push({
      id: String(row.id),
      clientId: String(row.client_id),
      contactId: nullable(row.contact_id),
      leadId: nullable(row.lead_id),
      provider: "callrail",
      providerConnectionId: null,
      providerCallId,
      businessPhoneNumberId: null,
      status:
        row.answered === true
          ? "completed"
          : row.answered === false
            ? "no-answer"
            : String(row.ingest_status ?? "processing"),
      callrailCallId: providerCallId,
      direction: nullable(row.direction),
      answered: typeof row.answered === "boolean" ? row.answered : null,
      durationSeconds:
        typeof row.duration_seconds === "number" ? row.duration_seconds : null,
      startedAt: nullable(row.started_at),
      endedAt: nullable(row.ended_at),
      trackingPhoneNumber: nullable(row.tracking_phone_number),
      businessPhoneNumber: nullable(row.business_phone_number),
      customerPhone: nullable(row.customer_phone_e164),
      customerName: nullable(row.customer_name),
      source: nullable(row.source),
      sourceName: nullable(row.source_name),
      medium: nullable(row.medium),
      campaign: nullable(row.campaign),
      classification: nullable(row.classification),
      callSummary: nullable(row.call_summary),
      transcript: nullable(row.transcript),
      recordingAvailable: row.recording_available === true,
      recordingDurationSeconds:
        typeof row.recording_duration_seconds === "number"
          ? row.recording_duration_seconds
          : null,
      ingestStatus: nullable(row.ingest_status),
      transcriptStatus: nullable(row.transcript_status),
      appointmentStatus: nullable(row.appointment_status),
      handledAt: null,
      handledByCallId: null,
    });
  }
  normalizedCalls.sort((left, right) =>
    (right.startedAt ?? "").localeCompare(left.startedAt ?? ""),
  );
  const legacyBalanceRows = providerConnectionRows.filter((row) => {
    const publicConfig =
      row.public_config && typeof row.public_config === "object"
        ? (row.public_config as Record<string, unknown>)
        : {};
    return (
      String(row.provider) === "twilio" &&
      (Object.prototype.hasOwnProperty.call(publicConfig, "balance") ||
        Object.prototype.hasOwnProperty.call(publicConfig, "balanceStatus"))
    );
  });
  if (legacyBalanceRows.length) {
    try {
      await Promise.all(
        legacyBalanceRows.map((row) => {
          const publicConfig = {
            ...(row.public_config as Record<string, unknown>),
          };
          delete publicConfig.balance;
          delete publicConfig.balanceStatus;
          row.public_config = publicConfig;
          return assertOk(
            supabase()
              .from("provider_connections")
              .update({
                public_config: publicConfig,
                updated_at: new Date().toISOString(),
              })
              .eq("id", String(row.id))
              .eq("organization_id", context.organizationId),
          );
        }),
      );
    } catch (error) {
      console.error("Could not remove a legacy stored Twilio balance.", error);
    }
  }

  // Only owners receive the agency roster and its assignment lists.
  let teamMembers: CrmTeamMember[] = [];
  if (supabaseRoleHasPermission(context, "team.manage") || context.role === "LB_ADMIN") {
    try {
      const clientMemberQuery = supabase()
        .from("client_members")
        .select(
          "id,profile_id,role,status,client_id,profiles(email,display_name),clients(business_name)",
        )
        .eq("organization_id", context.organizationId);
      const [agencyRows, clientRows] = await Promise.all([
        clientAccessList(context)
          ? Promise.resolve([] as AnyRecord[])
          : assertOk(
              supabase()
                .from("organization_members")
                .select("id,profile_id,role,status,profiles(email,display_name)")
                .eq("organization_id", context.organizationId),
            ),
        assertOk(applyClientScope(context, clientMemberQuery)),
      ]);
      const mapMember = (row: AnyRecord, clientScoped: boolean): CrmTeamMember => {
        const profile = nestedOne(row.profiles) ?? {};
        const client = clientScoped ? (nestedOne(row.clients) ?? {}) : null;
        return {
          id: String(row.id),
          email: String(profile.email ?? ""),
          displayName: String(profile.display_name ?? profile.email ?? "Member"),
          role: String(row.role) as CrmRole,
          status: String(row.status ?? "active"),
          lastLoginAt: null,
          clientId: clientScoped ? String(row.client_id) : null,
          clientName: client ? String(client.business_name ?? "") : null,
        };
      };
      const allClientMembers = (clientRows ?? []) as AnyRecord[];
      const allAgencyMembers = (agencyRows ?? []) as AnyRecord[];
      teamMembers = [
        ...allAgencyMembers.map((row) => {
          const member = mapMember(row, false);
          if (normalizeCrmRole(row.role) === "LB_ADMIN") {
            member.assignedClientIds = allClientMembers
              .filter((entry) => entry.profile_id === row.profile_id && entry.status === "active" && normalizeCrmRole(entry.role) === "LB_ADMIN")
              .map((entry) => String(entry.client_id));
          }
          return member;
        }),
        ...allClientMembers
          .filter((row) => normalizeCrmRole(row.role) !== "LB_ADMIN")
          .map((row) => mapMember(row, true)),
      ];
    } catch (error) {
      console.error("Team roster could not be loaded.", error);
    }
  }

  // Fault-isolated: a preferences hiccup must degrade to the classic theme,
  // never bubble up and trip the silent whole-bootstrap fallback to D1.
  let viewerTheme: CrmTheme = "classic";
  let viewerBackdrop: CrmBackdrop = DEFAULT_CRM_BACKDROP;
  let viewerBackdropBlur: CrmBackdropBlur = DEFAULT_CRM_BACKDROP_BLUR;
  try {
    const preference = await assertOk(
      supabase()
        .from("user_preferences")
        // "*" rather than a column list: a database that has not yet run the
        // backdrop migration must still yield the theme, not trip this read.
        .select("*")
        .eq("email", context.email)
        .maybeSingle(),
    );
    if (preference && CRM_THEMES.includes(preference.theme as CrmTheme))
      viewerTheme = preference.theme as CrmTheme;
    if (preference && isCrmBackdrop(preference.backdrop))
      viewerBackdrop = preference.backdrop;
    if (preference && isCrmBackdropBlur(preference.backdrop_blur))
      viewerBackdropBlur = preference.backdrop_blur;
  } catch (error) {
    console.error("User theme preference could not be loaded.", error);
  }

  // Fault-isolated for the same reason as the theme read above: white-label
  // branding is cosmetic, and a hiccup here must not bubble up and trip the
  // silent whole-bootstrap fallback to D1.
  //
  // Loaded for every client already in `clientRows`, which is tenant-scoped,
  // so a client user only ever sees their own branding.
  let brandingList: TenantBranding[] = [];
  try {
    const clientIds = clientRows.map((row) => String(row.id));
    if (clientIds.length) {
      const rows = (await assertOk(
        supabase()
          .from("client_branding")
          .select(
            "client_id,app_name,logo_url,icon_url,primary_color,accent_color,subdomain,notification_preferences",
          )
          .in("client_id", clientIds),
      )) as AnyRecord[] | null;
      const stored = new Map(
        (rows ?? []).map((row) => [String(row.client_id), row]),
      );
      brandingList = clientRows.map((row) => {
        const id = String(row.id);
        const businessName = String(row.business_name ?? "");
        const saved = stored.get(id);
        return resolveBranding({
          clientId: id,
          businessName,
          appName: saved?.app_name ? String(saved.app_name) : businessName,
          logoUrl: saved?.logo_url ?? null,
          iconUrl: saved?.icon_url ?? null,
          primaryColor: saved?.primary_color ?? null,
          accentColor: saved?.accent_color ?? null,
          subdomain: saved?.subdomain ?? null,
          notifications: saved?.notification_preferences ?? null,
        });
      });
    }
  } catch (error) {
    console.error("Tenant branding could not be loaded.", error);
  }

  // Square status for the Connections tab: labels and status only, scoped to
  // the businesses in clientRows (already tenant-scoped) plus the agency's own
  // account for agency viewers. Fault-isolated: a Square hiccup must not take
  // the CRM down.
  let squareConnections: CrmSquareStatus[] = [];
  const squareAppointments: CrmAppointment[] = [];
  try {
    const squareClientIds = clientRows.map((row) => String(row.id));
    const rows = (await assertOk(
        query<AnyRecord>("square_connections", "id,client_id,status,environment,merchant_name,location_name,connected_at,scopes"),
    )) as AnyRecord[] | null;
    squareConnections = (rows ?? [])
      .filter((row) =>
        row.client_id == null ? allowedClientIds === null : squareClientIds.includes(String(row.client_id)),
      )
      .map((row) => ({
        clientId: row.client_id == null ? null : String(row.client_id),
        status: String(row.status ?? "connected"),
        environment: String(row.environment ?? ""),
        merchantName: row.merchant_name ? String(row.merchant_name) : null,
        locationName: row.location_name ? String(row.location_name) : null,
        connectedAt: row.connected_at ? String(row.connected_at) : null,
      }));
    const bookingAccounts = (rows ?? []).filter(row => row.environment === "production" &&
      ["connected", "attention"].includes(row.status) && squareClientIds.includes(String(row.client_id)) &&
      row.scopes?.includes("APPOINTMENTS_ALL_READ"));
    if (bookingAccounts.length) {
      // Explicit links only. Square remains the appointment editor.
      const imported = await assertOk(query<AnyRecord>("square_booking_records",
        "id,client_id,lead_id,contact_id,customer_name,status,starts_at,ends_at,booked_at,value_cents,value_currency,meta_status")
        .in("connection_id", bookingAccounts.map(row => row.id))
        .not("first_confirmed_at", "is", null).order("booked_at", { ascending: false })) as AnyRecord[] | null;
      for (const row of imported ?? []) {
        const client = clientRows.find(c => c.id === row.client_id);
        if (!client) continue;
        squareAppointments.push({
          id: "square:" + row.id, source: "square", clientId: String(row.client_id),
          bookedAt: String(row.booked_at),
          valueCurrency: nullable(row.value_currency),
          valueCents: row.value_cents == null ? null : Number(row.value_cents),
          metaStatus: row.meta_status ?? null,
          canViewSquareContact: isLbOwner(context.role) || context.role === "CLIENT_OWNER" || context.role === "CLIENT_MANAGER",
          clientName: String(client.business_name ?? "Client"), leadId: nullable(row.lead_id), contactId: String(row.contact_id ?? ""),
          contactName: String(row.customer_name || "Square customer"), assignedEmployee: null,
          serviceType: "Square online booking", startsAt: String(row.starts_at), endsAt: String(row.ends_at),
          address: null, notes: "", status: String(row.status),
        });
      }
    }
  } catch {
    console.error("Square status or appointments could not be loaded.");
  }

  const bookingFunnel = await loadBookingFunnelData(context);

  // Include read-only times in lead details without adding a second calendar
  // entry, changing editable appointment rows or triggering reminders.
  const leadAppointments = appointmentRows.concat(squareAppointments.filter(a => a.leadId).map(a => ({
    id: a.id, client_id: a.clientId, lead_id: a.leadId, starts_at: a.startsAt, ends_at: a.endsAt, status: a.status,
  })));

  // Fault-isolated for the same reason as the reads above. Only a client user
  // has a tenant to register devices against; an agency viewer sees no count.
  let subscribedDevices = 0;
  try {
    if (context.clientId)
      subscribedDevices = await subscriptionCountForEmail(
        context.clientId,
        context.email,
      );
  } catch (error) {
    console.error("Push subscription count could not be loaded.", error);
  }

  return {
    viewer: {
      name: context.name,
      email: context.email,
      role: context.role,
      clientId: context.clientId,
      isAgency: !context.clientId,
      canViewAllClients: clientAccessList(context) === null,
      permissions: rolePermissions[context.role],
      theme: viewerTheme,
      backdrop: viewerBackdrop,
      backdropBlur: viewerBackdropBlur,
    },
    organization: {
      id: context.organizationId,
      name: ORGANIZATION_NAME,
    },
    clients: clientRows.map(mapClient),
    branding: brandingList,
    pwaRuntime: {
      tenantRootDomain: tenantRootDomains()[0] ?? null,
      hostRoutingEnabled: hostBasedRoutingEnabled(),
    },
    pushRuntime: {
      configured: pushConfigured(),
      vapidPublicKey: vapidPublicKey(),
      subscribedDevices,
    },
    leads: leadRows.map((row: AnyRecord) => projectLeadAppointment(mapLead(row), leadAppointments)),
    contacts: contactRows.map(mapContact),
    companies: companyRows.map(mapCompany),
    websites: websiteRows.map(mapWebsite),
    phoneConfigs: ((phoneConfigs ?? []) as AnyRecord[]).map(mapPhoneConfig),
    phoneNumbers: phoneNumberRows.map(mapPhoneNumber),
    phoneCalls: phoneCallRows.map(mapPhoneCall),
    conversations: ((conversations ?? []) as AnyRecord[]).map(mapConversation),
    messages: ((messages ?? []) as AnyRecord[]).map(mapMessage),
    automationRules: ((automationRules ?? []) as AnyRecord[]).map(
      mapAutomationRule,
    ),
    automationRuns: ((automationRuns ?? []) as AnyRecord[]).map(
      mapAutomationRun,
    ),
    providerConnections: providerConnectionRows.map(
      (row) =>
        redactSharedBalance(
          mapProviderConnection(row),
          rolePermissions[context.role].includes("billing.read_shared"),
        ),
    ),
    metaAdInsights: ((metaAdInsights ?? []) as AnyRecord[]).map(
      mapMetaAdInsight,
    ),
    ...bookingFunnel,
    metaAdsBackfills: (() => {
      // One row per client: the newest, because the query is already ordered
      // and older runs are history nothing in the interface asks for.
      const seen = new Set<string>();
      return ((metaAdsBackfills ?? []) as AnyRecord[])
        .map(mapMetaAdsBackfill)
        .filter((run) => {
          if (seen.has(run.clientId)) return false;
          seen.add(run.clientId);
          return true;
        });
    })(),
    aiAuthorizations: aiAuthorizationRows.map(
      (row: AnyRecord): CrmAiAuthorization => {
        const oauthClient = nestedOne(row.ai_oauth_clients) ?? {};
        return {
          id: String(row.id),
          appName: String(oauthClient.client_name ?? "Compatible AI app"),
          status: String(row.status) === "revoked" ? "revoked" : "active",
          clientIds: Array.isArray(row.allowed_client_ids)
            ? row.allowed_client_ids.map(String)
            : [],
          scopes: Array.isArray(row.scopes) ? row.scopes.map(String) : [],
          connectedByEmail: String(row.actor_email ?? ""),
          connectedAt: String(row.connected_at),
          lastUsedAt: nullable(row.last_used_at),
          lastSuccessAt: nullable(row.last_success_at),
          lastError: nullable(row.last_error),
        };
      },
    ),
    aiActivities: aiActivityRows.map((row: AnyRecord): CrmAiActivity => {
      const metadata =
        row.metadata && typeof row.metadata === "object" ? row.metadata : {};
      const outcomeValue = String(metadata.outcome ?? "success");
      return {
        id: String(row.id),
        authorizationId: nullable(metadata.authorizationId ?? row.record_id),
        appName: String(
          metadata.appName ?? metadata.oauth_client_name ?? "AI app",
        ),
        clientId: nullable(row.client_id),
        action: String(row.action),
        outcome:
          outcomeValue === "denied"
            ? "denied"
            : outcomeValue === "error"
              ? "error"
              : "success",
        createdAt: String(row.created_at),
      };
    }),
    aiConnectorRuntime: getAiConnectorRuntime(),
    googleProfiles: googleProfileRows.map((row: AnyRecord): CrmGoogleProfile => ({
      id: String(row.id),
      clientId: String(row.client_id),
      status: String(row.status ?? "not_connected") as CrmGoogleProfile["status"],
      accountName: nullable(row.account_name),
      locationName: nullable(row.location_name),
      locationId: nullable(row.location_id),
      businessName: nullable(row.business_name),
      address: nullable(row.address),
      phone: nullable(row.phone),
      website: nullable(row.website),
      primaryCategory: nullable(row.primary_category),
      googleReviewUrl: nullable(row.google_review_url),
      lastSyncedAt: nullable(row.last_synced_at),
      connectedAt: nullable(row.connected_at),
      lastError: nullable(row.last_error),
      revocationRetryAvailable:
        String(row.status) === "disconnected" &&
        googleCredentialClientIds.has(String(row.client_id)),
    })),
    googleProfileRuntime: googleProfileRuntime(),
    reviewRequests: reviewRequestRows.map(
      (row: AnyRecord): CrmReviewRequest => {
        const contact = nestedOne(row.contacts) ?? {};
        return {
          id: String(row.id),
          clientId: String(row.client_id),
          contactId: String(row.contact_id),
          contactName:
            `${contact.first_name ?? ""} ${contact.last_name ?? ""}`.trim() ||
            "Unknown contact",
          channel: "sms",
          status: String(row.status) as CrmReviewRequest["status"],
          messageBody: String(row.message_body ?? ""),
          requestedByEmail: String(row.requested_by_email ?? ""),
          sentAt: nullable(row.sent_at),
          deliveredAt: nullable(row.delivered_at),
          failedAt: nullable(row.failed_at),
          errorMessage: nullable(row.error_message),
          createdAt: String(row.created_at),
        };
      },
    ),
    reviewSettings: reviewSettingRows.map(
      (row: AnyRecord): CrmReviewSettings => ({
        id: String(row.id),
        clientId: String(row.client_id),
        smsEnabled: Boolean(row.sms_enabled),
        defaultSmsTemplate: String(row.default_sms_template ?? ""),
        followUpEnabled: Boolean(row.follow_up_enabled),
        followUpTemplate: String(row.follow_up_template ?? ""),
        followUpDelayHours: Number(row.follow_up_delay_hours ?? 72),
        quietHoursStart: String(row.quiet_hours_start ?? "20:00").slice(0, 5),
        quietHoursEnd: String(row.quiet_hours_end ?? "08:00").slice(0, 5),
        dailyLimit: Number(row.daily_limit ?? 25),
        notificationEmails: Array.isArray(row.notification_emails)
          ? row.notification_emails.map(String)
          : [],
        updatedAt: String(row.updated_at),
      }),
    ),
    workflows: ((workflows ?? []) as AnyRecord[]).map((row) =>
      mapWorkflow(row, (workflowVersions ?? []) as AnyRecord[]),
    ),
    workflowRuns: ((workflowRuns ?? []) as AnyRecord[]).map(mapWorkflowRun),
    customFields: [],
    customFieldValues: [],
    customValues: [],
    squareConnections,
    squareAppointments,
    squareMode: squareEnvironment(),
    socialPlannerAvailable: true,
    onboarding: await onboardingRequest,
    featureFlags: defaultFeatureFlags(clientRows),
    auditLogs: auditRows.map((row: AnyRecord): CrmAuditLog => ({
      id: String(row.id),
      actorEmail: String(row.actor_email ?? "system"),
      action: String(row.action),
      recordType: String(row.record_type),
      recordId: nullable(row.record_id),
      metadata:
        row.metadata && typeof row.metadata === "object" ? row.metadata : {},
      createdAt: String(row.created_at),
    })),
    stages: stageRows.map((row: AnyRecord): CrmStage => ({
      id: String(row.id),
      name: String(row.name),
      slug: String(row.slug),
      color: String(row.color),
      position: Number(row.position),
      isWon: Boolean(row.is_won),
      isLost: Boolean(row.is_lost),
    })),
    tasks: taskRows.map((row: AnyRecord): CrmTask => ({
      id: String(row.id),
      clientId: String(row.client_id),
      leadId: nullable(row.lead_id),
      contactId: nullable(row.contact_id),
      title: String(row.title),
      description: String(row.description ?? ""),
      assignee: nullable(row.assignee),
      dueAt: nullable(row.due_at),
      priority: String(row.priority),
      status: String(row.status),
      createdAt: String(row.created_at),
    })),
    appointments: appointmentRows.map((row: AnyRecord): CrmAppointment => {
      const contact = nestedOne(row.contacts) ?? {};
      const client = nestedOne(row.clients) ?? {};
      return {
        id: String(row.id),
        clientId: String(row.client_id),
        clientName: String(client.business_name ?? "Client"),
        leadId: nullable(row.lead_id),
        contactId: String(row.contact_id ?? ""),
        contactName:
          `${contact.first_name ?? ""} ${contact.last_name ?? ""}`.trim() ||
          "Unknown contact",
        assignedEmployee: nullable(row.assigned_employee),
        serviceType: String(row.service_type),
        startsAt: String(row.starts_at),
        endsAt: String(row.ends_at ?? row.starts_at),
        address: nullable(row.address),
        notes: String(row.notes ?? ""),
        status: String(row.status),
      };
    }),
    activities: [],
    notes: noteRows.map((row: AnyRecord): CrmNote => ({
      id: String(row.id),
      clientId: String(row.client_id),
      leadId: nullable(row.lead_id),
      contactId: nullable(row.contact_id),
      body: String(row.body),
      authorEmail: "team",
      createdAt: String(row.created_at),
    })),
    calls: normalizedCalls,
    team: teamMembers,
    demoData: false,
    generatedAt: new Date().toISOString(),
  };
}

function defaultFeatureFlags(clients: AnyRecord[]): CrmFeatureFlag[] {
  const modules = [
    "crm",
    "calendar",
    "tasks",
    "contacts",
    "companies",
    "websites",
    "forms",
    "payments",
    "automations",
    "reviews",
  ];
  return modules.map((moduleKey) => ({
    id: `supabase-flag-${moduleKey}`,
    clientId: null,
    moduleKey,
    enabled: [
      "crm",
      "calendar",
      "tasks",
      "contacts",
      "companies",
      "websites",
      "forms",
      "payments",
      "automations",
      "reviews",
    ].includes(moduleKey),
    rolloutStatus: "enabled",
    source: clients.length ? "supabase" : "platform",
  }));
}

// Resolves the business a lead belongs to. Accepts an explicit clientId
// (existing callers) or a typed business name: matches an existing business
// case-insensitively, otherwise creates one (which needs clients.manage).
async function resolveLeadClientId(
  context: TenantContext,
  input: CrmAction,
): Promise<string> {
  const explicitId = optionalText(input.clientId, 80);
  if (explicitId) {
    await requireClient(context, explicitId);
    return explicitId;
  }
  const businessName = requireText(input.businessName, "Business name", 160);
  const existing = (await assertOk(
    supabase()
      .from("clients")
      .select("id,business_name")
      .eq("organization_id", context.organizationId)
      .neq("status", "archived"),
  )) as AnyRecord[];
  const match = existing.find(
    (row) =>
      String(row.business_name).trim().toLowerCase() ===
      businessName.toLowerCase(),
  );
  if (match) {
    // Enforces tenant scope: a client-scoped user only reaches their own business.
    await requireClient(context, String(match.id));
    return String(match.id);
  }

  requirePermission(context, "clients.manage");
  const slugBase =
    businessName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 70) || crypto.randomUUID();
  const created = requireRow(
    await assertOk(
      supabase()
        .from("clients")
        .insert({
          organization_id: context.organizationId,
          business_name: businessName,
          slug: `${slugBase}-${crypto.randomUUID().slice(0, 6)}`,
          industry: optionalText(input.industry, 100) ?? "General",
          city: "",
          state: "",
          zip: "",
          time_zone: "America/Chicago",
          assigned_account_manager: context.name,
        })
        .select("id")
        .single(),
    ),
    "Business could not be created.",
  );
  await audit(context, "client.created", "client", String(created.id), {
    via: "lead_form",
  });
  return String(created.id);
}

export async function executeSupabaseCrmAction(
  user: ChatGPTUser,
  input: CrmAction,
) {
  const context = await getTenantContext(user);
  const action = requireText(input.action, "Action", 50);

  if (action === "set_theme") {
    // Per-user cosmetic preference: every role may set their own theme, and
    // identity comes only from the authenticated context, never the request.
    const theme = requireText(input.theme, "Theme", 20) as CrmTheme;
    if (!CRM_THEMES.includes(theme)) throw new Error("Unknown theme.");
    await assertOk(
      supabase()
        .from("user_preferences")
        .upsert(
          {
            email: context.email,
            theme,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "email" },
        ),
    );
    return { saved: true, theme };
  }

  if (action === "set_backdrop") {
    // Per-user cosmetic preference, written exactly like set_theme: identity
    // from the authenticated context, value only from the allowlist.
    const backdrop = requireText(input.backdrop, "Backdrop", 20);
    if (!isCrmBackdrop(backdrop)) throw new Error("Unknown backdrop.");
    await assertOk(
      supabase()
        .from("user_preferences")
        .upsert(
          {
            email: context.email,
            backdrop,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "email" },
        ),
    );
    return { saved: true, backdrop };
  }

  if (action === "set_backdrop_blur") {
    // Same contract as set_backdrop: context identity, allowlisted value.
    const blur = requireText(input.blur, "Blur", 20);
    if (!isCrmBackdropBlur(blur)) throw new Error("Unknown blur.");
    await assertOk(
      supabase()
        .from("user_preferences")
        .upsert(
          {
            email: context.email,
            backdrop_blur: blur,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "email" },
        ),
    );
    return { saved: true, blur };
  }

  if (action === "place_outbound_call") {
    requirePermission(context, "opportunities.write");
    const sourceCallId = requireText(input.callId, "Call", 100);
    const result = await placeOutboundCall({
      organizationId: context.organizationId,
      allowedClientIds: clientAccessList(context),
      callId: sourceCallId,
    });
    await audit(
      context,
      "phone.callback_started",
      "phone_call",
      result.callId,
      { sourceCallId, provider: result.provider },
    );
    return result;
  }

  if (action === "mark_call_handled") {
    requirePermission(context, "opportunities.write");
    const callId = requireText(input.callId, "Call", 100);
    const call = requireRow(
      await assertOk(
        supabase()
          .from("phone_calls")
          .select("id,client_id")
          .eq("organization_id", context.organizationId)
          .eq("id", callId)
          .maybeSingle(),
      ),
      "Call not found.",
    );
    await requireClient(context, String(call.client_id));
    await assertOk(
      supabase()
        .from("phone_calls")
        .update({
          handled_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("organization_id", context.organizationId)
        .eq("client_id", String(call.client_id))
        .eq("id", callId),
    );
    await audit(
      context,
      "phone.call_handled",
      "phone_call",
      callId,
      {},
      String(call.client_id),
    );
    return { id: callId, handled: true };
  }

  if (action === "upload_client_logo") {
    // A business logo, uploaded from Settings. Same gate as the rest of the
    // branding: clients.manage, and requireClient pins the business to this
    // caller. The browser sends a small square image as a data URL; the
    // server decodes it, checks the bytes really are PNG, JPEG or WebP (never
    // SVG, which can carry script), caps the size, and stores it in the public
    // website-assets bucket under this organization and business.
    requirePermission(context, "clients.manage");
    const clientId = requireText(input.clientId, "Business", 100);
    await requireClient(context, clientId);
    const image = typeof input.image === "string" ? input.image : "";
    const match = image.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/);
    if (!match) throw new Error("Upload a PNG, JPEG or WebP image.");
    const bytes = Uint8Array.from(atob(match[2]), (char) => char.charCodeAt(0));
    if (bytes.length > 300_000) throw new Error("That image is too large. Use one under 300 KB.");
    const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const isWebp = String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
    const kind = match[1];
    if (!((kind === "png" && isPng) || (kind === "jpeg" && isJpeg) || (kind === "webp" && isWebp)))
      throw new Error("That file is not a valid image.");
    const extension = kind === "jpeg" ? "jpg" : kind;
    const path = `logos/${context.organizationId}/${clientId}/${crypto.randomUUID()}.${extension}`;
    const storage = supabase().storage.from("website-assets");
    const { error: uploadError } = await storage.upload(path, bytes, {
      contentType: `image/${kind}`,
      cacheControl: "31536000",
      upsert: false,
    });
    if (uploadError) throw new Error("The logo could not be uploaded. Try again.");
    const logoUrl = storage.getPublicUrl(path).data.publicUrl;
    const branding = await saveClientBranding(clientId, context.organizationId, {
      logoUrl,
      iconUrl: logoUrl,
    });
    await audit(context, "client_branding.logo_uploaded", "client", clientId, { path }, clientId);
    return { saved: true, logoUrl: branding.logoUrl };
  }

  if (action === "remove_client_logo") {
    requirePermission(context, "clients.manage");
    const clientId = requireText(input.clientId, "Business", 100);
    await requireClient(context, clientId);
    await saveClientBranding(clientId, context.organizationId, { logoUrl: "", iconUrl: "" });
    await audit(context, "client_branding.logo_removed", "client", clientId, {}, clientId);
    return { saved: true };
  }

  if (action === "save_client_branding") {
    // White-labelling is an agency decision, so it rides on clients.manage
    // rather than on a client-side permission. requireClient then pins the
    // write to a sub-account this context actually reaches -- a clientId from
    // the request body is never trusted on its own.
    requirePermission(context, "clients.manage");
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);

    const branding = await saveClientBranding(clientId, context.organizationId, {
      appName: input.appName,
      logoUrl: input.logoUrl,
      iconUrl: input.iconUrl,
      primaryColor: input.primaryColor,
      accentColor: input.accentColor,
      subdomain: input.subdomain,
      notifications: input.notifications,
      thresholds: input.thresholds,
    });

    await audit(
      context,
      "client_branding.updated",
      "client",
      clientId,
      { subdomain: branding.subdomain, appName: branding.appName },
      clientId,
    );
    return { saved: true, branding };
  }

  if (action === "revoke_ai_authorization") {
    requirePermission(context, "ai_connector.manage");
    const authorizationId = requireText(
      input.authorizationId,
      "AI connection",
      100,
    );
    const authorization = await assertOk(
      supabase()
        .from("ai_authorizations")
        .select("id,allowed_client_ids,status")
        .eq("id", authorizationId)
        .eq("organization_id", context.organizationId)
        .maybeSingle(),
    );
    if (!authorization) throw new Error("AI connection not found.");
    const allowedClientIds = Array.isArray(authorization.allowed_client_ids)
      ? authorization.allowed_client_ids.map(String)
      : [];
    if (context.clientId && !allowedClientIds.includes(context.clientId)) {
      throw new Error("Forbidden");
    }
    if (String(authorization.status) === "revoked") {
      return { revoked: true, alreadyRevoked: true };
    }
    const now = new Date().toISOString();
    await assertOk(
      supabase()
        .from("ai_authorizations")
        .update({
          status: "revoked",
          revoked_at: now,
          revoked_by_email: context.email,
          last_error: null,
        })
        .eq("id", authorizationId)
        .eq("organization_id", context.organizationId),
    );
    await Promise.all([
      assertOk(
        supabase()
          .from("ai_oauth_access_tokens")
          .update({ revoked_at: now })
          .eq("authorization_id", authorizationId)
          .is("revoked_at", null),
      ),
      assertOk(
        supabase()
          .from("ai_oauth_refresh_tokens")
          .update({ revoked_at: now })
          .eq("authorization_id", authorizationId)
          .is("revoked_at", null),
      ),
    ]);
    await audit(
      context,
      "ai.authorization.revoked",
      "ai_authorization",
      authorizationId,
      { outcome: "success", authorizationId },
      context.clientId ?? (allowedClientIds.length === 1 ? allowedClientIds[0] : null),
    );
    return { revoked: true };
  }

  if (action === "save_google_profile_settings") {
    requirePermission(context, "profiles.manage");
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);
    const reviewUrl = normalizeGoogleReviewUrl(input.googleReviewUrl);
    const existing = await assertOk(
      supabase()
        .from("google_business_profiles")
        .select("id,status")
        .eq("organization_id", context.organizationId)
        .eq("client_id", clientId)
        .maybeSingle(),
    );
    const now = new Date().toISOString();
    await assertOk(
      supabase()
        .from("google_business_profiles")
        .upsert(
          {
            organization_id: context.organizationId,
            client_id: clientId,
            status: String(existing?.status ?? "not_connected"),
            google_review_url: reviewUrl,
            updated_at: now,
          },
          { onConflict: "organization_id,client_id" },
        ),
    );
    await audit(
      context,
      "google_profile.settings_saved",
      "google_business_profile",
      String(existing?.id ?? clientId),
      { hasReviewUrl: Boolean(reviewUrl) },
      clientId,
    );
    return { saved: true };
  }

  if (action === "save_review_settings") {
    requirePermission(context, "reviews.settings.manage");
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);
    const smsTemplate = reviewTemplate(
      input.defaultSmsTemplate ?? DEFAULT_REVIEW_SMS_TEMPLATE,
      "SMS template",
    );
    const followUpTemplate = reviewTemplate(
      input.followUpTemplate ?? DEFAULT_REVIEW_FOLLOW_UP_TEMPLATE,
      "Follow-up template",
    );
    const quietHoursStart = quietHour(
      input.quietHoursStart ?? "20:00",
      "Quiet hours start",
    );
    const quietHoursEnd = quietHour(
      input.quietHoursEnd ?? "08:00",
      "Quiet hours end",
    );
    if (quietHoursStart === quietHoursEnd) {
      throw new Error("Quiet hours must have different start and end times.");
    }
    const now = new Date().toISOString();
    const settings = requireRow(
      await assertOk(
        supabase()
          .from("review_settings")
          .upsert(
            {
              organization_id: context.organizationId,
              client_id: clientId,
              sms_enabled: input.smsEnabled === true,
              default_sms_template: smsTemplate,
              follow_up_enabled: input.followUpEnabled === true,
              follow_up_template: followUpTemplate,
              follow_up_delay_hours: boundedInteger(
                input.followUpDelayHours ?? 72,
                "Follow-up delay",
                1,
                720,
              ),
              quiet_hours_start: quietHoursStart,
              quiet_hours_end: quietHoursEnd,
              daily_limit: boundedInteger(
                input.dailyLimit ?? 25,
                "Daily sending limit",
                1,
                250,
              ),
              notification_emails: notificationEmails(
                input.notificationEmails,
              ),
              updated_at: now,
            },
            { onConflict: "organization_id,client_id" },
          )
          .select("id")
          .single(),
      ),
      "Review settings were not saved.",
    );
    await audit(
      context,
      "review.settings_updated",
      "review_settings",
      String(settings.id),
      {
        smsEnabled: input.smsEnabled === true,
        followUpEnabled: input.followUpEnabled === true,
      },
      clientId,
    );
    return { id: settings.id };
  }

  if (action === "send_review_request") {
    requirePermission(context, "reviews.request");
    const clientId = requireText(input.clientId, "Client", 100);
    const contactId = requireText(input.contactId, "Contact", 100);
    const idempotencyKey = requireText(
      input.idempotencyKey,
      "Request identifier",
      100,
    );
    if (!/^[A-Za-z0-9_-]{12,100}$/.test(idempotencyKey)) {
      throw new Error("The request identifier is invalid. Refresh and try again.");
    }
    if (input.consentConfirmed !== true) {
      throw new Error(
        "Confirm that this customer agreed to receive this review request by text.",
      );
    }
    await requireClient(context, clientId);

    const duplicate = await assertOk(
      supabase()
        .from("review_requests")
        .select("id,status")
        .eq("organization_id", context.organizationId)
        .eq("client_id", clientId)
        .eq("idempotency_key", idempotencyKey)
        .maybeSingle(),
    );
    if (duplicate) {
      return { id: duplicate.id, status: duplicate.status, duplicate: true };
    }
    await requireActiveTwilioConnection(context, clientId);

    const [client, contact, config, profile, settings] = await Promise.all([
      assertOk(
        supabase()
          .from("clients")
          .select("business_name,time_zone")
          .eq("organization_id", context.organizationId)
          .eq("id", clientId)
          .single(),
      ),
      assertOk(
        supabase()
          .from("contacts")
          .select("id,first_name,last_name,phone,marketing_consent")
          .eq("organization_id", context.organizationId)
          .eq("client_id", clientId)
          .eq("id", contactId)
          .is("archived_at", null)
          .maybeSingle(),
      ),
      assertOk(
        supabase()
          .from("phone_system_configs")
          .select("*")
          .eq("organization_id", context.organizationId)
          .eq("client_id", clientId)
          .maybeSingle(),
      ),
      assertOk(
        supabase()
          .from("google_business_profiles")
          .select("google_review_url")
          .eq("organization_id", context.organizationId)
          .eq("client_id", clientId)
          .maybeSingle(),
      ),
      assertOk(
        supabase()
          .from("review_settings")
          .select("*")
          .eq("organization_id", context.organizationId)
          .eq("client_id", clientId)
          .maybeSingle(),
      ),
    ]);
    const selectedClient = requireRow(client, "Client not found.");
    const selectedContact = requireRow(contact, "Contact not found.");
    if (!selectedContact.phone) {
      throw new Error("This contact does not have a phone number.");
    }
    if (String(selectedContact.marketing_consent).toLowerCase() === "opt_out") {
      throw new Error("This contact opted out of text messages.");
    }
    if (!settings?.sms_enabled) {
      throw new Error("Turn on SMS review requests in Reviews settings first.");
    }
    const reviewUrl = normalizeGoogleReviewUrl(profile?.google_review_url);
    if (!reviewUrl) {
      throw new Error("Save this business's official Google review link first.");
    }
    if (
      !config ||
      String(config.provider_status ?? "").toLowerCase() !== "connected"
    ) {
      throw new Error("Connect this client's Twilio phone system first.");
    }
    if (String(config.a2p_status ?? "").toLowerCase() !== "approved") {
      throw new Error(
        "A2P registration must be approved before sending review requests.",
      );
    }
    const start = quietHour(settings.quiet_hours_start, "Quiet hours start");
    const end = quietHour(settings.quiet_hours_end, "Quiet hours end");
    const localMinutes = minutesInTimeZone(
      String(selectedClient.time_zone ?? "America/Chicago"),
    );
    if (
      localMinutes < 8 * 60 ||
      localMinutes >= 20 * 60 ||
      isWithinQuietHours(localMinutes, start, end)
    ) {
      throw new Error(
        `Review requests are paused outside the allowed local sending window and during quiet hours (${start}-${end}).`,
      );
    }

    const dailyLimit = boundedInteger(
      settings.daily_limit,
      "Daily sending limit",
      1,
      250,
    );

    const now = new Date().toISOString();
    const template = reviewTemplate(
      settings.default_sms_template ?? DEFAULT_REVIEW_SMS_TEMPLATE,
      "SMS template",
    );
    const messageBody = renderMessageTemplate(template, {
      first_name: String(selectedContact.first_name ?? "there"),
      last_name: String(selectedContact.last_name ?? ""),
      business_name: String(selectedClient.business_name),
      review_link: reviewUrl,
    });
    if (!messageBody.includes(reviewUrl)) {
      throw new Error("The review request must include the official Google review link.");
    }
    if (messageBody.length > 1600) {
      throw new Error(
        "The final review request is longer than 1,600 characters. Shorten the saved template and review it again.",
      );
    }
    if (typeof input.body !== "string" || input.body !== messageBody) {
      throw new Error(
        "The saved message changed after this preview loaded. Refresh Reviews and approve the exact message again.",
      );
    }

    const reservation = requireRow(
      await assertOk(
        supabase()
          .rpc("reserve_review_request", {
            p_organization_id: context.organizationId,
            p_client_id: clientId,
            p_contact_id: contactId,
            p_idempotency_key: idempotencyKey,
            p_message_body: messageBody,
            p_requested_by_email: context.email,
            p_consent_evidence: {
              confirmedBy: context.email,
              confirmedAt: now,
              contactConsentStatus: String(
                selectedContact.marketing_consent ?? "unknown",
              ),
            },
            p_daily_limit: dailyLimit,
          })
          .single(),
      ),
      "Review request was not reserved.",
    ) as AnyRecord;
    const requestRow = {
      id: String(reservation.request_id),
      status: String(reservation.request_status),
    };
    if (reservation.duplicate === true) {
      return { id: requestRow.id, status: requestRow.status, duplicate: true };
    }

    let conversation: AnyRecord;
    try {
      conversation = requireRow(
        await assertOk(
          supabase()
            .from("conversations")
            .upsert(
              {
                organization_id: context.organizationId,
                client_id: clientId,
                contact_id: contactId,
                channel: "sms",
                status: "open",
                last_message_at: now,
                updated_at: now,
              },
              { onConflict: "client_id,contact_id,channel" },
            )
            .select("id")
            .single(),
        ),
        "Conversation was not created.",
      );
    } catch (error) {
      const failure =
        error instanceof Error
          ? error.message.slice(0, 500)
          : "Conversation was not created.";
      await assertOk(
        supabase()
          .from("review_requests")
          .update({
            status: "failed",
            failed_at: new Date().toISOString(),
            error_message: failure,
            updated_at: new Date().toISOString(),
          })
          .eq("organization_id", context.organizationId)
          .eq("client_id", clientId)
          .eq("id", requestRow.id),
      );
      throw new Error(failure);
    }

    let sent: { sid: string; status: string };
    try {
      sent = await sendTwilioMessage({
        accountSid: nullable(config.provider_account_sid),
        fromNumber: nullable(config.phone_number),
        messagingServiceSid: nullable(config.messaging_service_sid),
        to: String(selectedContact.phone),
        body: messageBody,
        allowPlatformFallback: false,
      });
    } catch (error) {
      const deliveryUnknown =
        error instanceof TwilioMessageDeliveryUnknownError;
      const failure =
        error instanceof Error ? error.message.slice(0, 500) : "Twilio could not send the review request.";
      const failureTime = new Date().toISOString();
      await assertOk(
        supabase()
          .from("review_requests")
          .update({
            status: deliveryUnknown ? "reconciling" : "failed",
            failed_at: deliveryUnknown ? null : failureTime,
            error_message: failure,
            updated_at: failureTime,
          })
          .eq("organization_id", context.organizationId)
          .eq("client_id", clientId)
          .eq("id", requestRow.id),
      );
      await audit(
        context,
        deliveryUnknown
          ? "review_request.delivery_unknown"
          : "review_request.failed",
        "review_request",
        String(requestRow.id),
        {},
        clientId,
      );
      throw new Error(failure);
    }

    const requestStatus = sent.status === "sent" ? "sent" : "queued";
    try {
      const message = requireRow(
        await assertOk(
          supabase()
            .from("messages")
            .insert({
              organization_id: context.organizationId,
              client_id: clientId,
              conversation_id: conversation.id,
              contact_id: contactId,
              provider_message_sid: sent.sid,
              direction: "outbound",
              channel: "sms",
              from_number: String(config.phone_number ?? ""),
              to_number: String(selectedContact.phone),
              body: messageBody,
              status: sent.status,
              automation_key: "review_request",
              sent_at: new Date().toISOString(),
            })
            .select("id")
            .single(),
        ),
        "Message was not saved.",
      );
      await assertOk(
        supabase()
          .from("review_requests")
          .update({
            message_id: message.id,
            status: requestStatus,
            sent_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq("organization_id", context.organizationId)
          .eq("client_id", clientId)
          .eq("id", requestRow.id),
      );
    } catch (error) {
      const warning =
        error instanceof Error ? error.message.slice(0, 500) : "The sent request was not linked to message history.";
      await assertOk(
        supabase()
          .from("review_requests")
          .update({
            status: requestStatus,
            sent_at: new Date().toISOString(),
            error_message: warning,
            updated_at: new Date().toISOString(),
          })
          .eq("organization_id", context.organizationId)
          .eq("client_id", clientId)
          .eq("id", requestRow.id),
      );
    }
    await audit(
      context,
      "review_request.sent",
      "review_request",
      String(requestRow.id),
      { providerMessageSid: sent.sid },
      clientId,
    );
    return { id: requestRow.id, status: requestStatus };
  }

  if (action === "publish_google_review_reply") {
    requirePermission(context, "reviews.reply");
    if (input.confirmed !== true) {
      throw new Error("Review the exact reply and confirm before publishing it.");
    }
    const clientId = requireText(input.clientId, "Client", 100);
    const reviewId = requireText(input.reviewId, "Google review", 300);
    if (typeof input.comment !== "string" || !input.comment.trim()) {
      throw new Error("Reply is required.");
    }
    const comment = input.comment.trim();
    if (new TextEncoder().encode(comment).byteLength > 4096) {
      throw new Error("Google review replies must be 4,096 bytes or less.");
    }
    const authorized = await authorizedGoogleReviewContext(context, clientId);
    await updateGoogleBusinessReviewReply(
      authorized.accessToken,
      authorized.accountResourceName,
      authorized.locationResourceName,
      reviewId,
      comment,
    );
    await audit(
      context,
      "google_review.reply_published",
      "google_business_profile",
      clientId,
      { source: "manual_confirmed_publish" },
      clientId,
    );
    return { published: true };
  }

  if (action === "delete_google_review_reply") {
    requirePermission(context, "reviews.reply");
    if (input.confirmed !== true) {
      throw new Error("Confirm before deleting this Google review reply.");
    }
    const clientId = requireText(input.clientId, "Client", 100);
    const reviewId = requireText(input.reviewId, "Google review", 300);
    const authorized = await authorizedGoogleReviewContext(context, clientId);
    await deleteGoogleBusinessReviewReply(
      authorized.accessToken,
      authorized.accountResourceName,
      authorized.locationResourceName,
      reviewId,
    );
    await audit(
      context,
      "google_review.reply_deleted",
      "google_business_profile",
      clientId,
      { source: "manual_confirmed_delete" },
      clientId,
    );
    return { deleted: true };
  }

  if (action === "disconnect_google_calendar") {
    const clientId = requireText(input.clientId, "Client", 100);
    return disconnectSupabaseGoogleProfile(user, clientId, "calendar");
  }

  if (action === "disconnect_google_profile") {
    const clientId = requireText(input.clientId, "Client", 100);
    return disconnectSupabaseGoogleProfile(user, clientId);
  }

  if (action === "update_google_location") {
    requirePermission(context, "profiles.manage");
    const clientId = requireText(input.clientId, "Client", 100);
    const update = parseGoogleLocationUpdate(input);
    const authorized = await authorizedGoogleReviewContext(context, clientId);
    if (input.locationId !== authorized.locationResourceName)
      throw new Error("The selected Google location changed. Reload the profile before saving.");
    await updateGoogleBusinessLocation(authorized.accessToken, authorized.locationResourceName, update);
    await audit(context, "google_profile.updated", "google_business_profile", null, { section: update.section }, clientId);
    // Keep the CRM's cached name, phone, address and website in step with Google.
    const synced = await refreshSupabaseGoogleProfile(user, clientId).then(() => true, () => false);
    return { saved: true, section: update.section, synced };
  }

  if (action === "update_google_listing") {
    requirePermission(context, "profiles.manage");
    const clientId = requireText(input.clientId, "Client", 100);
    if (typeof input.website !== "string" || typeof input.description !== "string" ||
        input.description.length > 750 || input.website.length > 2048) {
      throw new Error("Enter a valid website and a description of up to 750 characters.");
    }
    const website = input.website.trim();
    if (website) {
      const url = new URL(website);
      if (!["https:", "http:"].includes(url.protocol) || url.username || url.password)
        throw new Error("Enter a valid business website URL.");
    }
    const authorized = await authorizedGoogleReviewContext(context, clientId);
    if (input.locationId !== authorized.locationResourceName)
      throw new Error("The selected Google location changed. Reload the listing before saving.");
    await updateGoogleBusinessListing(authorized.accessToken, authorized.locationResourceName, website, input.description.trim());
    return { saved: true };
  }

  if (action === "refresh_google_profile") {
    const clientId = requireText(input.clientId, "Client", 100);
    if (!googleProfileRuntime().configured)
      throw new Error("Google Business Profile OAuth is not configured yet.");
    return refreshSupabaseGoogleProfile(user, clientId);
  }

  if (action === "list_google_profile_locations") {
    const clientId = requireText(input.clientId, "Client", 100);
    return listSupabaseGoogleLocations(user, clientId);
  }

  if (action === "select_google_profile_location") {
    const clientId = requireText(input.clientId, "Client", 100);
    const accountResourceName = requireText(
      input.accountResourceName,
      "Google account",
      250,
    );
    const locationResourceName = requireText(
      input.locationResourceName,
      "Google location",
      250,
    );
    return selectSupabaseGoogleLocation(
      user,
      clientId,
      accountResourceName,
      locationResourceName,
    );
  }

  if (action === "connect_meta_conversions") {
    requirePermission(context, "websites.manage");
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);
    const runtime = getMetaConversionsRuntimeStatus();
    if (!runtime.ready)
      throw new Error(
        `Meta conversions are not configured. Missing ${runtime.missing.join(", ")}.`,
      );
    const datasetId = requireText(input.datasetId, "Dataset ID", 32);
    const accessToken = requireText(input.accessToken, "Access token", 500);
    // Required, not optional: verification sends a real event to prove the
    // token works, and the test code is what keeps that event out of the
    // customer's live reporting.
    const testEventCode = requireText(input.testEventCode, "Test event code", 40);
    // Confirm the pair actually works before saving it. A bad paste otherwise
    // fails silently on every future lead instead of at the moment of setup.
    const dataset = await verifyMetaDataset(datasetId, accessToken, testEventCode);
    const encrypted = await encryptMetaSecret(
      accessToken,
      context.organizationId,
      clientId,
    );
    const now = new Date().toISOString();
    await assertOk(
      supabase()
        .from("meta_conversion_credentials")
        .upsert(
          {
            organization_id: context.organizationId,
            client_id: clientId,
            dataset_id: datasetId,
            access_token_ciphertext: encrypted.ciphertext,
            access_token_iv: encrypted.iv,
            test_event_code: testEventCode,
            // A connection always starts in test mode. Reconnecting after
            // going live returns it to test, so the live stamps are cleared.
            mode: "test",
            went_live_at: null,
            went_live_by_email: null,
            connected_by_email: context.email,
            last_status: null,
            last_event_at: null,
            updated_at: now,
          },
          { onConflict: "organization_id,client_id" },
        ),
    );
    await assertOk(
      supabase()
        .from("provider_connections")
        .upsert(
          {
            organization_id: context.organizationId,
            client_id: clientId,
            provider: "meta",
            status: "connected",
            // The dataset id is public in the customer's own pixel; the token
            // that goes with it never leaves the encrypted credentials table.
            external_account_id: datasetId,
            // Meta does not always return a dataset name; fall back to the id
            // so the Connections card never shows a blank account.
            external_account_name: dataset.name ?? datasetId,
            connected_by_email: context.email,
            connected_at: now,
            disconnected_at: null,
            last_error: null,
            // Mirrors the credentials row so the Connections card can show the
            // mode without reading the credentials table.
            public_config: { mode: "test" },
            updated_at: now,
          },
          { onConflict: "organization_id,client_id,provider" },
        ),
    );
    await audit(
      context,
      "provider.connected",
      "provider_connection",
      null,
      { provider: "meta", datasetId },
      clientId,
    );
    return { connected: true, datasetId, datasetName: dataset.name };
  }

  if (action === "set_meta_conversions_live") {
    requirePermission(context, "websites.manage");
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);
    const existing = await assertOk(
      supabase()
        .from("meta_conversion_credentials")
        .select("mode")
        .eq("organization_id", context.organizationId)
        .eq("client_id", clientId)
        .maybeSingle(),
    );
    if (!existing) throw new Error("Meta is not connected for this business.");
    if (String(existing.mode) === "live")
      throw new Error("This connection is already live.");

    const now = new Date().toISOString();
    // Clearing the code is what makes production payloads omit
    // test_event_code — the sender skips a missing value, so there is no
    // branch left that could send one by mistake. A database constraint
    // rejects any row that is live and still holds a code.
    await assertOk(
      supabase()
        .from("meta_conversion_credentials")
        .update({
          mode: "live",
          test_event_code: null,
          went_live_at: now,
          went_live_by_email: context.email,
          updated_at: now,
        })
        .eq("organization_id", context.organizationId)
        .eq("client_id", clientId),
    );
    await assertOk(
      supabase()
        .from("provider_connections")
        .update({ public_config: { mode: "live" }, updated_at: now })
        .eq("organization_id", context.organizationId)
        .eq("client_id", clientId)
        .eq("provider", "meta"),
    );
    await audit(
      context,
      "provider.went_live",
      "provider_connection",
      null,
      { provider: "meta" },
      clientId,
    );
    return { live: true, wentLiveAt: now };
  }

  if (action === "set_meta_booking_sharing") {
    requirePermission(context, "websites.manage");
    // Sending customers' hashed contact details to Meta is a data-use
    // decision for the business, so only an owner may switch it.
    if (!isLbOwner(context.role) && context.role !== "CLIENT_OWNER")
      throw new Error("Only an owner can change what is shared with Meta.");
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);
    if (typeof input.enabled !== "boolean") throw new Error("Choose on or off.");
    const updated = await assertOk(
      supabase()
        .from("meta_conversion_credentials")
        .update({
          share_square_bookings: input.enabled,
          share_square_bookings_since: input.enabled ? new Date().toISOString() : null,
          updated_at: new Date().toISOString(),
        })
        .eq("organization_id", context.organizationId)
        .eq("client_id", clientId)
        .select("client_id"),
    );
    if (!(updated as AnyRecord[] | null)?.length)
      throw new Error("Connect Meta conversions for this business first.");
    await audit(
      context,
      input.enabled ? "meta.booking_sharing_enabled" : "meta.booking_sharing_disabled",
      "provider_connection",
      null,
      { provider: "meta" },
      clientId,
    );
    return { enabled: input.enabled };
  }

  if (action === "add_ad_spend") {
    requirePermission(context, "websites.manage");
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);
    const platform = requireText(input.platform, "Platform", 20);
    if (!AD_SPEND_PLATFORMS.has(platform)) throw new Error("Choose a platform from the list.");
    const spentOn = requireText(input.spentOn, "Date", 10);
    if (!/^\d{4}-\d\d-\d\d$/.test(spentOn) || Number.isNaN(Date.parse(`${spentOn}T00:00:00Z`)))
      throw new Error("Enter the date the money was spent.");
    if (Date.parse(`${spentOn}T00:00:00Z`) > Date.now() + 86_400_000)
      throw new Error("Spend cannot be in the future.");
    const amountCents = Number(input.amountCents);
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0 || amountCents > 100_000_000)
      throw new Error("Enter an amount between $0.01 and $1,000,000.");
    const note = optionalText(input.note, 120);
    const row = await assertOk(
      supabase()
        .from("ad_spend_entries")
        .insert({
          organization_id: context.organizationId,
          client_id: clientId,
          platform,
          spent_on: spentOn,
          amount_cents: amountCents,
          note,
          created_by: context.email,
        })
        .select("id")
        .single(),
    );
    await audit(context, "ads.spend_added", "ad_spend_entry", String((row as AnyRecord).id), { platform, amountCents, spentOn }, clientId);
    return { id: String((row as AnyRecord).id) };
  }

  if (action === "delete_ad_spend") {
    requirePermission(context, "websites.manage");
    const id = requireText(input.id, "Spend entry", 100);
    const existing = await assertOk(
      supabase()
        .from("ad_spend_entries")
        .select("id,client_id")
        .eq("id", id)
        .eq("organization_id", context.organizationId)
        .maybeSingle(),
    ) as AnyRecord | null;
    if (!existing) throw new Error("That spend entry no longer exists.");
    await requireClient(context, String(existing.client_id));
    await assertOk(
      supabase()
        .from("ad_spend_entries")
        .delete()
        .eq("id", id)
        .eq("organization_id", context.organizationId)
        .eq("client_id", String(existing.client_id)),
    );
    await audit(context, "ads.spend_deleted", "ad_spend_entry", id, {}, String(existing.client_id));
    return { deleted: true };
  }

  if (action === "disconnect_meta_conversions") {
    requirePermission(context, "websites.manage");
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);
    const now = new Date().toISOString();
    // The token row is deleted outright rather than flagged, so disconnecting
    // actually destroys the stored credential.
    await assertOk(
      supabase()
        .from("meta_conversion_credentials")
        .delete()
        .eq("organization_id", context.organizationId)
        .eq("client_id", clientId),
    );
    await assertOk(
      supabase()
        .from("provider_connections")
        .update({
          status: "disconnected",
          external_account_id: null,
          disconnected_at: now,
          last_error: null,
          updated_at: now,
        })
        .eq("organization_id", context.organizationId)
        .eq("client_id", clientId)
        .eq("provider", "meta"),
    );
    await audit(
      context,
      "provider.disconnected",
      "provider_connection",
      null,
      { provider: "meta" },
      clientId,
    );
    return { disconnected: true };
  }

  // Meta Ads is the read side: spend and delivery pulled out of an ad account.
  // A separate connection from Conversions above, because a dataset-scoped
  // token cannot read ads and an ads_read token cannot post conversions.

  if (action === "list_meta_ad_accounts") {
    requirePermission(context, "websites.manage");
    const accessToken = requireText(input.accessToken, "Access token", 500);
    // Nothing is saved here. The token is used once to populate the account
    // picker, so an admin chooses an account instead of transcribing an id.
    const accounts = await listMetaAdAccounts(accessToken);
    return { accounts };
  }

  if (action === "connect_meta_ads") {
    requirePermission(context, "websites.manage");
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);
    const runtime = getMetaAdsRuntimeStatus();
    if (!runtime.ready)
      throw new Error(
        `Meta Ads is not configured. Missing ${runtime.missing.join(", ")}.`,
      );
    const adAccountId = normalizeAdAccountId(input.adAccountId);
    const accessToken = requireText(input.accessToken, "Access token", 500);
    // Proven before it is stored: a token that cannot read this account fails
    // here, in front of the person who can fix it, rather than silently on
    // every scheduled sync from now on.
    const account = await verifyMetaAdAccount(adAccountId, accessToken);
    const encrypted = await encryptMetaSecret(
      accessToken,
      context.organizationId,
      clientId,
    );
    const now = new Date().toISOString();
    await assertOk(
      supabase()
        .from("meta_ads_credentials")
        .upsert(
          {
            organization_id: context.organizationId,
            client_id: clientId,
            ad_account_id: adAccountId,
            access_token_ciphertext: encrypted.ciphertext,
            access_token_iv: encrypted.iv,
            account_name: account.name,
            currency: account.currency,
            connected_by_email: context.email,
            // A reconnection starts clean: the previous connection's last
            // failure must not be shown against a token that has just been
            // proven to work.
            sync_started_at: null,
            last_status: null,
            last_error: null,
            updated_at: now,
          },
          { onConflict: "organization_id,client_id" },
        ),
    );
    await assertOk(
      supabase()
        .from("provider_connections")
        .upsert(
          {
            organization_id: context.organizationId,
            client_id: clientId,
            provider: "meta_ads",
            status: "connected",
            billing_owner: "customer",
            external_account_id: adAccountId,
            external_account_name: account.name,
            scopes: ["ads_read"],
            public_config: { currency: account.currency },
            connected_by_email: context.email,
            connected_at: now,
            disconnected_at: null,
            last_health_check_at: now,
            last_error: null,
            updated_at: now,
          },
          { onConflict: "organization_id,client_id,provider" },
        ),
    );
    await audit(
      context,
      "provider.connected",
      "provider_connection",
      null,
      { provider: "meta_ads", adAccountId },
      clientId,
    );
    // Filled immediately rather than at the next tick, so the connection card
    // shows real numbers while the admin is still looking at it.
    const outcome = await syncMetaAdsForClient(context.organizationId, clientId);
    return {
      connected: true,
      adAccountId,
      accountName: account.name,
      currency: account.currency,
      syncStatus: outcome.status,
    };
  }

  // Historical spend. A client connected today has no history, so every
  // cost-per-lead figure before the connection date is computed against a
  // denominator with no spend behind it.
  if (action === "start_meta_ads_backfill") {
    requirePermission(context, "websites.manage");
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);
    const progress = await startMetaAdsBackfill({
      organizationId: context.organizationId,
      clientId,
      since: input.since,
      until: input.until,
      requestedByEmail: context.email,
    });
    await audit(
      context,
      "provider.backfill_started",
      "provider_connection",
      progress.runId,
      { provider: "meta_ads", since: input.since, until: input.until },
      clientId,
    );
    return progress;
  }

  if (action === "advance_meta_ads_backfill") {
    requirePermission(context, "websites.manage");
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);
    return advanceMetaAdsBackfill(context.organizationId, clientId);
  }

  if (action === "cancel_meta_ads_backfill") {
    requirePermission(context, "websites.manage");
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);
    const progress = await cancelMetaAdsBackfill(
      context.organizationId,
      clientId,
    );
    await audit(
      context,
      "provider.backfill_canceled",
      "provider_connection",
      progress.runId,
      { provider: "meta_ads" },
      clientId,
    );
    return progress;
  }

  if (action === "sync_meta_ads") {
    requirePermission(context, "websites.manage");
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);
    const outcome = await syncMetaAdsForClient(context.organizationId, clientId);
    return { status: outcome.status, rows: outcome.rows };
  }

  if (action === "disconnect_meta_ads") {
    requirePermission(context, "websites.manage");
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);
    const now = new Date().toISOString();
    // The token row is deleted outright rather than flagged, so disconnecting
    // actually destroys the stored credential.
    await assertOk(
      supabase()
        .from("meta_ads_credentials")
        .delete()
        .eq("organization_id", context.organizationId)
        .eq("client_id", clientId),
    );
    // Insights are deliberately kept. They are this client's own spend history,
    // and a report of last quarter must not change because a token was rotated
    // today. Reconnecting resumes into the same rows.
    await assertOk(
      supabase()
        .from("provider_connections")
        .update({
          status: "disconnected",
          external_account_id: null,
          disconnected_at: now,
          last_error: null,
          updated_at: now,
        })
        .eq("organization_id", context.organizationId)
        .eq("client_id", clientId)
        .eq("provider", "meta_ads"),
    );
    await audit(
      context,
      "provider.disconnected",
      "provider_connection",
      null,
      { provider: "meta_ads" },
      clientId,
    );
    return { disconnected: true };
  }

  // CallRail setup runs in stages: key, then account, then company. The key is
  // stored encrypted on the first step so the later steps can be performed
  // server-side with it. The alternative — asking the browser to hold the key
  // until a company is chosen — would keep a live credential in page memory
  // across several round trips, so it is not offered.
  if (action === "connect_callrail") {
    requirePermission(context, "call_tracking.manage");
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);
    const runtime = getCallRailRuntimeStatus();
    if (!runtime.ready)
      throw new Error(
        `CallRail is not configured. Missing ${runtime.missing.join(", ")}.`,
      );
    const apiKey = requireText(input.apiKey, "CallRail API key", 200);
    // Clear this client's own abandoned setup, if it has one. Scoped to the
    // client just authorized above — never wider.
    await purgeAbandonedCallRailSetupForClient(context, clientId);

    // The key is the authoritative source for which accounts it can reach, so
    // no account id is accepted from the browser. This call doubles as the
    // credential check: a key that cannot list accounts is not a working key,
    // and that fails here rather than on the first call weeks from now.
    const accountPage = await listCallRailAccounts(apiKey);
    if (accountPage.accounts.length === 0)
      throw new Error(
        "That API key does not reach any CallRail account. Create the key from a user that has access to this business's account, then try again.",
      );

    // One account is the ordinary case and there is nothing to choose, so it is
    // selected here rather than making the operator confirm a list of one.
    const soleAccount =
      accountPage.accounts.length === 1 ? accountPage.accounts[0] : null;

    // Reconnecting with a rotated key keeps the existing selection, but only
    // when the new key still reaches the same account. A replacement key scoped
    // elsewhere must not leave a stale account or company standing.
    const existing = await assertOk(
      supabase()
        .from("callrail_credentials")
        .select("account_id,account_name,company_id,company_name")
        .eq("organization_id", context.organizationId)
        .eq("client_id", clientId)
        .maybeSingle(),
    );
    const keptAccount =
      existing?.account_id &&
      accountPage.accounts.some(
        (account) => account.id === String(existing.account_id),
      )
        ? (accountPage.accounts.find(
            (account) => account.id === String(existing.account_id),
          ) ?? null)
        : null;
    const chosenAccount = keptAccount ?? soleAccount;

    // A retained company is only trusted after the account it belongs to has
    // been confirmed reachable, and only when this key can still read it.
    let keptCompany: CallRailCompany | null = null;
    let companyPage: Awaited<ReturnType<typeof listCallRailCompanies>> | null =
      null;
    if (chosenAccount) {
      companyPage = await listCallRailCompanies(chosenAccount.id, apiKey);
      if (
        keptAccount &&
        existing?.company_id &&
        String(existing.account_id) === chosenAccount.id
      ) {
        keptCompany =
          companyPage.companies.find(
            (company) => company.id === String(existing.company_id),
          ) ?? null;
        // A company another client has claimed in the meantime is not
        // retained. Dropping back to setup is right here: the key is still
        // good, and only the stale selection is in question.
        if (
          keptCompany &&
          (await callRailCompanyConflict(
            context.organizationId,
            clientId,
            keptCompany.id,
          ))
        ) {
          keptCompany = null;
        }
      }
    }

    // A retained pair is only trusted after both halves are read back
    // individually. Appearing in a listing is not the same evidence, and a
    // connection may not be reported as connected on anything less. If either
    // read fails the key is still good, so the connection is kept and only the
    // stale selection is dropped back to setup.
    let verifiedAccount: CallRailAccount | null = null;
    let verifiedCompany: CallRailCompany | null = null;
    if (chosenAccount && keptCompany) {
      try {
        verifiedAccount = await getCallRailAccount(chosenAccount.id, apiKey);
        verifiedCompany = await getCallRailCompany(
          verifiedAccount.id,
          keptCompany.id,
          apiKey,
        );
      } catch {
        verifiedAccount = null;
        verifiedCompany = null;
      }
    }
    const storedCompany = verifiedCompany;
    // Connected means usable. Until an account and a company have both been
    // chosen and re-read, the connection is setup_required — never connected.
    const connectionStatus =
      verifiedAccount && verifiedCompany ? "connected" : "setup_required";

    const encrypted = await encryptCallRailSecret(
      apiKey,
      context.organizationId,
      clientId,
    );
    const now = new Date().toISOString();
    await assertOk(
      supabase()
        .from("callrail_credentials")
        .upsert(
          {
            organization_id: context.organizationId,
            client_id: clientId,
            account_id: chosenAccount?.id ?? null,
            account_name: chosenAccount?.name ?? null,
            company_id: storedCompany?.id ?? null,
            company_name: storedCompany?.name ?? null,
            api_key_ciphertext: encrypted.ciphertext,
            api_key_iv: encrypted.iv,
            connected_by_email: context.email,
            last_checked_at: now,
            last_status: "ok",
            updated_at: now,
          },
          { onConflict: "organization_id,client_id" },
        ),
    );
    await assertOk(
      supabase()
        .from("provider_connections")
        .upsert(
          {
            organization_id: context.organizationId,
            client_id: clientId,
            provider: "callrail",
            status: connectionStatus,
            // The account id is already visible in the customer's own CallRail
            // dashboard; the key that goes with it never leaves the encrypted
            // credentials table.
            external_account_id: chosenAccount?.id ?? null,
            external_account_name: chosenAccount?.name ?? null,
            connected_by_email: context.email,
            connected_at: now,
            disconnected_at: null,
            last_error: null,
            last_health_check_at: now,
            public_config: callRailPublicConfig(chosenAccount, storedCompany),
            updated_at: now,
          },
          { onConflict: "organization_id,client_id,provider" },
        ),
    );
    await audit(
      context,
      "provider.connected",
      "provider_connection",
      null,
      {
        provider: "callrail",
        accountId: chosenAccount?.id ?? null,
        companyId: storedCompany?.id ?? null,
        accountsVisible: accountPage.accounts.length,
        status: connectionStatus,
      },
      clientId,
    );
    // The key itself is deliberately absent from this response and from every
    // response below. Once submitted it exists only as ciphertext.
    return {
      connected: true,
      accounts: accountPage.accounts,
      accountsTruncated: accountPage.truncated,
      selectedAccountId: chosenAccount?.id ?? null,
      companies: companyPage?.companies ?? [],
      companiesTruncated: companyPage?.truncated ?? false,
      selectedCompanyId: storedCompany?.id ?? null,
      setupStatus: !chosenAccount
        ? "needs_account"
        : storedCompany
          ? "ready"
          : "needs_company",
    };
  }

  if (action === "select_callrail_account") {
    requirePermission(context, "call_tracking.manage");
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);
    const accountId = assertCallRailAccountId(
      requireText(input.accountId, "CallRail account", 80),
    );
    const access = await loadCallRailApiAccess(context.organizationId, clientId);
    // Read the account back with the stored key rather than trusting an id from
    // the browser. It proves the account exists and that this key reaches it.
    const account = await getCallRailAccount(accountId, access.apiKey);
    const companyPage = await listCallRailCompanies(account.id, access.apiKey);

    const now = new Date().toISOString();
    await assertOk(
      supabase()
        .from("callrail_credentials")
        .update({
          account_id: account.id,
          account_name: account.name,
          // Changing account invalidates any company chosen under the old one.
          company_id: null,
          company_name: null,
          last_checked_at: now,
          last_status: "ok",
          updated_at: now,
        })
        .eq("organization_id", context.organizationId)
        .eq("client_id", clientId),
    );
    await assertOk(
      supabase()
        .from("provider_connections")
        .update({
          // An account without a company is not a usable connection, so this
          // stays setup_required until a company is chosen and re-read.
          status: "setup_required",
          external_account_id: account.id,
          external_account_name: account.name,
          last_error: null,
          last_health_check_at: now,
          public_config: callRailPublicConfig(account, null),
          updated_at: now,
        })
        .eq("organization_id", context.organizationId)
        .eq("client_id", clientId)
        .eq("provider", "callrail"),
    );
    await audit(
      context,
      "provider.updated",
      "provider_connection",
      null,
      { provider: "callrail", accountId: account.id, accountName: account.name },
      clientId,
    );
    return {
      selected: true,
      account,
      companies: companyPage.companies,
      companiesTruncated: companyPage.truncated,
      setupStatus: "needs_company",
    };
  }

  if (action === "select_callrail_company") {
    requirePermission(context, "call_tracking.manage");
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);
    const companyId = assertCallRailCompanyId(
      requireText(input.companyId, "CallRail company", 80),
    );
    const access = await loadCallRailApiAccess(context.organizationId, clientId);
    if (!access.accountId)
      throw new Error("Choose a CallRail account before choosing a company.");

    // Both are re-fetched with the stored key before anything is written. The
    // company read alone would not catch a key that no longer reaches the
    // account, and a selection is only worth storing if the pair still resolves
    // together at the moment it is saved.
    const account = await getCallRailAccount(access.accountId, access.apiKey);
    const company = await getCallRailCompany(
      account.id,
      companyId,
      access.apiKey,
    );

    // One CallRail company serves one business. Two clients sharing one company
    // would record every call, contact and lead twice once webhooks are live,
    // and report two conversions for a single phone call.
    const claimedBy = await callRailCompanyConflict(
      context.organizationId,
      clientId,
      company.id,
    );
    if (claimedBy)
      throw new Error(
        `${company.name} is already connected to ${claimedBy}. One CallRail company can serve only one business — sharing it would record every call twice.`,
      );

    const now = new Date().toISOString();
    await assertOk(
      supabase()
        .from("callrail_credentials")
        .update({
          account_id: account.id,
          account_name: account.name,
          company_id: company.id,
          company_name: company.name,
          last_checked_at: now,
          last_status: "ok",
          updated_at: now,
        })
        .eq("organization_id", context.organizationId)
        .eq("client_id", clientId),
    );
    await assertOk(
      supabase()
        .from("provider_connections")
        .update({
          status: "connected",
          external_account_id: account.id,
          external_account_name: account.name,
          last_error: null,
          last_health_check_at: now,
          public_config: callRailPublicConfig(account, company),
          updated_at: now,
        })
        .eq("organization_id", context.organizationId)
        .eq("client_id", clientId)
        .eq("provider", "callrail"),
    );
    await audit(
      context,
      "provider.updated",
      "provider_connection",
      null,
      {
        provider: "callrail",
        accountId: account.id,
        companyId: company.id,
        companyName: company.name,
      },
      clientId,
    );
    return { selected: true, account, company, setupStatus: "ready" };
  }

  // Read-only. Both exist so the pickers still work after a page refresh, when
  // the browser no longer holds anything from the connect step — and they read
  // the stored key rather than asking for it again.
  if (action === "list_callrail_accounts") {
    requirePermission(context, "call_tracking.manage");
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);
    const access = await loadCallRailApiAccess(context.organizationId, clientId);
    const page = await listCallRailAccounts(access.apiKey);
    return {
      accounts: page.accounts,
      accountsTruncated: page.truncated,
      selectedAccountId: access.accountId,
    };
  }

  if (action === "list_callrail_companies") {
    requirePermission(context, "call_tracking.manage");
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);
    const access = await loadCallRailApiAccess(context.organizationId, clientId);
    if (!access.accountId)
      throw new Error("Choose a CallRail account before choosing a company.");
    const page = await listCallRailCompanies(access.accountId, access.apiKey);
    return {
      companies: page.companies,
      companiesTruncated: page.truncated,
      selectedCompanyId: access.companyId,
    };
  }

  if (action === "create_callrail_dni_test_link") {
    requirePermission(context, "call_tracking.manage");
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);
    const connection = await assertOk(
      supabase()
        .from("provider_connections")
        .select("public_config")
        .eq("organization_id", context.organizationId)
        .eq("client_id", clientId)
        .eq("provider", "callrail")
        .maybeSingle(),
    );
    const config =
      connection?.public_config && typeof connection.public_config === "object"
        ? (connection.public_config as Record<string, unknown>)
        : {};
    if (config.setupStatus !== "ready")
      throw new Error(
        "Finish choosing a CallRail account and company before testing the tracking script.",
      );
    if (!isCallRailScriptUrl(config.scriptUrl))
      throw new Error(
        "CallRail has not returned a tracking script for this company yet. Run the connection check, then try again.",
      );

    // The link is the credential: minting one is an access grant, so it is
    // recorded. The token itself is never audited — writing it down would
    // outlive the fifteen minutes it is supposed to be worth.
    const token = await signDniCredential(
      context.organizationId,
      clientId,
      DNI_EXCHANGE_TTL_MS,
    );
    await audit(
      context,
      "provider.dni_test_link_created",
      "provider_connection",
      null,
      { provider: "callrail", expiresInMinutes: DNI_EXCHANGE_TTL_MS / 60000 },
      clientId,
    );
    // The link is spent on first use: opening it trades the token for a cookie
    // and redirects to a URL that no longer carries it.
    return {
      url: buildAppLink("/api/callrail/dni-test", { [DNI_EXCHANGE_PARAM]: token }),
      expiresInMinutes: DNI_EXCHANGE_TTL_MS / 60000,
    };
  }

  if (action === "check_callrail_connection") {
    requirePermission(context, "call_tracking.manage");
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);
    // The other place cleanup is driven from: opening the card for this
    // business clears its own abandoned setup. No other client is touched.
    await purgeAbandonedCallRailSetupForClient(context, clientId);
    const [previous, ingestionState] = await Promise.all([
      assertOk(
        supabase()
          .from("provider_connections")
          .select("status")
          .eq("organization_id", context.organizationId)
          .eq("client_id", clientId)
          .eq("provider", "callrail")
          .maybeSingle(),
      ),
      assertOk(
        supabase()
          .from("callrail_credentials")
          .select("ingest_enabled,webhook_path_id,webhook_integration_id")
          .eq("organization_id", context.organizationId)
          .eq("client_id", clientId)
          .maybeSingle(),
      ),
    ]);
    const outcome = await checkCallRailConnection(
      context.organizationId,
      clientId,
    );
    if (!outcome.attempted)
      throw new Error("CallRail is not connected for this business.");

    const now = new Date().toISOString();
    // Three distinct outcomes, and mid-setup is none of the other two. It is
    // not a failure, so it is not "attention"; it is not usable, so it is
    // never "connected".
    const status =
      outcome.setupStatus !== "ready"
        ? "setup_required"
        : outcome.ok
          ? "connected"
          : "attention";
    const patch: Record<string, unknown> = {
      status,
      // Only our own fixed diagnostics are stored. A provider response body is
      // never written here.
      last_error: outcome.ok ? null : (outcome.message?.slice(0, 500) ?? null),
      last_health_check_at: now,
      updated_at: now,
    };
    if (outcome.account) {
      patch.public_config = callRailPublicConfig(
        outcome.account,
        outcome.company,
        {
          enabled: ingestionState?.ingest_enabled === true,
          configured: Boolean(
            ingestionState?.webhook_path_id &&
              ingestionState?.webhook_integration_id,
          ),
          events:
            ingestionState?.ingest_enabled === true
              ? ["post_call_webhook", "updated_call_webhook"]
              : [],
        },
      );
    }
    await assertOk(
      supabase()
        .from("provider_connections")
        .update(patch)
        .eq("organization_id", context.organizationId)
        .eq("client_id", clientId)
        .eq("provider", "callrail"),
    );
    // Audited on transition only. A health check runs on every visit to the
    // Connections card, and recording each one would bury the change that
    // actually mattered.
    const previousStatus = previous ? String(previous.status) : null;
    if (previousStatus !== status) {
      await audit(
        context,
        "provider.health_changed",
        "provider_connection",
        null,
        { provider: "callrail", from: previousStatus, to: status },
        clientId,
      );
    }
    return {
      ok: outcome.ok,
      status: outcome.status,
      setupStatus: outcome.setupStatus,
      message: outcome.message,
      account: outcome.account,
      company: outcome.company,
    };
  }

  if (action === "enable_callrail_ingestion") {
    requirePermission(context, "call_tracking.manage");
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);
    const runtime = getCallRailRuntimeStatus();
    if (!runtime.ready)
      throw new Error(
        `CallRail is not configured. Missing ${runtime.missing.join(", ")}.`,
      );
    const access = await loadCallRailApiAccess(context.organizationId, clientId);
    if (!access.accountId || !access.companyId)
      throw new Error(
        "Finish choosing a CallRail account and company before enabling ingestion.",
      );

    const current = await assertOk(
      supabase()
        .from("callrail_credentials")
        .select("webhook_path_id")
        .eq("organization_id", context.organizationId)
        .eq("client_id", clientId)
        .maybeSingle(),
    );
    const pathId = isCallRailWebhookPathId(current?.webhook_path_id)
      ? String(current.webhook_path_id)
      : createCallRailWebhookPathId();
    const urls = buildCallRailWebhookUrls(getCallRailWebhookBaseUrl(), pathId);
    const integration = await ensureCallRailWebhookIntegration(
      access.accountId,
      access.companyId,
      access.apiKey,
      urls,
    );
    // Encrypted the moment it is in hand. The plaintext signing key exists
    // only as an argument from here on: it is never returned, audited, or put
    // in an error message.
    const encryptedSigningKey = await encryptCallRailSecret(
      integration.signingKey,
      context.organizationId,
      clientId,
    );
    const [account, company] = await Promise.all([
      getCallRailAccount(access.accountId, access.apiKey),
      getCallRailCompany(access.accountId, access.companyId, access.apiKey),
    ]);
    const now = new Date().toISOString();
    // CallRail has already been changed by this point. A failure to record
    // that would leave a customer's CallRail posting to a URL BrizBuilder has
    // no key for, so the change is undone before the failure is reported.
    try {
      await assertOk(
        supabase()
          .from("callrail_credentials")
          .update({
            ingest_enabled: true,
            webhook_path_id: pathId,
            webhook_signing_key_ciphertext: encryptedSigningKey.ciphertext,
            webhook_signing_key_iv: encryptedSigningKey.iv,
            webhook_integration_id: integration.integration.id,
            account_id: account.id,
            account_name: account.name,
            company_id: company.id,
            company_name: company.name,
            last_checked_at: now,
            last_status: "ok",
            updated_at: now,
          })
          .eq("organization_id", context.organizationId)
          .eq("client_id", clientId),
      );
    } catch {
      const restored = await restoreCallRailWebhookIntegration(
        access.accountId,
        integration.integration.id,
        access.apiKey,
        integration.previousConfig,
        urls,
      );
      await audit(
        context,
        "provider.ingestion_enable_failed",
        "provider_connection",
        null,
        {
          provider: "callrail",
          integrationId: integration.integration.id,
          integrationCreated: integration.created,
          callrailRestored: restored,
        },
        clientId,
      );
      throw new Error(
        restored
          ? "Ingestion could not be saved, so the CallRail configuration was put back exactly as it was. Nothing was changed."
          : "Ingestion could not be saved, and the CallRail configuration could not be put back. Check the Webhooks integration in CallRail before trying again.",
      );
    }
    await assertOk(
      supabase()
        .from("provider_connections")
        .update({
          status: "connected",
          external_account_id: account.id,
          external_account_name: account.name,
          last_error: null,
          last_health_check_at: now,
          public_config: callRailPublicConfig(account, company, {
            enabled: true,
            configured: true,
            events: ["post_call_webhook", "updated_call_webhook"],
          }),
          updated_at: now,
        })
        .eq("organization_id", context.organizationId)
        .eq("client_id", clientId)
        .eq("provider", "callrail"),
    );
    await audit(
      context,
      "provider.ingestion_enabled",
      "provider_connection",
      null,
      {
        provider: "callrail",
        integrationId: integration.integration.id,
        integrationCreated: integration.created,
        integrationChanged: integration.changed,
        events: ["post_call_webhook", "updated_call_webhook"],
      },
      clientId,
    );
    return {
      enabled: true,
      configured: true,
      integrationCreated: integration.created,
      integrationChanged: integration.changed,
      events: ["post_call_webhook", "updated_call_webhook"],
    };
  }

  // Stops ingesting without disconnecting.
  //
  // The API connection is left exactly as it was — account, company, webhook
  // path id and key all stay — so this is reversible from the same card. What
  // is withdrawn is the pair of webhook URLs BrizBuilder added, and only those:
  // every other URL in that integration belongs to somebody else's tool and is
  // written back untouched.

  // Fetch calls this connection may have missed and ingest them.
  //
  // The schedule does this every fifteen minutes across every enabled
  // connection. This is the same pass, aimed at one client and started by a
  // person, for the cases the schedule cannot reach: a delivery refused
  // before a fix, or a call older than the scheduled lookback.
  if (action === "recover_callrail_calls") {
    requirePermission(context, "call_tracking.manage");
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);

    // Bounded, and an integer. A window is a number of days back from now;
    // anything else is not one, and is refused rather than rounded into one.
    const requested = input.lookbackDays;
    const lookbackDays =
      requested === undefined || requested === null
        ? DEFAULT_CALLRAIL_RECOVERY_DAYS
        : requested;
    if (
      typeof lookbackDays !== "number" ||
      !Number.isInteger(lookbackDays) ||
      lookbackDays < 1 ||
      lookbackDays > MAX_CALLRAIL_RECOVERY_DAYS
    ) {
      throw new Error(
        `Choose how many days back to look, from 1 to ${MAX_CALLRAIL_RECOVERY_DAYS}.`,
      );
    }

    // Scoped to the client that was just authorized. call_tracking.manage is
    // held per client, so an unscoped pass here would let one client's owner
    // start work against every other client in the organization.
    const summary = await reconcileCallRailIngestion({
      scope: { organizationId: context.organizationId, clientId },
      lookbackMs: lookbackDays * 24 * 60 * 60 * 1000,
    });

    await audit(
      context,
      "provider.ingestion_recovered",
      "provider_connection",
      null,
      { provider: "callrail", lookbackDays, ...summary },
      clientId,
    );
    return { ...summary, lookbackDays };
  }

  // Re-read what CallRail says about each call's audio, and write nothing else.
  //
  // A recording is not always ready when the call ends, and calls ingested
  // before this column existed have never been asked about at all. This walks
  // the client's calls, fetches each one by its own id, and updates exactly two
  // fields. It deliberately does not go through ingestion: contacts, leads,
  // attribution and Meta eligibility are settled by the call that created them
  // and have no business being rewritten by a media refresh.
  if (action === "refresh_callrail_call_media") {
    requirePermission(context, "call_tracking.manage");
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);

    const rows = (await assertOk(
      supabase()
        .from("callrail_calls")
        .select("id,callrail_call_id,recording_available")
        .eq("organization_id", context.organizationId)
        .eq("client_id", clientId)
        .order("started_at", { ascending: false })
        .limit(MAX_CALLRAIL_MEDIA_REFRESH),
    )) as Array<Record<string, unknown>> | null;
    const calls = Array.isArray(rows) ? rows : [];

    const access = await loadCallRailApiAccess(context.organizationId, clientId);
    if (!access.accountId) {
      throw new Error("Choose the CallRail account for this business first.");
    }

    let checked = 0;
    let withRecording = 0;
    let changed = 0;
    let failed = 0;
    for (const row of calls) {
      try {
        const call = await getCallRailCall(
          access.accountId,
          String(row.callrail_call_id),
          access.apiKey,
        );
        checked += 1;
        if (call.recordingAvailable) withRecording += 1;
        if (call.recordingAvailable !== (row.recording_available === true)) {
          changed += 1;
        }
        // Two columns, and the timestamp that says when they were read.
        await assertOk(
          supabase()
            .from("callrail_calls")
            .update({
              recording_available: call.recordingAvailable,
              recording_duration_seconds: call.recordingDurationSeconds,
              updated_at: new Date().toISOString(),
            })
            .eq("id", String(row.id))
            .eq("organization_id", context.organizationId)
            .eq("client_id", clientId),
        );
      } catch {
        // One call CallRail will not answer for does not stop the rest.
        failed += 1;
      }
    }

    await audit(
      context,
      "provider.call_media_refreshed",
      "provider_connection",
      null,
      { provider: "callrail", checked, withRecording, changed, failed },
      clientId,
    );
    return { checked, withRecording, changed, failed, total: calls.length };
  }

  if (action === "disable_callrail_ingestion") {
    requirePermission(context, "call_tracking.manage");
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);

    const now = new Date().toISOString();

    // The local switch moves first, and on its own.
    //
    // Until this row reads ingest_enabled=false an arriving delivery is still
    // accepted, so the cheap authoritative write has to land before anything
    // slower is attempted. It is deliberately not wrapped: if it fails it
    // throws from here, CallRail is never called, nothing has changed anywhere,
    // and pressing the button again is safe.
    const disabled = await assertOk(
      supabase()
        .from("callrail_credentials")
        .update({ ingest_enabled: false, updated_at: now })
        .eq("organization_id", context.organizationId)
        .eq("client_id", clientId)
        .select("client_id"),
    );
    // An update that matched nothing is not an error to PostgREST. Without
    // counting, a disable aimed at a business with no CallRail credential
    // — a stale client id, a row a concurrent disconnect already removed —
    // would report success here and then go on to change CallRail on the
    // strength of it.
    if (!isSingleAffectedRow(disabled)) {
      throw new Error(
        "CallRail ingestion could not be switched off for this business.",
      );
    }

    // Only now, with ingestion already off, are the URLs withdrawn. A failure
    // here must not put ingestion back on: the connection keeps its API key,
    // account, company and path id, so the remote step alone can be retried,
    // and until it succeeds those URLs simply deliver to an endpoint that
    // refuses them.
    let cleanupOk = true;
    try {
      await removeCallRailWebhooksForClient(context.organizationId, clientId);
    } catch {
      cleanupOk = false;
    }

    // The signing key only ever authenticated the URLs just withdrawn, and
    // CallRail reissues one on re-enable, so it is dropped once they are gone.
    // While they are still live it is kept on purpose: a delivery arriving in
    // that window then verifies and is refused as ingest_disabled, which is
    // what happened. Without the key the verifier cannot resolve the client at
    // all and the same delivery would be filed as rejected_unknown_client.
    if (cleanupOk) {
      await assertOk(
        supabase()
          .from("callrail_credentials")
          .update({
            webhook_signing_key_ciphertext: null,
            webhook_signing_key_iv: null,
            webhook_integration_id: null,
            updated_at: new Date().toISOString(),
          })
          .eq("organization_id", context.organizationId)
          .eq("client_id", clientId),
      );
    }

    const existing = await assertOk(
      supabase()
        .from("provider_connections")
        .select("public_config")
        .eq("organization_id", context.organizationId)
        .eq("client_id", clientId)
        .eq("provider", "callrail")
        .maybeSingle(),
    );
    const config =
      existing?.public_config && typeof existing.public_config === "object"
        ? (existing.public_config as Record<string, unknown>)
        : {};
    await assertOk(
      supabase()
        .from("provider_connections")
        .update({
          status: cleanupOk ? "connected" : "attention",
          last_error: cleanupOk
            ? null
            : "Ingestion is off, but BrizBuilder could not confirm its webhook URLs were removed from CallRail. Use Retry cleanup, or remove them there.",
          last_health_check_at: now,
          public_config: {
            ...config,
            // Still configured when CallRail did not confirm, because the URLs
            // really are still over there. The card offers Retry cleanup on
            // the strength of exactly this.
            ...callRailIngestionFlags(cleanupOk),
          },
          updated_at: now,
        })
        .eq("organization_id", context.organizationId)
        .eq("client_id", clientId)
        .eq("provider", "callrail"),
    );

    await audit(
      context,
      "provider.ingestion_disabled",
      "provider_connection",
      null,
      { provider: "callrail", callrailCleanupConfirmed: cleanupOk },
      clientId,
    );
    return { enabled: false, cleanupConfirmed: cleanupOk };
  }

  if (action === "disconnect_callrail") {
    requirePermission(context, "call_tracking.manage");
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);
    const now = new Date().toISOString();
    // CallRail is cleaned up first and the stored credentials are destroyed
    // only once it confirms. A failure here leaves the connection intact and
    // recoverable rather than stranding BrizBuilder's URLs in someone's
    // CallRail with no key left to remove them with.
    try {
      await removeCallRailWebhooksForClient(context.organizationId, clientId);
    } catch {
      const failedAt = new Date().toISOString();
      await assertOk(
        supabase()
          .from("provider_connections")
          .update({
            status: "attention",
            last_error:
              "BrizBuilder could not remove its webhook URLs from CallRail. The connection is still active, so this can be retried.",
            last_health_check_at: failedAt,
            updated_at: failedAt,
          })
          .eq("organization_id", context.organizationId)
          .eq("client_id", clientId)
          .eq("provider", "callrail"),
      );
      await audit(
        context,
        "provider.disconnect_cleanup_failed",
        "provider_connection",
        null,
        { provider: "callrail" },
        clientId,
      );
      throw new Error(
        "CallRail did not confirm that BrizBuilder's webhook URLs were removed, so nothing was disconnected. The connection is marked for attention; try again.",
      );
    }
    // The key row is deleted outright rather than flagged, so disconnecting
    // actually destroys the stored credential after BrizBuilder's URLs have
    // been withdrawn from CallRail.
    await assertOk(
      supabase()
        .from("callrail_credentials")
        .delete()
        .eq("organization_id", context.organizationId)
        .eq("client_id", clientId),
    );
    await assertOk(
      supabase()
        .from("provider_connections")
        .update({
          status: "disconnected",
          external_account_id: null,
          external_account_name: null,
          disconnected_at: now,
          last_error: null,
          public_config: {},
          updated_at: now,
        })
        .eq("organization_id", context.organizationId)
        .eq("client_id", clientId)
        .eq("provider", "callrail"),
    );
    await audit(
      context,
      "provider.disconnected",
      "provider_connection",
      null,
      { provider: "callrail" },
      clientId,
    );
    return { disconnected: true };
  }

  if (action === "disconnect_provider") {
    const provider = optionalText(input.provider, 40) ?? "twilio";
    if (provider !== "twilio" && provider !== "stripe")
      throw new Error("Unsupported provider.");
    requirePermission(
      context,
      provider === "stripe" ? "payments.manage" : "phone_system.manage",
    );
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);
    const now = new Date().toISOString();
    const connection = await assertOk(
      supabase()
        .from("provider_connections")
        .select("id,status,external_account_id,disconnected_at")
        .eq("organization_id", context.organizationId)
        .eq("client_id", clientId)
        .eq("provider", provider)
        .maybeSingle(),
    );
    if (!connection || !providerIsLinked(connection))
      throw new Error(
        provider === "stripe"
          ? "Stripe is not connected."
          : "Twilio is not connected.",
      );
    if (provider === "stripe") {
      await assertOk(
        supabase()
          .from("provider_connections")
          .update({
            status: "disconnecting",
            last_error: null,
            updated_at: now,
          })
          .eq("id", connection.id)
          .eq("organization_id", context.organizationId)
          .eq("client_id", clientId),
      );
      try {
        await deauthorizeStripeAccount(String(connection.external_account_id));
      } catch {
        await assertOk(
          supabase()
            .from("provider_connections")
            .update({
              status: "deauthorization_pending",
              last_error:
                "Stripe could not confirm the disconnect yet. BrizBuilder access is blocked and will be retried.",
              updated_at: new Date().toISOString(),
            })
            .eq("id", connection.id)
            .eq("organization_id", context.organizationId)
            .eq("client_id", clientId),
        );
        throw new Error(
          "Stripe could not confirm the disconnect yet. BrizBuilder access has been blocked.",
        );
      }
    }
    const updates = [
      assertOk(
        supabase()
          .from("provider_connections")
          .update({
            status: "disconnected",
            disconnected_at: now,
            external_account_id: null,
            last_error: null,
            updated_at: now,
          })
          .eq("organization_id", context.organizationId)
          .eq("client_id", clientId)
          .eq("provider", provider),
      ),
    ];
    if (provider === "twilio") {
      updates.push(
        assertOk(
          supabase()
            .from("phone_system_configs")
            .update({
              provider_status: "disconnected",
              provider_account_sid: null,
              phone_number_sid: null,
              messaging_service_sid: null,
              phone_number: null,
              missed_call_text_enabled: false,
              updated_at: now,
            })
            .eq("organization_id", context.organizationId)
            .eq("client_id", clientId),
        ),
      );
    }
    await Promise.all(updates);
    await audit(
      context,
      "provider.disconnected",
      "provider_connection",
      null,
      { provider },
      clientId,
    );
    return { disconnected: true };
  }

  if (action === "check_provider_connection") {
    const provider = optionalText(input.provider, 40) ?? "twilio";
    requirePermission(
      context,
      provider === "stripe" ? "payments.manage" : "phone_system.manage",
    );
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);
    const connection = await assertOk(
      supabase()
        .from("provider_connections")
        .select(
          "id,status,external_account_id,disconnected_at,public_config,livemode",
        )
        .eq("organization_id", context.organizationId)
        .eq("client_id", clientId)
        .eq("provider", provider)
        .maybeSingle(),
    );
    if (!connection || !providerIsLinked(connection))
      throw new Error(
        provider === "stripe"
          ? "Connect the customer's Stripe account first."
          : "Connect the customer's Twilio account first.",
      );

    if (provider === "stripe") {
      try {
        const account = await checkStripeConnectedAccount(
          String(connection.external_account_id),
        );
        const livemode = connection.livemode === true;
        const status = stripeConnectionStatus(account);
        const lastError = stripeFriendlyStatus(account);
        const now = new Date().toISOString();
        await assertOk(
          supabase()
            .from("provider_connections")
            .update({
              status,
              external_account_name: account.name,
              public_config: stripePublicConfig(account, livemode),
              last_health_check_at: now,
              last_error: lastError,
              updated_at: now,
            })
            .eq("id", connection.id),
        );
        return {
          id: account.id,
          name: account.name,
          chargesEnabled: account.chargesEnabled,
          payoutsEnabled: account.payoutsEnabled,
          detailsSubmitted: account.detailsSubmitted,
          setupStatus: account.setupStatus,
          currentlyDueCount: account.currentlyDueCount,
          pastDueCount: account.pastDueCount,
          pendingVerificationCount: account.pendingVerificationCount,
          status,
          isLinked: true,
          isActive: account.isEnabled,
          healthy: account.isEnabled,
          error: lastError,
        };
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message.slice(0, 500)
            : "Connection failed";
        const now = new Date().toISOString();
        await assertOk(
          supabase()
            .from("provider_connections")
            .update({
              status: "error",
              last_health_check_at: now,
              last_error: message,
              updated_at: now,
            })
            .eq("id", connection.id),
        );
        return {
          status: "error",
          isLinked: true,
          isActive: false,
          healthy: false,
          error: message,
        };
      }
    }

    try {
      const account = await checkTwilioConnectedAccount(
        String(connection.external_account_id),
      );
      const accountStatus = String(account.status ?? "unknown").toLowerCase();
      const isActive = accountStatus === "active";
      const status = isActive ? "connected" : "inactive";
      const lastError = isActive ? null : `Twilio account is ${accountStatus}.`;
      const now = new Date().toISOString();
      await Promise.all([
        assertOk(
          supabase()
            .from("provider_connections")
            .update({
              status,
              external_account_name: account.name,
              public_config: {
                accountStatus,
                accountType: account.accountType,
                currency: account.currency,
                todaySpend: account.today.spend,
                monthSpend: account.month.spend,
                monthCalls: account.month.calls,
                monthMessages: account.month.messages,
              },
              last_health_check_at: now,
              last_error: lastError,
              updated_at: now,
            })
            .eq("id", connection.id),
        ),
        assertOk(
          supabase()
            .from("phone_system_configs")
            .update({
              provider_status: status,
              ...(!isActive && { missed_call_text_enabled: false }),
              updated_at: now,
            })
            .eq("organization_id", context.organizationId)
            .eq("client_id", clientId),
        ),
      ]);
      const canReadSharedBilling = rolePermissions[context.role].includes(
        "billing.read_shared",
      );
      return {
        ...account,
        balance: canReadSharedBilling ? account.balance : null,
        balanceStatus: canReadSharedBilling
          ? account.balanceStatus
          : "restricted",
        status,
        isLinked: true,
        isActive,
        healthy: isActive,
        error: lastError,
      };
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message.slice(0, 500)
          : "Connection failed";
      const now = new Date().toISOString();
      await Promise.all([
        assertOk(
          supabase()
            .from("provider_connections")
            .update({
              status: "error",
              last_health_check_at: now,
              last_error: message,
              updated_at: now,
            })
            .eq("id", connection.id),
        ),
        assertOk(
          supabase()
            .from("phone_system_configs")
            .update({
              provider_status: "error",
              missed_call_text_enabled: false,
              updated_at: now,
            })
            .eq("organization_id", context.organizationId)
            .eq("client_id", clientId),
        ),
      ]);
      return {
        status: "error",
        isLinked: true,
        isActive: false,
        healthy: false,
        error: message,
      };
    }
  }

  if (action === "search_twilio_numbers") {
    requirePermission(context, "phone_system.manage");
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);
    const connection = await requireActiveTwilioConnection(context, clientId);
    return {
      numbers: await searchTwilioNumbers(
        String(connection.external_account_id),
        optionalText(input.areaCode, 3) ?? "",
      ),
    };
  }

  if (action === "list_twilio_numbers") {
    requirePermission(context, "phone_system.manage");
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);
    const connection = await requireActiveTwilioConnection(context, clientId);
    return {
      numbers: await listTwilioNumbers(String(connection.external_account_id)),
    };
  }

  if (action === "connect_twilio_number") {
    requirePermission(context, "phone_system.manage");
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);
    const phoneNumberSid = requireText(input.phoneNumberSid, "Twilio number", 80);
    if (!/^PN[0-9a-f]{32}$/i.test(phoneNumberSid))
      throw new Error("Choose a valid number from the connected Twilio account.");
    const connection = await requireActiveTwilioConnection(context, clientId);
    const configured = await configureTwilioNumber(
      String(connection.external_account_id),
      phoneNumberSid,
    );
    await assertOk(
      supabase().from("phone_system_configs").upsert(
        {
          organization_id: context.organizationId,
          client_id: clientId,
          provider: "twilio",
          provider_account_sid: connection.external_account_id,
          phone_number_sid: configured.sid,
          phone_number: configured.phoneNumber,
          provider_status: "connected",
          updated_at: new Date().toISOString(),
        },
        { onConflict: "organization_id,client_id" },
      ),
    );
    await audit(
      context,
      "phone.existing_number_connected",
      "phone_number",
      configured.sid,
      { phoneNumber: configured.phoneNumber, billingOwner: "customer" },
      clientId,
    );
    return configured;
  }

  if (action === "buy_twilio_number") {
    requirePermission(context, "phone_system.manage");
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);
    if (input.confirmCharge !== true)
      throw new Error(
        "Confirm that Twilio will charge the customer before purchasing the number.",
      );
    const requestedNumber = phoneNumber(
      input.phoneNumber,
      "Phone number",
      true,
    )!;
    const connection = await requireActiveTwilioConnection(context, clientId);
    const purchased = await purchaseTwilioNumber(
      String(connection.external_account_id),
      requestedNumber,
    );
    await assertOk(
      supabase()
        .from("phone_system_configs")
        .upsert(
          {
            organization_id: context.organizationId,
            client_id: clientId,
            provider: "twilio",
            provider_account_sid: connection.external_account_id,
            phone_number_sid: purchased.sid,
            phone_number: purchased.phoneNumber,
            provider_status: "connected",
            updated_at: new Date().toISOString(),
          },
          { onConflict: "organization_id,client_id" },
        ),
    );
    await audit(
      context,
      "phone.number_purchased",
      "phone_number",
      purchased.sid,
      { phoneNumber: purchased.phoneNumber, billingOwner: "customer" },
      clientId,
    );
    return purchased;
  }

  if (action === "create_workflow") {
    requirePermission(context, "automations.manage");
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);
    await requireActiveTwilioConnection(context, clientId);
    const triggerKey = ["lead.created", "sms.received", "call.missed"].includes(
      String(input.triggerKey),
    )
      ? String(input.triggerKey)
      : "lead.created";
    const workflow = requireRow(
      await assertOk(
        supabase()
          .from("workflows")
          .insert({
            organization_id: context.organizationId,
            client_id: clientId,
            name: requireText(input.name, "Workflow name", 160),
            description: optionalText(input.description, 500) ?? "",
            status: "draft",
            trigger_key: triggerKey,
            current_version: 1,
            created_by_email: context.email,
          })
          .select("id")
          .single(),
      ),
      "Workflow was not created.",
    );
    const graph: WorkflowGraph = {
      nodes: [
        {
          id: "trigger-1",
          type: "trigger",
          label: "Workflow trigger",
          x: 100,
          y: 180,
          config: { eventKey: triggerKey },
        },
        {
          id: "task-1",
          type: "create_task",
          label: "Create follow-up task",
          x: 390,
          y: 180,
          config: {
            title: "Follow up with {{contact_first_name}}",
            priority: "MEDIUM",
          },
        },
      ],
      edges: [
        {
          id: "edge-1",
          source: "trigger-1",
          target: "task-1",
          branch: "always",
        },
      ],
    };
    await assertOk(
      supabase()
        .from("workflow_versions")
        .insert({
          organization_id: context.organizationId,
          client_id: clientId,
          workflow_id: workflow.id,
          version: 1,
          graph,
          validation_errors: [],
          created_by_email: context.email,
        }),
    );
    await audit(
      context,
      "workflow.created",
      "workflow",
      workflow.id,
      { triggerKey },
      clientId,
    );
    return { id: workflow.id };
  }

  if (action === "save_workflow") {
    requirePermission(context, "automations.manage");
    const workflowId = requireText(input.workflowId, "Workflow", 100);
    const workflow = await assertOk(
      supabase()
        .from("workflows")
        .select("*")
        .eq("id", workflowId)
        .eq("organization_id", context.organizationId)
        .maybeSingle(),
    );
    if (!workflow) throw new Error("Workflow not found.");
    await requireClient(context, String(workflow.client_id));
    await requireActiveTwilioConnection(context, String(workflow.client_id));
    const validation = validateWorkflowGraph(input.graph);
    if (validation.errors.length) throw new Error(validation.errors.join(" "));
    const nextVersion = Number(workflow.current_version) + 1;
    const trigger = validation.graph.nodes.find(
      (node) => node.type === "trigger",
    );
    const triggerKey = String(trigger?.config.eventKey ?? workflow.trigger_key);
    await assertOk(
      supabase()
        .from("workflow_versions")
        .insert({
          organization_id: context.organizationId,
          client_id: workflow.client_id,
          workflow_id: workflowId,
          version: nextVersion,
          graph: validation.graph,
          validation_errors: [],
          created_by_email: context.email,
        }),
    );
    await assertOk(
      supabase()
        .from("workflows")
        .update({
          name: requireText(input.name ?? workflow.name, "Workflow name", 160),
          description: optionalText(input.description, 500) ?? "",
          trigger_key: triggerKey,
          current_version: nextVersion,
          status:
            workflow.status === "active" ? "draft_changes" : workflow.status,
          updated_at: new Date().toISOString(),
        })
        .eq("id", workflowId),
    );
    await audit(
      context,
      "workflow.saved",
      "workflow",
      workflowId,
      { version: nextVersion },
      String(workflow.client_id),
    );
    return { id: workflowId, version: nextVersion };
  }

  if (action === "publish_workflow") {
    requirePermission(context, "automations.manage");
    const workflowId = requireText(input.workflowId, "Workflow", 100);
    const workflow = await assertOk(
      supabase()
        .from("workflows")
        .select("*")
        .eq("id", workflowId)
        .eq("organization_id", context.organizationId)
        .maybeSingle(),
    );
    if (!workflow) throw new Error("Workflow not found.");
    await requireClient(context, String(workflow.client_id));
    await requireActiveTwilioConnection(context, String(workflow.client_id));
    const version = await assertOk(
      supabase()
        .from("workflow_versions")
        .select("graph")
        .eq("organization_id", context.organizationId)
        .eq("workflow_id", workflowId)
        .eq("version", workflow.current_version)
        .single(),
    );
    const validation = validateWorkflowGraph(version?.graph);
    if (validation.errors.length) throw new Error(validation.errors.join(" "));
    await assertOk(
      supabase()
        .from("workflows")
        .update({
          status: "active",
          published_version: workflow.current_version,
          updated_at: new Date().toISOString(),
        })
        .eq("id", workflowId),
    );
    await audit(
      context,
      "workflow.published",
      "workflow",
      workflowId,
      { version: workflow.current_version },
      String(workflow.client_id),
    );
    return { id: workflowId, status: "active" };
  }

  if (action === "pause_workflow") {
    requirePermission(context, "automations.manage");
    const workflowId = requireText(input.workflowId, "Workflow", 100);
    const workflow = await assertOk(
      supabase()
        .from("workflows")
        .select("client_id")
        .eq("id", workflowId)
        .eq("organization_id", context.organizationId)
        .maybeSingle(),
    );
    if (!workflow) throw new Error("Workflow not found.");
    await requireClient(context, String(workflow.client_id));
    await assertOk(
      supabase()
        .from("workflows")
        .update({ status: "paused", updated_at: new Date().toISOString() })
        .eq("id", workflowId),
    );
    return { id: workflowId, status: "paused" };
  }

  if (action === "test_workflow") {
    requirePermission(context, "automations.manage");
    const workflowId = requireText(input.workflowId, "Workflow", 100);
    const workflow = await assertOk(
      supabase()
        .from("workflows")
        .select("*")
        .eq("id", workflowId)
        .eq("organization_id", context.organizationId)
        .maybeSingle(),
    );
    if (!workflow) throw new Error("Workflow not found.");
    await requireClient(context, String(workflow.client_id));
    await requireActiveTwilioConnection(context, String(workflow.client_id));
    const version = await assertOk(
      supabase()
        .from("workflow_versions")
        .select("graph")
        .eq("organization_id", context.organizationId)
        .eq("workflow_id", workflowId)
        .eq("version", workflow.current_version)
        .single(),
    );
    return executeWorkflow({
      workflowId,
      graph: validateWorkflowGraph(version?.graph).graph,
      version: Number(workflow.current_version),
      triggerKey: String(workflow.trigger_key),
      payload: {
        organizationId: context.organizationId,
        clientId: String(workflow.client_id),
        eventId: `test:${crypto.randomUUID()}`,
        businessName: context.organizationName,
        serviceRequested: "Test workflow",
      },
      isTest: true,
    });
  }

  if (action === "save_phone_settings") {
    requirePermission(context, "phone_system.manage");
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);
    const client = requireRow(
      await assertOk(
        supabase()
          .from("clients")
          .select("business_name")
          .eq("id", clientId)
          .eq("organization_id", context.organizationId)
          .single(),
      ),
      "Client not found.",
    );
    const [twilio, connection, existingConfig] = await Promise.all([
      Promise.resolve(getTwilioRuntimeStatus()),
      requireActiveTwilioConnection(context, clientId),
      assertOk(
        supabase()
          .from("phone_system_configs")
          .select(
            "provider_account_sid,phone_number_sid,messaging_service_sid,phone_number",
          )
          .eq("organization_id", context.organizationId)
          .eq("client_id", clientId)
          .maybeSingle(),
      ),
    ]);
    const isSameProviderAccount =
      String(existingConfig?.provider_account_sid ?? "") ===
      String(connection.external_account_id);
    const assignedNumberSid = isSameProviderAccount
      ? nullable(existingConfig?.phone_number_sid)
      : null;
    const assignedNumber = assignedNumberSid
      ? nullable(existingConfig?.phone_number)
      : null;
    const messagingServiceSid = isSameProviderAccount
      ? nullable(existingConfig?.messaging_service_sid)
      : null;
    const forwardingNumber = phoneNumber(
      input.forwardingNumber,
      "Forwarding phone number",
    );
    const a2pStatus = [
      "not_started",
      "in_progress",
      "approved",
      "rejected",
    ].includes(String(input.a2pStatus))
      ? String(input.a2pStatus)
      : "not_started";
    const wantsMissedCallText = Boolean(input.missedCallTextEnabled);
    if (
      wantsMissedCallText &&
      (!twilio.configured || !assignedNumberSid || !assignedNumber)
    )
      throw new Error(
        "Connect the customer's Twilio account and choose a phone number before turning on missed-call text back.",
      );
    if (wantsMissedCallText && a2pStatus !== "approved")
      throw new Error(
        "A2P registration must be approved before missed-call texting can be turned on.",
      );
    const message = requireText(
      input.missedCallMessage,
      "Missed-call message",
      1000,
    );
    const ringTimeout = Math.max(
      10,
      Math.min(60, Number(input.ringTimeoutSeconds ?? 20)),
    );
    const cooldown = Math.max(
      1,
      Math.min(1440, Number(input.cooldownMinutes ?? 20)),
    );
    const providerStatus = "connected";
    const config = requireRow(
      await assertOk(
        supabase()
          .from("phone_system_configs")
          .upsert(
            {
              organization_id: context.organizationId,
              client_id: clientId,
              provider: "twilio",
              provider_account_sid: connection.external_account_id,
              phone_number_sid: assignedNumberSid,
              messaging_service_sid: messagingServiceSid,
              phone_number: assignedNumber,
              forwarding_number: forwardingNumber,
              ring_timeout_seconds: ringTimeout,
              voicemail_enabled: input.voicemailEnabled !== false,
              missed_call_text_enabled: wantsMissedCallText,
              missed_call_message: message,
              cooldown_minutes: cooldown,
              provider_status: providerStatus,
              a2p_status: a2pStatus,
              updated_at: new Date().toISOString(),
            },
            { onConflict: "organization_id,client_id" },
          )
          .select("id")
          .single(),
      ),
      "Phone settings were not saved.",
    );
    await assertOk(
      supabase()
        .from("automation_rules")
        .upsert(
          {
            organization_id: context.organizationId,
            client_id: clientId,
            name: "Missed call text back",
            trigger_key: "call.missed",
            enabled: wantsMissedCallText,
            config: {
              message,
              cooldownMinutes: cooldown,
              businessName: String(client.business_name),
            },
            updated_at: new Date().toISOString(),
          },
          { onConflict: "client_id,trigger_key" },
        ),
    );
    await audit(
      context,
      "phone.settings_updated",
      "phone_system_config",
      config.id,
      { providerStatus, a2pStatus, missedCallTextEnabled: wantsMissedCallText },
      clientId,
    );
    return { id: config.id, providerStatus };
  }

  if (action === "send_sms") {
    requirePermission(context, "messages.write");
    const clientId = requireText(input.clientId, "Client", 100);
    const contactId = requireText(input.contactId, "Contact", 100);
    await requireClient(context, clientId);
    const [contactResult, config] = await Promise.all([
      assertOk(
        supabase()
          .from("contacts")
          .select("id,phone,marketing_consent")
          .eq("id", contactId)
          .eq("client_id", clientId)
          .eq("organization_id", context.organizationId)
          .single(),
      ),
      assertOk(
        supabase()
          .from("phone_system_configs")
          .select("*")
          .eq("client_id", clientId)
          .eq("organization_id", context.organizationId)
          .maybeSingle(),
      ),
    ]);
    const contact = requireRow(contactResult, "Contact not found.");
    if (!contact.phone)
      throw new Error("This contact does not have a phone number.");
    if (String(contact.marketing_consent).toLowerCase() === "opt_out")
      throw new Error("This contact opted out of text messages.");
    if (!config || config.provider_status !== "connected")
      throw new Error(
        "Connect this client's Twilio phone system before sending messages.",
      );
    if (config.a2p_status !== "approved")
      throw new Error(
        "A2P registration must be approved before sending messages.",
      );
    const body = requireText(input.body, "Message", 1600);
    const conversation = requireRow(
      await assertOk(
        supabase()
          .from("conversations")
          .upsert(
            {
              organization_id: context.organizationId,
              client_id: clientId,
              contact_id: contactId,
              channel: "sms",
              status: "open",
              last_message_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            },
            { onConflict: "client_id,contact_id,channel" },
          )
          .select("id")
          .single(),
      ),
      "Conversation was not created.",
    );
    const sent = await sendTwilioMessage({
      accountSid: nullable(config.provider_account_sid),
      fromNumber: nullable(config.phone_number),
      messagingServiceSid: nullable(config.messaging_service_sid),
      to: String(contact.phone),
      body,
    });
    const message = requireRow(
      await assertOk(
        supabase()
          .from("messages")
          .insert({
            organization_id: context.organizationId,
            client_id: clientId,
            conversation_id: conversation.id,
            contact_id: contactId,
            provider_message_sid: sent.sid,
            direction: "outbound",
            channel: "sms",
            from_number: String(config.phone_number ?? ""),
            to_number: String(contact.phone),
            body,
            status: sent.status,
            sent_at: new Date().toISOString(),
          })
          .select("id")
          .single(),
      ),
      "Message was not saved.",
    );
    await audit(
      context,
      "message.sent",
      "message",
      message.id,
      { providerMessageSid: sent.sid },
      clientId,
    );
    return { id: message.id, status: sent.status };
  }

  if (action === "create_client") {
    requireAgencyAdministrator(context);
    const businessName = requireText(input.businessName, "Business name", 160);
    const slugBase =
      businessName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 70) || crypto.randomUUID();
    const client = await assertOk(
      supabase()
        .from("clients")
        .insert({
          organization_id: context.organizationId,
          business_name: businessName,
          slug: `${slugBase}-${crypto.randomUUID().slice(0, 6)}`,
          industry: requireText(input.industry, "Industry", 100),
          website: optionalText(input.website, 200),
          phone: optionalText(input.phone, 40),
          email: optionalText(input.email, 160)?.toLowerCase() ?? null,
          address: optionalText(input.address, 240),
          city: optionalText(input.city, 80) ?? "",
          state: optionalText(input.state, 30) ?? "",
          zip: optionalText(input.zip, 20) ?? "",
          time_zone: optionalText(input.timeZone, 80) ?? "America/Chicago",
          monthly_ad_budget_cents: cents(input.monthlyAdBudgetCents),
          assigned_account_manager:
            optionalText(input.assignedAccountManager, 120) ?? context.name,
          service_areas: serviceAreas(input.serviceAreas),
          notes: optionalText(input.notes, 1500) ?? "",
        })
        .select("id")
        .single(),
    );
    const createdClient = requireRow(client, "Client was not created.");
    await audit(context, "client.created", "client", createdClient.id);
    return { id: createdClient.id };
  }

  if (action === "update_client") {
    // Edit a business profile from Settings. Same permission and field rules
    // as create_client; requireClient confirms the business belongs to this
    // organization and to the caller's accessible businesses, so a browser-
    // supplied clientId can never reach another tenant's record.
    requirePermission(context, "clients.manage");
    const clientId = requireText(input.clientId, "Business", 100);
    await requireClient(context, clientId);
    await assertOk(
      supabase()
        .from("clients")
        .update({
          business_name: requireText(input.businessName, "Business name", 160),
          industry: requireText(input.industry, "Industry", 100),
          website: optionalText(input.website, 200),
          phone: optionalText(input.phone, 40),
          email: optionalText(input.email, 160)?.toLowerCase() ?? null,
          address: optionalText(input.address, 240),
          city: optionalText(input.city, 80) ?? "",
          state: optionalText(input.state, 30) ?? "",
          zip: optionalText(input.zip, 20) ?? "",
          time_zone: optionalText(input.timeZone, 80) ?? "America/Chicago",
          monthly_ad_budget_cents: cents(input.monthlyAdBudgetCents),
          assigned_account_manager: optionalText(input.assignedAccountManager, 120),
          service_areas: serviceAreas(input.serviceAreas),
          notes: optionalText(input.notes, 1500) ?? "",
          updated_at: new Date().toISOString(),
        })
        .eq("id", clientId)
        .eq("organization_id", context.organizationId),
    );
    await audit(context, "client.updated", "client", clientId);
    return { id: clientId };
  }

  if (action === "save_website") {
    requirePermission(context, "websites.manage");
    const clientId = requireText(input.clientId, "Client", 100);
    await requireClient(context, clientId);
    const websiteId = optionalText(input.websiteId, 100);
    const name = requireText(input.name, "Website name", 160);
    const domain = normalizeDomain(input.domain);
    const platform = optionalText(input.platform, 40)?.toLowerCase() ?? "other";
    const analytics = { platform, leadCaptureEnabled: true };
    if (websiteId) {
      const existing = await assertOk(
        supabase()
          .from("websites")
          .select("id,analytics")
          .eq("id", websiteId)
          .eq("organization_id", context.organizationId)
          .eq("client_id", clientId)
          .maybeSingle(),
      );
      if (!existing) throw new Error("Website connection not found.");
      const currentAnalytics =
        existing.analytics && typeof existing.analytics === "object"
          ? (existing.analytics as Record<string, unknown>)
          : {};
      await assertOk(
        supabase()
          .from("websites")
          .update({
            name,
            domain,
            status: "connected",
            analytics: { ...currentAnalytics, ...analytics },
            updated_at: new Date().toISOString(),
          })
          .eq("id", websiteId)
          .eq("organization_id", context.organizationId),
      );
      await audit(
        context,
        "website.updated",
        "website",
        websiteId,
        { domain, platform },
        clientId,
      );
      return { id: websiteId };
    }
    const website = await assertOk(
      supabase()
        .from("websites")
        .insert({
          organization_id: context.organizationId,
          client_id: clientId,
          name,
          domain,
          status: "connected",
          analytics,
        })
        .select("id")
        .single(),
    );
    const createdWebsite = requireRow(
      website,
      "Website connection was not created.",
    );
    await audit(
      context,
      "website.connected",
      "website",
      createdWebsite.id,
      { domain, platform },
      clientId,
    );
    return { id: createdWebsite.id };
  }

  if (action === "disconnect_website") {
    requirePermission(context, "websites.manage");
    const websiteId = requireText(input.websiteId, "Website", 100);
    const website = await assertOk(
      supabase()
        .from("websites")
        .select("client_id,analytics")
        .eq("id", websiteId)
        .eq("organization_id", context.organizationId)
        .maybeSingle(),
    );
    if (!website) throw new Error("Website connection not found.");
    await requireClient(context, String(website.client_id));
    const currentAnalytics =
      website.analytics && typeof website.analytics === "object"
        ? (website.analytics as Record<string, unknown>)
        : {};
    await assertOk(
      supabase()
        .from("websites")
        .update({
          status: "disconnected",
          analytics: { ...currentAnalytics, leadCaptureEnabled: false },
          updated_at: new Date().toISOString(),
        })
        .eq("id", websiteId)
        .eq("organization_id", context.organizationId),
    );
    await audit(
      context,
      "website.disconnected",
      "website",
      websiteId,
      {},
      String(website.client_id),
    );
    return { id: websiteId };
  }

  if (action === "delete_website") {
    requirePermission(context, "websites.manage");
    const websiteId = requireText(input.websiteId, "Website", 100);
    const website = await assertOk(
      supabase()
        .from("websites")
        .select("client_id")
        .eq("id", websiteId)
        .eq("organization_id", context.organizationId)
        .maybeSingle(),
    );
    if (!website) throw new Error("Website connection not found.");
    const clientId = String(website.client_id);
    await requireClient(context, clientId);
    await assertOk(
      supabase()
        .from("websites")
        .delete()
        .eq("id", websiteId)
        .eq("organization_id", context.organizationId),
    );
    await audit(
      context,
      "website.deleted",
      "website",
      websiteId,
      {},
      clientId,
    );
    return { id: websiteId };
  }

  if (action === "delete_client") {
    requireAgencyAdministrator(context);
    const clientId = requireText(input.clientId, "Client", 100);
    const client = await assertOk(
      supabase()
        .from("clients")
        .select("id,business_name")
        .eq("id", clientId)
        .eq("organization_id", context.organizationId)
        .maybeSingle(),
    );
    if (!client) throw new Error("Client not found.");
    await assertOk(
      supabase()
        .from("clients")
        .delete()
        .eq("id", clientId)
        .eq("organization_id", context.organizationId),
    );
    await audit(context, "client.deleted", "client", clientId, { businessName: String(client.business_name) }, null);
    return { id: clientId };
  }

  if (action === "create_contact") {
    requirePermission(context, "contacts.write");
    const clientId = requireText(input.clientId, "Client", 80);
    await requireClient(context, clientId);
    const createdAt = new Date().toISOString();
    const firstName = requireText(input.firstName, "First name", 80);
    const lastName = requireText(input.lastName, "Last name", 80);
    const phone = optionalText(input.phone, 40);
    const email = optionalText(input.email, 160)?.toLowerCase() ?? null;
    const address = optionalText(input.address, 200);
    const city = optionalText(input.city, 80);
    const state = optionalText(input.state, 30);
    const zip = optionalText(input.zip, 20);
    const contact = await assertOk(
      supabase()
        .from("contacts")
        .insert({
          organization_id: context.organizationId,
          client_id: clientId,
          first_name: firstName,
          last_name: lastName,
          phone,
          email,
          address,
          city,
          state,
          zip,
          marketing_consent:
            input.marketingConsent === "granted" ? "granted" : "unknown",
          last_interaction_at: createdAt,
          field_provenance: Object.fromEntries(
            [
              ["first_name", firstName], ["last_name", lastName], ["phone", phone],
              ["email", email], ["address", address], ["city", city],
              ["state", state], ["zip", zip],
            ]
              .filter(([, value]) => Boolean(value))
              .map(([field]) => [field, {
                source: "manual", confidence: 1, verified: true, updatedAt: createdAt,
              }]),
          ),
        })
        .select("id")
        .single(),
    );
    const createdContact = requireRow(contact, "Contact was not created.");
    await audit(
      context,
      "contact.created",
      "contact",
      createdContact.id,
      {},
      clientId,
    );
    return { id: createdContact.id };
  }

  if (action === "create_lead") {
    requirePermission(context, "opportunities.write");
    const clientId = await resolveLeadClientId(context, input);
    const firstName = requireText(input.firstName, "First name", 80);
    const lastName = requireText(input.lastName, "Last name", 80);
    const phone = optionalText(input.phone, 40);
    const email = optionalText(input.email, 160)?.toLowerCase() ?? null;
    const createdAt = new Date().toISOString();
    if (!phone && !email)
      throw new Error("A phone number or email is required.");

    let existingContact: AnyRecord | null = null;
    if (email) {
      existingContact = await assertOk(
        supabase()
          .from("contacts")
          .select("id")
          .eq("organization_id", context.organizationId)
          .eq("client_id", clientId)
          .eq("email", email)
          .is("archived_at", null)
          .limit(1)
          .maybeSingle(),
      );
    }
    if (!existingContact && phone) {
      existingContact = await assertOk(
        supabase()
          .from("contacts")
          .select("id")
          .eq("organization_id", context.organizationId)
          .eq("client_id", clientId)
          .eq("phone", phone)
          .is("archived_at", null)
          .limit(1)
          .maybeSingle(),
      );
    }
    if (!existingContact) {
      existingContact = await assertOk(
        supabase()
          .from("contacts")
          .insert({
            organization_id: context.organizationId,
            client_id: clientId,
            first_name: firstName,
            last_name: lastName,
            phone,
            email,
            address: optionalText(input.address, 200),
            city: optionalText(input.city, 80),
            state: optionalText(input.state, 30),
            zip: optionalText(input.zip, 20),
            marketing_consent:
              input.consentStatus === "granted" ? "granted" : "unknown",
            last_interaction_at: createdAt,
            field_provenance: Object.fromEntries(
              [
                ["first_name", firstName],
                ["last_name", lastName],
                ["phone", phone],
                ["email", email],
                ["address", optionalText(input.address, 200)],
                ["city", optionalText(input.city, 80)],
                ["state", optionalText(input.state, 30)],
                ["zip", optionalText(input.zip, 20)],
              ]
                .filter(([, value]) => Boolean(value))
                .map(([field]) => [
                  field,
                  {
                    source: "manual",
                    confidence: 1,
                    verified: true,
                    updatedAt: createdAt,
                  },
                ]),
            ),
          })
          .select("id")
          .single(),
      );
    }

    const contactId = String(
      requireRow(existingContact, "Contact was not created.").id,
    );
    const lead = await assertOk(
      supabase()
        .from("leads")
        .insert({
          organization_id: context.organizationId,
          client_id: clientId,
          contact_id: contactId,
          pipeline_id: PIPELINE_ID,
          stage_id: STAGES[0].id,
          service_requested: requireText(
            input.serviceRequested,
            "Service",
            160,
          ),
          message: optionalText(input.message, 1200) ?? "",
          source: optionalText(input.source, 100) ?? "Manual",
          campaign: optionalText(input.campaign, 160),
          status: "NEW",
          assigned_user: context.name,
          estimated_value_cents: cents(input.estimatedValueCents),
          lead_score: Math.max(0, Math.min(100, Number(input.leadScore ?? 50))),
          tags: tags(input.tags),
          consent_status:
            input.consentStatus === "granted" ? "granted" : "unknown",
          first_contacted_at: createdAt,
          last_contacted_at: createdAt,
          field_provenance: {
            service_requested: {
              source: "manual", confidence: 1, verified: true, updatedAt: createdAt,
            },
            ...(optionalText(input.message, 1200)
              ? { message: { source: "manual", confidence: 1, verified: true, updatedAt: createdAt } }
              : {}),
            source: {
              source: "manual", confidence: 1, verified: true, updatedAt: createdAt,
            },
            ...(optionalText(input.campaign, 160)
              ? { campaign: { source: "manual", confidence: 1, verified: true, updatedAt: createdAt } }
              : {}),
            ...(cents(input.estimatedValueCents) > 0
              ? { estimated_value_cents: { source: "manual", confidence: 1, verified: true, updatedAt: createdAt } }
              : {}),
          },
        })
        .select("id")
        .single(),
    );
    const createdLead = requireRow(lead, "Lead was not created.");
    await audit(context, "lead.created", "lead", createdLead.id, {}, clientId);
    await runPublishedWorkflowsForEvent("lead.created", {
      organizationId: context.organizationId,
      clientId,
      eventId: `lead:${createdLead.id}:created`,
      leadId: createdLead.id,
      contactId,
      businessName: context.organizationName,
      serviceRequested: requireText(input.serviceRequested, "Service", 160),
    });

    const leadScore = Math.max(0, Math.min(100, Number(input.leadScore ?? 50)));
    const contactName = `${optionalText(input.firstName, 80) ?? ""} ${
      optionalText(input.lastName, 80) ?? ""
    }`.trim();
    // Fire-and-forget: dispatchPushEvent never throws, so a notification
    // problem cannot fail the lead the person just created.
    await dispatchPushEvent(
      newLeadEvent({
        organizationId: context.organizationId,
        clientId,
        leadId: createdLead.id,
        contactName,
        serviceRequested: optionalText(input.serviceRequested, 160),
        source: optionalText(input.source, 60),
      }),
    );
    await maybeNotifyHotLead({
      organizationId: context.organizationId,
      clientId,
      leadId: createdLead.id,
      score: leadScore,
      contactName,
    });
    return { id: createdLead.id };
  }

  if (action === "update_lead") {
    requirePermission(context, "opportunities.write");
    const leadId = requireText(input.leadId, "Lead", 100);
    const lead = await assertOk(
      supabase()
        .from("leads")
        .select("*")
        .eq("id", leadId)
        .eq("organization_id", context.organizationId)
        .is("archived_at", null)
        .maybeSingle(),
    );
    if (!lead) throw new Error("Lead not found.");
    await requireClient(context, lead.client_id);
    const corrections = leadCorrectionPatch(input);
    if (Object.keys(corrections.contact).length) {
      requirePermission(context, "contacts.write");
      const contact = await assertOk(supabase().from("contacts").select("id,field_provenance").eq("id", lead.contact_id).eq("client_id", lead.client_id).eq("organization_id", context.organizationId).maybeSingle());
      if (!contact) throw new Error("Contact not found.");
      await assertOk(supabase().from("contacts").update({ ...corrections.contact, field_provenance: manualProvenance(contact.field_provenance, [...Object.keys(corrections.contact), ...("first_name" in corrections.contact || "last_name" in corrections.contact ? ["first_name", "last_name"] : [])]), updated_at: new Date().toISOString() }).eq("id", lead.contact_id).eq("client_id", lead.client_id).eq("organization_id", context.organizationId));
    }
    const allowedStatuses = new Set([
      "NEW",
      "CONTACTED",
      "QUALIFIED",
      "APPOINTMENT_BOOKED",
      "ESTIMATE_SENT",
      "WON",
      "LOST",
      "SPAM",
      "UNRESPONSIVE",
    ]);
    const status =
      typeof input.status === "string" && allowedStatuses.has(input.status)
        ? input.status
        : String(lead.status);
    // When the status changes, move the lead to the matching pipeline stage so
    // the Leads status and the Pipeline board stay in sync (inverse of the
    // stage->status mapping used by move_lead).
    const stageSlugByStatus: Record<string, string> = {
      NEW: "new",
      CONTACTED: "contacted",
      QUALIFIED: "qualified",
      APPOINTMENT_BOOKED: "appointment-booked",
      ESTIMATE_SENT: "estimate-sent",
      WON: "won",
      LOST: "lost",
      SPAM: "lost",
      UNRESPONSIVE: "lost",
    };
    let syncedStageId: string | null = null;
    if (status !== String(lead.status) && stageSlugByStatus[status]) {
      const stage = await assertOk(
        supabase()
          .from("pipeline_stages")
          .select("id")
          .eq("organization_id", context.organizationId)
          .eq("slug", stageSlugByStatus[status])
          .limit(1)
          .maybeSingle(),
      );
      if (stage) syncedStageId = String(stage.id);
    }
    const fieldProvenance =
      lead.field_provenance &&
      typeof lead.field_provenance === "object" &&
      !Array.isArray(lead.field_provenance)
        ? { ...(lead.field_provenance as Record<string, unknown>) }
        : {};
    if (input.estimatedValueCents !== undefined) {
      fieldProvenance.estimated_value_cents = {
        source: "manual",
        confidence: 1,
        verified: true,
        updatedAt: new Date().toISOString(),
      };
    }
    await assertOk(
      supabase()
        .from("leads")
        .update({
          status,
          ...(syncedStageId ? { stage_id: syncedStageId } : {}),
          assigned_user:
            optionalText(input.assignedUser, 120) ?? lead.assigned_user,
          estimated_value_cents:
            input.estimatedValueCents === undefined
              ? lead.estimated_value_cents
              : cents(input.estimatedValueCents),
          final_revenue_cents:
            input.finalRevenueCents === undefined
              ? lead.final_revenue_cents
              : cents(input.finalRevenueCents),
          lost_reason: optionalText(input.lostReason, 240) ?? lead.lost_reason,
          next_follow_up_at:
            optionalText(input.nextFollowUpAt, 40) ?? lead.next_follow_up_at,
          last_contacted_at: [
            "CONTACTED",
            "QUALIFIED",
            "APPOINTMENT_BOOKED",
            "ESTIMATE_SENT",
            "WON",
            "LOST",
          ].includes(status) && status !== String(lead.status)
            ? new Date().toISOString()
            : lead.last_contacted_at,
          ...corrections.lead,
          field_provenance: manualProvenance(fieldProvenance, Object.keys(corrections.lead)),
          updated_at: new Date().toISOString(),
        })
        .eq("id", leadId)
        .eq("organization_id", context.organizationId),
    );
    await audit(
      context,
      "lead.updated",
      "lead",
      leadId,
      { status },
      lead.client_id,
    );
    // Runs on every save, not just the transition, so entering an amount on a
    // deal that was already won still reports the conversion.
    const metaWarning = await reconcileLeadPurchase(
      context.organizationId,
      String(lead.client_id),
      leadId,
    );
    const calendarWarning = status !== String(lead.status)
      ? await syncLeadStatusToGoogleCalendar(context.organizationId, String(lead.client_id), leadId, nullable(lead.contact_id))
      : null;
    const warning = [metaWarning, calendarWarning].filter(Boolean).join(" ");
    return warning ? { id: leadId, warning } : { id: leadId };
  }

  if (action === "move_lead") {
    requirePermission(context, "opportunities.write");
    const leadId = requireText(input.leadId, "Lead", 100);
    const stageId = requireText(input.stageId, "Stage", 100);
    const lead = await assertOk(
      supabase()
        .from("leads")
        .select("client_id,contact_id,status")
        .eq("id", leadId)
        .eq("organization_id", context.organizationId)
        .is("archived_at", null)
        .maybeSingle(),
    );
    if (!lead) throw new Error("Lead not found.");
    await requireClient(context, lead.client_id);
    const stage = await assertOk(
      supabase()
        .from("pipeline_stages")
        .select("id,name,slug")
        .eq("id", stageId)
        .eq("organization_id", context.organizationId)
        .maybeSingle(),
    );
    if (!stage) throw new Error("Pipeline stage not found.");
    const statusByStage: Record<string, string> = {
      new: "NEW",
      "attempting-contact": "NEW",
      contacted: "CONTACTED",
      qualified: "QUALIFIED",
      "appointment-booked": "APPOINTMENT_BOOKED",
      "estimate-sent": "ESTIMATE_SENT",
      won: "WON",
      lost: "LOST",
    };
    const nextStatus = statusByStage[stage.slug] ?? "NEW";
    await assertOk(
      supabase()
        .from("leads")
        .update({
          stage_id: stageId,
          status: nextStatus,
          updated_at: new Date().toISOString(),
        })
        .eq("id", leadId)
        .eq("organization_id", context.organizationId),
    );
    await audit(
      context,
      "lead.stage_changed",
      "lead",
      leadId,
      { stageId },
      lead.client_id,
    );
    const metaWarning = await reconcileLeadPurchase(
      context.organizationId,
      String(lead.client_id),
      leadId,
    );
    const calendarWarning = nextStatus !== String(lead.status)
      ? await syncLeadStatusToGoogleCalendar(context.organizationId, String(lead.client_id), leadId, nullable(lead.contact_id))
      : null;
    const warning = [metaWarning, calendarWarning].filter(Boolean).join(" ");
    return warning ? { id: leadId, warning } : { id: leadId };
  }

  if (action === "archive_lead") {
    requirePermission(context, "opportunities.write");
    const leadId = requireText(input.leadId, "Lead", 100);
    const lead = await assertOk(
      supabase()
        .from("leads")
        .select("client_id")
        .eq("id", leadId)
        .eq("organization_id", context.organizationId)
        .is("archived_at", null)
        .maybeSingle(),
    );
    if (!lead) throw new Error("Lead not found.");
    await requireClient(context, lead.client_id);
    await assertOk(
      supabase()
        .from("leads")
        .update({
          archived_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", leadId)
        .eq("organization_id", context.organizationId),
    );
    await audit(context, "lead.archived", "lead", leadId, {}, lead.client_id);
    return { id: leadId };
  }

  if (action === "delete_lead") {
    requirePermission(context, "opportunities.write");
    const leadId = requireText(input.leadId, "Lead", 100);
    const lead = await assertOk(
      supabase()
        .from("leads")
        .select("client_id")
        .eq("id", leadId)
        .eq("organization_id", context.organizationId)
        .maybeSingle(),
    );
    if (!lead) throw new Error("Lead not found.");
    await requireClient(context, lead.client_id);
    await assertOk(
      supabase()
        .from("leads")
        .delete()
        .eq("id", leadId)
        .eq("organization_id", context.organizationId),
    );
    await audit(context, "lead.deleted", "lead", leadId, {}, lead.client_id);
    return { id: leadId, deleted: true };
  }

  if (action === "add_note") {
    requirePermission(context, "opportunities.write");
    const leadId = requireText(input.leadId, "Lead", 100);
    const lead = await assertOk(
      supabase()
        .from("leads")
        .select("client_id,contact_id")
        .eq("id", leadId)
        .eq("organization_id", context.organizationId)
        .is("archived_at", null)
        .maybeSingle(),
    );
    if (!lead) throw new Error("Lead not found.");
    await requireClient(context, lead.client_id);
    const note = await assertOk(
      supabase()
        .from("notes")
        .insert({
          organization_id: context.organizationId,
          client_id: lead.client_id,
          lead_id: leadId,
          contact_id: lead.contact_id,
          body: requireText(input.body, "Note", 2000),
        })
        .select("id")
        .single(),
    );
    const createdNote = requireRow(note, "Note was not created.");
    await audit(context, "note.created", "lead", leadId, {}, lead.client_id);
    return { id: createdNote.id };
  }

  if (action === "create_task") {
    requirePermission(context, "tasks.write");
    const clientId = requireText(input.clientId, "Client", 80);
    await requireClient(context, clientId);
    const leadId = optionalText(input.leadId, 100);
    const contactId = optionalText(input.contactId, 100);
    if (leadId) {
      const lead = await assertOk(
        supabase()
          .from("leads")
          .select("id")
          .eq("id", leadId)
          .eq("organization_id", context.organizationId)
          .eq("client_id", clientId)
          .is("archived_at", null)
          .maybeSingle(),
      );
      if (!lead) throw new Error("The selected lead does not belong to this business.");
    }
    if (contactId) {
      const contact = await assertOk(
        supabase()
          .from("contacts")
          .select("id")
          .eq("id", contactId)
          .eq("organization_id", context.organizationId)
          .eq("client_id", clientId)
          .is("archived_at", null)
          .maybeSingle(),
      );
      if (!contact)
        throw new Error("The selected contact does not belong to this business.");
    }
    const priority = ["LOW", "MEDIUM", "HIGH", "URGENT"].includes(
      String(input.priority),
    )
      ? String(input.priority)
      : "MEDIUM";
    const task = await assertOk(
      supabase()
        .from("tasks")
        .insert({
          organization_id: context.organizationId,
          client_id: clientId,
          lead_id: leadId,
          contact_id: contactId,
          title: requireText(input.title, "Task title", 180),
          description: optionalText(input.description, 1000) ?? "",
          assignee: optionalText(input.assignee, 120) ?? context.name,
          due_at: optionalText(input.dueAt, 40),
          priority,
          status: "TO_DO",
        })
        .select("id")
        .single(),
    );
    const createdTask = requireRow(task, "Task was not created.");
    await audit(context, "task.created", "task", createdTask.id, {}, clientId);
    return { id: createdTask.id };
  }

  if (action === "toggle_task") {
    requirePermission(context, "tasks.write");
    const taskId = requireText(input.taskId, "Task", 100);
    const task = await assertOk(
      supabase()
        .from("tasks")
        .select("client_id,status")
        .eq("id", taskId)
        .eq("organization_id", context.organizationId)
        .maybeSingle(),
    );
    if (!task) throw new Error("Task not found.");
    await requireClient(context, task.client_id);
    const nextStatus = task.status === "COMPLETED" ? "TO_DO" : "COMPLETED";
    await assertOk(
      supabase()
        .from("tasks")
        .update({
          status: nextStatus,
          completed_at:
            nextStatus === "COMPLETED" ? new Date().toISOString() : null,
        })
        .eq("id", taskId)
        .eq("organization_id", context.organizationId),
    );
    await audit(
      context,
      "task.status_changed",
      "task",
      taskId,
      { status: nextStatus },
      task.client_id,
    );
    return { id: taskId, status: nextStatus };
  }

  if (action === "create_appointment") {
    requirePermission(context, "appointments.write");
    const clientId = requireText(input.clientId, "Client", 80);
    await requireClient(context, clientId);
    const contactId = requireText(input.contactId, "Contact", 100);
    const contact = await assertOk(
      supabase()
        .from("contacts")
        .select("id")
        .eq("id", contactId)
        .eq("client_id", clientId)
        .eq("organization_id", context.organizationId)
        .maybeSingle(),
    );
    if (!contact) throw new Error("Contact not found.");
    const leadId = optionalText(input.leadId, 100);
    if (leadId) {
      const linkedLead = await assertOk(supabase().from("leads").select("id").eq("id", leadId).eq("client_id", clientId).eq("contact_id", contactId).eq("organization_id", context.organizationId).is("archived_at", null).maybeSingle());
      if (!linkedLead) throw new Error("The selected lead must belong to this contact and client.");
    }
    const startsAt = requireText(input.startsAt, "Start time", 40);
    const endsAt = requireText(input.endsAt, "End time", 40);
    if (!Number.isFinite(Date.parse(startsAt)) || !Number.isFinite(Date.parse(endsAt)) || Date.parse(endsAt) <= Date.parse(startsAt))
      throw new Error("End time must be after the start time.");
    const appointment = await assertOk(
      supabase()
        .from("appointments")
        .insert({
          organization_id: context.organizationId,
          client_id: clientId,
          lead_id: leadId,
          contact_id: contactId,
          assigned_employee: optionalText(input.assignedEmployee, 120),
          ...(input.address ? { address: optionalText(input.address, 240) } : {}),
          service_type: requireText(input.serviceType, "Service", 160),
          starts_at: startsAt,
          ends_at: endsAt,
          notes: optionalText(input.notes, 1000) ?? "",
          status: "SCHEDULED",
        })
        .select(GOOGLE_CALENDAR_APPOINTMENT_FIELDS)
        .single(),
    );
    if (!appointment) throw new Error("Appointment was not created.");
    await audit(
      context,
      "appointment.created",
      "appointment",
      appointment.id,
      {},
      clientId,
    );
    const warning = await syncAppointmentToGoogleCalendar(
      context.organizationId,
      clientId,
      googleCalendarAppointmentFromRow(appointment),
    );
    return warning ? { id: appointment.id, warning } : { id: appointment.id };
  }

  if (action === "update_appointment_status" || action === "update_appointment") {
    requirePermission(context, "appointments.write");
    const appointmentId = requireText(input.appointmentId, "Appointment", 100);
    const status = requireText(input.status, "Status", 30);
    if (
      !["SCHEDULED", "CONFIRMED", "COMPLETED", "CANCELED", "NO_SHOW"].includes(
        status,
      )
    )
      throw new Error("Invalid appointment status.");
    const appointment = await assertOk(
      supabase()
        .from("appointments")
        .select("client_id,starts_at,ends_at")
        .eq("id", appointmentId)
        .eq("organization_id", context.organizationId)
        .maybeSingle(),
    );
    if (!appointment) throw new Error("Appointment not found.");
    await requireClient(context, appointment.client_id);
    const clientId = String(appointment.client_id);
    const timePatch = input.startsAt !== undefined || input.endsAt !== undefined
      ? appointmentTimePatch(input, { startsAt: String(appointment.starts_at), endsAt: String(appointment.ends_at) })
      : {};
    const details = action === "update_appointment" ? appointmentDetailsPatch(input) : {};
    const updated = await assertOk(
      supabase()
        .from("appointments")
        .update({ status, ...timePatch, ...details, updated_at: new Date().toISOString() })
        .eq("id", appointmentId)
        .eq("organization_id", context.organizationId)
        .eq("client_id", clientId)
        .select(GOOGLE_CALENDAR_APPOINTMENT_FIELDS)
        .single(),
    );
    if (!updated) throw new Error("Appointment not found.");
    await audit(
      context,
      action === "update_appointment" ? "appointment.updated" : "appointment.status_changed",
      "appointment",
      appointmentId,
      { status },
      clientId,
    );
    const warning = await syncAppointmentToGoogleCalendar(
      context.organizationId,
      clientId,
      googleCalendarAppointmentFromRow(updated),
    );
    return warning ? { id: appointmentId, status, warning } : { id: appointmentId, status };
  }

  if (action === "delete_appointment") {
    requirePermission(context, "appointments.write");
    const appointmentId = requireText(input.appointmentId, "Appointment", 100);
    const appointment = await assertOk(
      supabase()
        .from("appointments")
        .select(
          "id,client_id,service_type,starts_at,ends_at,notes,contacts(first_name,last_name)",
        )
        .eq("id", appointmentId)
        .eq("organization_id", context.organizationId)
        .maybeSingle(),
    );
    if (!appointment) throw new Error("Appointment not found.");
    const clientId = String(appointment.client_id);
    await requireClient(context, clientId);
    const appointmentContact =
      nestedOne(
        appointment.contacts as AnyRecord | AnyRecord[] | null,
      ) ?? {};
    await syncAppointmentToGoogleCalendar(
      context.organizationId,
      clientId,
      {
        id: appointmentId,
        contactName:
          `${appointmentContact.first_name ?? ""} ${appointmentContact.last_name ?? ""}`.trim() ||
          "Customer",
        serviceType: String(appointment.service_type),
        startsAt: String(appointment.starts_at),
        endsAt: String(appointment.ends_at),
        notes: String(appointment.notes ?? ""),
        status: "CANCELED",
      },
    );
    await assertOk(
      supabase()
        .from("appointments")
        .delete()
        .eq("id", appointmentId)
        .eq("organization_id", context.organizationId),
    );
    await audit(
      context,
      "appointment.deleted",
      "appointment",
      appointmentId,
      {},
      clientId,
    );
    return { id: appointmentId };
  }

  if (action === "create_company") {
    requirePermission(context, "companies.write");
    const clientId = requireText(input.clientId, "Client", 80);
    await requireClient(context, clientId);
    const company = await assertOk(
      supabase()
        .from("companies")
        .insert({
          organization_id: context.organizationId,
          client_id: clientId,
          name: requireText(input.name, "Company name", 160),
          industry: optionalText(input.industry, 100),
          website: optionalText(input.website, 240),
          phone: optionalText(input.phone, 40),
          email: optionalText(input.email, 160)?.toLowerCase() ?? null,
          address: optionalText(input.address, 240),
          city: optionalText(input.city, 80),
          state: optionalText(input.state, 30),
          zip: optionalText(input.zip, 20),
          tags: tags(input.tags),
          notes: optionalText(input.notes, 1500) ?? "",
        })
        .select("id")
        .single(),
    );
    const createdCompany = requireRow(company, "Company was not created.");
    await audit(
      context,
      "company.created",
      "company",
      createdCompany.id,
      {},
      clientId,
    );
    return { id: createdCompany.id };
  }

  if (action === "archive_company") {
    requirePermission(context, "companies.write");
    const companyId = requireText(input.companyId, "Company", 100);
    const company = await assertOk(
      supabase()
        .from("companies")
        .select("client_id")
        .eq("id", companyId)
        .eq("organization_id", context.organizationId)
        .is("archived_at", null)
        .maybeSingle(),
    );
    if (!company) throw new Error("Company not found.");
    await requireClient(context, company.client_id);
    await assertOk(
      supabase()
        .from("companies")
        .update({ archived_at: new Date().toISOString() })
        .eq("id", companyId)
        .eq("organization_id", context.organizationId),
    );
    await audit(
      context,
      "company.archived",
      "company",
      companyId,
      {},
      company.client_id,
    );
    return { id: companyId };
  }

  if (action === "import_contacts") {
    throw new Error(
      "CSV contact import is not connected to Supabase yet. Use single contact creation for now.",
    );
  }

  if (action === "invite_member") {
    requirePermission(context, "team.manage");
    const displayName = requireText(input.displayName, "Full name", 120);
    const email = requireText(input.email, "Email", 160).toLowerCase();
    if (email === MAIN_ADMIN_EMAIL) throw new Error("The LB Owner cannot be reassigned.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      throw new Error("Enter a valid email address.");
    const role = normalizeCrmRole(requireText(input.role, "Role", 40));
    if (!INVITABLE_ROLES.includes(role))
      throw new Error("That role cannot be assigned here.");
    const targetIsClientUser = isClientRole(role);
    const targetIsLbTeamMember = role === "LB_TEAM_MEMBER";
    const targetIsLbAdmin = role === "LB_ADMIN";
    const targetIsAgencySide = targetIsLbAdmin || targetIsLbTeamMember;
    if (targetIsAgencySide && !isLbOwner(context.role))
      throw new Error("Only the LB Owner can grant LB agency roles.");
    let clientId: string | null = null;
    let clientName: string | null = null;
    const adminClientIds = targetIsLbAdmin ? adminSubAccountIds(input.clientIds, true) : [];
    for (const id of adminClientIds) await requireClient(context, id);
    if (context.clientId) {
      if (!targetIsClientUser)
        throw new Error("You can only invite people to your own business.");
      clientId = context.clientId;
      const client = await requireClient(context, clientId);
      clientName = String(client.business_name ?? "");
    } else if (targetIsClientUser || targetIsLbTeamMember) {
      clientId = requireText(input.clientId, "Sub-account", 100);
      const client = await requireClient(context, clientId);
      clientName = String(client.business_name ?? "");
    }

    // A profile requires an auth user, but invites no longer create a shared
    // starting password. The emailed token lets the recipient set their own.
    const existingProfile = await assertOk(supabase().from("profiles").select("id").eq("email", email).maybeSingle());
    const profileId = existingProfile?.id ? String(existingProfile.id) : await ensureSupabaseInviteProfile({ email, displayName });

    const now = new Date().toISOString();
    const existingOrganizationMembership = await assertOk(
      supabase()
        .from("organization_members")
        .select("role")
        .eq("organization_id", context.organizationId)
        .eq("profile_id", profileId)
        .eq("status", "active")
        .maybeSingle(),
    );
    if (existingOrganizationMembership?.role && isLbOwner(normalizeCrmRole(existingOrganizationMembership.role)) && role !== "LB_OWNER") {
      throw new Error("The LB Owner cannot be downgraded.");
    }
    if (existingOrganizationMembership?.role && targetIsClientUser)
      throw new Error("Update this agency member's access in Team.");

    if (targetIsLbAdmin) {
      await saveAdminSubAccounts(context, profileId, adminClientIds);
    } else if (targetIsClientUser && clientId) {
      await assertOk(
        supabase()
          .from("client_members")
          .upsert(
            {
              organization_id: context.organizationId,
              client_id: clientId,
              profile_id: profileId,
              role,
              status: "active",
            },
            { onConflict: "client_id,profile_id" },
          ),
      );
    } else {
      await assertOk(
        supabase()
          .from("organization_members")
          .upsert(
            {
              organization_id: context.organizationId,
              profile_id: profileId,
              role: "AGENCY_MEMBER",
              status: "active",
            },
            { onConflict: "organization_id,profile_id" },
          ),
      );
      if (targetIsLbTeamMember && clientId) {
        await assertOk(
          supabase()
            .from("client_members")
            .upsert(
              {
                organization_id: context.organizationId,
                client_id: clientId,
                profile_id: profileId,
                role: "AGENCY_MEMBER",
                status: "active",
              },
              { onConflict: "client_id,profile_id" },
            ),
        );
      }
    }
    await audit(
      context,
      "team.access_granted",
      "profile",
      profileId,
      { role, clientId, ...(targetIsLbAdmin ? { clientIds: adminClientIds } : {}) },
      clientId,
    );
    await createInviteTokenAndSendEmail({
      profileId,
      email,
      displayName,
      role,
      organizationId: context.organizationId,
      organizationName: context.organizationName,
      clientId,
      clientName,
      inviterEmail: context.email,
      inviterName: context.name,
    });
    try {
      await sendNewTeamMemberAlertIfPractical({
        adminEmail: context.email,
        displayName,
        email,
        role,
        clientName,
      });
    } catch {
      // Invitation delivery is the required path; this secondary security alert
      // should not strand an otherwise valid invite.
    }
    return { invited: true, email, role, clientId, grantedAt: now };
  }

  if (action === "set_admin_assignments") {
    requireAgencyAdministrator(context);
    const memberId = requireText(input.memberId, "Member", 100);
    const promoteClient = input.scope === "client";
    const clientIds = adminSubAccountIds(input.clientIds, promoteClient);
    const member = await assertOk(supabase()
      .from(promoteClient ? "client_members" : "organization_members")
      .select("profile_id,profiles(email)")
      .eq("id", memberId)
      .eq("organization_id", context.organizationId)
      .in("role", promoteClient ? clientRoles : ["AGENCY_ADMIN"])
      .eq("status", "active")
      .maybeSingle());
    if (!member) throw new Error("Active team member not found.");
    if (nestedOne(member.profiles)?.email === MAIN_ADMIN_EMAIL)
      throw new Error("The LB Owner cannot be reassigned.");
    await saveAdminSubAccounts(context, String(member.profile_id), clientIds);
    return { clientIds };
  }

  if (action === "change_own_password") {
    // No permission gate: anyone may change their own password. Deliberately
    // uses the caller's session client rather than the admin client, so it is
    // structurally incapable of targeting another account.
    const password = requireText(input.password, "Password", 200);
    assertUsablePassword(password);
    const { createClient } = await import("../utils/supabase/server");
    const sessionClient = await createClient();
    const { data: sessionUser } = await sessionClient.auth.getUser();
    if (!sessionUser?.user)
      throw new Error(
        "Sign in with your email and password before changing it.",
      );
    const { error } = await sessionClient.auth.updateUser({ password });
    if (error)
      throw new Error(`The password could not be changed: ${error.message}`);
    try {
      await sendPasswordChangedAlert(context.email);
    } catch {
      // Password updates must not be rolled back just because a secondary
      // security notification provider is temporarily unavailable.
    }
    await audit(context, "team.password_changed", "profile", null, {}, context.clientId);
    return { updated: true };
  }

  if (action === "send_member_password_reset") {
    requirePermission(context, "team.manage");
    const memberId = requireText(input.memberId, "Member", 100);
    const scope = context.clientId
      ? "client"
      : optionalText(input.scope, 20) === "client"
        ? "client"
        : "agency";
    const member = await passwordActionMember(context, memberId, scope);
    await requestPasswordResetEmail(member.email);
    await audit(
      context,
      "team.password_reset_sent",
      "profile",
      member.profileId,
      { scope },
      context.clientId,
    );
    return { sent: true };
  }

  if (action === "set_member_password") {
    requirePermission(context, "team.manage");
    requireAgencyAdministrator(context);
    const memberId = requireText(input.memberId, "Member", 100);
    const password = requireText(input.password, "Password", 200);
    assertUsablePassword(password);
    // Same confinement as revoke: a client owner can only ever reach members
    // of their own sub-account, never an agency membership.
    const scope = context.clientId
      ? "client"
      : optionalText(input.scope, 20) === "client"
        ? "client"
        : "agency";

    const member = await passwordActionMember(context, memberId, scope);

    const updated = await supabase().auth.admin.updateUserById(member.profileId, {
      password,
    });
    if (updated.error)
      throw new Error(`The password could not be set: ${updated.error.message}`);
    try {
      await sendPasswordChangedAlert(member.email);
    } catch {
      // Password updates must not be rolled back just because a secondary
      // security notification provider is temporarily unavailable.
    }
    // The password itself is never written to the audit trail.
    await audit(
      context,
      "team.password_set",
      "profile",
      member.profileId,
      { scope },
      context.clientId,
    );
    return { updated: true };
  }

  if (action === "revoke_member") {
    requirePermission(context, "team.manage");
    const memberId = requireText(input.memberId, "Member", 100);
    // A client owner is always confined to the client branch, so they can
    // never revoke an agency membership even by asking for that scope.
    const scope = context.clientId
      ? "client"
      : optionalText(input.scope, 20) === "client"
        ? "client"
        : "agency";

    if (scope === "client") {
      const lookup = supabase()
        .from("client_members")
        .select("id,profile_id,client_id")
        .eq("id", memberId)
        .eq("organization_id", context.organizationId)
        .in("role", clientRoles);
      const member = await assertOk(applyClientScope(context, lookup).maybeSingle());
      if (!member) throw new Error("Team member not found.");
      const update = supabase()
        .from("client_members")
        .update({ status: "archived" })
        .eq("id", memberId)
        .eq("organization_id", context.organizationId);
      await assertOk(applyClientScope(context, update));
      await audit(
        context,
        "team.access_revoked",
        "profile",
        String(member.profile_id),
        { scope },
        String(member.client_id),
      );
      return { revoked: true };
    }

    requireAgencyAdministrator(context);
    const member = await assertOk(
      supabase()
        .from("organization_members")
        .select("id,profile_id,role")
        .eq("id", memberId)
        .eq("organization_id", context.organizationId)
        .maybeSingle(),
    );
    if (!member) throw new Error("Team member not found.");
    if (isLbOwner(normalizeCrmRole(member.role)))
      throw new Error("The LB Owner cannot be removed.");
    await assertOk(
      supabase()
        .from("organization_members")
        .update({ status: "archived" })
        .eq("id", memberId)
        .eq("organization_id", context.organizationId),
    );
    await audit(
      context,
      "team.access_revoked",
      "profile",
      String(member.profile_id),
      { scope },
      null,
    );
    return { revoked: true };
  }

  if (action.includes("custom_") || action === "link_contact_company") {
    throw new Error("This advanced Supabase feature is not connected yet.");
  }

  throw new Error("Unsupported action.");
}
