// Square invoicing: who may do what, and the storage behind it.
//
// Every entry point resolves the caller's tenant context first and then pins
// each query to that organization and scope. A scope is either one client
// business or the agency itself; a browser-supplied client id is only ever
// used after requireSupabaseClientAccess has accepted it.
//
// Kept apart from db/supabase-crm.ts so the webhook path does not depend on
// the CRM action switch.

import type { ChatGPTUser } from "../app/chatgpt-auth";
import {
  getSupabaseTenantContext,
  requireSupabaseClientAccess,
  writeSupabaseAuditEvent,
  type SupabaseTenantContext,
} from "./supabase-crm";
import type { CrmRole } from "./crm";
import { getSupabaseAdminClient } from "../lib/supabase/server";
import { canReadBookings, isBookingOnly, requestedSquareScopes } from "../lib/square-bookings";
import {
  bookingSettings, configureBookings, drainBookingQueue, readBookingContact, scanBookingWindows,
} from "./square-booking-sync";
import {
  SquareApiError,
  listSquareServices, saveSquareService,
  checkSquareGrant,
  attachSquareInvoicePdf,
  buildSquareAuthorizationUrl,
  cancelSquareInvoice,
  createSquareInvoice,
  createSquareOrder,
  decryptSquareToken,
  deleteSquareInvoice,
  encryptSquareToken,
  exchangeSquareCode,
  findOrCreateSquareCustomer,
  getSquareInvoice,
  getSquareMerchantProfile,
  getSquareRuntimeStatus,
  publishSquareInvoice,
  refreshSquareToken,
  revokeSquareAccess,
  squareEnvironment,
} from "../lib/square";
import {
  SQUARE_OPEN_STATUSES,
  SQUARE_SCOPES,
  invoiceIdempotencyKey,
  isPdf,
  isoDay,
  normalizeInvoiceInput,
  normalizeRecurringInput,
  addDays,
  isRecurringDue,
  nextRecurringDayAfter,
  recurringLabel,
  safePdfName,
  type InvoiceInput,
  type RecurringFrequency,
  type SquareInvoiceSummary,
  type SquareWebhookEvent,
} from "../lib/square-core";

// Supabase rows are dynamic until generated database types are added.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

export type SquareScope =
  | { kind: "agency" }
  | { kind: "client"; clientId: string };

type Need = "view" | "invoice" | "connect";

// The agency's own money is visible to its owners only. A business's Square
// account can be linked by its owner, and invoiced from by its owner or
// manager; agency admins and team members are deliberately left out, matching
// the owner-tier rule the Stripe tools already follow.
const AGENCY_OWNER_ROLES: CrmRole[] = ["LB_OWNER", "SUPER_ADMIN", "AGENCY_OWNER"];
const CONNECT_ROLES: CrmRole[] = [...AGENCY_OWNER_ROLES, "CLIENT_OWNER"];
const INVOICE_ROLES: CrmRole[] = [...CONNECT_ROLES, "CLIENT_MANAGER"];

const TOKEN_REFRESH_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;
const STATE_LIFETIME_MS = 15 * 60_000;
const MAX_LISTED_INVOICES = 200;
const MAX_SYNCED_INVOICES = 40;
const SANDBOX_ATTACHMENT_LIMIT_BYTES = 1024;

function supabase() {
  return getSupabaseAdminClient();
}

async function assertOk<T>(
  query: PromiseLike<{ data: T; error: { message: string } | null }>,
): Promise<T> {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
}

async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export function parseSquareScope(kind: unknown, clientId: unknown): SquareScope {
  if (kind === "agency") return { kind: "agency" };
  if (
    kind === "client" &&
    typeof clientId === "string" &&
    /^[0-9a-f-]{36}$/i.test(clientId)
  )
    return { kind: "client", clientId };
  throw new Error("Choose a business first.");
}

type Authorized = {
  context: SupabaseTenantContext;
  /** Null for the agency's own Square account. */
  clientId: string | null;
  canConnect: boolean;
  canInvoice: boolean;
};

async function authorize(
  user: ChatGPTUser,
  scope: SquareScope,
  need: Need,
): Promise<Authorized> {
  const context = await getSupabaseTenantContext(user);
  let clientId: string | null = null;
  let canConnect: boolean;
  let canInvoice: boolean;

  if (scope.kind === "agency") {
    // A client login has context.clientId set and can never reach this branch.
    if (context.clientId !== null || !AGENCY_OWNER_ROLES.includes(context.role))
      throw new Error("Forbidden");
    canConnect = true;
    canInvoice = true;
  } else {
    await requireSupabaseClientAccess(context, scope.clientId);
    clientId = scope.clientId;
    canConnect = CONNECT_ROLES.includes(context.role);
    canInvoice = INVOICE_ROLES.includes(context.role);
  }

  const allowed = need === "connect" ? canConnect : canInvoice;
  if (!allowed) throw new Error("Forbidden");
  if (need === "invoice" && clientId) {
    const current = await connectionFor(context.organizationId, clientId);
    if (isBookingOnly(current?.scopes)) throw new Error("Enable Square invoicing first.");
  }
  return { context, clientId, canConnect, canInvoice };
}

function scoped<T extends { eq: (c: string, v: string) => T; is: (c: string, v: null) => T }>(
  query: T,
  clientId: string | null,
): T {
  return clientId ? query.eq("client_id", clientId) : query.is("client_id", null);
}

async function connectionFor(organizationId: string, clientId: string | null) {
  return (await assertOk(
    scoped(
      supabase()
        .from("square_connections")
        .select("*")
        .eq("organization_id", organizationId),
      clientId,
    ).maybeSingle(),
  )) as Row | null;
}

function isLive(connection: Row | null): connection is Row {
  return Boolean(
    connection &&
      (connection.status === "connected" || connection.status === "attention") &&
      connection.access_token_ciphertext &&
      connection.refresh_token_ciphertext,
  );
}

async function markAttention(connection: Row, message: string) {
  const now = new Date().toISOString();
  await assertOk(
    supabase()
      .from("square_connections")
      .update({
        status: "attention",
        last_error: message.slice(0, 500),
        last_health_check_at: now,
        updated_at: now,
      })
      .eq("id", connection.id)
      .eq("connected_at", connection.connected_at)
      .is("disconnected_at", null)
      .eq("organization_id", connection.organization_id),
  );
}

/**
 * A usable access token for the connection, refreshed when it is close to
 * expiry. Square access tokens last 30 days; the refresh token does not expire.
 */
async function liveAccessToken(connection: Row | null): Promise<string> {
  if (!isLive(connection)) throw new Error("Connect Square first.");
  if (connection.environment !== squareEnvironment())
    throw new Error(
      "This Square connection was made in a different Square mode. Reconnect Square.",
    );
  const organizationId = String(connection.organization_id);
  const clientId = connection.client_id ? String(connection.client_id) : null;
  const expiresAt = Date.parse(String(connection.access_token_expires_at ?? ""));

  if (Number.isFinite(expiresAt) && expiresAt - Date.now() > TOKEN_REFRESH_WINDOW_MS) {
    return decryptSquareToken(
      { ciphertext: connection.access_token_ciphertext, iv: connection.access_token_iv },
      organizationId,
      clientId,
      "access",
    );
  }

  const refreshToken = await decryptSquareToken(
    { ciphertext: connection.refresh_token_ciphertext, iv: connection.refresh_token_iv },
    organizationId,
    clientId,
    "refresh",
  );
  let tokens;
  try {
    tokens = await refreshSquareToken(refreshToken);
  } catch (error) {
    if (error instanceof SquareApiError && (error.status === 400 || error.status === 401)) {
      await markAttention(
        connection,
        "Square no longer accepts this connection. Reconnect Square to continue.",
      );
      throw new Error("Square no longer accepts this connection. Reconnect Square to continue.");
    }
    throw error;
  }
  if (tokens.merchantId !== connection.merchant_id)
    throw new Error("Square returned a different account. Reconnect Square.");

  const [access, refresh] = await Promise.all([
    encryptSquareToken(tokens.accessToken, organizationId, clientId, "access"),
    encryptSquareToken(tokens.refreshToken, organizationId, clientId, "refresh"),
  ]);
  await assertOk(
    supabase()
      .from("square_connections")
      .update({
        access_token_ciphertext: access.ciphertext,
        access_token_iv: access.iv,
        refresh_token_ciphertext: refresh.ciphertext,
        refresh_token_iv: refresh.iv,
        access_token_expires_at: tokens.expiresAt,
        updated_at: new Date().toISOString(),
      })
      .eq("id", connection.id)
      .eq("connected_at", connection.connected_at)
      .is("disconnected_at", null)
      .eq("organization_id", organizationId),
  );
  return tokens.accessToken;
}

/** Runs a Square call and records a dead connection instead of hiding it. */
async function withSquare<T>(connection: Row, call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (error instanceof SquareApiError && error.unauthorized)
      await markAttention(connection, error.message);
    throw error;
  }
}

function friendly(error: unknown): string {
  return error instanceof SquareApiError
    ? error.message
    : "BrizBuilder could not finish this with Square. Try again.";
}

export type SquareInvoiceView = {
  id: string;
  invoiceNumber: string | null;
  title: string;
  recipientName: string;
  recipientEmail: string;
  amountCents: number;
  paidCents: number;
  currency: string;
  dueDate: string;
  status: string;
  publicUrl: string | null;
  attachmentName: string | null;
  lastError: string | null;
  createdAt: string;
  sentAt: string | null;
  paidAt: string | null;
  /** False for invoices from a Square account that is no longer the linked one. */
  actionable: boolean;
  /** The contact (client scope) or client business (agency scope) billed. */
  recipientId: string | null;
  message: string | null;
  lineItems: { name: string; quantity: number; unitCents: number }[];
  /** Set when a recurring plan created this invoice. */
  recurringPlanId: string | null;
};

function storedLineItems(value: unknown): SquareInvoiceView["lineItems"] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const record = item as Record<string, unknown>;
    const name = typeof record.name === "string" ? record.name.trim() : "";
    const quantity = Number(record.quantity);
    const unitCents = Number(record.unitCents);
    return name && Number.isInteger(quantity) && quantity > 0 && Number.isInteger(unitCents) && unitCents > 0
      ? [{ name, quantity, unitCents }]
      : [];
  });
}

function invoiceView(row: Row, connection: Row | null): SquareInvoiceView {
  return {
    id: String(row.id),
    invoiceNumber: row.invoice_number ?? null,
    title: String(row.title),
    recipientName: String(row.recipient_name),
    recipientEmail: String(row.recipient_email),
    amountCents: Number(row.amount_cents ?? 0),
    paidCents: Number(row.amount_paid_cents ?? 0),
    currency: String(row.currency),
    dueDate: String(row.due_date),
    status: String(row.status),
    publicUrl: row.public_url ?? null,
    attachmentName: row.attachment_name ?? null,
    lastError: row.last_error ?? null,
    createdAt: String(row.created_at),
    sentAt: row.sent_at ?? null,
    paidAt: row.paid_at ?? null,
    actionable:
      isLive(connection) &&
      row.merchant_id === connection.merchant_id &&
      row.environment === connection.environment,
    recipientId: row.contact_id ?? row.billed_client_id ?? null,
    message: row.message ?? null,
    lineItems: storedLineItems(row.line_items),
    recurringPlanId: row.recurring_plan_id ?? null,
  };
}

export type SquareRecurringPlanView = {
  id: string;
  recipientId: string | null;
  recipientName: string;
  recipientEmail: string;
  title: string;
  message: string | null;
  lineItems: SquareInvoiceView["lineItems"];
  amountCents: number;
  frequency: RecurringFrequency;
  scheduleLabel: string;
  anchorDay: number;
  dueInDays: number;
  status: "active" | "paused" | "ended";
  nextRunOn: string | null;
  endAfterCount: number | null;
  invoicesCreated: number;
  lastRunAt: string | null;
  lastError: string | null;
};

function recurringPlanView(row: Row): SquareRecurringPlanView {
  const frequency = String(row.frequency) as RecurringFrequency;
  const anchorDay = Number(row.anchor_day);
  const nextRunOn = row.next_run_on ? String(row.next_run_on) : null;
  return {
    id: String(row.id),
    recipientId: row.contact_id ?? row.billed_client_id ?? null,
    recipientName: String(row.recipient_name),
    recipientEmail: String(row.recipient_email),
    title: String(row.title),
    message: row.message ?? null,
    lineItems: storedLineItems(row.line_items),
    amountCents: Number(row.amount_cents),
    frequency,
    scheduleLabel: recurringLabel(frequency, anchorDay, nextRunOn),
    anchorDay,
    dueInDays: Number(row.due_in_days),
    status: row.status,
    nextRunOn,
    endAfterCount: row.end_after_count ?? null,
    invoicesCreated: Number(row.invoices_created ?? 0),
    lastRunAt: row.last_run_at ?? null,
    lastError: row.last_error ?? null,
  };
}

// Statuses that mean an invoice did not go out, so the job still needs one.
const UNBILLED_STATUSES = new Set(["failed", "canceled"]);
const READY_LOOKBACK_DAYS = 120;
const MAX_READY = 25;
const MAX_SAVED_ITEMS = 60;

/**
 * Won jobs whose customer has an email and has not been invoiced since the
 * job came in. Invoices do not record which lead they bill, so a job counts as
 * billed once its contact has any invoice (other than a failed or canceled one)
 * created after the lead was.
 */
async function readyToInvoiceFor(
  context: SupabaseTenantContext,
  clientId: string,
  invoices: Row[],
): Promise<SquareWorkspace["readyToInvoice"]> {
  const since = new Date(Date.now() - READY_LOOKBACK_DAYS * 86_400_000).toISOString();
  const leads = ((await assertOk(
    supabase()
      .from("leads")
      .select("id,contact_id,service_requested,estimated_value_cents,final_revenue_cents,created_at,updated_at")
      .eq("organization_id", context.organizationId)
      .eq("client_id", clientId)
      .eq("status", "WON")
      .is("archived_at", null)
      .not("contact_id", "is", null)
      .gte("updated_at", since)
      .order("updated_at", { ascending: false })
      .limit(100),
  )) ?? []) as Row[];
  if (!leads.length) return [];

  const contactIds = [...new Set(leads.map((lead) => String(lead.contact_id)))];
  const contacts = ((await assertOk(
    supabase()
      .from("contacts")
      .select("id,first_name,last_name,email")
      .eq("organization_id", context.organizationId)
      .eq("client_id", clientId)
      .is("archived_at", null)
      .in("id", contactIds),
  )) ?? []) as Row[];
  const byId = new Map(contacts.map((contact) => [String(contact.id), contact]));

  const latestBilled = new Map<string, string>();
  for (const invoice of invoices) {
    if (!invoice.contact_id || UNBILLED_STATUSES.has(String(invoice.status))) continue;
    const key = String(invoice.contact_id);
    const at = String(invoice.created_at);
    if (!latestBilled.has(key) || at > latestBilled.get(key)!) latestBilled.set(key, at);
  }

  const ready: SquareWorkspace["readyToInvoice"] = [];
  for (const lead of leads) {
    const contact = byId.get(String(lead.contact_id));
    const email = String(contact?.email ?? "").trim().toLowerCase();
    if (!contact || !email.includes("@")) continue;
    const billed = latestBilled.get(String(contact.id));
    if (billed && billed >= String(lead.created_at)) continue;
    const valueCents = Number(lead.final_revenue_cents) || Number(lead.estimated_value_cents) || 0;
    ready.push({
      leadId: String(lead.id),
      recipientId: String(contact.id),
      name: `${contact.first_name ?? ""} ${contact.last_name ?? ""}`.trim(),
      email,
      service: String(lead.service_requested ?? "").trim(),
      valueCents: valueCents > 0 ? valueCents : 0,
      wonAt: String(lead.updated_at),
    });
    if (ready.length >= MAX_READY) break;
  }
  return ready;
}

/** Line items used before, most recent price first, for one-tap reuse. */
function savedItemsFrom(invoices: Row[]): SquareWorkspace["savedItems"] {
  const seen = new Map<string, { name: string; unitCents: number; uses: number }>();
  // Rows arrive newest first, so the first price seen is the latest one.
  for (const invoice of invoices) {
    if (invoice.status === "failed") continue;
    for (const item of storedLineItems(invoice.line_items)) {
      const key = item.name.toLowerCase();
      const known = seen.get(key);
      if (known) known.uses += 1;
      else seen.set(key, { name: item.name, unitCents: item.unitCents, uses: 1 });
    }
  }
  return [...seen.values()]
    .sort((a, b) => b.uses - a.uses)
    .slice(0, MAX_SAVED_ITEMS)
    .map(({ name, unitCents }) => ({ name, unitCents }));
}

export type SquareWorkspace = {
  canEditServices: boolean;
  bookings: Awaited<ReturnType<typeof bookingSettings>> | null;
  scope: "agency" | "client";
  configured: boolean;
  /** Setting names only, and only for agency owners. */
  missingSettings: string[];
  environment: "sandbox" | "production";
  webhookReady: boolean;
  canConnect: boolean;
  canInvoice: boolean;
  connection: {
    status: string;
    merchantName: string | null;
    locationName: string | null;
    currency: string | null;
    environment: string;
    connectedAt: string | null;
    lastError: string | null;
    lastCheckedAt: string | null;
  } | null;
  invoices: SquareInvoiceView[];
  recipients: { id: string; name: string; email: string }[];
  /** Won jobs with no invoice yet (client scope, invoicing roles only). */
  readyToInvoice: {
    leadId: string;
    recipientId: string;
    name: string;
    email: string;
    service: string;
    valueCents: number;
    wonAt: string;
  }[];
  /** Line items from earlier invoices, to pick instead of retyping. */
  savedItems: { name: string; unitCents: number }[];
  /** The message on the most recent invoice, offered as the default. */
  lastMessage: string | null;
  /** Customers billed on a schedule, newest first. Ended plans are left out. */
  recurringPlans: SquareRecurringPlanView[];
  totals: { outstandingCents: number; overdueCents: number; paidLast30DaysCents: number };
};

async function recipientsFor(
  context: SupabaseTenantContext,
  clientId: string | null,
): Promise<SquareWorkspace["recipients"]> {
  if (clientId) {
    const rows = (await assertOk(
      supabase()
        .from("contacts")
        .select("id,first_name,last_name,email")
        .eq("organization_id", context.organizationId)
        .eq("client_id", clientId)
        .is("archived_at", null)
        .not("email", "is", null)
        .order("first_name")
        .limit(500),
    )) as Row[] | null;
    return (rows ?? [])
      .filter((row) => String(row.email ?? "").includes("@"))
      .map((row) => ({
        id: String(row.id),
        name: `${row.first_name ?? ""} ${row.last_name ?? ""}`.trim(),
        email: String(row.email).trim().toLowerCase(),
      }));
  }
  // The agency bills the businesses it manages.
  const rows = (await assertOk(
    supabase()
      .from("clients")
      .select("id,business_name,email")
      .eq("organization_id", context.organizationId)
      .neq("status", "archived")
      .order("business_name")
      .limit(500),
  )) as Row[] | null;
  return (rows ?? []).map((row) => ({
    id: String(row.id),
    name: String(row.business_name ?? ""),
    email: String(row.email ?? "").trim().toLowerCase(),
  }));
}

export async function getSquareWorkspace(
  user: ChatGPTUser,
  scope: SquareScope,
): Promise<SquareWorkspace> {
  const { context, clientId, canConnect, canInvoice: invoiceRole } = await authorize(user, scope, "view");
  const runtime = getSquareRuntimeStatus();
  const connection = await connectionFor(context.organizationId, clientId);
  const visible =
    connection && connection.status !== "disconnected" ? connection : null;
  const canInvoice = invoiceRole && !isBookingOnly(visible?.scopes);
  const bookings = clientId && visible && canReadBookings(visible.scopes)
    ? await bookingSettings(visible) : null;

  const rows = ((await assertOk(
    scoped(
      supabase()
        .from("square_invoices")
        .select("*")
        .eq("organization_id", context.organizationId),
      clientId,
    )
      .order("created_at", { ascending: false })
      .limit(MAX_LISTED_INVOICES),
  )) ?? []) as Row[];

  const today = isoDay(new Date());
  const monthAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const totals = { outstandingCents: 0, overdueCents: 0, paidLast30DaysCents: 0 };
  for (const row of rows) {
    const owed = Math.max(0, Number(row.amount_cents) - Number(row.amount_paid_cents));
    if (["unpaid", "partially_paid", "scheduled", "payment_pending"].includes(row.status)) {
      totals.outstandingCents += owed;
      if (
        String(row.due_date) < today &&
        (row.status === "unpaid" || row.status === "partially_paid")
      )
        totals.overdueCents += owed;
    }
    if (row.status === "paid" && row.paid_at && Date.parse(row.paid_at) >= monthAgo)
      totals.paidLast30DaysCents += Number(row.amount_paid_cents);
  }

  return {
    scope: scope.kind,
    configured: runtime.ready,
    missingSettings: AGENCY_OWNER_ROLES.includes(context.role) ? runtime.missing : [],
    environment: runtime.environment,
    webhookReady: runtime.webhookReady,
    bookings,
    canEditServices: Boolean(bookings && canConnect && visible?.scopes?.includes("ITEMS_WRITE")),
    canConnect,
    canInvoice,
    connection: visible
      ? {
          status: String(visible.status),
          merchantName: visible.merchant_name ?? null,
          locationName: visible.location_name ?? null,
          currency: visible.currency ?? null,
          environment: String(visible.environment),
          connectedAt: visible.connected_at ?? null,
          lastError: visible.last_error ?? null,
          lastCheckedAt: visible.last_health_check_at ?? null,
        }
      : null,
    invoices: rows.map((row) => invoiceView(row, connection)),
    recipients: canInvoice ? await recipientsFor(context, clientId) : [],
    readyToInvoice:
      canInvoice && clientId && visible ? await readyToInvoiceFor(context, clientId, rows) : [],
    savedItems: canInvoice ? savedItemsFrom(rows) : [],
    lastMessage: canInvoice
      ? (rows.find((row) => row.status !== "failed" && row.message)?.message ?? null)
      : null,
    recurringPlans: canInvoice ? await recurringPlansFor(context.organizationId, clientId) : [],
    totals,
  };
}

export async function beginSquareConnect(
  user: ChatGPTUser,
  scope: SquareScope,
  purpose: "bookings" | "services" | "invoices" | "all" = "invoices",
): Promise<string> {
  const { context, clientId } = await authorize(user, scope, "connect");
  if (purpose !== "invoices" && !clientId) throw new Error("Choose a business for bookings.");
  if (!getSquareRuntimeStatus().ready)
    throw new Error("Square is not configured on BrizBuilder yet.");

  const current = await connectionFor(context.organizationId, clientId);
  if (purpose === "services" && (!isLive(current) || !canReadBookings(current.scopes)))
    throw new Error("Connect Square bookings before enabling service editing.");
  const requested = requestedSquareScopes(SQUARE_SCOPES, isLive(current) ? current.scopes : [], purpose);

  const state = `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll("-", "");
  const now = new Date();
  await assertOk(
    supabase()
      .from("square_authorization_states")
      .delete()
      .lt("expires_at", now.toISOString()),
  );
  await assertOk(
    supabase().from("square_authorization_states").insert({
      organization_id: context.organizationId,
      client_id: clientId,
      state_hash: await sha256Hex(state),
      requested_scopes: requested,
      requested_by_email: context.email,
      expires_at: new Date(now.getTime() + STATE_LIFETIME_MS).toISOString(),
    }),
  );
  return buildSquareAuthorizationUrl(state, requested);
}

/**
 * Completes the OAuth round trip. The state is single-use and bound to the
 * person who started it: the callback must arrive in that same person's
 * signed-in session, and their access is checked again before anything is
 * stored, because it may have been removed while they were at Square.
 */
export async function finishSquareConnect(
  user: ChatGPTUser,
  state: string,
  code: string,
): Promise<SquareScope> {
  if (!state || state.length < 40 || !code)
    throw new Error("Square did not return a valid connection request.");
  const now = new Date().toISOString();
  const authorization = (await assertOk(
    supabase()
      .from("square_authorization_states")
      .select("*")
      .eq("state_hash", await sha256Hex(state))
      .is("used_at", null)
      .gt("expires_at", now)
      .maybeSingle(),
  )) as Row | null;
  if (!authorization)
    throw new Error("This Square connection request expired. Start again from BrizBuilder.");

  try {
    if (
      user.email.trim().toLowerCase() !==
      String(authorization.requested_by_email).trim().toLowerCase()
    )
      throw new Error("Forbidden");

    const scope: SquareScope = authorization.client_id
      ? { kind: "client", clientId: String(authorization.client_id) }
      : { kind: "agency" };
    const { context, clientId } = await authorize(user, scope, "connect");
    if (context.organizationId !== String(authorization.organization_id))
      throw new Error("Forbidden");

    const consumed = await assertOk(
      supabase()
        .from("square_authorization_states")
        .update({ used_at: now })
        .eq("id", authorization.id)
        .is("used_at", null)
        .select("id")
        .maybeSingle(),
    );
    if (!consumed)
      throw new Error("This Square connection request was already used. Start again from BrizBuilder.");

    const tokens = await exchangeSquareCode(code);
    const profile = await getSquareMerchantProfile(tokens.accessToken);
    const requested = (authorization.requested_scopes ?? [...SQUARE_SCOPES]) as string[];
    if (profile.merchantId !== tokens.merchantId || (!clientId && canReadBookings(requested)))
      throw new Error("Square account does not match this request.");
    if (canReadBookings(requested))
      await checkSquareGrant(tokens.accessToken, profile.merchantId, requested);
    const environment = squareEnvironment();

    // One Square account, one place in BrizBuilder.
    const elsewhere = ((await assertOk(
      supabase()
        .from("square_connections")
        .select("id,organization_id,client_id")
        .eq("environment", environment)
        .eq("merchant_id", profile.merchantId)
        .is("disconnected_at", null),
    )) ?? []) as Row[];
    if (
      elsewhere.some(
        (row) =>
          row.organization_id !== context.organizationId ||
          (row.client_id ?? null) !== clientId,
      )
    )
      throw new Error(
        "This Square account is already connected somewhere else in BrizBuilder. Disconnect it there first.",
      );

    const [access, refresh] = await Promise.all([
      encryptSquareToken(tokens.accessToken, context.organizationId, clientId, "access"),
      encryptSquareToken(tokens.refreshToken, context.organizationId, clientId, "refresh"),
    ]);
    const ready = Boolean(profile.locationId && profile.currency);
    const values = {
      environment,
      merchant_id: profile.merchantId,
      merchant_name: profile.name,
      location_id: profile.locationId,
      location_name: profile.locationName,
      country: profile.country,
      currency: profile.currency,
      scopes: requested,
      access_token_ciphertext: access.ciphertext,
      access_token_iv: access.iv,
      refresh_token_ciphertext: refresh.ciphertext,
      refresh_token_iv: refresh.iv,
      access_token_expires_at: tokens.expiresAt,
      status: ready ? "connected" : "attention",
      last_error: ready
        ? null
        : "This Square account has no active location. Add one in Square, then reconnect.",
      last_health_check_at: now,
      connected_by_email: context.email,
      connected_at: now,
      disconnected_at: null,
      updated_at: now,
    };

    const existing = await connectionFor(context.organizationId, clientId);
    if (isLive(existing) && (existing.environment !== environment ||
      existing.merchant_id !== profile.merchantId ||
      existing.scopes.some((permission: string) => !requested.includes(permission))))
      throw new Error("This would replace an active account or remove access. Reconnect the same account from Payments.");
    const saved = (await assertOk(
      existing
        ? supabase()
            .from("square_connections")
            .update(values)
            .eq("id", existing.id)
            .eq("updated_at", existing.updated_at)
            .eq("organization_id", context.organizationId)
            .select("id")
            .single()
        : supabase()
            .from("square_connections")
            .insert({
              organization_id: context.organizationId,
              client_id: clientId,
              ...values,
            })
            .select("id")
            .single(),
    )) as Row;

    await writeSupabaseAuditEvent(
      context,
      "square.connected",
      "square_connection",
      String(saved.id),
      { environment, scope: scope.kind },
      clientId,
    );
    return scope;
  } finally {
    await assertOk(
      supabase().from("square_authorization_states").delete().eq("id", authorization.id),
    );
  }
}

/** Forgets a pending connect request, for when the owner cancels at Square. */
export async function cancelSquareConnect(state: string) {
  if (!state || state.length < 40) return;
  await assertOk(
    supabase()
      .from("square_authorization_states")
      .delete()
      .eq("state_hash", await sha256Hex(state)),
  );
}

export async function disconnectSquare(user: ChatGPTUser, scope: SquareScope) {
  const { context, clientId } = await authorize(user, scope, "connect");
  const connection = await connectionFor(context.organizationId, clientId);
  if (!connection || connection.status === "disconnected") return { disconnected: true };

  // Best effort: the local link is removed whether or not Square answers, so a
  // Square outage can never leave tokens behind that the owner asked to drop.
  let revoked = false;
  if (isLive(connection)) {
    try {
      const accessToken = await decryptSquareToken(
        { ciphertext: connection.access_token_ciphertext, iv: connection.access_token_iv },
        context.organizationId,
        clientId,
        "access",
      );
      revoked = await revokeSquareAccess(accessToken);
    } catch {
      revoked = false;
    }
  }

  const now = new Date().toISOString();
  await assertOk(
    supabase()
      .from("square_connections")
      .update({
        status: "disconnected",
        access_token_ciphertext: null,
        access_token_iv: null,
        refresh_token_ciphertext: null,
        refresh_token_iv: null,
        access_token_expires_at: null,
        disconnected_at: now,
        last_error: null,
        updated_at: now,
      })
      .eq("id", connection.id)
      .eq("organization_id", context.organizationId),
  );
  await writeSupabaseAuditEvent(
    context,
    "square.disconnected",
    "square_connection",
    String(connection.id),
    { revokedAtSquare: revoked },
    clientId,
  );
  return { disconnected: true, revokedAtSquare: revoked };
}

async function applySummary(row: Row, summary: SquareInvoiceSummary) {
  // Square versions only move forward; an older payload is a late delivery.
  if (
    typeof row.square_version === "number" &&
    summary.version < row.square_version
  )
    return;
  const now = new Date().toISOString();
  const wasDraft = row.status === "draft" || row.status === "failed";
  await assertOk(
    supabase()
      .from("square_invoices")
      .update({
        status: summary.status,
        square_invoice_id: summary.squareInvoiceId,
        square_version: summary.version,
        invoice_number: summary.invoiceNumber ?? row.invoice_number ?? null,
        public_url: summary.publicUrl ?? row.public_url ?? null,
        ...(summary.amountCents > 0 ? { amount_cents: summary.amountCents } : {}),
        amount_paid_cents: summary.paidCents,
        ...(summary.dueDate ? { due_date: summary.dueDate } : {}),
        sent_at:
          row.sent_at ?? (summary.status !== "draft" && wasDraft ? now : null),
        paid_at: summary.status === "paid" ? (row.paid_at ?? now) : (row.paid_at ?? null),
        canceled_at:
          summary.status === "canceled" ? (row.canceled_at ?? now) : (row.canceled_at ?? null),
        last_error: null,
        updated_at: now,
      })
      .eq("id", row.id)
      .eq("organization_id", row.organization_id),
  );
}

async function invoiceFor(
  organizationId: string,
  clientId: string | null,
  invoiceId: unknown,
): Promise<Row> {
  if (typeof invoiceId !== "string" || !/^[0-9a-f-]{36}$/i.test(invoiceId))
    throw new Error("Invoice not found.");
  const row = (await assertOk(
    scoped(
      supabase()
        .from("square_invoices")
        .select("*")
        .eq("id", invoiceId)
        .eq("organization_id", organizationId),
      clientId,
    ).maybeSingle(),
  )) as Row | null;
  if (!row) throw new Error("Invoice not found.");
  return row;
}

function requireSameAccount(row: Row, connection: Row | null): asserts connection is Row {
  if (
    !isLive(connection) ||
    row.merchant_id !== connection.merchant_id ||
    row.environment !== connection.environment
  )
    throw new Error(
      "This invoice belongs to a Square account that is no longer connected here.",
    );
}

export type InvoiceFile = { name: string; bytes: Uint8Array };

/**
 * Creates the invoice row, builds it in Square and (unless it is a draft)
 * sends it. Callers have already authorized the request and checked the
 * recipient link against the tenant; the recurring runner passes the links a
 * plan stored when it was saved, which were checked the same way.
 */
async function issueInvoice({
  organizationId,
  clientId,
  connection,
  input,
  file,
  contactId,
  billedClientId,
  createdByEmail,
  recurring,
  audit,
}: {
  organizationId: string;
  clientId: string | null;
  connection: Row;
  input: InvoiceInput;
  file: InvoiceFile | null;
  contactId: string | null;
  billedClientId: string | null;
  createdByEmail: string;
  recurring: { planId: string; period: string } | null;
  audit: (action: string, invoiceId: string, metadata: Record<string, unknown>) => Promise<void>;
}): Promise<{ invoiceId: string; status: string }> {
  const accessToken = await liveAccessToken(connection);
  const fileName = file ? safePdfName(file.name) : null;
  const row = (await assertOk(
    supabase()
      .from("square_invoices")
      .insert({
        organization_id: organizationId,
        connection_id: connection.id,
        client_id: clientId,
        billed_client_id: billedClientId,
        contact_id: contactId,
        environment: connection.environment,
        merchant_id: connection.merchant_id,
        recipient_name: input.recipientName,
        recipient_email: input.recipientEmail,
        title: input.title,
        message: input.message,
        line_items: input.lineItems,
        amount_cents: input.totalCents,
        currency: connection.currency,
        due_date: input.dueDate,
        status: "draft",
        attachment_name: fileName,
        attachment_bytes: file ? file.bytes.byteLength : null,
        created_by_email: createdByEmail,
        recurring_plan_id: recurring?.planId ?? null,
        recurring_period: recurring?.period ?? null,
      })
      .select("*")
      .single(),
  )) as Row;
  const invoiceId = String(row.id);

  let draft: SquareInvoiceSummary | null = null;
  let result: { final: SquareInvoiceSummary; orderId: string; customerId: string };
  try {
    result = await withSquare(connection, async () => {
      const customerId = await findOrCreateSquareCustomer(accessToken, {
        name: input.recipientName,
        email: input.recipientEmail,
        idempotencyKey: invoiceIdempotencyKey(invoiceId, "customer"),
      });
      const orderId = await createSquareOrder(accessToken, {
        locationId: connection.location_id,
        customerId,
        currency: connection.currency,
        lineItems: input.lineItems,
        idempotencyKey: invoiceIdempotencyKey(invoiceId, "order"),
      });
      draft = await createSquareInvoice(accessToken, {
        locationId: connection.location_id,
        orderId,
        customerId,
        title: input.title,
        message: input.message,
        dueDate: input.dueDate,
        // Bank transfer through Square invoices is offered to US sellers only.
        acceptBankTransfer: connection.country === "US",
        idempotencyKey: invoiceIdempotencyKey(invoiceId, "invoice"),
      });
      if (file && fileName)
        await attachSquareInvoicePdf(accessToken, {
          invoiceId: draft.squareInvoiceId,
          fileName,
          bytes: file.bytes,
          description: fileName,
          idempotencyKey: invoiceIdempotencyKey(invoiceId, "attachment"),
        });
      if (!input.send) return { final: draft, orderId, customerId };
      // Publishing needs the invoice's current version; read it back rather
      // than assume the attachment left it unchanged.
      const current = file
        ? await getSquareInvoice(accessToken, draft.squareInvoiceId)
        : draft;
      const final = await publishSquareInvoice(
        accessToken,
        current.squareInvoiceId,
        current.version,
        invoiceIdempotencyKey(invoiceId, "publish"),
      );
      return { final, orderId, customerId };
    });
  } catch (error) {
    // Square did not finish. Remove the half-built draft so the seller is not
    // left with one they did not ask for. If Square will not delete it -- for
    // instance because a publish that timed out actually went through -- keep
    // its id, so Refresh status can find out what really happened.
    const created = draft as SquareInvoiceSummary | null;
    let leftInSquare = false;
    if (created) {
      try {
        await deleteSquareInvoice(accessToken, created.squareInvoiceId, created.version);
      } catch {
        leftInSquare = true;
      }
    }
    const message = friendly(error);
    await assertOk(
      supabase()
        .from("square_invoices")
        .update({
          status: "failed",
          last_error: message.slice(0, 500),
          ...(leftInSquare && created
            ? { square_invoice_id: created.squareInvoiceId, square_version: created.version }
            : {}),
          updated_at: new Date().toISOString(),
        })
        .eq("id", invoiceId)
        .eq("organization_id", organizationId),
    );
    throw new Error(message);
  }

  // Square has the invoice now. Bookkeeping errors from here on must not be
  // mistaken for a failed send, so they are outside the cleanup above.
  await assertOk(
    supabase()
      .from("square_invoices")
      .update({
        square_order_id: result.orderId,
        square_customer_id: result.customerId,
      })
      .eq("id", invoiceId)
      .eq("organization_id", organizationId),
  );
  await applySummary(row, result.final);
  await audit(
    input.send ? "square.invoice.sent" : "square.invoice.drafted",
    invoiceId,
    {
      amountCents: input.totalCents,
      currency: connection.currency,
      attachment: Boolean(file),
      ...(recurring ? { recurringPlanId: recurring.planId } : {}),
    },
  );
  return { invoiceId, status: result.final.status };
}

export async function createSquareInvoiceForScope(
  user: ChatGPTUser,
  scope: SquareScope,
  rawInput: unknown,
  file: InvoiceFile | null,
): Promise<{ invoiceId: string; status: string }> {
  const { context, clientId } = await authorize(user, scope, "invoice");
  const input = normalizeInvoiceInput(rawInput);
  if (file && !isPdf(file.bytes))
    throw new Error("The attachment must be a PDF file.");

  const connection = await connectionFor(context.organizationId, clientId);
  if (!isLive(connection)) throw new Error("Connect Square first.");
  if (!connection.location_id || !connection.currency)
    throw new Error(
      "This Square account has no active location. Add one in Square, then reconnect.",
    );
  // Square's sandbox accepts at most 1 KB of attachments per invoice, which no
  // real contract fits. Refuse before anything is created rather than leave a
  // half-built invoice behind.
  if (file && connection.environment === "sandbox" && file.bytes.byteLength > SANDBOX_ATTACHMENT_LIMIT_BYTES)
    throw new Error(
      "Square's test mode only accepts attachments up to 1 KB. Send this without the PDF while testing; attachments work once Square is in live mode.",
    );

  // The recipient link is checked against the tenant rather than trusted.
  let contactId: string | null = null;
  let billedClientId: string | null = null;
  if (input.recipientId) {
    if (clientId) {
      const contact = await assertOk(
        supabase()
          .from("contacts")
          .select("id")
          .eq("id", input.recipientId)
          .eq("organization_id", context.organizationId)
          .eq("client_id", clientId)
          .maybeSingle(),
      );
      contactId = contact ? input.recipientId : null;
    } else {
      const billed = await assertOk(
        supabase()
          .from("clients")
          .select("id")
          .eq("id", input.recipientId)
          .eq("organization_id", context.organizationId)
          .maybeSingle(),
      );
      billedClientId = billed ? input.recipientId : null;
    }
  }

  return issueInvoice({
    organizationId: context.organizationId,
    clientId,
    connection,
    input,
    file,
    contactId,
    billedClientId,
    createdByEmail: context.email,
    recurring: null,
    audit: (action, invoiceId, metadata) =>
      writeSupabaseAuditEvent(context, action, "square_invoice", invoiceId, metadata, clientId),
  });
}

export async function sendSquareInvoice(
  user: ChatGPTUser,
  scope: SquareScope,
  invoiceId: unknown,
) {
  const { context, clientId } = await authorize(user, scope, "invoice");
  const row = await invoiceFor(context.organizationId, clientId, invoiceId);
  if (row.status !== "draft" || !row.square_invoice_id)
    throw new Error("Only a draft can be sent.");
  const connection = await connectionFor(context.organizationId, clientId);
  requireSameAccount(row, connection);
  const accessToken = await liveAccessToken(connection);
  try {
    const published = await withSquare(connection, async () => {
      const current = await getSquareInvoice(accessToken, row.square_invoice_id);
      if (current.status !== "draft") return current;
      return publishSquareInvoice(
        accessToken,
        current.squareInvoiceId,
        current.version,
        invoiceIdempotencyKey(String(row.id), `publish:${current.version}`),
      );
    });
    await applySummary(row, published);
    await writeSupabaseAuditEvent(
      context,
      "square.invoice.sent",
      "square_invoice",
      String(row.id),
      {},
      clientId,
    );
    return { status: published.status };
  } catch (error) {
    throw new Error(friendly(error));
  }
}

export async function cancelSquareInvoiceForScope(
  user: ChatGPTUser,
  scope: SquareScope,
  invoiceId: unknown,
) {
  const { context, clientId } = await authorize(user, scope, "invoice");
  const row = await invoiceFor(context.organizationId, clientId, invoiceId);
  if (!["unpaid", "scheduled", "partially_paid"].includes(row.status) || !row.square_invoice_id)
    throw new Error("Only a sent invoice that is not fully paid can be canceled.");
  const connection = await connectionFor(context.organizationId, clientId);
  requireSameAccount(row, connection);
  const accessToken = await liveAccessToken(connection);
  try {
    const canceled = await withSquare(connection, async () => {
      const current = await getSquareInvoice(accessToken, row.square_invoice_id);
      if (!["unpaid", "scheduled", "partially_paid"].includes(current.status))
        return current;
      return cancelSquareInvoice(accessToken, current.squareInvoiceId, current.version);
    });
    await applySummary(row, canceled);
    await writeSupabaseAuditEvent(
      context,
      "square.invoice.canceled",
      "square_invoice",
      String(row.id),
      {},
      clientId,
    );
    return { status: canceled.status };
  } catch (error) {
    throw new Error(friendly(error));
  }
}

export async function deleteSquareInvoiceForScope(
  user: ChatGPTUser,
  scope: SquareScope,
  invoiceId: unknown,
) {
  const { context, clientId } = await authorize(user, scope, "invoice");
  const row = await invoiceFor(context.organizationId, clientId, invoiceId);
  if (row.status !== "draft" && row.status !== "failed")
    throw new Error("Only a draft can be deleted. Cancel a sent invoice instead.");

  // A "failed" row that still carries a Square id may have gone out after all,
  // so Square is asked before anything is forgotten here.
  if (row.square_invoice_id) {
    const connection = await connectionFor(context.organizationId, clientId);
    requireSameAccount(row, connection);
    const accessToken = await liveAccessToken(connection);
    try {
      await withSquare(connection, async () => {
        const current = await getSquareInvoice(accessToken, row.square_invoice_id);
        if (current.status !== "draft")
          throw new SquareApiError(
            "This invoice has already been sent from Square. Refresh to see its status.",
            409,
            null,
          );
        await deleteSquareInvoice(accessToken, current.squareInvoiceId, current.version);
      });
    } catch (error) {
      // A draft already gone from Square is safe to forget here too.
      if (!(error instanceof SquareApiError && error.status === 404))
        throw new Error(friendly(error));
    }
  }

  await assertOk(
    supabase()
      .from("square_invoices")
      .delete()
      .eq("id", row.id)
      .eq("organization_id", context.organizationId),
  );
  await writeSupabaseAuditEvent(
    context,
    "square.invoice.deleted",
    "square_invoice",
    String(row.id),
    {},
    clientId,
  );
  return { deleted: true };
}

/**
 * Asks Square for the current state of invoices that can still change. This is
 * what keeps payment status right when webhooks are not set up, and it is safe
 * to run alongside them: Square's version number decides which state wins.
 */
export async function syncSquareInvoices(user: ChatGPTUser, scope: SquareScope) {
  const { context, clientId } = await authorize(user, scope, "invoice");
  const connection = await connectionFor(context.organizationId, clientId);
  if (!isLive(connection)) throw new Error("Connect Square first.");
  const accessToken = await liveAccessToken(connection);

  const rows = ((await assertOk(
    scoped(
      supabase()
        .from("square_invoices")
        .select("*")
        .eq("organization_id", context.organizationId),
      clientId,
    )
      .eq("merchant_id", connection.merchant_id)
      .eq("environment", connection.environment)
      // "paid" catches refunds; "failed" with a Square id is a send whose
      // outcome was unknown when it was recorded.
      .in("status", [...SQUARE_OPEN_STATUSES, "paid", "failed"])
      .not("square_invoice_id", "is", null)
      .order("updated_at", { ascending: true })
      .limit(MAX_SYNCED_INVOICES),
  )) ?? []) as Row[];

  let updated = 0;
  try {
    await withSquare(connection, async () => {
      for (const row of rows) {
        try {
          const current = await getSquareInvoice(accessToken, row.square_invoice_id);
          await applySummary(row, current);
          updated += 1;
        } catch (error) {
          if (error instanceof SquareApiError && error.status === 404) {
            // Deleted inside Square.
            await assertOk(
              supabase()
                .from("square_invoices")
                .delete()
                .eq("id", row.id)
                .eq("organization_id", context.organizationId)
                .eq("status", "draft"),
            );
            continue;
          }
          throw error;
        }
      }
    });
  } catch (error) {
    throw new Error(friendly(error));
  }

  const now = new Date().toISOString();
  await assertOk(
    supabase()
      .from("square_connections")
      .update({
        status: connection.location_id ? "connected" : "attention",
        ...(connection.location_id ? { last_error: null } : {}),
        last_health_check_at: now,
        updated_at: now,
      })
      .eq("id", connection.id)
      .eq("organization_id", context.organizationId),
  );
  return { checked: rows.length, updated };
}

/**
 * Applies a webhook whose signature has already been verified. Square retries
 * deliveries, so each event id is claimed once; the tenant is found from the
 * stored invoice or connection, never from anything in the request.
 */
export async function handleSquareWebhook(event: SquareWebhookEvent) {
  const environment = squareEnvironment();
  if (event.bookingId) {
    // Inserting one durable job also claims the receipt, atomically.
    const queued = await assertOk(supabase().rpc("enqueue_square_booking", {
      p_environment: environment, p_merchant: event.merchantId,
      p_event: event.eventId, p_booking: event.bookingId,
    }));
    return { bookingQueued: Boolean(queued) };
  }
  const claimed = await assertOk(
    supabase().rpc("claim_provider_webhook_event", {
      p_provider: "square",
      p_event_id: event.eventId,
      p_event_type: event.type,
      p_external_account_id: event.merchantId,
      p_livemode: environment === "production",
    }),
  );
  if (!claimed) return { duplicate: true };

  try {
    let handled = false;
    const now = new Date().toISOString();

    if (event.type === "oauth.authorization.revoked") {
      await assertOk(
        supabase()
          .from("square_connections")
          .update({
            status: "revoked",
            access_token_ciphertext: null,
            access_token_iv: null,
            refresh_token_ciphertext: null,
            refresh_token_iv: null,
            access_token_expires_at: null,
            disconnected_at: now,
            last_error: "BrizBuilder's access was removed from inside Square.",
            updated_at: now,
          })
          .eq("environment", environment)
          .eq("merchant_id", event.merchantId)
          .is("disconnected_at", null),
      );
      handled = true;
    } else if (event.type === "invoice.deleted" && event.deletedInvoiceId) {
      await assertOk(
        supabase()
          .from("square_invoices")
          .delete()
          .eq("square_invoice_id", event.deletedInvoiceId)
          .eq("merchant_id", event.merchantId)
          .eq("environment", environment)
          .eq("status", "draft"),
      );
      handled = true;
    } else if (event.invoice) {
      const row = (await assertOk(
        supabase()
          .from("square_invoices")
          .select("*")
          .eq("square_invoice_id", event.invoice.squareInvoiceId)
          .eq("merchant_id", event.merchantId)
          .eq("environment", environment)
          .maybeSingle(),
      )) as Row | null;
      // Invoices made directly in Square are not BrizBuilder's to track.
      if (row) {
        await applySummary(row, event.invoice);
        handled = true;
      }
    }

    await assertOk(
      supabase()
        .from("provider_webhook_events")
        .update({
          status: handled ? "processed" : "ignored",
          processed_at: now,
          last_error: null,
          updated_at: now,
        })
        .eq("provider", "square")
        .eq("event_id", event.eventId),
    );
    return { processed: handled };
  } catch (error) {
    await assertOk(
      supabase()
        .from("provider_webhook_events")
        .update({
          status: "failed",
          last_error: "Square webhook processing failed.",
          updated_at: new Date().toISOString(),
        })
        .eq("provider", "square")
        .eq("event_id", event.eventId),
    );
    throw error;
  }
}

export async function getSquareBookingContact(
  user: ChatGPTUser, scope: SquareScope, appointmentId: unknown,
) {
  const { context, clientId } = await authorize(user, scope, "view");
  if (!clientId) throw new Error("Forbidden");
  const connection = await connectionFor(context.organizationId, clientId);
  if (!isLive(connection) || !canReadBookings(connection.scopes)) throw new Error("Forbidden");
  if (connection.booking_paused) throw new Error("Square booking sync is paused.");
  try {
    return await readBookingContact(connection, appointmentId, liveAccessToken);
  } catch {
    throw new Error("Could not read contact details from Square. Check the connection and try again.");
  }
}

export async function squareServicesForScope(
  user: ChatGPTUser, scope: SquareScope, request:
    | { mode: "list"; search: string; cursor: string }
    | { mode: "save"; input: Record<string, unknown> },
) {
  const { context, clientId } = await authorize(user, scope, request.mode === "save" ? "connect" : "view");
  if (!clientId) throw new Error("Forbidden");
  const connection = await connectionFor(context.organizationId, clientId);
  if (!isLive(connection) || !canReadBookings(connection.scopes) || !connection.scopes.includes("ITEMS_READ") ||
      !connection.booking_location_id || !connection.booking_since ||
      (request.mode === "save" && !connection.scopes.includes("ITEMS_WRITE"))) throw new Error("Forbidden");
  const location = connection.booking_location_id;
  try {
    const token = await liveAccessToken(connection);
    if (request.mode === "list")
      return await listSquareServices(token, location, request.cursor, request.search.trim().slice(0, 255));
    const service = await saveSquareService(token, location, request.input);
    await writeSupabaseAuditEvent(context, "square.service.updated", "square_connection",
      String(connection.id), { serviceId: service.id }, clientId);
    return { service };
  } catch (error) {
    if (error instanceof SquareApiError) {
      if (error.unauthorized || error.status === 403)
        throw new Error("Reconnect Square and check catalog permissions.");
      throw new Error("Square could not complete the request. Reload services and check the details.");
    }
    throw error;
  }
}

export async function manageSquareBookings(
  user: ChatGPTUser, scope: SquareScope, input: Record<string, unknown>,
) {
  const { context, clientId } = await authorize(user, scope, "connect");
  if (!clientId) throw new Error("Choose a business first.");
  const connection = await connectionFor(context.organizationId, clientId);
  if (!isLive(connection) || !canReadBookings(connection.scopes))
    throw new Error("Connect Square appointments first.");
  const result = await configureBookings(connection, input, liveAccessToken).catch(error => {
    if (error instanceof SquareApiError) {
      if (error.unauthorized || error.status === 403)
        throw new Error("Reconnect Square and check appointment access for this account.");
      throw new Error("Square could not check this location. Try again shortly.");
    }
    throw error;
  });
  if (result.changed) await writeSupabaseAuditEvent(context, "square.bookings." + result.changed,
    "square_connection", String(connection.id), {}, clientId);
  return result;
}

export async function runSquareBookingSync(reconcile = false) {
  if (!getSquareRuntimeStatus().ready) return;
  try {
    if (reconcile) await scanBookingWindows(liveAccessToken);
  } finally {
    await drainBookingQueue(liveAccessToken);
  }
}

// ---- Recurring plans ------------------------------------------------------
//
// A plan is a saved invoice plus a schedule. People manage plans through the
// same authorize() gate as invoices; the Worker cron then sends each billing
// period's invoice through issueInvoice() with no signed-in user, using only
// what the plan stored when an authorized person saved it.

const MAX_PLANS_PER_SWEEP = 25;
const RECURRING_ACTOR = "Recurring billing";

async function recurringPlansFor(organizationId: string, clientId: string | null) {
  const rows = ((await assertOk(
    scoped(
      supabase()
        .from("square_recurring_plans")
        .select("*")
        .eq("organization_id", organizationId),
      clientId,
    )
      .neq("status", "ended")
      .order("created_at", { ascending: false })
      .limit(200),
  )) ?? []) as Row[];
  return rows.map(recurringPlanView);
}

async function planFor(organizationId: string, clientId: string | null, planId: unknown) {
  if (typeof planId !== "string" || !/^[0-9a-f-]{36}$/i.test(planId))
    throw new Error("That recurring plan was not found.");
  const row = (await assertOk(
    scoped(
      supabase()
        .from("square_recurring_plans")
        .select("*")
        .eq("id", planId)
        .eq("organization_id", organizationId),
      clientId,
    ).maybeSingle(),
  )) as Row | null;
  if (!row) throw new Error("That recurring plan was not found.");
  return row;
}

/** A recipient picked in the browser, re-checked against the tenant. */
async function checkedRecipient(
  organizationId: string,
  clientId: string | null,
  recipientId: string | null,
): Promise<{ contactId: string | null; billedClientId: string | null }> {
  if (!recipientId) return { contactId: null, billedClientId: null };
  if (clientId) {
    const contact = await assertOk(
      supabase()
        .from("contacts")
        .select("id")
        .eq("id", recipientId)
        .eq("organization_id", organizationId)
        .eq("client_id", clientId)
        .maybeSingle(),
    );
    return { contactId: contact ? recipientId : null, billedClientId: null };
  }
  const billed = await assertOk(
    supabase()
      .from("clients")
      .select("id")
      .eq("id", recipientId)
      .eq("organization_id", organizationId)
      .maybeSingle(),
  );
  return { contactId: null, billedClientId: billed ? recipientId : null };
}

function planFields(input: ReturnType<typeof normalizeRecurringInput>) {
  return {
    recipient_name: input.recipientName,
    recipient_email: input.recipientEmail,
    title: input.title,
    message: input.message,
    line_items: input.lineItems,
    amount_cents: input.totalCents,
    frequency: input.frequency,
    anchor_day: input.anchorDay,
    due_in_days: input.dueInDays,
    end_after_count: input.endAfterCount,
    next_run_on: input.startDate,
  };
}

export async function createRecurringPlan(user: ChatGPTUser, scope: SquareScope, raw: unknown) {
  const { context, clientId } = await authorize(user, scope, "invoice");
  const input = normalizeRecurringInput(raw);
  const connection = await connectionFor(context.organizationId, clientId);
  if (!isLive(connection)) throw new Error("Connect Square first.");
  const links = await checkedRecipient(context.organizationId, clientId, input.recipientId);
  const row = (await assertOk(
    supabase()
      .from("square_recurring_plans")
      .insert({
        organization_id: context.organizationId,
        client_id: clientId,
        billed_client_id: links.billedClientId,
        contact_id: links.contactId,
        ...planFields(input),
        status: "active",
        created_by_email: context.email,
      })
      .select("*")
      .single(),
  )) as Row;
  await writeSupabaseAuditEvent(
    context,
    "square.recurring.created",
    "square_recurring_plan",
    String(row.id),
    { amountCents: input.totalCents, frequency: input.frequency, startDate: input.startDate },
    clientId,
  );
  // A plan that starts today sends its first invoice now, so the person who
  // set it up sees it go out rather than waiting for the next cron tick.
  const now = new Date();
  if (input.startDate <= isoDay(now)) {
    const outcome = await runPlan(row, now);
    if (outcome === "failed") {
      const fresh = await planFor(context.organizationId, clientId, row.id);
      throw new Error(
        `The plan is saved, but the first invoice did not send: ${fresh.last_error ?? "Square did not accept it."}`,
      );
    }
  }
  return { planId: String(row.id) };
}

export async function updateRecurringPlan(
  user: ChatGPTUser,
  scope: SquareScope,
  planId: unknown,
  raw: unknown,
) {
  const { context, clientId } = await authorize(user, scope, "invoice");
  const plan = await planFor(context.organizationId, clientId, planId);
  if (plan.status === "ended") throw new Error("This plan has ended. Start a new one instead.");
  const input = normalizeRecurringInput(raw);
  const links = await checkedRecipient(context.organizationId, clientId, input.recipientId);
  if (input.endAfterCount !== null && input.endAfterCount <= Number(plan.invoices_created))
    throw new Error(
      `This plan has already billed ${plan.invoices_created} times. Choose a higher number, or leave it open.`,
    );
  await assertOk(
    supabase()
      .from("square_recurring_plans")
      .update({
        ...planFields(input),
        billed_client_id: links.billedClientId,
        contact_id: links.contactId,
        last_error: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", plan.id)
      .eq("organization_id", context.organizationId),
  );
  await writeSupabaseAuditEvent(
    context,
    "square.recurring.updated",
    "square_recurring_plan",
    String(plan.id),
    { amountCents: input.totalCents, frequency: input.frequency, nextRunOn: input.startDate },
    clientId,
  );
  return { planId: String(plan.id) };
}

export async function setRecurringPlanStatus(
  user: ChatGPTUser,
  scope: SquareScope,
  planId: unknown,
  change: unknown,
) {
  const { context, clientId } = await authorize(user, scope, "invoice");
  const plan = await planFor(context.organizationId, clientId, planId);
  const today = isoDay(new Date());
  let update: Row;
  if (change === "pause" && plan.status === "active") update = { status: "paused" };
  else if (change === "resume" && plan.status === "paused") {
    // Billing days that passed while paused are skipped, not billed late.
    const next = String(plan.next_run_on);
    update = {
      status: "active",
      next_run_on:
        next < today
          ? nextRecurringDayAfter(next, today, plan.frequency, Number(plan.anchor_day))
          : next,
    };
  } else if (change === "end" && plan.status !== "ended")
    update = { status: "ended", next_run_on: null };
  else throw new Error("That change does not apply to this plan.");
  await assertOk(
    supabase()
      .from("square_recurring_plans")
      .update({ ...update, updated_at: new Date().toISOString() })
      .eq("id", plan.id)
      .eq("organization_id", context.organizationId),
  );
  await writeSupabaseAuditEvent(
    context,
    `square.recurring.${change}`,
    "square_recurring_plan",
    String(plan.id),
    {},
    clientId,
  );
  return { status: update.status };
}

/**
 * Sends one billing period's invoice for a plan. The period is claimed first
 * by moving next_run_on forward only if it still holds the period being billed,
 * so two overlapping runs cannot both send it (the unique index on
 * square_invoices(recurring_plan_id, recurring_period) is the backstop).
 */
async function runPlan(plan: Row, now: Date): Promise<"sent" | "skipped" | "failed"> {
  const organizationId = String(plan.organization_id);
  const clientId: string | null = plan.client_id ?? null;
  const today = isoDay(now);
  const period = String(plan.next_run_on);

  const connection = await connectionFor(organizationId, clientId);
  if (!isLive(connection) || isBookingOnly(connection.scopes) || !connection.location_id || !connection.currency) {
    // Not claimed: the period stays due and is billed once Square is back.
    const message = "Square is not connected, so this plan is waiting. Reconnect Square and the invoice goes out within 15 minutes.";
    if (plan.last_error !== message)
      await assertOk(
        supabase()
          .from("square_recurring_plans")
          .update({ last_error: message, updated_at: now.toISOString() })
          .eq("id", plan.id),
      );
    return "skipped";
  }

  const billed = Number(plan.invoices_created ?? 0) + 1;
  const finished = plan.end_after_count !== null && billed >= Number(plan.end_after_count);
  const claimed = (await assertOk(
    supabase()
      .from("square_recurring_plans")
      .update({
        status: finished ? "ended" : "active",
        next_run_on: finished
          ? null
          : nextRecurringDayAfter(period, today, plan.frequency, Number(plan.anchor_day)),
        invoices_created: billed,
        last_run_at: now.toISOString(),
        updated_at: now.toISOString(),
      })
      .eq("id", plan.id)
      .eq("status", "active")
      .eq("next_run_on", period)
      .select("id"),
  )) as Row[] | null;
  if (!claimed?.length) return "skipped";

  const lineItems = storedLineItems(plan.line_items);
  const input: InvoiceInput = {
    recipientName: String(plan.recipient_name),
    recipientEmail: String(plan.recipient_email),
    recipientId: plan.contact_id ?? plan.billed_client_id ?? null,
    title: String(plan.title),
    message: plan.message ?? null,
    dueDate: addDays(today, Number(plan.due_in_days)),
    lineItems,
    totalCents: lineItems.reduce((sum, item) => sum + item.quantity * item.unitCents, 0),
    send: true,
  };
  try {
    const result = await issueInvoice({
      organizationId,
      clientId,
      connection,
      input,
      file: null,
      contactId: plan.contact_id ?? null,
      billedClientId: plan.billed_client_id ?? null,
      createdByEmail: String(plan.created_by_email),
      recurring: { planId: String(plan.id), period },
      audit: async (action, invoiceId, metadata) => {
        await assertOk(
          supabase().from("audit_events").insert({
            organization_id: organizationId,
            client_id: clientId,
            actor_email: RECURRING_ACTOR,
            action,
            record_type: "square_invoice",
            record_id: invoiceId,
            metadata,
          }),
        );
      },
    });
    await assertOk(
      supabase()
        .from("square_recurring_plans")
        .update({ last_invoice_id: result.invoiceId, last_error: null })
        .eq("id", plan.id),
    );
    return "sent";
  } catch (error) {
    await assertOk(
      supabase()
        .from("square_recurring_plans")
        .update({
          last_error: `The ${period} invoice was not sent: ${friendly(error)}`.slice(0, 500),
        })
        .eq("id", plan.id),
    );
    return "failed";
  }
}

/** Called by the Worker cron. Sends every plan whose billing day has arrived. */
export async function runRecurringSquareBilling(now = new Date()) {
  if (!getSquareRuntimeStatus().ready) return { sent: 0, failed: 0 };
  const due = ((await assertOk(
    supabase()
      .from("square_recurring_plans")
      .select("*")
      .eq("status", "active")
      .lte("next_run_on", isoDay(now))
      .order("next_run_on")
      .limit(MAX_PLANS_PER_SWEEP),
  )) ?? []) as Row[];
  let sent = 0;
  let failed = 0;
  // One at a time: a business's plans share one Square account and its limits.
  for (const plan of due) {
    if (!isRecurringDue(String(plan.next_run_on), now)) continue;
    try {
      const outcome = await runPlan(plan, now);
      if (outcome === "sent") sent += 1;
      if (outcome === "failed") failed += 1;
    } catch {
      failed += 1;
    }
  }
  return { sent, failed };
}
