import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  answeredFromCallStatus,
  callNeedsFollowUp,
  isAnsweredCall,
  isMissedCall,
} from "../lib/call-attention.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const migration = read("supabase/migrations/20260904000000_unified_calls.sql");
const twilioReconciliation = read(
  "supabase/migrations/20260906010000_twilio_number_reconciliation.sql",
);
const app = read("app/CrmApp.tsx");
const resolver = read("lib/outbound-calls.ts");
const adapters = read("lib/call-provider-adapters.ts");
const leads = read("app/crm/LeadsViews.tsx");
const calls = read("app/crm/CallsView.tsx");
const twilioHooks = read("lib/twilio-webhooks.ts");

function call(overrides = {}) {
  return {
    id: "call-1",
    clientId: "client-a",
    contactId: "contact-a",
    leadId: "lead-a",
    provider: "callrail",
    providerConnectionId: "connection-a",
    providerCallId: "provider-call-1",
    businessPhoneNumberId: "number-a",
    status: "no-answer",
    callrailCallId: "provider-call-1",
    direction: "inbound",
    answered: false,
    durationSeconds: 0,
    startedAt: "2026-09-01T12:00:00.000Z",
    endedAt: "2026-09-01T12:00:05.000Z",
    trackingPhoneNumber: "+19035559001",
    businessPhoneNumber: "+19035559001",
    customerPhone: "+19035551111",
    customerName: "Customer",
    source: null,
    sourceName: null,
    medium: null,
    campaign: null,
    classification: null,
    callSummary: null,
    transcript: null,
    recordingAvailable: false,
    recordingDurationSeconds: null,
    ingestStatus: null,
    transcriptStatus: "pending",
    appointmentStatus: null,
    handledAt: null,
    handledByCallId: null,
    ...overrides,
  };
}

test("client CRM navigation keeps the requested tabs in order", () => {
  const start = app.indexOf("const clientNavigation:");
  const nav = app.slice(start, app.indexOf("\n];", start));
  const labels = [...nav.matchAll(/label: "([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(labels, [
    "Onboarding",
    "Dashboard",
    "Leads",
    "Pipeline",
    "Calls",
    "Calendar",
    "Ads",
    "Social",
    "Connections",
    "Payments",
  ]);
});

test("agency CRM navigation retains unified Calls", () => {
  const start = app.indexOf("const agencyNavigation:");
  const nav = app.slice(start, app.indexOf("\n];", start));
  assert.match(nav, /id: "calls", label: "Calls", icon: <PhoneCall \/>/);
});

test("provider calls project into one tenant-keyed call ledger", () => {
  assert.match(migration, /create table if not exists public\.phone_numbers/);
  assert.match(migration, /unique \(organization_id, client_id, provider, normalized_phone_number\)/);
  assert.match(migration, /phone_calls_tenant_provider_call_uidx/);
  assert.match(migration, /sync_callrail_call_to_phone_calls/);
  assert.match(migration, /find_or_create_phone_contact/);
  assert.match(migration, /find_or_create_phone_lead/);
});

test("Twilio reconciliation links only genuine connections and unambiguous numbers", () => {
  assert.match(twilioReconciliation, /connection\.status = 'connected'/);
  assert.match(twilioReconciliation, /connection\.disconnected_at is null/);
  assert.match(
    twilioReconciliation,
    /connection\.external_account_id = (new|config)\.provider_account_sid/,
  );
  assert.match(twilioReconciliation, /number\.organization_id = call\.organization_id/);
  assert.match(twilioReconciliation, /number\.client_id = call\.client_id/);
  assert.match(twilioReconciliation, /number\.provider = 'twilio'/);
  assert.match(twilioReconciliation, /number\.is_active = true/);
  assert.match(twilioReconciliation, /having count\(\*\) = 1/);
  assert.doesNotMatch(twilioReconciliation, /callrail/i);
});

test("a retried Twilio event reuses the call's existing lead", () => {
  const helper = twilioHooks.slice(
    twilioHooks.indexOf("async function contactAndLeadForCall"),
    twilioHooks.indexOf("async function conversationFor"),
  );
  assert.match(helper, /\.eq\("organization_id", String\(config\.organization_id\)\)/);
  assert.match(helper, /\.eq\("client_id", String\(config\.client_id\)\)/);
  assert.match(helper, /\.eq\("provider_call_sid", callSid\)/);
  assert.match(helper, /existing\.data\?\.contact_id && existing\.data\.lead_id/);
  assert.match(helper, /leadId: String\(existing\.data\.lead_id\)/);
});

test("callback resolver takes a call id and scopes every route to its tenant", () => {
  assert.match(resolver, /callId: string/);
  assert.doesNotMatch(resolver, /input\.provider/);
  assert.doesNotMatch(resolver, /input\.fromNumber/);
  assert.match(resolver, /\.eq\("organization_id", input\.organizationId\)/);
  assert.match(resolver, /allowedClientIds\.includes\(clientId\)/);
  assert.match(resolver, /recentInbound[\s\S]*last_inbound_phone_number_id[\s\S]*campaignNumber[\s\S]*is_default/);
});

test("providers implement one outbound adapter contract", () => {
  assert.match(adapters, /export type CallProviderAdapter/);
  assert.match(adapters, /const callRailAdapter: CallProviderAdapter/);
  assert.match(adapters, /const twilioAdapter: CallProviderAdapter/);
  assert.match(resolver, /callProviderAdapter\(provider\)\.placeOutbound/);
  assert.doesNotMatch(resolver, /if \(provider ===/);
});

test("Leads and Calls render the same transcript component", () => {
  assert.match(leads, /<CallTranscriptCard/);
  assert.match(calls, /<CallTranscriptCard/);
});

test("missed calls stop needing attention after a successful later call", () => {
  const missed = call();
  assert.equal(callNeedsFollowUp(missed, [missed]), true);
  assert.equal(
    callNeedsFollowUp(missed, [
      missed,
      call({
        id: "call-2",
        direction: "outbound",
        answered: true,
        status: "completed",
        startedAt: "2026-09-01T13:00:00.000Z",
      }),
    ]),
    false,
  );
  assert.equal(callNeedsFollowUp(call({ handledAt: "2026-09-01T13:00:00.000Z" }), []), false);
});

test("a stored 'missed' status counts as missed when answered is not recorded", () => {
  assert.equal(answeredFromCallStatus("missed"), false);
  assert.equal(answeredFromCallStatus("Missed_Call"), false);
  for (const status of ["no-answer", "busy", "failed", "canceled", "cancelled"]) {
    assert.equal(answeredFromCallStatus(status), false, status);
  }
  for (const status of ["completed", "in-progress", "answered"]) {
    assert.equal(answeredFromCallStatus(status), true, status);
  }
  assert.equal(answeredFromCallStatus("ringing"), null);
  assert.equal(answeredFromCallStatus(null), null);
});

test("Calls summary and table agree for the production status mix", () => {
  // 5 completed + answered, 3 "missed" with no answered flag, 1 no-answer + false.
  const rows = [
    ...Array.from({ length: 5 }, () => ({ status: "completed", answered: true })),
    ...Array.from({ length: 3 }, () => ({ status: "missed", answered: null })),
    { status: "no-answer", answered: false },
  ].map((row, index) =>
    call({
      id: `call-${index}`,
      status: row.status,
      answered: typeof row.answered === "boolean" ? row.answered : answeredFromCallStatus(row.status),
    }),
  );
  assert.equal(rows.filter(isMissedCall).length, 4);
  assert.equal(rows.filter(isAnsweredCall).length, 5);
  assert.equal(rows.filter((row) => !isMissedCall(row) && !isAnsweredCall(row)).length, 0);
});

test("the unified call mapper uses the shared status vocabulary", () => {
  const source = read("db/supabase-crm.ts");
  const mapper = source.slice(
    source.indexOf("function mapUnifiedCall"),
    source.indexOf("function mapConversation"),
  );
  assert.match(mapper, /answeredFromCallStatus\(status\)/);
  assert.doesNotMatch(mapper, /\["no-answer"/);
});

test("the Calls browser action never submits provider or business number", () => {
  assert.match(calls, /action: "place_outbound_call", callId: call\.id/);
  assert.doesNotMatch(calls, /action: "place_outbound_call"[\s\S]{0,100}(provider|fromNumber)/);
});
