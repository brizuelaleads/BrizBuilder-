import { linkAppointmentRows, appointmentDetailsPatch, appointmentTimePatch, projectLeadAppointment, leadCorrectionPatch } from "../lib/lead-corrections";
import { env } from "cloudflare:workers";
import type { ChatGPTUser } from "../app/chatgpt-auth";
import { MAIN_ADMIN_EMAIL } from "../app/auth-config";
import { ensureAccessSchema, getAccountAccess } from "./access";

export type CrmRole =
  | "LB_OWNER"
  | "LB_ADMIN"
  | "LB_TEAM_MEMBER"
  | "SUPER_ADMIN"
  | "AGENCY_OWNER"
  | "AGENCY_ADMIN"
  | "AGENCY_MEMBER"
  | "CLIENT_OWNER"
  | "CLIENT_MANAGER"
  | "CLIENT_EMPLOYEE";

export type CrmPermission =
  | "clients.manage"
  | "clients.delete"
  | "contacts.write"
  | "contacts.import"
  | "companies.write"
  | "opportunities.write"
  | "tasks.write"
  | "appointments.write"
  | "calendar.connect"
  | "websites.manage"
  | "call_tracking.manage"
  | "profiles.manage"
  | "profiles.connect"
  | "reviews.read"
  | "reviews.reply"
  | "reviews.request"
  | "reviews.settings.manage"
  | "phone_system.manage"
  | "billing.read_shared"
  | "payments.manage"
  | "messages.write"
  | "social.plan"
  | "social.review"
  | "automations.manage"
  | "ai_connector.manage"
  | "custom_data.manage"
  | "team.manage"
  | "audit.read"
  | "feature_flags.manage"
  | "reports.read";

export const fullAccessPermissions: CrmPermission[] = ["clients.manage", "clients.delete", "contacts.write", "contacts.import", "companies.write", "opportunities.write", "tasks.write", "appointments.write", "calendar.connect", "websites.manage", "call_tracking.manage", "profiles.manage", "profiles.connect", "reviews.read", "reviews.reply", "reviews.request", "reviews.settings.manage", "phone_system.manage", "billing.read_shared", "payments.manage", "messages.write", "social.plan", "social.review", "automations.manage", "ai_connector.manage", "custom_data.manage", "team.manage", "audit.read", "feature_flags.manage", "reports.read"];
const lbAdminPermissions: CrmPermission[] = ["clients.manage", "contacts.write", "contacts.import", "companies.write", "opportunities.write", "tasks.write", "appointments.write", "calendar.connect", "websites.manage", "call_tracking.manage", "profiles.manage", "profiles.connect", "reviews.read", "reviews.reply", "reviews.request", "reviews.settings.manage", "messages.write", "social.plan", "social.review", "automations.manage", "audit.read", "reports.read"];
const lbTeamMemberPermissions: CrmPermission[] = ["contacts.write", "contacts.import", "companies.write", "opportunities.write", "tasks.write", "appointments.write", "messages.write", "social.plan"];

const rolePermissions: Record<CrmRole, CrmPermission[]> = {
  LB_OWNER: fullAccessPermissions,
  LB_ADMIN: lbAdminPermissions,
  LB_TEAM_MEMBER: lbTeamMemberPermissions,
  SUPER_ADMIN: fullAccessPermissions,
  AGENCY_OWNER: fullAccessPermissions,
  AGENCY_ADMIN: lbAdminPermissions,
  AGENCY_MEMBER: lbTeamMemberPermissions,
  CLIENT_OWNER: ["profiles.connect", "contacts.write", "contacts.import", "companies.write", "opportunities.write", "tasks.write", "appointments.write", "calendar.connect", "websites.manage", "call_tracking.manage", "reviews.read", "reviews.reply", "reviews.request", "reviews.settings.manage", "messages.write", "social.plan", "social.review", "team.manage"],
  CLIENT_MANAGER: ["contacts.write", "contacts.import", "companies.write", "opportunities.write", "tasks.write", "appointments.write", "calendar.connect", "websites.manage", "reviews.read", "reviews.reply", "reviews.request", "reviews.settings.manage", "messages.write", "social.plan", "social.review"],
  CLIENT_EMPLOYEE: ["contacts.write", "companies.write", "opportunities.write", "tasks.write", "appointments.write", "reviews.read", "messages.write"],
};

export type CrmClient = {
  id: string;
  businessName: string;
  industry: string;
  website: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  city: string;
  state: string;
  zip: string;
  timeZone: string;
  status: string;
  monthlyAdBudgetCents: number;
  assignedAccountManager: string | null;
  serviceAreas: string[];
  notes: string;
  createdAt: string;
};

export type CrmContact = {
  id: string;
  clientId: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  tags: string[];
  marketingConsent: string;
  lastInteractionAt: string | null;
  lifetimeValueCents: number;
  createdAt: string;
};

export type CrmCompany = {
  id: string;
  clientId: string;
  name: string;
  industry: string | null;
  website: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  tags: string[];
  notes: string;
  contactCount: number;
  createdAt: string;
};

export type CrmCustomFieldDefinition = {
  id: string;
  clientId: string;
  entityType: "CONTACT" | "COMPANY" | "OPPORTUNITY";
  fieldKey: string;
  label: string;
  fieldType: string;
  options: string[];
  isRequired: boolean;
  position: number;
};

export type CrmCustomFieldValue = {
  id: string;
  clientId: string;
  definitionId: string;
  entityType: "CONTACT" | "COMPANY" | "OPPORTUNITY";
  entityId: string;
  value: string | number | boolean | string[] | null;
  updatedAt: string;
};

export type CrmCustomValue = {
  id: string;
  clientId: string;
  valueKey: string;
  label: string;
  value: string;
  updatedAt: string;
};

export type CrmFeatureFlag = {
  id: string;
  clientId: string | null;
  moduleKey: string;
  enabled: boolean;
  rolloutStatus: "disabled" | "beta" | "enabled";
  source: string;
};

export type CrmAuditLog = {
  id: string;
  actorEmail: string;
  action: string;
  recordType: string;
  recordId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
};

export type CrmLead = {
  id: string;
  clientId: string;
  clientName: string;
  contactId: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  stageId: string;
  stageName: string;
  stageColor: string;
  serviceRequested: string;
  message: string;
  source: string;
  campaign: string | null;
  /**
   * The Meta campaign id this lead's click carried, joined against
   * CrmMetaAdInsight for a name and a cost. Only the campaign id is exposed:
   * the click identifiers stored beside it in attribution stay server-side,
   * because nothing in the interface needs them.
   */
  metaCampaignId: string | null;
  bookingTouch?: import("../lib/booking-attribution").BookingTouch;
  /** utm_term / {{adset.id}}, when the click carried one. */
  metaAdsetId: string | null;
  /** utm_content / {{ad.id}}, when the click carried one. */
  metaAdId: string | null;
  status: string;
  assignedUser: string | null;
  estimatedValueCents: number;
  finalRevenueCents: number;
  appointmentDate: string | null;
  appointmentStatus: string;
  appointmentStart: string | null;
  appointmentEnd: string | null;
  appointmentTimeZone: string | null;
  leadScore: number;
  tags: string[];
  consentStatus: string;
  lostReason: string | null;
  lastContactedAt: string | null;
  firstContactedAt: string | null;
  nextFollowUpAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CrmStage = {
  id: string;
  name: string;
  slug: string;
  color: string;
  position: number;
  isWon: boolean;
  isLost: boolean;
};

export type CrmTask = {
  id: string;
  clientId: string;
  leadId: string | null;
  contactId: string | null;
  title: string;
  description: string;
  assignee: string | null;
  dueAt: string | null;
  priority: string;
  status: string;
  createdAt: string;
};

export type CrmAppointment = {
  source?: "square";
  bookedAt?: string;
  valueCurrency?: string | null;
  /** Square: the booked services' price in cents; null when not known. */
  valueCents?: number | null;
  /** Square: whether this booking was sent to Meta as a Schedule event. */
  metaStatus?: "sending" | "sent" | "failed" | "skipped" | null;
  canViewSquareContact?: boolean;
  id: string;
  clientId: string;
  clientName: string;
  leadId: string | null;
  contactId: string;
  contactName: string;
  assignedEmployee: string | null;
  serviceType: string;
  startsAt: string;
  endsAt: string;
  address: string | null;
  notes: string;
  status: string;
};

export type CrmActivity = {
  id: string;
  clientId: string;
  leadId: string | null;
  contactId: string | null;
  type: string;
  title: string;
  detail: string | null;
  occurredAt: string;
};

export type CrmNote = {
  id: string;
  clientId: string;
  leadId: string | null;
  contactId: string | null;
  body: string;
  authorEmail: string;
  createdAt: string;
};

export type CrmSquareStatus = {
  clientId: string | null;
  status: string;
  environment: string;
  merchantName: string | null;
  locationName: string | null;
  connectedAt: string | null;
};

export type CrmTeamMember = {
  id: string;
  email: string;
  displayName: string;
  role: CrmRole;
  status: string;
  lastLoginAt: string | null;
  clientId: string | null;
  clientName: string | null;
  assignedClientIds?: string[];
};

export type CrmWebsite = {
  id: string;
  clientId: string;
  name: string;
  domain: string | null;
  status: string;
  platform: string;
  leadCaptureEnabled: boolean;
  lastLeadAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CrmPhoneConfig = {
  id: string;
  clientId: string;
  provider: string;
  phoneNumber: string | null;
  forwardingNumber: string | null;
  ringTimeoutSeconds: number;
  voicemailEnabled: boolean;
  missedCallTextEnabled: boolean;
  missedCallMessage: string;
  cooldownMinutes: number;
  providerStatus: string;
  a2pStatus: string;
  lastTestedAt: string | null;
};

export type CrmPhoneCall = {
  id: string;
  clientId: string;
  contactId: string | null;
  fromNumber: string;
  toNumber: string;
  status: string;
  direction: string;
  durationSeconds: number | null;
  startedAt: string;
  missedCallTextSentAt: string | null;
};

/** A tenant-owned number that may receive calls or be selected for callbacks. */
export type CrmPhoneNumber = {
  id: string;
  clientId: string;
  connectionId: string | null;
  provider: string;
  phoneNumber: string;
  displayName: string;
  purpose: string | null;
  isActive: boolean;
  isDefault: boolean;
};

export type CrmConversation = {
  id: string;
  clientId: string;
  contactId: string;
  contactName: string;
  contactPhone: string | null;
  status: string;
  unreadCount: number;
  lastMessageAt: string | null;
};

export type CrmMessage = {
  id: string;
  clientId: string;
  conversationId: string;
  contactId: string;
  direction: string;
  body: string;
  status: string;
  automationKey: string | null;
  createdAt: string;
};

export type CrmAutomationRule = {
  id: string;
  clientId: string;
  name: string;
  triggerKey: string;
  enabled: boolean;
  config: Record<string, unknown>;
  updatedAt: string;
};

export type CrmAutomationRun = {
  id: string;
  clientId: string;
  ruleId: string | null;
  triggerEventId: string;
  status: string;
  error: string | null;
  startedAt: string;
  completedAt: string | null;
};

/**
 * One provider-neutral call, as the interface needs it.
 *
 * Deliberately not the whole ingested row: no click ids, no session id, no
 * recording URL. A call is shown to somebody working a lead, and everything
 * here is something they could have heard for themselves by answering the
 * phone.
 */
export type CrmCall = {
  id: string;
  clientId: string;
  contactId: string | null;
  leadId: string | null;
  provider: string;
  providerConnectionId: string | null;
  providerCallId: string;
  businessPhoneNumberId: string | null;
  status: string;
  /** Backward-compatible CallRail recording identity; empty for other providers. */
  callrailCallId: string;
  direction: string | null;
  answered: boolean | null;
  durationSeconds: number | null;
  startedAt: string | null;
  endedAt: string | null;
  trackingPhoneNumber: string | null;
  businessPhoneNumber: string | null;
  customerPhone: string | null;
  customerName: string | null;
  source: string | null;
  sourceName: string | null;
  medium: string | null;
  campaign: string | null;
  classification: string | null;
  callSummary: string | null;
  transcript: string | null;
  recordingAvailable: boolean;
  recordingDurationSeconds: number | null;
  ingestStatus: string | null;
  transcriptStatus: string | null;
  appointmentStatus: string | null;
  handledAt: string | null;
  handledByCallId: string | null;
};

/**
 * One ad, one day. The grain everything else is aggregated from.
 *
 * campaignId is the join key back to a lead: Meta substitutes {{campaign.id}}
 * into the ad's URL parameters at click time, the capture path stores it as
 * attribution.utm_campaign, and the name is read from here so renaming a
 * campaign never orphans the leads it produced.
 */
export type CrmMetaAdInsight = {
  clientId: string;
  /** ISO date, no time. Meta reports on whole days in the account's timezone. */
  date: string;
  campaignId: string;
  campaignName: string;
  adsetId: string;
  adId: string;
  adName: string;
  spendCents: number;
  impressions: number;
  clicks: number;
  /** Clicks whose landing page finished loading, as Meta measured them. */
  landingPageViews: number;
  /** Schedule conversions Meta credited to this ad on this day. */
  schedules: number;
  /** Value of those Schedule conversions, in cents. */
  scheduleValueCents: number;
};

/**
 * One day of first-party website activity from the BrizBuilder snippet, per
 * paid source ("none" when the visit did not come from an ad). Distinct
 * visitors per day: a visitor who comes back the next day counts again.
 */
export type CrmWebsiteDay = {
  clientId: string;
  date: string;
  adPlatform: string;
  visitors: number;
  bookingAttempts: number;
};

/** Spend on an ad platform BrizBuilder does not read automatically. */
export type CrmAdSpendEntry = {
  id: string;
  clientId: string;
  platform: string;
  spentOn: string;
  amountCents: number;
  note: string | null;
};

/**
 * Progress of a historical Meta ad spend backfill, if one has run for a client.
 *
 * Backfills are chunked across scheduled ticks, so the interface needs a
 * running total rather than a single completion event.
 */
export type CrmMetaAdsBackfill = {
  clientId: string;
  runId: string;
  status: "running" | "completed" | "failed" | "canceled";
  since: string;
  until: string;
  daysTotal: number;
  daysDone: number;
  rowsWritten: number;
  lastError: string | null;
  startedAt: string;
  finishedAt: string | null;
};

export type CrmProviderConnection = {
  id: string;
  clientId: string;
  provider: string;
  status: string;
  isLinked: boolean;
  isActive: boolean;
  billingOwner: string;
  accountLabel: string | null;
  accountStatus: string | null;
  accountType: string | null;
  // "test" or "live" for providers that distinguish them, null otherwise.
  mode: string | null;
  setupStatus: string | null;
  // CallRail: the selected company, whether its tracking script has been seen,
  // and whether CallScribe is switched on for it. callScribeEnabled says the
  // feature is enabled on the company — it does not establish that the
  // subscription permits transcript retrieval through the API.
  companyName: string | null;
  dniActive: boolean | null;
  callScribeEnabled: boolean | null;
  // CallRail's own swap-script URL for the selected company. Public by nature —
  // it is loaded by every visitor's browser — and the source the install
  // snippet is generated from.
  scriptUrl: string | null;
  callIngestionEnabled: boolean | null;
  callIngestionConfigured: boolean | null;
  // Ingestion is off, but BrizBuilder's webhook URLs are still
  // registered at CallRail because the cleanup call did not complete.
  // Recoverable on its own; see lib/callrail-ingestion-state.
  callIngestionCleanupPending: boolean | null;
  callIngestionEvents: string[];
  chargesEnabled: boolean | null;
  payoutsEnabled: boolean | null;
  detailsSubmitted: boolean | null;
  currentlyDueCount: number | null;
  pastDueCount: number | null;
  pendingVerificationCount: number | null;
  disabledReason: string | null;
  currentDeadline: string | null;
  country: string | null;
  livemode: boolean | null;
  balance: number | null;
  balanceStatus: string | null;
  currency: string | null;
  todaySpend: number | null;
  monthSpend: number | null;
  monthCalls: number | null;
  monthMessages: number | null;
  scopes: string[];
  connectedAt: string | null;
  disconnectedAt: string | null;
  lastHealthCheckAt: string | null;
  lastError: string | null;
};

export type CrmAiAuthorization = {
  id: string;
  appName: string;
  status: "active" | "revoked";
  clientIds: string[];
  scopes: string[];
  connectedByEmail: string;
  connectedAt: string;
  lastUsedAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
};

export type CrmAiActivity = {
  id: string;
  authorizationId: string | null;
  appName: string;
  clientId: string | null;
  action: string;
  outcome: "success" | "error" | "denied";
  createdAt: string;
};

export type CrmGoogleProfile = {
  id: string;
  clientId: string;
  status: "not_connected" | "connected" | "attention" | "disconnected";
  accountName: string | null;
  locationName: string | null;
  locationId: string | null;
  businessName: string | null;
  address: string | null;
  phone: string | null;
  website: string | null;
  primaryCategory: string | null;
  googleReviewUrl: string | null;
  lastSyncedAt: string | null;
  connectedAt: string | null;
  lastError: string | null;
  revocationRetryAvailable: boolean;
};

export type CrmReviewRequest = {
  id: string;
  clientId: string;
  contactId: string;
  contactName: string;
  channel: "sms";
  status:
    | "sending"
    | "reconciling"
    | "queued"
    | "sent"
    | "delivered"
    | "failed"
    | "cancelled";
  messageBody: string;
  requestedByEmail: string;
  sentAt: string | null;
  deliveredAt: string | null;
  failedAt: string | null;
  errorMessage: string | null;
  createdAt: string;
};

export type CrmReviewSettings = {
  id: string;
  clientId: string;
  smsEnabled: boolean;
  defaultSmsTemplate: string;
  followUpEnabled: boolean;
  followUpTemplate: string;
  followUpDelayHours: number;
  quietHoursStart: string;
  quietHoursEnd: string;
  dailyLimit: number;
  notificationEmails: string[];
  updatedAt: string;
};

export type CrmWorkflowNode = {
  id: string;
  type: "trigger" | "send_sms" | "create_task" | "add_tag" | "update_stage" | "condition";
  label: string;
  x: number;
  y: number;
  config: Record<string, string | number | boolean>;
};

export type CrmWorkflowEdge = { id: string; source: string; target: string; branch?: "always" | "yes" | "no" };

export type CrmWorkflow = {
  id: string;
  clientId: string;
  name: string;
  description: string;
  status: string;
  triggerKey: string;
  currentVersion: number;
  publishedVersion: number | null;
  graph: { nodes: CrmWorkflowNode[]; edges: CrmWorkflowEdge[] };
  updatedAt: string;
};

export type CrmWorkflowRun = {
  id: string;
  clientId: string;
  workflowId: string;
  version: number;
  triggerKey: string;
  status: string;
  isTest: boolean;
  error: string | null;
  startedAt: string;
  completedAt: string | null;
};

export type { CrmTheme } from "./theme";
export { CRM_THEMES } from "./theme";
export type { CrmBackdrop } from "./theme";
import { CRM_THEMES, isCrmBackdrop, isCrmBackdropBlur } from "./theme";
import type { CrmBackdrop, CrmBackdropBlur, CrmTheme } from "./theme";
export type { TenantBranding } from "./branding";
import type { TenantBranding } from "./branding";

export type CrmBootstrap = {
  viewer: {
    name: string;
    email: string;
    role: CrmRole;
    clientId: string | null;
    isAgency: boolean;
    canViewAllClients: boolean;
    permissions: CrmPermission[];
    theme: CrmTheme;
    backdrop: CrmBackdrop;
    backdropBlur: CrmBackdropBlur;
  };
  organization: { id: string; name: string };
  clients: CrmClient[];
  leads: CrmLead[];
  contacts: CrmContact[];
  companies: CrmCompany[];
  websites: CrmWebsite[];
  phoneConfigs: CrmPhoneConfig[];
  phoneNumbers: CrmPhoneNumber[];
  phoneCalls: CrmPhoneCall[];
  conversations: CrmConversation[];
  messages: CrmMessage[];
  automationRules: CrmAutomationRule[];
  automationRuns: CrmAutomationRun[];
  providerConnections: CrmProviderConnection[];
  /**
   * Daily Meta Ads spend and delivery for the last ninety days. Empty on the
   * D1 backend, which stores no ad reporting.
   */
  metaAdInsights: CrmMetaAdInsight[];
  /** Most recent backfill per client, running or finished. Empty on D1. */
  metaAdsBackfills: CrmMetaAdsBackfill[];
  /** Ninety days of snippet activity per client. Empty on D1. */
  websiteDays: CrmWebsiteDay[];
  /** Hand-entered spend for ninety days. Empty on D1. */
  adSpendEntries: CrmAdSpendEntry[];
  /** Clients whose confirmed Square bookings are sent to Meta. */
  metaBookingSharing: Array<{ clientId: string; enabled: boolean }>;
  aiAuthorizations: CrmAiAuthorization[];
  aiActivities: CrmAiActivity[];
  aiConnectorRuntime: { configured: boolean; endpoint: string };
  googleProfiles: CrmGoogleProfile[];
  googleProfileRuntime: { configured: boolean };
  reviewRequests: CrmReviewRequest[];
  reviewSettings: CrmReviewSettings[];
  workflows: CrmWorkflow[];
  workflowRuns: CrmWorkflowRun[];
  customFields: CrmCustomFieldDefinition[];
  customFieldValues: CrmCustomFieldValue[];
  customValues: CrmCustomValue[];
  featureFlags: CrmFeatureFlag[];
  /**
   * Square connection state for the Connections tab. Status and labels only;
   * tokens stay in square_connections and never reach the browser. clientId
   * null is the agency's own Square account.
   */
  squareConnections: CrmSquareStatus[];
  /**
   * Which Square the server talks to. In "sandbox", Square's sign-in page
   * only works after a Square test account is opened from Square's
   * Developer Console, so the UI says so beside Connect.
   */
  squareMode?: "sandbox" | "production";
  socialPlannerAvailable?: boolean;
  /** Present only for people who have an Onboarding tab. Absent on D1. */
  onboarding?: { waitingOnClient: boolean };
  auditLogs: CrmAuditLog[];
  stages: CrmStage[];
  tasks: CrmTask[];
  appointments: CrmAppointment[];
  squareAppointments?: CrmAppointment[];
  activities: CrmActivity[];
  notes: CrmNote[];
  calls: CrmCall[];
  team: CrmTeamMember[];
  /**
   * White-label branding for every sub-account the viewer can reach, so the
   * settings screen can edit a tenant's app identity without a second fetch.
   * Empty on the D1 backend, which stores no branding.
   */
  branding: TenantBranding[];
  /**
   * Host-routing configuration, so the branding form can show the real
   * install address instead of guessing at one. Null root domain means
   * subdomain routing is not configured for this deployment.
   */
  pwaRuntime: { tenantRootDomain: string | null; hostRoutingEnabled: boolean };
  /**
   * What the browser needs to register for push, plus how many devices this
   * viewer already has. `vapidPublicKey` is a public value by design -- it is
   * what the subscription is created against.
   */
  pushRuntime: {
    configured: boolean;
    vapidPublicKey: string | null;
    subscribedDevices: number;
  };
  demoData: boolean;
  generatedAt: string;
};

type TenantContext = {
  organizationId: string;
  organizationName: string;
  accountId: string;
  email: string;
  name: string;
  role: CrmRole;
  clientId: string | null;
  accessibleClientIds: string[] | null;
};

const ORGANIZATION_ID = "org_brizuela_leads";
const PIPELINE_ID = "pipeline_brizuela_default";

const schemaStatements = [
  `CREATE TABLE IF NOT EXISTS organizations (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS organization_members (id TEXT PRIMARY KEY NOT NULL, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, role TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(organization_id, account_id))`,
  `CREATE TABLE IF NOT EXISTS crm_clients (id TEXT PRIMARY KEY NOT NULL, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, legacy_client_id TEXT UNIQUE REFERENCES clients(id) ON DELETE SET NULL, business_name TEXT NOT NULL, logo_url TEXT, industry TEXT NOT NULL, website TEXT, phone TEXT, email TEXT, address TEXT, city TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT '', zip TEXT NOT NULL DEFAULT '', time_zone TEXT NOT NULL DEFAULT 'America/Chicago', status TEXT NOT NULL DEFAULT 'active', monthly_ad_budget_cents INTEGER NOT NULL DEFAULT 0, assigned_account_manager TEXT, service_areas_json TEXT NOT NULL DEFAULT '[]', notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, archived_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS client_members (id TEXT PRIMARY KEY NOT NULL, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, client_id TEXT NOT NULL REFERENCES crm_clients(id) ON DELETE CASCADE, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, role TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(client_id, account_id))`,
  `CREATE TABLE IF NOT EXISTS invite_tokens (id TEXT PRIMARY KEY NOT NULL, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, client_id TEXT REFERENCES crm_clients(id) ON DELETE CASCADE, email TEXT NOT NULL, role TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL, used_at TEXT, created_by_email TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS password_reset_tokens (id TEXT PRIMARY KEY NOT NULL, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, email TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL, used_at TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS email_verification_tokens (id TEXT PRIMARY KEY NOT NULL, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, email TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL, used_at TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS companies (id TEXT PRIMARY KEY NOT NULL, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, client_id TEXT NOT NULL REFERENCES crm_clients(id) ON DELETE CASCADE, name TEXT NOT NULL, industry TEXT, website TEXT, phone TEXT, email TEXT, address TEXT, city TEXT, state TEXT, zip TEXT, tags_json TEXT NOT NULL DEFAULT '[]', notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, archived_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS contacts (id TEXT PRIMARY KEY NOT NULL, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, client_id TEXT NOT NULL REFERENCES crm_clients(id) ON DELETE CASCADE, first_name TEXT NOT NULL, last_name TEXT NOT NULL, phone TEXT, email TEXT, address TEXT, city TEXT, state TEXT, zip TEXT, company TEXT, tags_json TEXT NOT NULL DEFAULT '[]', notes TEXT NOT NULL DEFAULT '', marketing_consent TEXT NOT NULL DEFAULT 'unknown', last_interaction_at TEXT, lifetime_value_cents INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, archived_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS contact_company_links (id TEXT PRIMARY KEY NOT NULL, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, client_id TEXT NOT NULL REFERENCES crm_clients(id) ON DELETE CASCADE, contact_id TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE, company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE, relationship TEXT NOT NULL DEFAULT 'employee', is_primary INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(contact_id, company_id))`,
  `CREATE TABLE IF NOT EXISTS custom_field_definitions (id TEXT PRIMARY KEY NOT NULL, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, client_id TEXT NOT NULL REFERENCES crm_clients(id) ON DELETE CASCADE, entity_type TEXT NOT NULL, field_key TEXT NOT NULL, label TEXT NOT NULL, field_type TEXT NOT NULL, options_json TEXT NOT NULL DEFAULT '[]', is_required INTEGER NOT NULL DEFAULT 0, is_active INTEGER NOT NULL DEFAULT 1, position INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(client_id, entity_type, field_key))`,
  `CREATE TABLE IF NOT EXISTS custom_field_values (id TEXT PRIMARY KEY NOT NULL, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, client_id TEXT NOT NULL REFERENCES crm_clients(id) ON DELETE CASCADE, definition_id TEXT NOT NULL REFERENCES custom_field_definitions(id) ON DELETE CASCADE, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, value_json TEXT NOT NULL DEFAULT 'null', updated_by_email TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(definition_id, entity_id))`,
  `CREATE TABLE IF NOT EXISTS custom_values (id TEXT PRIMARY KEY NOT NULL, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, client_id TEXT NOT NULL REFERENCES crm_clients(id) ON DELETE CASCADE, value_key TEXT NOT NULL, label TEXT NOT NULL, value TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(client_id, value_key))`,
  `CREATE TABLE IF NOT EXISTS feature_flags (id TEXT PRIMARY KEY NOT NULL, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, client_id TEXT REFERENCES crm_clients(id) ON DELETE CASCADE, module_key TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 0, rollout_status TEXT NOT NULL DEFAULT 'disabled', source TEXT NOT NULL DEFAULT 'platform', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(organization_id, client_id, module_key))`,
  `CREATE TABLE IF NOT EXISTS pipelines (id TEXT PRIMARY KEY NOT NULL, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, client_id TEXT REFERENCES crm_clients(id) ON DELETE CASCADE, name TEXT NOT NULL, is_default INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS pipeline_stages (id TEXT PRIMARY KEY NOT NULL, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, pipeline_id TEXT NOT NULL REFERENCES pipelines(id) ON DELETE CASCADE, name TEXT NOT NULL, slug TEXT NOT NULL, color TEXT NOT NULL, position INTEGER NOT NULL, is_won INTEGER NOT NULL DEFAULT 0, is_lost INTEGER NOT NULL DEFAULT 0, UNIQUE(pipeline_id, slug))`,
  `CREATE TABLE IF NOT EXISTS crm_leads (id TEXT PRIMARY KEY NOT NULL, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, client_id TEXT NOT NULL REFERENCES crm_clients(id) ON DELETE CASCADE, contact_id TEXT NOT NULL REFERENCES contacts(id) ON DELETE RESTRICT, pipeline_id TEXT NOT NULL REFERENCES pipelines(id) ON DELETE RESTRICT, stage_id TEXT NOT NULL REFERENCES pipeline_stages(id) ON DELETE RESTRICT, service_requested TEXT NOT NULL, message TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT 'Manual', campaign TEXT, status TEXT NOT NULL DEFAULT 'NEW', assigned_user TEXT, estimated_value_cents INTEGER NOT NULL DEFAULT 0, final_revenue_cents INTEGER NOT NULL DEFAULT 0, appointment_date TEXT, lead_score INTEGER NOT NULL DEFAULT 50, tags_json TEXT NOT NULL DEFAULT '[]', consent_status TEXT NOT NULL DEFAULT 'unknown', lost_reason TEXT, last_contacted_at TEXT, next_follow_up_at TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, archived_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS lead_stage_history (id TEXT PRIMARY KEY NOT NULL, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, lead_id TEXT NOT NULL REFERENCES crm_leads(id) ON DELETE CASCADE, from_stage_id TEXT REFERENCES pipeline_stages(id) ON DELETE SET NULL, to_stage_id TEXT NOT NULL REFERENCES pipeline_stages(id) ON DELETE RESTRICT, changed_by_email TEXT NOT NULL, changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS crm_notes (id TEXT PRIMARY KEY NOT NULL, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, client_id TEXT NOT NULL REFERENCES crm_clients(id) ON DELETE CASCADE, lead_id TEXT REFERENCES crm_leads(id) ON DELETE CASCADE, contact_id TEXT REFERENCES contacts(id) ON DELETE CASCADE, body TEXT NOT NULL, author_email TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS activities (id TEXT PRIMARY KEY NOT NULL, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, client_id TEXT NOT NULL REFERENCES crm_clients(id) ON DELETE CASCADE, lead_id TEXT REFERENCES crm_leads(id) ON DELETE CASCADE, contact_id TEXT REFERENCES contacts(id) ON DELETE CASCADE, type TEXT NOT NULL, title TEXT NOT NULL, detail TEXT, occurred_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY NOT NULL, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, client_id TEXT NOT NULL REFERENCES crm_clients(id) ON DELETE CASCADE, lead_id TEXT REFERENCES crm_leads(id) ON DELETE CASCADE, contact_id TEXT REFERENCES contacts(id) ON DELETE CASCADE, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', assignee TEXT, due_at TEXT, priority TEXT NOT NULL DEFAULT 'MEDIUM', status TEXT NOT NULL DEFAULT 'TO_DO', reminder_at TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, completed_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS appointments (id TEXT PRIMARY KEY NOT NULL, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, client_id TEXT NOT NULL REFERENCES crm_clients(id) ON DELETE CASCADE, lead_id TEXT REFERENCES crm_leads(id) ON DELETE SET NULL, contact_id TEXT NOT NULL REFERENCES contacts(id) ON DELETE RESTRICT, assigned_employee TEXT, service_type TEXT NOT NULL, starts_at TEXT NOT NULL, ends_at TEXT NOT NULL, address TEXT, notes TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'SCHEDULED', reminder_minutes INTEGER NOT NULL DEFAULT 60, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS websites (id TEXT PRIMARY KEY NOT NULL, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, client_id TEXT NOT NULL REFERENCES crm_clients(id) ON DELETE CASCADE, name TEXT NOT NULL, domain TEXT, status TEXT NOT NULL DEFAULT 'connected', platform TEXT NOT NULL DEFAULT 'other', lead_capture_enabled INTEGER NOT NULL DEFAULT 1, last_lead_at TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS google_business_profiles (id TEXT PRIMARY KEY NOT NULL, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, client_id TEXT NOT NULL REFERENCES crm_clients(id) ON DELETE CASCADE UNIQUE, status TEXT NOT NULL DEFAULT 'not_connected', account_name TEXT, location_name TEXT, location_id TEXT, business_name TEXT, address TEXT, phone TEXT, website TEXT, primary_category TEXT, google_review_url TEXT, last_synced_at TEXT, connected_at TEXT, last_error TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS audit_logs (id TEXT PRIMARY KEY NOT NULL, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, actor_email TEXT NOT NULL, action TEXT NOT NULL, record_type TEXT NOT NULL, record_id TEXT, metadata_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS domain_events (id TEXT PRIMARY KEY NOT NULL, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, client_id TEXT REFERENCES crm_clients(id) ON DELETE CASCADE, event_type TEXT NOT NULL, aggregate_type TEXT NOT NULL, aggregate_id TEXT, payload_json TEXT NOT NULL DEFAULT '{}', processing_status TEXT NOT NULL DEFAULT 'pending', occurred_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, processed_at TEXT)`,
  "CREATE INDEX IF NOT EXISTS organization_members_account_idx ON organization_members(account_id)",
  "CREATE INDEX IF NOT EXISTS crm_clients_org_status_idx ON crm_clients(organization_id, status)",
  "CREATE INDEX IF NOT EXISTS client_members_account_idx ON client_members(account_id)",
  "CREATE INDEX IF NOT EXISTS invite_tokens_account_active_idx ON invite_tokens(account_id, expires_at) WHERE used_at IS NULL",
  "CREATE INDEX IF NOT EXISTS password_reset_tokens_account_active_idx ON password_reset_tokens(account_id, expires_at) WHERE used_at IS NULL",
  "CREATE INDEX IF NOT EXISTS email_verification_tokens_account_active_idx ON email_verification_tokens(account_id, expires_at) WHERE used_at IS NULL",
  "CREATE INDEX IF NOT EXISTS companies_org_client_name_idx ON companies(organization_id, client_id, name)",
  "CREATE INDEX IF NOT EXISTS companies_email_idx ON companies(email)",
  "CREATE INDEX IF NOT EXISTS contacts_org_client_idx ON contacts(organization_id, client_id)",
  "CREATE INDEX IF NOT EXISTS contacts_phone_idx ON contacts(phone)",
  "CREATE INDEX IF NOT EXISTS contacts_email_idx ON contacts(email)",
  "CREATE INDEX IF NOT EXISTS contact_company_links_company_idx ON contact_company_links(company_id)",
  "CREATE INDEX IF NOT EXISTS custom_field_definitions_scope_idx ON custom_field_definitions(organization_id, client_id, entity_type, position)",
  "CREATE INDEX IF NOT EXISTS custom_field_values_entity_idx ON custom_field_values(organization_id, client_id, entity_type, entity_id)",
  "CREATE INDEX IF NOT EXISTS custom_values_scope_idx ON custom_values(organization_id, client_id)",
  "CREATE INDEX IF NOT EXISTS feature_flags_org_module_idx ON feature_flags(organization_id, module_key)",
  "CREATE INDEX IF NOT EXISTS pipeline_stages_position_idx ON pipeline_stages(pipeline_id, position)",
  "CREATE INDEX IF NOT EXISTS crm_leads_org_client_created_idx ON crm_leads(organization_id, client_id, created_at)",
  "CREATE INDEX IF NOT EXISTS crm_leads_org_stage_idx ON crm_leads(organization_id, stage_id)",
  "CREATE INDEX IF NOT EXISTS crm_leads_org_status_idx ON crm_leads(organization_id, status)",
  "CREATE INDEX IF NOT EXISTS crm_notes_lead_idx ON crm_notes(lead_id, created_at)",
  "CREATE INDEX IF NOT EXISTS activities_lead_time_idx ON activities(lead_id, occurred_at)",
  "CREATE INDEX IF NOT EXISTS tasks_org_status_due_idx ON tasks(organization_id, status, due_at)",
  "CREATE INDEX IF NOT EXISTS appointments_org_start_idx ON appointments(organization_id, starts_at)",
  "CREATE INDEX IF NOT EXISTS websites_org_client_idx ON websites(organization_id, client_id)",
  "CREATE INDEX IF NOT EXISTS audit_logs_org_time_idx ON audit_logs(organization_id, created_at)",
  "CREATE INDEX IF NOT EXISTS domain_events_pending_idx ON domain_events(processing_status, occurred_at)",
  "CREATE INDEX IF NOT EXISTS domain_events_org_type_idx ON domain_events(organization_id, event_type, occurred_at)",
];

let initialization: Promise<void> | null = null;

function database(): D1Database {
  if (!env.DB) throw new Error("The CRM database is unavailable.");
  return env.DB;
}

export async function ensureCrmSchema(): Promise<void> {
  if (!initialization) {
    initialization = initializeCrm().catch((error) => {
      initialization = null;
      throw error;
    });
  }
  return initialization;
}

async function initializeCrm() {
  await ensureAccessSchema();
  const db = database();
  await db.batch(schemaStatements.map((statement) => db.prepare(statement)));
  await removeOldDemoRecords(db);
  await ensureAgencyBaseline(db);
}

async function removeOldDemoRecords(db: D1Database) {
  const cleanupStatements = [
    "DELETE FROM custom_field_values WHERE id IN ('custom_field_value_ava_property')",
    "DELETE FROM contact_company_links WHERE id IN ('company_link_noah')",
    "DELETE FROM crm_notes WHERE id IN ('note_marcus') OR lead_id IN ('lead_ava','lead_marcus','lead_nina','lead_jordan','lead_elena','lead_noah','lead_sophia','lead_liam')",
    "DELETE FROM activities WHERE id IN ('activity_lead_ava','activity_lead_marcus','activity_lead_nina','activity_lead_jordan','activity_lead_elena','activity_lead_noah','activity_lead_sophia','activity_lead_liam') OR lead_id IN ('lead_ava','lead_marcus','lead_nina','lead_jordan','lead_elena','lead_noah','lead_sophia','lead_liam')",
    "DELETE FROM tasks WHERE id IN ('task_marcus','task_jordan','task_noah','task_review')",
    "DELETE FROM appointments WHERE id IN ('appointment_marcus','appointment_elena','appointment_ava')",
    "DELETE FROM audit_logs WHERE record_id IN ('crm_client_segovia','lead_ava','lead_marcus','lead_nina','lead_jordan','lead_elena','lead_noah','lead_sophia','lead_liam','contact_ava','contact_marcus','contact_nina','contact_jordan','contact_elena','contact_noah','contact_sophia','contact_liam','company_hill_country_bakery','company_lone_star_property')",
    "DELETE FROM audit_events WHERE target_id IN ('client_segovia','client_summit','client_coolbreeze','client_oakstone','client_greenline')",
    "DELETE FROM lead_stage_history WHERE lead_id IN ('lead_ava','lead_marcus','lead_nina','lead_jordan','lead_elena','lead_noah','lead_sophia','lead_liam')",
    "DELETE FROM crm_leads WHERE id IN ('lead_ava','lead_marcus','lead_nina','lead_jordan','lead_elena','lead_noah','lead_sophia','lead_liam')",
    "DELETE FROM custom_values WHERE id IN ('custom_value_business_name','custom_value_business_phone','custom_value_booking_link','custom_value_review_link','custom_value_offer')",
    "DELETE FROM custom_field_definitions WHERE id IN ('custom_field_property_type','custom_field_preferred_contact','custom_field_service_frequency')",
    "DELETE FROM feature_flags WHERE client_id = 'crm_client_segovia'",
    "DELETE FROM companies WHERE id IN ('company_hill_country_bakery','company_lone_star_property')",
    "DELETE FROM contacts WHERE id IN ('contact_ava','contact_marcus','contact_nina','contact_jordan','contact_elena','contact_noah','contact_sophia','contact_liam')",
    "DELETE FROM client_members WHERE client_id = 'crm_client_segovia'",
    "DELETE FROM crm_clients WHERE id = 'crm_client_segovia'",
    "DELETE FROM leads WHERE id IN ('lead_summit_1','lead_summit_2','lead_coolbreeze_1','lead_oakstone_1','lead_greenline_1')",
    "DELETE FROM clients WHERE id IN ('client_segovia','client_summit','client_coolbreeze','client_oakstone','client_greenline')",
  ];
  await db.batch(cleanupStatements.map((statement) => db.prepare(statement)));
}

async function ensureAgencyBaseline(db: D1Database) {
  await db.prepare(`INSERT OR IGNORE INTO organizations (id, name, slug, status) VALUES (?, ?, ?, 'active')`)
    .bind(ORGANIZATION_ID, "LB Marketing", "lb-marketing")
    .run();
  await db.prepare(`INSERT OR IGNORE INTO pipelines (id, organization_id, name, is_default) VALUES (?, ?, 'Default sales pipeline', 1)`)
    .bind(PIPELINE_ID, ORGANIZATION_ID)
    .run();

  const moduleFlags = [
    ["crm", 1, "enabled"],
    ["companies", 1, "enabled"],
    ["custom_data", 1, "enabled"],
    ["audit", 1, "enabled"],
    ["conversations", 0, "disabled"],
    ["communications", 0, "disabled"],
    ["workflows", 0, "disabled"],
    ["forms", 0, "disabled"],
    ["sites", 0, "disabled"],
    ["payments", 0, "disabled"],
    ["reputation", 0, "disabled"],
    ["social", 0, "disabled"],
    ["memberships", 0, "disabled"],
    ["ai", 0, "disabled"],
    ["saas", 0, "disabled"],
    ["developer_platform", 0, "disabled"],
  ];
  for (const flag of moduleFlags) {
    await db.prepare(`INSERT OR IGNORE INTO feature_flags (id, organization_id, client_id, module_key, enabled, rollout_status, source) VALUES (?, ?, NULL, ?, ?, ?, 'platform')`)
      .bind(`flag_${flag[0]}`, ORGANIZATION_ID, ...flag)
      .run();
  }

  const stages = [
    ["stage_new", "New Lead", "new", "#6D5DFB", 1, 0, 0],
    ["stage_attempting", "Attempting Contact", "attempting-contact", "#E59A32", 2, 0, 0],
    ["stage_contacted", "Contacted", "contacted", "#2788D4", 3, 0, 0],
    ["stage_qualified", "Qualified", "qualified", "#0E9F81", 4, 0, 0],
    ["stage_appointment", "Appointment Booked", "appointment-booked", "#8657D4", 5, 0, 0],
    ["stage_estimate", "Estimate Sent", "estimate-sent", "#4266C9", 6, 0, 0],
    ["stage_won", "Won", "won", "#17845F", 7, 1, 0],
    ["stage_lost", "Lost", "lost", "#A84A5A", 8, 0, 1],
  ];
  for (const stage of stages) {
    await db.prepare(`INSERT OR IGNORE INTO pipeline_stages (id, organization_id, pipeline_id, name, slug, color, position, is_won, is_lost) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(stage[0], ORGANIZATION_ID, PIPELINE_ID, ...stage.slice(1))
      .run();
  }

  const baselineAccount = await db.prepare("SELECT id FROM accounts WHERE lower(email) = ? LIMIT 1").bind(MAIN_ADMIN_EMAIL).first<{ id: string }>();
  if (baselineAccount?.id) {
    await db.prepare(`INSERT OR IGNORE INTO organization_members (id, organization_id, account_id, role, status) VALUES ('org_member_owner', ?, ?, 'LB_OWNER', 'active')`)
      .bind(ORGANIZATION_ID, baselineAccount.id)
      .run();
  }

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

async function assignedClientIdsForAccount(accountId: string, organizationId: string) {
  const rows = await database()
    .prepare("SELECT client_id FROM client_members WHERE account_id = ? AND organization_id = ? AND status = 'active'")
    .bind(accountId, organizationId)
    .all<{ client_id: string }>();
  return [...new Set((rows.results ?? []).map((row) => row.client_id))];
}

function clientAccessList(context: TenantContext) {
  return context.clientId ? [context.clientId] : context.accessibleClientIds;
}

async function getTenantContext(user: ChatGPTUser): Promise<TenantContext> {
  const access = await getAccountAccess(user);
  if (!access) throw new Error("Forbidden");
  await ensureCrmSchema();
  const db = database();
  const account = await db.prepare("SELECT id FROM accounts WHERE lower(email) = ? AND status = 'active' LIMIT 1")
    .bind(access.email.toLowerCase())
    .first<{ id: string }>();
  if (!account) throw new Error("Forbidden");

  if (access.role === "admin") {
    const membership = await db.prepare(`SELECT om.role, o.id AS organization_id, o.name AS organization_name FROM organization_members om JOIN organizations o ON o.id = om.organization_id WHERE om.account_id = ? AND om.status = 'active' AND o.status = 'active' LIMIT 1`)
      .bind(account.id)
      .first<{ role: CrmRole; organization_id: string; organization_name: string }>();
    if (!membership) throw new Error("Forbidden");
    const role = normalizeCrmRole(membership.role);
    const assignedClientIds = await assignedClientIdsForAccount(account.id, membership.organization_id);
    const accessibleClientIds = isLbOwner(role) ? null : assignedClientIds;
    if (role === "LB_TEAM_MEMBER" && !assignedClientIds.length) throw new Error("Forbidden");
    return { organizationId: membership.organization_id, organizationName: "LB Marketing", accountId: account.id, email: access.email, name: access.displayName, role, clientId: null, accessibleClientIds };
  }

  const client = await db.prepare(`SELECT cc.id, cc.organization_id, o.name AS organization_name, cm.role FROM crm_clients cc JOIN organizations o ON o.id = cc.organization_id LEFT JOIN client_members cm ON cm.client_id = cc.id AND cm.account_id = ? AND cm.status = 'active' WHERE cc.legacy_client_id = ? AND cc.status = 'active' LIMIT 1`)
    .bind(account.id, access.client?.id ?? "")
    .first<{ id: string; organization_id: string; organization_name: string; role: CrmRole | null }>();
  if (!client) throw new Error("Forbidden");
  return { organizationId: client.organization_id, organizationName: "LB Marketing", accountId: account.id, email: access.email, name: access.displayName, role: normalizeCrmRole(client.role ?? "CLIENT_OWNER"), clientId: client.id, accessibleClientIds: [client.id] };
}

function clientClause(context: TenantContext, alias: string) {
  const clientIds = clientAccessList(context);
  if (!clientIds) return { sql: "", values: [] as string[] };
  if (!clientIds.length) return { sql: " AND 1 = 0", values: [] as string[] };
  return { sql: ` AND ${alias}.client_id IN (${clientIds.map(() => "?").join(",")})`, values: clientIds };
}

function clientListClause(context: TenantContext, alias: string) {
  const clientIds = clientAccessList(context);
  if (!clientIds) return { sql: "", values: [] as string[] };
  if (!clientIds.length) return { sql: " AND 1 = 0", values: [] as string[] };
  return { sql: ` AND ${alias}.id IN (${clientIds.map(() => "?").join(",")})`, values: clientIds };
}

function featureFlagClause(context: TenantContext, alias: string) {
  const clientIds = clientAccessList(context);
  if (!clientIds) return { sql: "", values: [] as string[] };
  if (!clientIds.length) return { sql: ` AND ${alias}.client_id IS NULL`, values: [] as string[] };
  return { sql: ` AND (${alias}.client_id IS NULL OR ${alias}.client_id IN (${clientIds.map(() => "?").join(",")}))`, values: clientIds };
}
function parseStringArray(value: unknown): string[] {
  if (typeof value !== "string") return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function parseJsonValue(value: unknown): string | number | boolean | string[] | null {
  if (typeof value !== "string") return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (parsed === null || typeof parsed === "string" || typeof parsed === "number" || typeof parsed === "boolean") return parsed;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : null;
  } catch {
    return null;
  }
}

export async function getCrmBootstrap(user: ChatGPTUser): Promise<CrmBootstrap> {
  const context = await getTenantContext(user);
  const db = database();
  const scope = clientClause(context, "x");
  const clientListScope = clientListClause(context, "x");
  const featureScope = featureFlagClause(context, "x");

  const [clientRows, leadRows, contactRows, companyRows, websiteRows, googleProfileRows, customFieldRows, customFieldValueRows, customValueRows, featureFlagRows, stageRows, taskRows, appointmentRows, activityRows, noteRows, teamRows, auditRows] = await Promise.all([
    db.prepare(`SELECT * FROM crm_clients x WHERE x.organization_id = ? AND x.status != 'archived'${clientListScope.sql} ORDER BY x.business_name`).bind(context.organizationId, ...clientListScope.values).all<Record<string, unknown>>(),
    db.prepare(`SELECT x.*, c.first_name, c.last_name, c.phone, c.email, c.address, c.city, c.state, c.zip, cc.business_name AS client_name, ps.name AS stage_name, ps.color AS stage_color FROM crm_leads x JOIN contacts c ON c.id = x.contact_id JOIN crm_clients cc ON cc.id = x.client_id JOIN pipeline_stages ps ON ps.id = x.stage_id WHERE x.organization_id = ? AND x.archived_at IS NULL${scope.sql} ORDER BY x.created_at DESC`).bind(context.organizationId, ...scope.values).all<Record<string, unknown>>(),
    db.prepare(`SELECT x.* FROM contacts x WHERE x.organization_id = ? AND x.archived_at IS NULL${scope.sql} ORDER BY x.last_interaction_at DESC, x.created_at DESC`).bind(context.organizationId, ...scope.values).all<Record<string, unknown>>(),
    db.prepare(`SELECT x.*, COUNT(ccl.id) AS contact_count FROM companies x LEFT JOIN contact_company_links ccl ON ccl.company_id = x.id WHERE x.organization_id = ? AND x.archived_at IS NULL${scope.sql} GROUP BY x.id ORDER BY x.name`).bind(context.organizationId, ...scope.values).all<Record<string, unknown>>(),
    db.prepare(`SELECT x.* FROM websites x WHERE x.organization_id = ?${scope.sql} ORDER BY x.updated_at DESC`).bind(context.organizationId, ...scope.values).all<Record<string, unknown>>(),
    db.prepare(`SELECT x.* FROM google_business_profiles x WHERE x.organization_id = ?${scope.sql} ORDER BY x.updated_at DESC`).bind(context.organizationId, ...scope.values).all<Record<string, unknown>>(),
    db.prepare(`SELECT x.* FROM custom_field_definitions x WHERE x.organization_id = ? AND x.is_active = 1${scope.sql} ORDER BY x.entity_type, x.position, x.label`).bind(context.organizationId, ...scope.values).all<Record<string, unknown>>(),
    db.prepare(`SELECT x.* FROM custom_field_values x WHERE x.organization_id = ?${scope.sql} ORDER BY x.updated_at DESC`).bind(context.organizationId, ...scope.values).all<Record<string, unknown>>(),
    db.prepare(`SELECT x.* FROM custom_values x WHERE x.organization_id = ?${scope.sql} ORDER BY x.label`).bind(context.organizationId, ...scope.values).all<Record<string, unknown>>(),
    db.prepare(`SELECT x.* FROM feature_flags x WHERE x.organization_id = ?${featureScope.sql} ORDER BY x.client_id, x.module_key`).bind(context.organizationId, ...featureScope.values).all<Record<string, unknown>>(),
    db.prepare(`SELECT id, name, slug, color, position, is_won, is_lost FROM pipeline_stages WHERE organization_id = ? ORDER BY position`).bind(context.organizationId).all<Record<string, unknown>>(),
    db.prepare(`SELECT x.* FROM tasks x WHERE x.organization_id = ?${scope.sql} ORDER BY CASE x.status WHEN 'COMPLETED' THEN 1 ELSE 0 END, x.due_at`).bind(context.organizationId, ...scope.values).all<Record<string, unknown>>(),
    db.prepare(`SELECT x.*, c.first_name || ' ' || c.last_name AS contact_name, cc.business_name AS client_name FROM appointments x JOIN contacts c ON c.id = x.contact_id JOIN crm_clients cc ON cc.id = x.client_id WHERE x.organization_id = ?${scope.sql} ORDER BY x.starts_at`).bind(context.organizationId, ...scope.values).all<Record<string, unknown>>(),
    db.prepare(`SELECT x.* FROM activities x WHERE x.organization_id = ?${scope.sql} ORDER BY x.occurred_at DESC LIMIT 200`).bind(context.organizationId, ...scope.values).all<Record<string, unknown>>(),
    db.prepare(`SELECT x.* FROM crm_notes x WHERE x.organization_id = ?${scope.sql} ORDER BY x.created_at DESC LIMIT 200`).bind(context.organizationId, ...scope.values).all<Record<string, unknown>>(),
    clientAccessList(context) === null
      ? db.prepare(`SELECT om.id, a.email, a.display_name, om.role, om.status, a.last_login_at,
          (SELECT json_group_array(cm.client_id) FROM client_members cm WHERE cm.account_id = om.account_id AND cm.organization_id = om.organization_id AND cm.status = 'active') AS assigned_client_ids
          FROM organization_members om JOIN accounts a ON a.id = om.account_id WHERE om.organization_id = ? ORDER BY a.display_name`)
        .bind(context.organizationId).all<Record<string, unknown>>()
      : context.role === "LB_ADMIN"
        ? db.prepare(`SELECT x.id, a.email, a.display_name, x.role, x.status, a.last_login_at, x.client_id, c.business_name AS client_name
            FROM client_members x JOIN accounts a ON a.id = x.account_id JOIN crm_clients c ON c.id = x.client_id
            WHERE x.organization_id = ? AND x.role IN ('CLIENT_OWNER', 'CLIENT_MANAGER', 'CLIENT_EMPLOYEE')${scope.sql} ORDER BY a.display_name`)
          .bind(context.organizationId, ...scope.values).all<Record<string, unknown>>()
        : Promise.resolve({ results: [] as Record<string, unknown>[] }),
    clientAccessList(context) === null && rolePermissions[context.role].includes("audit.read") ? db.prepare(`SELECT id, actor_email, action, record_type, record_id, metadata_json, created_at FROM audit_logs WHERE organization_id = ? ORDER BY created_at DESC LIMIT 150`).bind(context.organizationId).all<Record<string, unknown>>() : Promise.resolve({ results: [] as Record<string, unknown>[] }),
  ]);

  const linkedAppointmentRows = linkAppointmentRows(appointmentRows.results, leadRows.results.map(mapLead));

  return {
    viewer: { name: context.name, email: context.email, role: context.role, clientId: context.clientId, isAgency: !context.clientId, canViewAllClients: clientAccessList(context) === null, permissions: rolePermissions[context.role], theme: "classic", backdrop: "red", backdropBlur: "none" },
    organization: { id: context.organizationId, name: context.organizationName },
    clients: clientRows.results.map(mapClient),
    leads: leadRows.results.map(row => projectLeadAppointment(mapLead(row), linkedAppointmentRows)),
    contacts: contactRows.results.map(mapContact),
    companies: companyRows.results.map((row) => ({ id: String(row.id), clientId: String(row.client_id), name: String(row.name), industry: nullable(row.industry), website: nullable(row.website), phone: nullable(row.phone), email: nullable(row.email), address: nullable(row.address), city: nullable(row.city), state: nullable(row.state), zip: nullable(row.zip), tags: parseStringArray(row.tags_json), notes: String(row.notes ?? ""), contactCount: Number(row.contact_count ?? 0), createdAt: String(row.created_at) })),
    websites: websiteRows.results.map((row) => ({ id: String(row.id), clientId: String(row.client_id), name: String(row.name), domain: nullable(row.domain), status: String(row.status), platform: String(row.platform ?? "other"), leadCaptureEnabled: Boolean(row.lead_capture_enabled), lastLeadAt: nullable(row.last_lead_at), createdAt: String(row.created_at), updatedAt: String(row.updated_at) })),
    googleProfiles: googleProfileRows.results.map((row): CrmGoogleProfile => ({ id: String(row.id), clientId: String(row.client_id), status: String(row.status ?? "not_connected") as CrmGoogleProfile["status"], accountName: nullable(row.account_name), locationName: nullable(row.location_name), locationId: nullable(row.location_id), businessName: nullable(row.business_name), address: nullable(row.address), phone: nullable(row.phone), website: nullable(row.website), primaryCategory: nullable(row.primary_category), googleReviewUrl: nullable(row.google_review_url), lastSyncedAt: nullable(row.last_synced_at), connectedAt: nullable(row.connected_at), lastError: nullable(row.last_error), revocationRetryAvailable: false })),
    googleProfileRuntime: { configured: false },
    reviewRequests: [],
    reviewSettings: [],
    phoneConfigs: [],
    phoneNumbers: [],
    phoneCalls: [],
    conversations: [],
    messages: [],
    automationRules: [],
    automationRuns: [],
    providerConnections: [],
    metaAdInsights: [],
    metaAdsBackfills: [],
    websiteDays: [],
    adSpendEntries: [],
    metaBookingSharing: [],
    aiAuthorizations: [],
    aiActivities: [],
    aiConnectorRuntime: { configured: false, endpoint: "" },
    workflows: [],
    workflowRuns: [],
    customFields: customFieldRows.results.map((row) => ({ id: String(row.id), clientId: String(row.client_id), entityType: String(row.entity_type) as CrmCustomFieldDefinition["entityType"], fieldKey: String(row.field_key), label: String(row.label), fieldType: String(row.field_type), options: parseStringArray(row.options_json), isRequired: Boolean(row.is_required), position: Number(row.position ?? 0) })),
    customFieldValues: customFieldValueRows.results.map((row) => ({ id: String(row.id), clientId: String(row.client_id), definitionId: String(row.definition_id), entityType: String(row.entity_type) as CrmCustomFieldValue["entityType"], entityId: String(row.entity_id), value: parseJsonValue(row.value_json), updatedAt: String(row.updated_at) })),
    customValues: customValueRows.results.map((row) => ({ id: String(row.id), clientId: String(row.client_id), valueKey: String(row.value_key), label: String(row.label), value: String(row.value), updatedAt: String(row.updated_at) })),
    squareConnections: [],
    featureFlags: featureFlagRows.results.map((row) => ({ id: String(row.id), clientId: nullable(row.client_id), moduleKey: String(row.module_key), enabled: Boolean(row.enabled), rolloutStatus: String(row.rollout_status) as CrmFeatureFlag["rolloutStatus"], source: String(row.source) })),
    stages: stageRows.results.map((row) => ({ id: String(row.id), name: String(row.name), slug: String(row.slug), color: String(row.color), position: Number(row.position), isWon: Boolean(row.is_won), isLost: Boolean(row.is_lost) })),
    tasks: taskRows.results.map((row) => ({ id: String(row.id), clientId: String(row.client_id), leadId: nullable(row.lead_id), contactId: nullable(row.contact_id), title: String(row.title), description: String(row.description ?? ""), assignee: nullable(row.assignee), dueAt: nullable(row.due_at), priority: String(row.priority), status: String(row.status), createdAt: String(row.created_at) })),
    appointments: linkedAppointmentRows.map((row) => ({ id: String(row.id), clientId: String(row.client_id), clientName: String(row.client_name), leadId: nullable(row.lead_id), contactId: String(row.contact_id), contactName: String(row.contact_name), assignedEmployee: nullable(row.assigned_employee), serviceType: String(row.service_type), startsAt: String(row.starts_at), endsAt: String(row.ends_at), address: nullable(row.address), notes: String(row.notes ?? ""), status: String(row.status) })),
    activities: activityRows.results.map((row) => ({ id: String(row.id), clientId: String(row.client_id), leadId: nullable(row.lead_id), contactId: nullable(row.contact_id), type: String(row.type), title: String(row.title), detail: nullable(row.detail), occurredAt: String(row.occurred_at) })),
    notes: noteRows.results.map((row) => ({ id: String(row.id), clientId: String(row.client_id), leadId: nullable(row.lead_id), contactId: nullable(row.contact_id), body: String(row.body), authorEmail: String(row.author_email), createdAt: String(row.created_at) })),
    // CallRail ingestion writes to Supabase, not D1. This loader has no
    // calls to hand over, and says so rather than leaving the field absent.
    calls: [],
    team: teamRows.results.map((row) => ({
      id: String(row.id), email: String(row.email), displayName: String(row.display_name),
      role: String(row.role) as CrmRole, status: String(row.status), lastLoginAt: nullable(row.last_login_at),
      clientId: nullable(row.client_id), clientName: nullable(row.client_name),
      ...(normalizeCrmRole(row.role) === "LB_ADMIN" ? { assignedClientIds: parseStringArray(row.assigned_client_ids) } : {}),
    })),
    auditLogs: auditRows.results.map((row) => ({ id: String(row.id), actorEmail: String(row.actor_email), action: String(row.action), recordType: String(row.record_type), recordId: nullable(row.record_id), metadata: (() => { try { return JSON.parse(String(row.metadata_json ?? "{}")) as Record<string, unknown>; } catch { return {}; } })(), createdAt: String(row.created_at) })),
    // White-label branding lives only in Supabase; this backend has no rows
    // to hand over and says so rather than leaving the field absent.
    branding: [],
    pwaRuntime: { tenantRootDomain: null, hostRoutingEnabled: false },
    // Push subscriptions live only in Supabase.
    pushRuntime: { configured: false, vapidPublicKey: null, subscribedDevices: 0 },
    demoData: false,
    generatedAt: new Date().toISOString(),
  };
}

function mapClient(row: Record<string, unknown>): CrmClient {
  return { id: String(row.id), businessName: String(row.business_name), industry: String(row.industry), website: nullable(row.website), phone: nullable(row.phone), email: nullable(row.email), address: nullable(row.address), city: String(row.city ?? ""), state: String(row.state ?? ""), zip: String(row.zip ?? ""), timeZone: String(row.time_zone), status: String(row.status), monthlyAdBudgetCents: Number(row.monthly_ad_budget_cents ?? 0), assignedAccountManager: nullable(row.assigned_account_manager), serviceAreas: parseStringArray(row.service_areas_json), notes: String(row.notes ?? ""), createdAt: String(row.created_at) };
}

function mapContact(row: Record<string, unknown>): CrmContact {
  return { id: String(row.id), clientId: String(row.client_id), firstName: String(row.first_name), lastName: String(row.last_name), phone: nullable(row.phone), email: nullable(row.email), address: nullable(row.address), city: nullable(row.city), state: nullable(row.state), zip: nullable(row.zip), tags: parseStringArray(row.tags_json), marketingConsent: String(row.marketing_consent), lastInteractionAt: nullable(row.last_interaction_at), lifetimeValueCents: Number(row.lifetime_value_cents ?? 0), createdAt: String(row.created_at) };
}

function mapLead(row: Record<string, unknown>): CrmLead {
  return { id: String(row.id), clientId: String(row.client_id), clientName: String(row.client_name), contactId: String(row.contact_id), firstName: String(row.first_name), lastName: String(row.last_name), phone: nullable(row.phone), email: nullable(row.email), address: nullable(row.address), city: nullable(row.city), state: nullable(row.state), zip: nullable(row.zip), stageId: String(row.stage_id), stageName: String(row.stage_name), stageColor: String(row.stage_color), serviceRequested: String(row.service_requested), message: String(row.message ?? ""), source: String(row.source), campaign: nullable(row.campaign), metaCampaignId: null, metaAdsetId: null, metaAdId: null, status: String(row.status), assignedUser: nullable(row.assigned_user), estimatedValueCents: Number(row.estimated_value_cents ?? 0), finalRevenueCents: Number(row.final_revenue_cents ?? 0), appointmentDate: nullable(row.appointment_date), appointmentStatus: "none", appointmentStart: null, appointmentEnd: null, appointmentTimeZone: null, leadScore: Number(row.lead_score ?? 0), tags: parseStringArray(row.tags_json), consentStatus: String(row.consent_status), lostReason: nullable(row.lost_reason), lastContactedAt: nullable(row.last_contacted_at), firstContactedAt: String(row.created_at), nextFollowUpAt: nullable(row.next_follow_up_at), createdAt: String(row.created_at), updatedAt: String(row.updated_at) };
}

function nullable(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

function requirePermission(context: TenantContext, permission: CrmPermission) {
  if (!rolePermissions[context.role].includes(permission)) throw new Error("Forbidden");
}

function requireAgencyAdministrator(context: TenantContext) {
  requirePermission(context, "clients.delete");
}

export function renderCrmTemplate(template: string, values: Record<string, string | number | boolean | null | undefined>): string {
  const safeTemplate = template.slice(0, 100_000);
  return safeTemplate.replace(/\{\{\s*([a-z][a-z0-9_.]{0,79})\s*\}\}/gi, (_match, rawKey: string) => {
    const key = rawKey.toLowerCase();
    const value = values[key];
    return value === null || value === undefined ? "" : String(value).slice(0, 10_000);
  });
}

function requireText(value: unknown, label: string, max = 200): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${label} is required.`);
  return value.trim().slice(0, max);
}

function optionalText(value: unknown, max = 500): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  return value.trim().slice(0, max);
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
    const hostname = url.hostname.toLowerCase();
    const pathname = url.pathname.replace(/\/+$/, "") || "/";
    const googleMapsHosts = new Set([
      "google.com",
      "www.google.com",
      "maps.google.com",
    ]);
    const isGoogleReviewForm =
      (hostname === "search.google.com" ||
        hostname === "google.com" ||
        hostname === "www.google.com") &&
      pathname === "/local/writereview" &&
      Boolean(url.searchParams.get("placeid"));
    const isGoogleMapsUrl =
      googleMapsHosts.has(hostname) &&
      (pathname === "/maps" || pathname.startsWith("/maps/"));
    const isLegacyGoogleMapsShortUrl =
      hostname === "goo.gl" && /^\/maps\/[A-Za-z0-9_-]+$/.test(pathname);
    const isGoogleMapsShortUrl =
      hostname === "maps.app.goo.gl" &&
      /^\/[A-Za-z0-9_-]+$/.test(pathname);
    const isGoogleBusinessShortUrl =
      hostname === "g.page" &&
      /^\/(?:r\/)?[A-Za-z0-9_-]+(?:\/review)?$/i.test(pathname);

    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      (!isGoogleReviewForm &&
        !isGoogleMapsUrl &&
        !isLegacyGoogleMapsShortUrl &&
        !isGoogleMapsShortUrl &&
        !isGoogleBusinessShortUrl)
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
  if (!Number.isFinite(amount) || amount < 0 || amount > 100000000) throw new Error("Enter a valid amount.");
  return Math.round(amount);
}

async function requireClient(context: TenantContext, clientId: string) {
  const clientIds = clientAccessList(context);
  if (clientIds && !clientIds.includes(clientId)) throw new Error("Forbidden");
  const client = await database().prepare("SELECT id FROM crm_clients WHERE id = ? AND organization_id = ? AND status != 'archived' LIMIT 1").bind(clientId, context.organizationId).first();
  if (!client) throw new Error("Client not found.");
}

async function saveAdminSubAccounts(context: TenantContext, accountId: string, input: unknown, required: boolean) {
  requireAgencyAdministrator(context);
  if (!Array.isArray(input) || input.length > 100) throw new Error("Select the sub-accounts this admin can access.");
  const clientIds = [...new Set(input.map((id) => requireText(id, "Sub-account", 100)))];
  if (required && !clientIds.length) throw new Error("Select at least one sub-account.");
  for (const id of clientIds) await requireClient(context, id);
  const db = database();
  const protectedAccount = await db.prepare(`SELECT a.id FROM accounts a WHERE a.id = ? AND (
    lower(a.email) = ? OR EXISTS (SELECT 1 FROM organization_members om WHERE om.account_id = a.id
      AND om.status = 'active' AND (om.organization_id <> ? OR om.role IN ('LB_OWNER', 'AGENCY_OWNER', 'SUPER_ADMIN')))
  )`).bind(accountId, MAIN_ADMIN_EMAIL, context.organizationId).first();
  if (protectedAccount) throw new Error("This account already has protected agency access");
  await db.batch([
    db.prepare("UPDATE accounts SET role = 'admin', status = 'active' WHERE id = ?").bind(accountId),
    db.prepare("INSERT INTO organization_members (id, organization_id, account_id, role, status) VALUES (?, ?, ?, 'LB_ADMIN', 'active') ON CONFLICT(organization_id, account_id) DO UPDATE SET role = 'LB_ADMIN', status = 'active'")
      .bind(`org_member_${crypto.randomUUID()}`, context.organizationId, accountId),
    db.prepare("UPDATE client_members SET status = 'archived' WHERE organization_id = ? AND account_id = ? AND status = 'active'")
      .bind(context.organizationId, accountId),
    ...clientIds.map((id) => db.prepare("INSERT INTO client_members (id, organization_id, client_id, account_id, role, status) VALUES (?, ?, ?, ?, 'LB_ADMIN', 'active') ON CONFLICT(client_id, account_id) DO UPDATE SET role = 'LB_ADMIN', status = 'active'")
      .bind(`client_member_${crypto.randomUUID()}`, context.organizationId, id, accountId)),
  ]);
  await audit(context, "team.admin_assignments_changed", "account", accountId, { clientIds });
  return { clientIds };
}

async function audit(context: TenantContext, action: string, recordType: string, recordId: string | null, metadata: Record<string, unknown> = {}, clientId: string | null = context.clientId) {
  const payload = JSON.stringify(metadata);
  const db = database();
  await db.batch([
    db.prepare("INSERT INTO audit_logs (id, organization_id, actor_email, action, record_type, record_id, metadata_json) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(`audit_${crypto.randomUUID()}`, context.organizationId, context.email.toLowerCase(), action, recordType, recordId, payload),
    db.prepare("INSERT INTO domain_events (id, organization_id, client_id, event_type, aggregate_type, aggregate_id, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(`event_${crypto.randomUUID()}`, context.organizationId, clientId, action, recordType, recordId, payload),
  ]);
}

export type CrmAction = { action?: unknown; [key: string]: unknown };

export async function executeCrmAction(user: ChatGPTUser, input: CrmAction) {
  const context = await getTenantContext(user);
  const action = requireText(input.action, "Action", 50);
  const db = database();

  if (action === "set_theme") {
    // D1 has no preferences table; validate and accept without persisting so
    // the theme picker never 500s while running on the fallback backend.
    const theme = requireText(input.theme, "Theme", 20) as CrmTheme;
    if (!CRM_THEMES.includes(theme)) throw new Error("Unknown theme.");
    return { saved: true, persisted: false, theme };
  }

  if (action === "set_backdrop") {
    // Same honest no-op as set_theme: validated, never persisted on D1.
    const backdrop = requireText(input.backdrop, "Backdrop", 20);
    if (!isCrmBackdrop(backdrop)) throw new Error("Unknown backdrop.");
    return { saved: true, persisted: false, backdrop };
  }

  if (action === "set_backdrop_blur") {
    const blur = requireText(input.blur, "Blur", 20);
    if (!isCrmBackdropBlur(blur)) throw new Error("Unknown blur.");
    return { saved: true, persisted: false, blur };
  }

  if (action === "upload_client_logo" || action === "remove_client_logo") {
    requirePermission(context, "clients.manage");
    throw new Error("Logo uploads need the Supabase backend.");
  }

  if (action === "save_client_branding") {
    // D1 has no client_branding table. Permission and tenant scope are still
    // enforced so the fallback backend can never be used to sidestep them,
    // and the honest "not persisted" answer keeps the settings form working.
    requirePermission(context, "clients.manage");
    const clientId = requireText(input.clientId, "Client", 80);
    await requireClient(context, clientId);
    return { saved: true, persisted: false, branding: null };
  }

  if (action === "save_google_profile_settings") {
    requirePermission(context, "profiles.manage");
    const clientId = requireText(input.clientId, "Client", 80);
    await requireClient(context, clientId);
    const id = `google_profile_${clientId}`;
    const reviewUrl = normalizeGoogleReviewUrl(input.googleReviewUrl);
    await db.prepare(`INSERT INTO google_business_profiles (id, organization_id, client_id, status, google_review_url, updated_at) VALUES (?, ?, ?, 'not_connected', ?, CURRENT_TIMESTAMP) ON CONFLICT(client_id) DO UPDATE SET google_review_url = excluded.google_review_url, updated_at = CURRENT_TIMESTAMP`).bind(id, context.organizationId, clientId, reviewUrl).run();
    await audit(context, "google_profile.settings_saved", "google_business_profile", id, { hasReviewUrl: Boolean(reviewUrl) }, clientId);
    return { saved: true };
  }

  if (action === "disconnect_google_calendar") {
    requirePermission(context, "calendar.connect");
    const clientId = requireText(input.clientId, "Client", 80);
    await requireClient(context, clientId);
    throw new Error("Google Calendar OAuth requires the production Supabase backend.");
  }

  if (action === "disconnect_google_profile") {
    requirePermission(context, "profiles.connect");
    const clientId = requireText(input.clientId, "Client", 80);
    await requireClient(context, clientId);
    await db.prepare("UPDATE google_business_profiles SET status = 'disconnected', last_error = NULL, updated_at = CURRENT_TIMESTAMP WHERE organization_id = ? AND client_id = ?").bind(context.organizationId, clientId).run();
    await audit(context, "google_profile.disconnected", "google_business_profile", clientId, {}, clientId);
    return { disconnected: true };
  }

  if (action === "refresh_google_profile") {
    requirePermission(context, "profiles.manage");
    throw new Error("Google Business Profile sync is not enabled in local mode yet.");
  }

  if (action === "create_lead") {
    requirePermission(context, "opportunities.write");
    const clientId = requireText(input.clientId, "Client", 80);
    await requireClient(context, clientId);
    const firstName = requireText(input.firstName, "First name", 80);
    const lastName = requireText(input.lastName, "Last name", 80);
    const phone = optionalText(input.phone, 40);
    const email = optionalText(input.email, 160)?.toLowerCase() ?? null;
    if (!phone && !email) throw new Error("A phone number or email is required.");
    let contact = await db.prepare(`SELECT id FROM contacts WHERE organization_id = ? AND client_id = ? AND archived_at IS NULL AND ((? IS NOT NULL AND lower(email) = ?) OR (? IS NOT NULL AND phone = ?)) LIMIT 1`)
      .bind(context.organizationId, clientId, email, email, phone, phone)
      .first<{ id: string }>();
    if (!contact) {
      contact = { id: `contact_${crypto.randomUUID()}` };
      await db.prepare(`INSERT INTO contacts (id, organization_id, client_id, first_name, last_name, phone, email, address, city, state, zip, marketing_consent, last_interaction_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`)
        .bind(contact.id, context.organizationId, clientId, firstName, lastName, phone, email, optionalText(input.address, 200), optionalText(input.city, 80), optionalText(input.state, 30), optionalText(input.zip, 20), input.consentStatus === "granted" ? "granted" : "unknown")
        .run();
    }
    const stage = await db.prepare("SELECT id FROM pipeline_stages WHERE organization_id = ? AND slug = 'new' LIMIT 1").bind(context.organizationId).first<{ id: string }>();
    if (!stage) throw new Error("Pipeline is unavailable.");
    const leadId = `lead_${crypto.randomUUID()}`;
    await db.prepare(`INSERT INTO crm_leads (id, organization_id, client_id, contact_id, pipeline_id, stage_id, service_requested, message, source, campaign, status, assigned_user, estimated_value_cents, lead_score, tags_json, consent_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'NEW', ?, ?, ?, ?, ?)`)
      .bind(leadId, context.organizationId, clientId, contact.id, PIPELINE_ID, stage.id, requireText(input.serviceRequested, "Service", 160), optionalText(input.message, 1200) ?? "", optionalText(input.source, 100) ?? "Manual", optionalText(input.campaign, 160), context.name, cents(input.estimatedValueCents), Math.max(0, Math.min(100, Number(input.leadScore ?? 50))), JSON.stringify(Array.isArray(input.tags) ? input.tags.slice(0, 10) : []), input.consentStatus === "granted" ? "granted" : "unknown")
      .run();
    await db.prepare(`INSERT INTO activities (id, organization_id, client_id, lead_id, contact_id, type, title, detail) VALUES (?, ?, ?, ?, ?, 'lead_created', 'Lead created', ?)`)
      .bind(`activity_${crypto.randomUUID()}`, context.organizationId, clientId, leadId, contact.id, `${optionalText(input.source, 100) ?? "Manual"} lead added`)
      .run();
    await audit(context, "lead.created", "lead", leadId);
    return { id: leadId };
  }

  if (action === "create_contact") {
    requirePermission(context, "contacts.write");
    const clientId = requireText(input.clientId, "Client", 80);
    await requireClient(context, clientId);
    const id = `contact_${crypto.randomUUID()}`;
    await db.prepare(`INSERT INTO contacts (id, organization_id, client_id, first_name, last_name, phone, email, address, city, state, zip, marketing_consent, last_interaction_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`)
      .bind(id, context.organizationId, clientId, requireText(input.firstName, "First name", 80), requireText(input.lastName, "Last name", 80), optionalText(input.phone, 40), optionalText(input.email, 160)?.toLowerCase() ?? null, optionalText(input.address, 200), optionalText(input.city, 80), optionalText(input.state, 30), optionalText(input.zip, 20), input.marketingConsent === "granted" ? "granted" : "unknown")
      .run();
    await audit(context, "contact.created", "contact", id);
    return { id };
  }

  if (action === "update_lead") {
    requirePermission(context, "opportunities.write");
    const leadId = requireText(input.leadId, "Lead", 100);
    const lead = await db.prepare("SELECT * FROM crm_leads WHERE id = ? AND organization_id = ? AND archived_at IS NULL LIMIT 1").bind(leadId, context.organizationId).first<Record<string, unknown>>();
    if (!lead) throw new Error("Lead not found.");
    await requireClient(context, String(lead.client_id));
    const corrections = leadCorrectionPatch(input);
    const correctionStatements = [];
    if (Object.keys(corrections.contact).length) {
      requirePermission(context, "contacts.write");
      const entries = Object.entries(corrections.contact);
      correctionStatements.push(db.prepare(`UPDATE contacts SET ${entries.map(([key]) => key + " = ?").join(", ")} WHERE id = ? AND client_id = ? AND organization_id = ?`).bind(...entries.map(([,value]) => value), String(lead.contact_id), String(lead.client_id), context.organizationId));
    }
    if (Object.keys(corrections.lead).length) {
      const entries = Object.entries(corrections.lead);
      correctionStatements.push(db.prepare(`UPDATE crm_leads SET ${entries.map(([key]) => key + " = ?").join(", ")} WHERE id = ? AND organization_id = ?`).bind(...entries.map(([,value]) => value), leadId, context.organizationId));
      Object.assign(lead, corrections.lead);
    }
    const allowedStatuses = new Set(["NEW", "CONTACTED", "QUALIFIED", "APPOINTMENT_BOOKED", "ESTIMATE_SENT", "WON", "LOST", "SPAM", "UNRESPONSIVE"]);
    const status = typeof input.status === "string" && allowedStatuses.has(input.status) ? input.status : String(lead.status);
    correctionStatements.push(db.prepare(`UPDATE crm_leads SET status = ?, assigned_user = ?, estimated_value_cents = ?, final_revenue_cents = ?, lost_reason = ?, next_follow_up_at = ?, last_contacted_at = CASE WHEN ? != status AND ? IN ('CONTACTED','QUALIFIED','APPOINTMENT_BOOKED','ESTIMATE_SENT','WON','LOST') THEN CURRENT_TIMESTAMP ELSE last_contacted_at END, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND organization_id = ?`)
      .bind(status, optionalText(input.assignedUser, 120) ?? nullable(lead.assigned_user), input.estimatedValueCents === undefined ? Number(lead.estimated_value_cents) : cents(input.estimatedValueCents), input.finalRevenueCents === undefined ? Number(lead.final_revenue_cents) : cents(input.finalRevenueCents), optionalText(input.lostReason, 240) ?? nullable(lead.lost_reason), optionalText(input.nextFollowUpAt, 40) ?? nullable(lead.next_follow_up_at), status, status, leadId, context.organizationId));
    correctionStatements.push(db.prepare(`INSERT INTO activities (id, organization_id, client_id, lead_id, contact_id, type, title, detail) VALUES (?, ?, ?, ?, ?, 'status_changed', 'Lead status updated', ?)`)
      .bind(`activity_${crypto.randomUUID()}`, context.organizationId, String(lead.client_id), leadId, String(lead.contact_id), status));
    await db.batch(correctionStatements);
    await audit(context, "lead.updated", "lead", leadId, { status });
    return { id: leadId };
  }

  if (action === "move_lead") {
    requirePermission(context, "opportunities.write");
    const leadId = requireText(input.leadId, "Lead", 100);
    const stageId = requireText(input.stageId, "Stage", 100);
    const lead = await db.prepare("SELECT client_id, contact_id, stage_id FROM crm_leads WHERE id = ? AND organization_id = ? AND archived_at IS NULL LIMIT 1").bind(leadId, context.organizationId).first<Record<string, unknown>>();
    if (!lead) throw new Error("Lead not found.");
    await requireClient(context, String(lead.client_id));
    const stage = await db.prepare("SELECT id, name, slug FROM pipeline_stages WHERE id = ? AND organization_id = ? LIMIT 1").bind(stageId, context.organizationId).first<{ id: string; name: string; slug: string }>();
    if (!stage) throw new Error("Pipeline stage not found.");
    const statusByStage: Record<string, string> = { new: "NEW", "attempting-contact": "NEW", contacted: "CONTACTED", qualified: "QUALIFIED", "appointment-booked": "APPOINTMENT_BOOKED", "estimate-sent": "ESTIMATE_SENT", won: "WON", lost: "LOST" };
    await db.prepare("UPDATE crm_leads SET stage_id = ?, status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND organization_id = ?").bind(stageId, statusByStage[stage.slug] ?? "NEW", leadId, context.organizationId).run();
    await db.batch([
      db.prepare("INSERT INTO lead_stage_history (id, organization_id, lead_id, from_stage_id, to_stage_id, changed_by_email) VALUES (?, ?, ?, ?, ?, ?)").bind(`history_${crypto.randomUUID()}`, context.organizationId, leadId, String(lead.stage_id), stageId, context.email),
      db.prepare("INSERT INTO activities (id, organization_id, client_id, lead_id, contact_id, type, title, detail) VALUES (?, ?, ?, ?, ?, 'stage_changed', 'Pipeline stage changed', ?)").bind(`activity_${crypto.randomUUID()}`, context.organizationId, String(lead.client_id), leadId, String(lead.contact_id), stage.name),
    ]);
    await audit(context, "lead.stage_changed", "lead", leadId, { stageId });
    return { id: leadId };
  }

  if (action === "archive_lead") {
    requirePermission(context, "opportunities.write");
    const leadId = requireText(input.leadId, "Lead", 100);
    const lead = await db.prepare("SELECT client_id FROM crm_leads WHERE id = ? AND organization_id = ? AND archived_at IS NULL LIMIT 1").bind(leadId, context.organizationId).first<{ client_id: string }>();
    if (!lead) throw new Error("Lead not found.");
    await requireClient(context, lead.client_id);
    await db.prepare("UPDATE crm_leads SET archived_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND organization_id = ?").bind(leadId, context.organizationId).run();
    await audit(context, "lead.archived", "lead", leadId);
    return { id: leadId };
  }

  if (action === "add_note") {
    requirePermission(context, "opportunities.write");
    const leadId = requireText(input.leadId, "Lead", 100);
    const lead = await db.prepare("SELECT client_id, contact_id FROM crm_leads WHERE id = ? AND organization_id = ? AND archived_at IS NULL LIMIT 1").bind(leadId, context.organizationId).first<{ client_id: string; contact_id: string }>();
    if (!lead) throw new Error("Lead not found.");
    await requireClient(context, lead.client_id);
    const id = `note_${crypto.randomUUID()}`;
    await db.batch([
      db.prepare("INSERT INTO crm_notes (id, organization_id, client_id, lead_id, contact_id, body, author_email) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(id, context.organizationId, lead.client_id, leadId, lead.contact_id, requireText(input.body, "Note", 2000), context.email),
      db.prepare("INSERT INTO activities (id, organization_id, client_id, lead_id, contact_id, type, title, detail) VALUES (?, ?, ?, ?, ?, 'note_added', 'Note added', ?)").bind(`activity_${crypto.randomUUID()}`, context.organizationId, lead.client_id, leadId, lead.contact_id, `Added by ${context.name}`),
    ]);
    await audit(context, "note.created", "lead", leadId);
    return { id };
  }

  if (action === "create_task") {
    requirePermission(context, "tasks.write");
    const clientId = requireText(input.clientId, "Client", 80);
    await requireClient(context, clientId);
    const id = `task_${crypto.randomUUID()}`;
    const priority = ["LOW", "MEDIUM", "HIGH", "URGENT"].includes(String(input.priority)) ? String(input.priority) : "MEDIUM";
    await db.prepare(`INSERT INTO tasks (id, organization_id, client_id, lead_id, contact_id, title, description, assignee, due_at, priority, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'TO_DO')`)
      .bind(id, context.organizationId, clientId, optionalText(input.leadId, 100), optionalText(input.contactId, 100), requireText(input.title, "Task title", 180), optionalText(input.description, 1000) ?? "", optionalText(input.assignee, 120) ?? context.name, optionalText(input.dueAt, 40), priority)
      .run();
    await audit(context, "task.created", "task", id);
    return { id };
  }

  if (action === "toggle_task") {
    requirePermission(context, "tasks.write");
    const taskId = requireText(input.taskId, "Task", 100);
    const task = await db.prepare("SELECT client_id, status FROM tasks WHERE id = ? AND organization_id = ? LIMIT 1").bind(taskId, context.organizationId).first<{ client_id: string; status: string }>();
    if (!task) throw new Error("Task not found.");
    await requireClient(context, task.client_id);
    const nextStatus = task.status === "COMPLETED" ? "TO_DO" : "COMPLETED";
    await db.prepare("UPDATE tasks SET status = ?, completed_at = CASE WHEN ? = 'COMPLETED' THEN CURRENT_TIMESTAMP ELSE NULL END WHERE id = ? AND organization_id = ?").bind(nextStatus, nextStatus, taskId, context.organizationId).run();
    await audit(context, "task.status_changed", "task", taskId, { status: nextStatus });
    return { id: taskId, status: nextStatus };
  }

  if (action === "create_appointment") {
    requirePermission(context, "appointments.write");
    const clientId = requireText(input.clientId, "Client", 80);
    await requireClient(context, clientId);
    const contactId = requireText(input.contactId, "Contact", 100);
    const contact = await db.prepare("SELECT id FROM contacts WHERE id = ? AND client_id = ? AND organization_id = ? LIMIT 1").bind(contactId, clientId, context.organizationId).first();
    if (!contact) throw new Error("Contact not found.");
    const leadId = optionalText(input.leadId, 100);
    if (leadId) {
      const linkedLead = await db.prepare("SELECT id FROM crm_leads WHERE id = ? AND client_id = ? AND contact_id = ? AND organization_id = ? AND archived_at IS NULL").bind(leadId, clientId, contactId, context.organizationId).first();
      if (!linkedLead) throw new Error("The selected lead must belong to this contact and client.");
    }
    const startsAt = requireText(input.startsAt, "Start time", 40);
    const endsAt = requireText(input.endsAt, "End time", 40);
    if (!Number.isFinite(Date.parse(startsAt)) || !Number.isFinite(Date.parse(endsAt)) || Date.parse(endsAt) <= Date.parse(startsAt)) throw new Error("End time must be after the start time.");
    const id = `appointment_${crypto.randomUUID()}`;
    await db.prepare(`INSERT INTO appointments (id, organization_id, client_id, lead_id, contact_id, assigned_employee, service_type, starts_at, ends_at, address, notes, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SCHEDULED')`)
      .bind(id, context.organizationId, clientId, leadId, contactId, optionalText(input.assignedEmployee, 120), requireText(input.serviceType, "Service", 160), startsAt, endsAt, optionalText(input.address, 240), optionalText(input.notes, 1000) ?? "")
      .run();
    await audit(context, "appointment.created", "appointment", id);
    return { id };
  }

  if (action === "update_appointment_status" || action === "update_appointment") {
    requirePermission(context, "appointments.write");
    const appointmentId = requireText(input.appointmentId, "Appointment", 100);
    const status = requireText(input.status, "Status", 30);
    if (!["SCHEDULED", "CONFIRMED", "COMPLETED", "CANCELED", "NO_SHOW"].includes(status)) throw new Error("Invalid appointment status.");
    const appointment = await db.prepare("SELECT client_id, starts_at, ends_at FROM appointments WHERE id = ? AND organization_id = ? LIMIT 1").bind(appointmentId, context.organizationId).first<{ client_id: string; starts_at: string; ends_at: string }>();
    if (!appointment) throw new Error("Appointment not found.");
    await requireClient(context, appointment.client_id);
    const timePatch = input.startsAt !== undefined || input.endsAt !== undefined
      ? appointmentTimePatch(input, { startsAt: appointment.starts_at, endsAt: appointment.ends_at })
      : {};
    const details = action === "update_appointment" ? appointmentDetailsPatch(input) : {};
    const fields = Object.entries({ status, ...timePatch, ...details });
    await db.prepare(`UPDATE appointments SET ${fields.map(([column]) => `${column} = ?`).join(", ")} WHERE id = ? AND organization_id = ? AND client_id = ?`)
      .bind(...fields.map(([, value]) => value), appointmentId, context.organizationId, appointment.client_id)
      .run();
    await audit(context, action === "update_appointment" ? "appointment.updated" : "appointment.status_changed", "appointment", appointmentId, { status }, appointment.client_id);
    return { id: appointmentId, status };
  }

  if (action === "delete_appointment") {
    requirePermission(context, "appointments.write");
    const appointmentId = requireText(input.appointmentId, "Appointment", 100);
    const appointment = await db.prepare("SELECT client_id FROM appointments WHERE id = ? AND organization_id = ? LIMIT 1").bind(appointmentId, context.organizationId).first<{ client_id: string }>();
    if (!appointment) throw new Error("Appointment not found.");
    await requireClient(context, appointment.client_id);
    await db.prepare("DELETE FROM appointments WHERE id = ? AND organization_id = ?").bind(appointmentId, context.organizationId).run();
    await audit(context, "appointment.deleted", "appointment", appointmentId, {}, appointment.client_id);
    return { id: appointmentId };
  }

  if (action === "import_contacts") {
    requirePermission(context, "contacts.import");
    const clientId = requireText(input.clientId, "Client", 80);
    await requireClient(context, clientId);
    if (!Array.isArray(input.rows) || input.rows.length === 0) throw new Error("Choose a CSV file containing at least one contact.");
    if (input.rows.length > 500) throw new Error("A single import can contain at most 500 contacts.");

    const normalizedRows = input.rows.map((raw, index) => {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`CSV row ${index + 2} is invalid.`);
      const row = raw as Record<string, unknown>;
      const firstName = requireText(row.firstName, `First name on row ${index + 2}`, 80);
      const lastName = requireText(row.lastName, `Last name on row ${index + 2}`, 80);
      const phone = optionalText(row.phone, 40);
      const email = optionalText(row.email, 160)?.toLowerCase() ?? null;
      if (!phone && !email) throw new Error(`Row ${index + 2} needs a phone number or email address.`);
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error(`Row ${index + 2} contains an invalid email address.`);
      return {
        firstName,
        lastName,
        phone,
        email,
        address: optionalText(row.address, 200),
        city: optionalText(row.city, 80),
        state: optionalText(row.state, 30),
        zip: optionalText(row.zip, 20),
        companyName: optionalText(row.company, 160),
        tags: typeof row.tags === "string" ? row.tags.split(/[;,]/).map((tag) => tag.trim()).filter(Boolean).slice(0, 20) : [],
        marketingConsent: row.marketingConsent === "granted" || row.marketingConsent === "revoked" ? row.marketingConsent : "unknown",
      };
    });

    let imported = 0;
    let skipped = 0;
    for (const row of normalizedRows) {
      const duplicate = await db.prepare(`SELECT id FROM contacts WHERE organization_id = ? AND client_id = ? AND archived_at IS NULL AND ((? IS NOT NULL AND lower(email) = ?) OR (? IS NOT NULL AND phone = ?)) LIMIT 1`)
        .bind(context.organizationId, clientId, row.email, row.email, row.phone, row.phone)
        .first<{ id: string }>();
      if (duplicate) {
        skipped += 1;
        continue;
      }
      const contactId = `contact_${crypto.randomUUID()}`;
      await db.prepare(`INSERT INTO contacts (id, organization_id, client_id, first_name, last_name, phone, email, address, city, state, zip, tags_json, marketing_consent, last_interaction_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`)
        .bind(contactId, context.organizationId, clientId, row.firstName, row.lastName, row.phone, row.email, row.address, row.city, row.state, row.zip, JSON.stringify(row.tags), row.marketingConsent)
        .run();
      if (row.companyName) {
        let company = await db.prepare("SELECT id FROM companies WHERE organization_id = ? AND client_id = ? AND lower(name) = lower(?) AND archived_at IS NULL LIMIT 1")
          .bind(context.organizationId, clientId, row.companyName)
          .first<{ id: string }>();
        if (!company) {
          company = { id: `company_${crypto.randomUUID()}` };
          await db.prepare("INSERT INTO companies (id, organization_id, client_id, name) VALUES (?, ?, ?, ?)")
            .bind(company.id, context.organizationId, clientId, row.companyName)
            .run();
        }
        await db.prepare("INSERT OR IGNORE INTO contact_company_links (id, organization_id, client_id, contact_id, company_id, relationship, is_primary) VALUES (?, ?, ?, ?, ?, 'employee', 1)")
          .bind(`company_link_${crypto.randomUUID()}`, context.organizationId, clientId, contactId, company.id)
          .run();
      }
      imported += 1;
    }
    await audit(context, "contacts.imported", "contact_import", null, { imported, skipped, total: normalizedRows.length }, clientId);
    return { imported, skipped, total: normalizedRows.length };
  }

  if (action === "create_company") {
    requirePermission(context, "companies.write");
    const clientId = requireText(input.clientId, "Client", 80);
    await requireClient(context, clientId);
    const name = requireText(input.name, "Company name", 160);
    const duplicate = await db.prepare("SELECT id FROM companies WHERE organization_id = ? AND client_id = ? AND lower(name) = lower(?) AND archived_at IS NULL LIMIT 1")
      .bind(context.organizationId, clientId, name)
      .first();
    if (duplicate) throw new Error("A company with that name already exists for this client.");
    const id = `company_${crypto.randomUUID()}`;
    const tags = typeof input.tags === "string" ? input.tags.split(",").map((tag) => tag.trim()).filter(Boolean).slice(0, 20) : [];
    await db.prepare(`INSERT INTO companies (id, organization_id, client_id, name, industry, website, phone, email, address, city, state, zip, tags_json, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(id, context.organizationId, clientId, name, optionalText(input.industry, 100), optionalText(input.website, 240), optionalText(input.phone, 40), optionalText(input.email, 160)?.toLowerCase() ?? null, optionalText(input.address, 240), optionalText(input.city, 80), optionalText(input.state, 30), optionalText(input.zip, 20), JSON.stringify(tags), optionalText(input.notes, 1500) ?? "")
      .run();
    await audit(context, "company.created", "company", id, { name }, clientId);
    return { id };
  }

  if (action === "archive_company") {
    requirePermission(context, "companies.write");
    const companyId = requireText(input.companyId, "Company", 100);
    const company = await db.prepare("SELECT client_id FROM companies WHERE id = ? AND organization_id = ? AND archived_at IS NULL LIMIT 1")
      .bind(companyId, context.organizationId)
      .first<{ client_id: string }>();
    if (!company) throw new Error("Company not found.");
    await requireClient(context, company.client_id);
    await db.prepare("UPDATE companies SET archived_at = CURRENT_TIMESTAMP WHERE id = ? AND organization_id = ?")
      .bind(companyId, context.organizationId)
      .run();
    await audit(context, "company.archived", "company", companyId, {}, company.client_id);
    return { id: companyId };
  }

  if (action === "link_contact_company") {
    requirePermission(context, "companies.write");
    const companyId = requireText(input.companyId, "Company", 100);
    const contactId = requireText(input.contactId, "Contact", 100);
    const linkScope = await db.prepare(`SELECT co.client_id FROM companies co JOIN contacts ct ON ct.client_id = co.client_id AND ct.organization_id = co.organization_id WHERE co.id = ? AND ct.id = ? AND co.organization_id = ? AND co.archived_at IS NULL AND ct.archived_at IS NULL LIMIT 1`)
      .bind(companyId, contactId, context.organizationId)
      .first<{ client_id: string }>();
    if (!linkScope) throw new Error("The company and contact must belong to the same client.");
    await requireClient(context, linkScope.client_id);
    await db.prepare(`INSERT INTO contact_company_links (id, organization_id, client_id, contact_id, company_id, relationship, is_primary) VALUES (?, ?, ?, ?, ?, ?, 1) ON CONFLICT(contact_id, company_id) DO UPDATE SET relationship = excluded.relationship, is_primary = 1`)
      .bind(`company_link_${crypto.randomUUID()}`, context.organizationId, linkScope.client_id, contactId, companyId, optionalText(input.relationship, 80) ?? "employee")
      .run();
    await audit(context, "company.contact_linked", "company", companyId, { contactId }, linkScope.client_id);
    return { id: companyId };
  }

  if (action === "create_custom_field") {
    requirePermission(context, "custom_data.manage");
    const clientId = requireText(input.clientId, "Client", 80);
    await requireClient(context, clientId);
    const label = requireText(input.label, "Field label", 120);
    const entityType = String(input.entityType).toUpperCase();
    if (!["CONTACT", "COMPANY", "OPPORTUNITY"].includes(entityType)) throw new Error("Select a supported record type.");
    const fieldType = String(input.fieldType).toUpperCase();
    const supportedTypes = new Set(["TEXT", "TEXTAREA", "NUMBER", "CURRENCY", "PERCENTAGE", "DATE", "DATETIME", "CHECKBOX", "RADIO", "DROPDOWN", "MULTI_SELECT", "PHONE", "EMAIL", "URL", "ADDRESS", "USER", "CONTACT"]);
    if (!supportedTypes.has(fieldType)) throw new Error("Select a supported field type.");
    const fieldKey = (optionalText(input.fieldKey, 80) ?? label).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60);
    if (!fieldKey) throw new Error("The field key is invalid.");
    const duplicate = await db.prepare("SELECT id FROM custom_field_definitions WHERE client_id = ? AND entity_type = ? AND field_key = ? LIMIT 1")
      .bind(clientId, entityType, fieldKey)
      .first();
    if (duplicate) throw new Error("That custom field key is already in use.");
    const options = typeof input.options === "string" ? input.options.split(/[\n,]/).map((option) => option.trim()).filter(Boolean).slice(0, 50) : [];
    if (["RADIO", "DROPDOWN", "MULTI_SELECT"].includes(fieldType) && options.length < 2) throw new Error("Choice fields need at least two options.");
    const position = await db.prepare("SELECT COALESCE(MAX(position), 0) + 1 AS next_position FROM custom_field_definitions WHERE client_id = ? AND entity_type = ?")
      .bind(clientId, entityType)
      .first<{ next_position: number }>();
    const id = `custom_field_${crypto.randomUUID()}`;
    await db.prepare(`INSERT INTO custom_field_definitions (id, organization_id, client_id, entity_type, field_key, label, field_type, options_json, is_required, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(id, context.organizationId, clientId, entityType, fieldKey, label, fieldType, JSON.stringify(options), input.isRequired === true, Number(position?.next_position ?? 1))
      .run();
    await audit(context, "custom_field.created", "custom_field", id, { entityType, fieldKey }, clientId);
    return { id };
  }

  if (action === "archive_custom_field") {
    requirePermission(context, "custom_data.manage");
    const fieldId = requireText(input.fieldId, "Custom field", 100);
    const field = await db.prepare("SELECT client_id FROM custom_field_definitions WHERE id = ? AND organization_id = ? AND is_active = 1 LIMIT 1")
      .bind(fieldId, context.organizationId)
      .first<{ client_id: string }>();
    if (!field) throw new Error("Custom field not found.");
    await requireClient(context, field.client_id);
    await db.prepare("UPDATE custom_field_definitions SET is_active = 0 WHERE id = ? AND organization_id = ?")
      .bind(fieldId, context.organizationId)
      .run();
    await audit(context, "custom_field.archived", "custom_field", fieldId, {}, field.client_id);
    return { id: fieldId };
  }

  if (action === "set_custom_field_value") {
    requirePermission(context, "custom_data.manage");
    const fieldId = requireText(input.fieldId, "Custom field", 100);
    const entityId = requireText(input.entityId, "Record", 100);
    const field = await db.prepare("SELECT client_id, entity_type, field_type, is_required FROM custom_field_definitions WHERE id = ? AND organization_id = ? AND is_active = 1 LIMIT 1")
      .bind(fieldId, context.organizationId)
      .first<{ client_id: string; entity_type: string; field_type: string; is_required: number }>();
    if (!field) throw new Error("Custom field not found.");
    await requireClient(context, field.client_id);
    const tableByEntity: Record<string, string> = { CONTACT: "contacts", COMPANY: "companies", OPPORTUNITY: "crm_leads" };
    const table = tableByEntity[field.entity_type];
    if (!table) throw new Error("Unsupported custom-field record type.");
    const record = await db.prepare(`SELECT id FROM ${table} WHERE id = ? AND organization_id = ? AND client_id = ? AND archived_at IS NULL LIMIT 1`)
      .bind(entityId, context.organizationId, field.client_id)
      .first();
    if (!record) throw new Error("The selected record was not found.");
    let value: string | number | boolean | string[] | null = null;
    if (["NUMBER", "CURRENCY", "PERCENTAGE"].includes(field.field_type)) {
      const numberValue = Number(input.value);
      if (!Number.isFinite(numberValue)) throw new Error("Enter a valid number.");
      value = numberValue;
    } else if (field.field_type === "CHECKBOX") {
      value = input.value === true || input.value === "true";
    } else if (field.field_type === "MULTI_SELECT") {
      value = Array.isArray(input.value) ? input.value.filter((item): item is string => typeof item === "string").slice(0, 50) : [];
    } else {
      value = optionalText(input.value, 2000);
    }
    if (field.is_required && (value === null || value === "" || (Array.isArray(value) && !value.length))) throw new Error("This custom field is required.");
    const id = `custom_field_value_${crypto.randomUUID()}`;
    await db.prepare(`INSERT INTO custom_field_values (id, organization_id, client_id, definition_id, entity_type, entity_id, value_json, updated_by_email) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(definition_id, entity_id) DO UPDATE SET value_json = excluded.value_json, updated_by_email = excluded.updated_by_email, updated_at = CURRENT_TIMESTAMP`)
      .bind(id, context.organizationId, field.client_id, fieldId, field.entity_type, entityId, JSON.stringify(value), context.email)
      .run();
    await audit(context, "custom_field.value_updated", field.entity_type.toLowerCase(), entityId, { fieldId }, field.client_id);
    return { id };
  }

  if (action === "upsert_custom_value") {
    requirePermission(context, "custom_data.manage");
    const clientId = requireText(input.clientId, "Client", 80);
    await requireClient(context, clientId);
    const label = requireText(input.label, "Label", 120);
    let valueKey = requireText(input.valueKey, "Key", 100).toLowerCase().replace(/\s+/g, "_");
    if (!valueKey.includes(".")) valueKey = `custom.${valueKey}`;
    if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(valueKey)) throw new Error("Use a key such as custom.offer or business.phone.");
    const value = requireText(input.value, "Value", 5000);
    const existing = await db.prepare("SELECT id FROM custom_values WHERE client_id = ? AND value_key = ? LIMIT 1").bind(clientId, valueKey).first<{ id: string }>();
    const id = existing?.id ?? `custom_value_${crypto.randomUUID()}`;
    await db.prepare(`INSERT INTO custom_values (id, organization_id, client_id, value_key, label, value) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(client_id, value_key) DO UPDATE SET label = excluded.label, value = excluded.value, updated_at = CURRENT_TIMESTAMP`)
      .bind(id, context.organizationId, clientId, valueKey, label, value)
      .run();
    await audit(context, existing ? "custom_value.updated" : "custom_value.created", "custom_value", id, { valueKey }, clientId);
    return { id };
  }

  if (action === "delete_custom_value") {
    requirePermission(context, "custom_data.manage");
    const valueId = requireText(input.valueId, "Custom value", 100);
    const customValue = await db.prepare("SELECT client_id FROM custom_values WHERE id = ? AND organization_id = ? LIMIT 1")
      .bind(valueId, context.organizationId)
      .first<{ client_id: string }>();
    if (!customValue) throw new Error("Custom value not found.");
    await requireClient(context, customValue.client_id);
    await db.prepare("DELETE FROM custom_values WHERE id = ? AND organization_id = ?").bind(valueId, context.organizationId).run();
    await audit(context, "custom_value.deleted", "custom_value", valueId, {}, customValue.client_id);
    return { id: valueId };
  }

  if (action === "create_client") {
    requireAgencyAdministrator(context);
    const businessName = requireText(input.businessName, "Business name", 160);
    const slug = businessName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 70) || crypto.randomUUID();
    const legacyId = `client_${crypto.randomUUID()}`;
    const clientId = `crm_client_${crypto.randomUUID()}`;
    await db.batch([
      db.prepare("INSERT INTO clients (id, name, slug, industry, city, state, domain) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(legacyId, businessName, `${slug}-${crypto.randomUUID().slice(0, 6)}`, requireText(input.industry, "Industry", 100), optionalText(input.city, 80) ?? "", optionalText(input.state, 30) ?? "", optionalText(input.website, 200)?.replace(/^https?:\/\//, "") ?? null),
      db.prepare(`INSERT INTO crm_clients (id, organization_id, legacy_client_id, business_name, industry, website, phone, email, address, city, state, zip, time_zone, status, monthly_ad_budget_cents, assigned_account_manager, service_areas_json, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)`)
        .bind(clientId, context.organizationId, legacyId, businessName, requireText(input.industry, "Industry", 100), optionalText(input.website, 200), optionalText(input.phone, 40), optionalText(input.email, 160), optionalText(input.address, 240), optionalText(input.city, 80) ?? "", optionalText(input.state, 30) ?? "", optionalText(input.zip, 20) ?? "", optionalText(input.timeZone, 80) ?? "America/Chicago", cents(input.monthlyAdBudgetCents), optionalText(input.assignedAccountManager, 120) ?? context.name, JSON.stringify(typeof input.serviceAreas === "string" ? input.serviceAreas.split(",").map((item) => item.trim()).filter(Boolean).slice(0, 30) : []), optionalText(input.notes, 1500) ?? ""),
    ]);
    await audit(context, "client.created", "client", clientId);
    return { id: clientId };
  }

  if (action === "update_client") {
    requirePermission(context, "clients.manage");
    const clientId = requireText(input.clientId, "Business", 100);
    await requireClient(context, clientId);
    await db.prepare("UPDATE crm_clients SET business_name = ?, industry = ?, website = ?, phone = ?, email = ?, address = ?, city = ?, state = ?, zip = ?, time_zone = ?, monthly_ad_budget_cents = ?, assigned_account_manager = ?, service_areas_json = ?, notes = ? WHERE id = ? AND organization_id = ?")
      .bind(requireText(input.businessName, "Business name", 160), requireText(input.industry, "Industry", 100), optionalText(input.website, 200), optionalText(input.phone, 40), optionalText(input.email, 160), optionalText(input.address, 240), optionalText(input.city, 80) ?? "", optionalText(input.state, 30) ?? "", optionalText(input.zip, 20) ?? "", optionalText(input.timeZone, 80) ?? "America/Chicago", cents(input.monthlyAdBudgetCents), optionalText(input.assignedAccountManager, 120), JSON.stringify(typeof input.serviceAreas === "string" ? input.serviceAreas.split(",").map((item) => item.trim()).filter(Boolean).slice(0, 30) : []), optionalText(input.notes, 1500) ?? "", clientId, context.organizationId)
      .run();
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
    if (websiteId) {
      const existing = await db.prepare("SELECT id FROM websites WHERE id = ? AND organization_id = ? AND client_id = ? LIMIT 1").bind(websiteId, context.organizationId, clientId).first();
      if (!existing) throw new Error("Website connection not found.");
      await db.prepare("UPDATE websites SET name = ?, domain = ?, platform = ?, status = 'connected', lead_capture_enabled = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND organization_id = ?").bind(name, domain, platform, websiteId, context.organizationId).run();
      await audit(context, "website.updated", "website", websiteId, { domain, platform }, clientId);
      return { id: websiteId };
    }
    const id = `website_${crypto.randomUUID()}`;
    await db.prepare("INSERT INTO websites (id, organization_id, client_id, name, domain, status, platform, lead_capture_enabled) VALUES (?, ?, ?, ?, ?, 'connected', ?, 1)").bind(id, context.organizationId, clientId, name, domain, platform).run();
    await audit(context, "website.connected", "website", id, { domain, platform }, clientId);
    return { id };
  }

  if (action === "disconnect_website") {
    requirePermission(context, "websites.manage");
    const websiteId = requireText(input.websiteId, "Website", 100);
    const website = await db.prepare("SELECT client_id FROM websites WHERE id = ? AND organization_id = ? LIMIT 1").bind(websiteId, context.organizationId).first<{ client_id: string }>();
    if (!website) throw new Error("Website connection not found.");
    await requireClient(context, website.client_id);
    await db.prepare("UPDATE websites SET status = 'disconnected', lead_capture_enabled = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND organization_id = ?").bind(websiteId, context.organizationId).run();
    await audit(context, "website.disconnected", "website", websiteId, {}, website.client_id);
    return { id: websiteId };
  }

  if (action === "delete_website") {
    requirePermission(context, "websites.manage");
    const websiteId = requireText(input.websiteId, "Website", 100);
    const website = await db.prepare("SELECT client_id FROM websites WHERE id = ? AND organization_id = ? LIMIT 1").bind(websiteId, context.organizationId).first<{ client_id: string }>();
    if (!website) throw new Error("Website connection not found.");
    await requireClient(context, website.client_id);
    await db.prepare("DELETE FROM websites WHERE id = ? AND organization_id = ?").bind(websiteId, context.organizationId).run();
    await audit(context, "website.deleted", "website", websiteId, {}, website.client_id);
    return { id: websiteId };
  }

  if (action === "delete_client") {
    requireAgencyAdministrator(context);
    const clientId = requireText(input.clientId, "Client", 100);
    const client = await db.prepare("SELECT id, business_name, legacy_client_id FROM crm_clients WHERE id = ? AND organization_id = ? LIMIT 1")
      .bind(clientId, context.organizationId)
      .first<{ id: string; business_name: string; legacy_client_id: string | null }>();
    if (!client) throw new Error("Client not found.");
    await db.batch([
      db.prepare("DELETE FROM appointments WHERE client_id = ? AND organization_id = ?").bind(clientId, context.organizationId),
      db.prepare("DELETE FROM crm_leads WHERE client_id = ? AND organization_id = ?").bind(clientId, context.organizationId),
      db.prepare("DELETE FROM crm_clients WHERE id = ? AND organization_id = ?").bind(clientId, context.organizationId),
      ...(client.legacy_client_id ? [db.prepare("DELETE FROM clients WHERE id = ?").bind(client.legacy_client_id)] : []),
    ]);
    await audit(context, "client.deleted", "client", clientId, { businessName: client.business_name }, null);
    return { id: clientId };
  }

  if (action === "send_member_password_reset") {
    requirePermission(context, "team.manage");
    const memberId = requireText(input.memberId, "Member", 100);
    const scope = context.clientId
      ? "client"
      : optionalText(input.scope, 20) === "client"
        ? "client"
        : "agency";
    const row = scope === "client"
      ? await db
        .prepare(
          `SELECT a.id, a.email
           FROM client_members cm
           JOIN accounts a ON a.id = cm.account_id
           WHERE cm.id = ? AND cm.organization_id = ?
           ${context.clientId ? "AND cm.client_id = ?" : ""}
           LIMIT 1`,
        )
        .bind(
          memberId,
          context.organizationId,
          ...(context.clientId ? [context.clientId] : []),
        )
        .first<{ id: string; email: string }>()
      : await db
        .prepare(
          `SELECT a.id, a.email
           FROM organization_members om
           JOIN accounts a ON a.id = om.account_id
           WHERE om.id = ? AND om.organization_id = ?
           LIMIT 1`,
        )
        .bind(memberId, context.organizationId)
        .first<{ id: string; email: string }>();
    if (!row) throw new Error("Team member not found.");
    await audit(
      context,
      "member.password_reset_requested",
      "account",
      row.id,
      { scope },
      context.clientId,
    );
    return { sent: true };
  }

  if (action === "invite_member") {
    requirePermission(context, "team.manage");
    const email = requireText(input.email, "Email", 160).toLowerCase();
    if (email === MAIN_ADMIN_EMAIL) throw new Error("The LB Owner cannot be reassigned.");
    if (!email.includes("@")) throw new Error("Enter a valid email address.");
    const displayName = requireText(input.displayName, "Name", 120);
    const role = normalizeCrmRole(String(input.role) as CrmRole);
    if (!["LB_ADMIN", "LB_TEAM_MEMBER", "CLIENT_OWNER", "CLIENT_MANAGER", "CLIENT_EMPLOYEE"].includes(role)) throw new Error("Select a valid role.");
    const targetIsClientUser = role.startsWith("CLIENT_");
    const targetIsLbTeamMember = role === "LB_TEAM_MEMBER";
    const targetIsAgencySide = role === "LB_ADMIN" || targetIsLbTeamMember;
    if (targetIsAgencySide && !isLbOwner(context.role)) throw new Error("Only the LB Owner can grant LB agency roles.");
    let clientId: string | null = null;
    if (context.clientId) {
      if (!targetIsClientUser) throw new Error("You can only invite people to your own business.");
      clientId = context.clientId;
    } else if (targetIsClientUser || targetIsLbTeamMember) {
      clientId = requireText(input.clientId, "Sub-account", 100);
      await requireClient(context, clientId);
    }
    const existing = await db.prepare("SELECT id FROM accounts WHERE lower(email) = ? LIMIT 1").bind(email).first<{ id: string }>();
    const accountId = existing?.id ?? `account_${crypto.randomUUID()}`;
    const existingOrgMember = await db.prepare("SELECT role FROM organization_members WHERE organization_id = ? AND account_id = ? AND status = 'active' LIMIT 1").bind(context.organizationId, accountId).first<{ role: CrmRole }>();
    if (existingOrgMember?.role && isLbOwner(normalizeCrmRole(existingOrgMember.role)) && role !== "LB_OWNER") throw new Error("The LB Owner cannot be downgraded.");
    if (existingOrgMember?.role && targetIsClientUser) throw new Error("Update this agency member's access in Team.");
    await db.prepare(`INSERT INTO accounts (id, email, display_name, role, status) VALUES (?, ?, ?, 'admin', 'active') ON CONFLICT(email) DO UPDATE SET display_name = excluded.display_name, role = 'admin', status = 'active'`)
      .bind(accountId, email, displayName)
      .run();
    if (role === "LB_ADMIN") {
      await saveAdminSubAccounts(context, accountId, input.clientIds, true);
    } else if (targetIsClientUser && clientId) {
      await db.prepare(`INSERT INTO client_members (id, organization_id, client_id, account_id, role, status) VALUES (?, ?, ?, ?, ?, 'active') ON CONFLICT(client_id, account_id) DO UPDATE SET role = excluded.role, status = 'active'`)
        .bind(`client_member_${crypto.randomUUID()}`, context.organizationId, clientId, accountId, role)
        .run();
    } else {
      await db.prepare(`INSERT INTO organization_members (id, organization_id, account_id, role, status) VALUES (?, ?, ?, ?, 'active') ON CONFLICT(organization_id, account_id) DO UPDATE SET role = excluded.role, status = 'active'`)
        .bind(`org_member_${crypto.randomUUID()}`, context.organizationId, accountId, role)
        .run();
      if (targetIsLbTeamMember && clientId) {
        await db.prepare(`INSERT INTO client_members (id, organization_id, client_id, account_id, role, status) VALUES (?, ?, ?, ?, ?, 'active') ON CONFLICT(client_id, account_id) DO UPDATE SET role = excluded.role, status = 'active'`)
          .bind(`client_member_${crypto.randomUUID()}`, context.organizationId, clientId, accountId, role)
          .run();
      }
    }
    await audit(context, "member.invited", "account", accountId, { role, clientId }, clientId);
    return { id: accountId, role, clientId };
  }

  if (action === "set_admin_assignments") {
    requireAgencyAdministrator(context);
    const memberId = requireText(input.memberId, "Member", 100);
    const promoteClient = input.scope === "client";
    const lookup = promoteClient
      ? "SELECT account_id FROM client_members WHERE id = ? AND organization_id = ? AND status = 'active' AND role IN ('CLIENT_OWNER', 'CLIENT_MANAGER', 'CLIENT_EMPLOYEE')"
      : "SELECT account_id FROM organization_members WHERE id = ? AND organization_id = ? AND status = 'active' AND role IN ('LB_ADMIN', 'AGENCY_ADMIN')";
    const member = await db.prepare(lookup).bind(memberId, context.organizationId).first<{ account_id: string }>();
    if (!member) throw new Error("Active team member not found.");
    return saveAdminSubAccounts(context, member.account_id, input.clientIds, promoteClient);
  }

  throw new Error("Unsupported action.");
}
