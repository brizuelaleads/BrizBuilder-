import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import {
  applyStepAction, beginStep, clientSteps, normalizeMetaBusinessId, normalizeStack, progress, readChoices, stepStatus,
} from "../lib/onboarding-core.ts";
import { clearReturn, returnsToOnboarding, withReturn } from "../lib/connect-return.ts";
import { requestedSquareScopes, canReadBookings } from "../lib/square-bookings.ts";

const stub = (code) => ({ shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(code) });
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "./supabase-crm")
      return stub(
        "export const getSupabaseTenantContext = async user => user;" +
        "export const supabaseRoleHasPermission = (ctx) => ['LB_OWNER','LB_ADMIN'].includes(ctx.role);" +
        "export async function requireSupabaseClientAccess(ctx,id){ const ids = ctx.clientId ? [ctx.clientId] : ctx.accessibleClientIds; if(ids && !ids.includes(id)) throw Error('Forbidden') }" +
        "export async function writeSupabaseAuditEvent(...args){ globalThis.onboardingAudit.push(args) }");
    if (specifier === "../lib/supabase/server")
      return stub("export const getSupabaseAdminClient = () => globalThis.onboardingDb");
    if (specifier === "../lib/square") return stub("export const squareEnvironment = () => 'production'");
    try { return next(specifier, context); } catch (error) {
      if (!specifier.startsWith(".")) throw error;
      return next(specifier + ".ts", context);
    }
  },
});
const { changeOnboarding, getOnboarding } = await import("../db/supabase-onboarding.ts");

// Just enough of the query builder to run the real module against real rows.
function fakeDatabase(tables) {
  return {
    from(name) {
      const rows = (tables[name] ??= []);
      const filters = [];
      let mode = "read", payload, single = null;
      const settle = () => {
        const hit = rows.filter((row) => filters.every((filter) => filter(row)));
        if (mode === "insert") {
          if (name === "client_onboardings" && rows.some((row) => row.client_id === payload.client_id && !row.finished_at))
            return { data: null, error: { code: "23505", message: "duplicate" } };
          const row = { id: crypto.randomUUID(), revision: 1, client_done_at: null, finished_at: null, archived_at: null, created_at: "2026-12-20", updated_at: "2026-12-20", ...payload };
          rows.push(row);
          return { data: single ? row : [row], error: null };
        }
        if (mode === "upsert") { rows.length = 0; rows.push(payload); return { data: null, error: null }; }
        if (mode === "delete") { for (const row of hit) rows.splice(rows.indexOf(row), 1); return { data: null, error: null }; }
        if (mode === "update") for (const row of hit) Object.assign(row, structuredClone(payload));
        return { data: structuredClone(single ? hit[0] ?? null : hit), error: null };
      };
      const query = {
        select: () => query, order: () => query, limit: () => query,
        eq: (key, value) => { filters.push((row) => row[key] === value); return query; },
        is: (key) => { filters.push((row) => (row[key] ?? null) === null); return query; },
        in: (key, values) => { filters.push((row) => values.includes(row[key])); return query; },
        insert: (value) => { mode = "insert"; payload = value; return query; },
        update: (value) => { mode = "update"; payload = value; return query; },
        upsert: (value) => { mode = "upsert"; payload = value; return query; },
        delete: () => { mode = "delete"; return query; },
        single: () => { single = true; return query; },
        maybeSingle: () => { single = true; return query; },
        then: (resolve, reject) => Promise.resolve().then(settle).then(resolve, reject),
      };
      return query;
    },
  };
}

const ORG = "org";
const NAILS = "11111111-1111-4111-8111-111111111111";
const ROOFER = "22222222-2222-4222-8222-222222222222";
const agency = { organizationId: ORG, organizationName: "LB Marketing", email: "owner@example.org", role: "LB_OWNER", clientId: null, accessibleClientIds: null };
const nailOwner = { ...agency, email: "nails@example.org", role: "CLIENT_OWNER", clientId: NAILS, accessibleClientIds: [NAILS] };
const roofer = { ...nailOwner, email: "roof@example.org", clientId: ROOFER, accessibleClientIds: [ROOFER] };
const step = (id, kind, extra = {}) => ({ id, kind, owner: "client", title: id, help: "", optional: false, ...extra });
const STACK = [
  step("square", "square"),
  step("ads", "meta_access", { optional: true }),
  step("photos", "question"),
  step("build", "task", { owner: "agency", title: "Private: build the site" }),
];

function setup(t, extra = {}) {
  const tables = { ...extra };
  globalThis.onboardingDb = fakeDatabase(tables);
  globalThis.onboardingAudit = [];
  t.after(() => { delete globalThis.onboardingDb; delete globalThis.onboardingAudit; });
  return tables;
}
async function started(clientId = NAILS) {
  let data = await changeOnboarding(agency, { action: "save_stack", name: "Nails", steps: STACK });
  data = await changeOnboarding(agency, { action: "start", clientId, stackId: data.stacks[0].id });
  return data.onboardings[0];
}

test("stack rules reject unusable stacks and keep private steps to plain to-dos", () => {
  assert.throws(() => normalizeStack({ name: "", steps: STACK }), /name/);
  assert.throws(() => normalizeStack({ name: "A", steps: [] }), /at least one step/);
  assert.throws(() => normalizeStack({ name: "A", steps: [step("x", "password")] }), /type/);
  assert.throws(() => normalizeStack({ name: "A", steps: [step("x", "task", { title: " " })] }), /name/);
  assert.throws(() => normalizeStack({ name: "A", steps: [STACK[0], STACK[0]] }), /same ID/);
  const { steps } = normalizeStack({ name: "A", steps: [step("x", "square", { owner: "agency", surprise: 1 })] });
  assert.equal(steps[0].owner, "client");
  assert.ok(!("surprise" in steps[0]));
  assert.equal(normalizeMetaBusinessId(" 1234 5678 90 "), "1234567890");
  assert.throws(() => normalizeMetaBusinessId("act_123"), /numbers only/);
});

test("multiple choice needs real options and reads an answer back, typed extras included", () => {
  const ask = (choices, extra = {}) => normalizeStack({ name: "A", steps: [step("q", "question", { title: "Which?", choices, ...extra })] }).steps[0];
  assert.deepEqual(ask([" Gel ", "Dip\npowder", "", "Gel"], { multiple: true }).choices, ["Gel", "Dip powder"]);
  assert.equal(ask(["a", "b"], { multiple: "yes" }).multiple, false);
  for (const bad of [[], ["one", " "], ["same", "same"]]) assert.throws(() => ask(bad), /at least two answers/);
  assert.throws(() => ask(Array.from({ length: 13 }, (_, at) => `c${at}`)), /up to 12/);
  assert.throws(() => ask("Gel"), /not valid/);
  assert.ok(!("choices" in normalizeStack({ name: "A", steps: [step("q", "square", { choices: ["a", "b"] })] }).steps[0]));
  assert.deepEqual(readChoices("Gel\nChrome, French", ["Gel", "Dip"]), { picked: ["Gel"], other: "Chrome, French" });
  const choice = beginStep(ask(["Gel", "Dip"]));
  assert.throws(() => applyStepAction([choice], { stepId: "q", action: "submit", answer: "" }, { side: "client", email: "c", now: "n" }), /Pick an answer/);
});

test("a client cannot skip a needed step, fake a connection, approve work or touch a private step", () => {
  const steps = STACK.map(beginStep);
  const client = { side: "client", email: "c", now: "now", metaBusinessId: "12345" };
  const attempt = (stepId, action, more = {}) => applyStepAction(steps, { stepId, action, ...more }, client);
  assert.throws(() => attempt("square", "skip"), /needed/);
  assert.throws(() => attempt("square", "submit"), /Connect button/);
  assert.throws(() => attempt("photos", "done"), /Forbidden/);
  assert.throws(() => attempt("photos", "submit", { answer: "  " }), /answer/);
  assert.throws(() => attempt("build", "submit"), /no longer here/);
  assert.equal(attempt("photos", "submit", { answer: "link" })[2].status, "done");
  // Access granted on Meta's own site is only a claim until the agency checks it.
  assert.equal(attempt("ads", "submit")[1].status, "submitted");
  assert.throws(() => applyStepAction(steps, { stepId: "ads", action: "submit" }, { ...client, metaBusinessId: "" }), /ad account ID/);
});

test("progress follows the live connection and says whose turn it is", () => {
  const steps = STACK.map(beginStep);
  const linked = { square: { connected: true, label: null, problem: null } };
  assert.equal(stepStatus(steps[0], {}), "todo");
  assert.equal(stepStatus(steps[0], linked), "done");
  assert.equal(progress(steps, linked).phase, "client");
  const set = (status) => steps.map((item, at) => (status[at] ? { ...item, status: status[at] } : item));
  assert.equal(progress(set([, "submitted", "done"]), linked).phase, "review");
  assert.equal(progress(set([, "done", "done"]), linked).phase, "agency");
  assert.equal(progress(set([, "skipped", "done", "done"]), linked).phase, "ready");
  assert.equal(progress(set([, "skipped", "done", "done"]), {}).phase, "client");
  assert.deepEqual(clientSteps(steps).map((item) => item.id), ["square", "ads", "photos"]);
});

test("a whole onboarding runs from start to finish", async (t) => {
  const tables = setup(t);
  const run = await started();
  await assert.rejects(started(), /already have a stack|already being onboarded/);

  let mine = await getOnboarding(nailOwner);
  assert.equal(mine.mode, "client");
  assert.ok(!JSON.stringify(mine).includes("Private"), "the client never receives the agency's steps");
  const change = (user, stepId, action, extra) =>
    changeOnboarding(user, { action: "step", onboardingId: run.id, stepId, change: action, ...extra });

  mine = await change(nailOwner, "photos", "submit", { answer: "https://example.org/photos" });
  assert.ok(!JSON.stringify(mine).includes("Private"));
  assert.ok(!JSON.stringify(globalThis.onboardingAudit).includes("example.org/photos"), "answers stay out of the audit log");
  await change(nailOwner, "ads", "skip");
  assert.equal(tables.client_onboardings[0].client_done_at, null);

  tables.square_connections = [{ organization_id: ORG, client_id: NAILS, environment: "production", status: "connected", merchant_name: "Nails", disconnected_at: null }];
  await getOnboarding(nailOwner);
  assert.ok(tables.client_onboardings[0].client_done_at, "connecting Square finishes the client's part");

  await assert.rejects(changeOnboarding(agency, { action: "finish", onboardingId: run.id }), /every step/);
  await change(agency, "build", "done");
  const done = await changeOnboarding(agency, { action: "finish", onboardingId: run.id });
  assert.ok(done.onboardings[0].finishedAt);
  assert.equal((await getOnboarding(nailOwner)).onboarding, null);
  await assert.rejects(change(nailOwner, "photos", "submit", { answer: "late" }), /finished/);
});

test("businesses and roles stay apart", async (t) => {
  setup(t);
  const run = await started();
  assert.equal((await getOnboarding(roofer)).onboarding, null);
  await assert.rejects(
    changeOnboarding(roofer, { action: "step", onboardingId: run.id, stepId: "photos", change: "submit", answer: "x" }), /no longer here/);
  for (const action of ["save_stack", "delete_stack", "save_settings", "start", "add_step", "remove_step", "finish", "remove"])
    await assert.rejects(changeOnboarding(nailOwner, { action, onboardingId: run.id, clientId: NAILS }), /Forbidden/, action);
  for (const role of ["CLIENT_EMPLOYEE"]) await assert.rejects(getOnboarding({ ...nailOwner, role }), /Forbidden/);
  await assert.rejects(getOnboarding({ ...agency, role: "LB_TEAM_MEMBER" }), /Forbidden/);
  // An admin assigned only to the roofer sees and changes nothing of the nail tech's.
  const admin = { ...agency, role: "LB_ADMIN", accessibleClientIds: [ROOFER] };
  assert.equal((await getOnboarding(admin)).onboardings.length, 0);
  for (const action of ["finish", "remove", "remove_step"])
    await assert.rejects(changeOnboarding(admin, { action, onboardingId: run.id, stepId: "photos" }), /Forbidden/, action);
});

test("editing a stack needs the latest version and leaves clients in progress alone", async (t) => {
  setup(t);
  const run = await started();
  const stack = (await getOnboarding(agency)).stacks[0];
  const edited = { action: "save_stack", id: stack.id, revision: stack.revision, name: "Nails 2", steps: STACK.slice(0, 1) };
  const after = await changeOnboarding(agency, edited);
  assert.equal(after.stacks[0].name, "Nails 2");
  assert.equal(after.onboardings.find((item) => item.id === run.id).steps.length, STACK.length);
  await assert.rejects(changeOnboarding(agency, edited), /Someone else changed/);
});

test("two people changing different steps at once both keep their change", async (t) => {
  const tables = setup(t);
  const run = await started();
  const change = (user, stepId, action, extra) =>
    changeOnboarding(user, { action: "step", onboardingId: run.id, stepId, change: action, ...extra });
  await Promise.all([change(nailOwner, "photos", "submit", { answer: "a" }), change(agency, "build", "done")]);
  const steps = tables.client_onboardings[0].steps;
  assert.deepEqual([steps[2].status, steps[3].status], ["done", "done"]);
});

test("provider sign-ins return to onboarding only when they started there", () => {
  const request = (url, cookie) => new Request(url, cookie ? { headers: { cookie } } : {});
  const set = (url) => withReturn(request(url), new Response()).headers.get("set-cookie");
  const base = "https://brizbuilder.com/api/integrations/square/connect";
  assert.match(set(`${base}?return=onboarding`), /=onboarding; .*HttpOnly; SameSite=Lax; Secure/);
  assert.match(set(base), /Max-Age=0/);
  assert.match(set(`${base}?return=https://evil.example`), /Max-Age=0/);
  assert.ok(returnsToOnboarding(request(base, "a=1; bb_connect_return=onboarding")));
  assert.ok(!returnsToOnboarding(request(base, "bb_connect_return=elsewhere")));
  assert.match(clearReturn(request(base), new Response()).headers.get("set-cookie"), /Max-Age=0/);
});

test("onboarding asks Square for invoices and bookings in one approval, and no more", () => {
  const scopes = requestedSquareScopes(["INVOICES_WRITE"], [], "all");
  assert.ok(scopes.includes("INVOICES_WRITE") && canReadBookings(scopes));
  assert.ok(!scopes.includes("ITEMS_WRITE"));
});

test("the migration seeds valid starter stacks and is closed to the browser", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table public.organizations(id uuid primary key);
    create table public.clients(id uuid primary key, organization_id uuid, unique(organization_id,id));
    insert into public.organizations values ('${NAILS}');
    insert into public.clients values ('${ROOFER}', '${NAILS}');
  `);
  await db.exec(readFileSync(new URL("../supabase/migrations/20261220010000_client_onboarding.sql", import.meta.url), "utf8"));
  const { rows: stacks } = await db.query("select * from onboarding_stacks");
  assert.equal(stacks.length, 3);
  for (const stack of stacks) assert.deepEqual(normalizeStack(stack).steps, stack.steps.map((item) => ({ ...item })));
  const roofing = stacks.find((stack) => stack.name === "Roofing company");
  assert.ok(!roofing.steps.some((item) => item.kind === "square"));
  for (const table of ["onboarding_stacks", "client_onboardings", "onboarding_settings"]) {
    for (const role of ["anon", "authenticated"])
      assert.equal((await db.query("select has_table_privilege($1,$2,'select') as ok", [role, table])).rows[0].ok, false);
    assert.equal((await db.query("select relrowsecurity as ok from pg_class where relname=$1", [table])).rows[0].ok, true);
  }
  const start = `insert into client_onboardings(organization_id,client_id,stack_name,steps,started_by_email)
    values ('${NAILS}','${ROOFER}','x','[{}]','a')`;
  await db.exec(start);
  await assert.rejects(db.exec(start), /client_onboardings_open_uidx/);
  await db.exec(`delete from clients`);
  assert.equal((await db.query("select * from client_onboardings")).rows.length, 0);
});
