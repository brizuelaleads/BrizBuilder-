import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { BOOKING_SCOPES } from "../lib/square-bookings.ts";

const migration = name => readFileSync(new URL("../supabase/migrations/" + name + ".sql", import.meta.url), "utf8");

test("Square booking migration isolates clients, routes receipts, leases work and applies newer versions only", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const rows = async (sql, ...args) => (await db.query(sql, args)).rows;
  const value = async (sql, ...args) => Object.values((await rows(sql, ...args))[0])[0];
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create table public.organizations(id uuid primary key);
    create table public.clients(id uuid primary key, organization_id uuid, unique(organization_id,id));
    create table public.contacts(id uuid primary key default gen_random_uuid(), organization_id uuid,
      client_id uuid, archived_at timestamptz, email text, phone text);
    insert into public.organizations values(gen_random_uuid());
    insert into public.clients select gen_random_uuid(),id from public.organizations,generate_series(1,2);
  `);
  await db.exec(migration("20261112195619_square_invoicing").split("create table if not exists public.square_invoices (")[0]);
  const [a, b] = await rows("select * from clients");
  const id = await value(`insert into square_connections
    (client_id,organization_id,environment,merchant_id,connected_by_email,
      access_token_ciphertext,access_token_iv,refresh_token_ciphertext,refresh_token_iv,scopes)
    values ($1,$2,'production','seller','test@example.org','dummy','dummy','dummy','dummy','{INVOICES_WRITE}') returning id`,
    a.id, a.organization_id);
  await db.exec(migration("20261217200000_square_booking_sync"));
  for (const role of ["anon","authenticated"]) {
    for (const table of ["square_booking_records","square_booking_jobs"]) {
      assert.equal(await value("select has_table_privilege($1,$2,'select')", role, table), false);
      assert.equal(await value("select relrowsecurity from pg_class where relname=$1", table), true);
    }
    assert.equal(await value("select has_function_privilege($1, 'public.claim_square_bookings(text,int)', 'execute')", role), false);
  }
  // Production Supabase grants the service role table access and RLS bypass.
  await db.exec("alter role service_role bypassrls; grant select,update on square_connections to service_role; grant select on contacts to service_role");
  const enqueue = (event, env = "production", seller = "seller") =>
    value("select enqueue_square_booking($1,$2,$3,'appt')", env, seller, event);
  const claim = () => rows("select * from claim_square_bookings('production',6)");
  const since = "2026-12-01T00:00:00Z";
  const contact = await value("insert into contacts(organization_id,client_id,email,phone) values ($1,$2,'PAT@example.org','+1 (555) 555-0101') returning id", a.organization_id,a.id);
  await rows("insert into contacts(organization_id,client_id,email) values ($1,$2,'pat@example.org')", b.organization_id,b.id);
  await db.exec("set role service_role");
  assert.equal(await enqueue("old"), false);
  await assert.rejects(rows("update square_connections set booking_paused=false,booking_since=$1,booking_location_id='loc'", since), /booking_activation_check/);
  await rows("update square_connections set booking_paused=false,booking_since=$1,booking_location_id='loc',scopes=$2", since, [...BOOKING_SCOPES]);
  assert.equal(await enqueue("wrong-env", "sandbox"), false);
  assert.equal(await enqueue("wrong-seller","production","other"), false);
  assert.equal(await enqueue("new"), true);
  assert.equal(await enqueue("new"), false);
  const [job] = await claim();
  assert.equal(job.connection_id, id);
  assert.equal(job.attempts, 1);
  assert.deepEqual(await claim(), []);
  await db.exec("update square_booking_jobs set due_at=now()-interval '1 second'");
  const [recovered] = await claim();
  assert.notEqual(job.lease, recovered.lease);
  assert.equal(recovered.attempts, 2);
  await db.exec("update square_booking_jobs set finished_at=now(),lease=null");

  const snapshot = {
    bookingId: "appt", version: 0, status: "CONFIRMED", customerId: "buyer",
    createdAt: "2026-12-02T08:00:00Z", updatedAt: "2026-12-02T08:00:00Z",
    startsAt: "2026-12-20T08:00:00Z", endsAt: "2026-12-20T09:00:00Z",
  };
  const customer = { name: "Pat", email: "pat@example.org", phone: "+15555550101" };
  const save = (patch = {}, person = customer, loc = "loc", started = since) =>
    value("select save_square_booking($1,'production','seller',$2,$3,$4,$5)", id, loc, started,
      JSON.stringify({ ...snapshot, ...patch }), person ? JSON.stringify(person) : null);
  const visible = "select * from square_booking_records where first_confirmed_at is not null";
  assert.equal(await save({ createdAt: "2026-11-15T00:00:00Z" }), false);
  assert.equal(await save({},customer,"wrong"), false);
  assert.equal(await save({},customer,"2026-11-30T00:00:00Z"), false);
  assert.equal(await save(), true);
  assert.equal(await save(), false);
  assert.equal(await save({ version: 2, updatedAt: "2026-12-03T00:00:00Z", startsAt: "2026-12-20T08:30:00Z" }), true);
  assert.equal(await save({ version: 1, status: "CANCELED" }), false);
  const [record] = await rows(visible);
  assert.equal(record.contact_id, contact);
  assert.equal(record.client_id, a.id);
  assert.equal(record.starts_at.toISOString(), "2026-12-20T08:30:00.000Z");
  assert.equal(record.first_confirmed_at.toISOString(), "2026-12-02T08:00:00.000Z");
  assert.equal(await save({ version: 3, status: "CANCELED" }, null), true);
  assert.equal(await save({ bookingId: "unseen", version: 2, status: "CANCELED" }), true);
  assert.equal(await save({ bookingId: "unseen", version: 1 }), false);
  assert.deepEqual((await rows(visible)).map(r => r.status), ["CANCELED"]);
  const scan = () => rows("select queue_square_booking_page($1,$2,$3)", id, since, JSON.stringify([
    { id: "appt", version: 3 }, { id: "second", version: 1 },
  ]));
  await scan();
  await scan();
  assert.deepEqual((await claim()).map(j => j.booking_id), ["second"]);
  await db.exec("update square_booking_jobs set finished_at=now(),lease=null where booking_id='second'");
  await scan();
  assert.deepEqual((await claim()).map(j => j.booking_id), ["second"]);
  assert.equal(await save({ bookingId: "second" }, { ...customer, phone: "+15555550102" }), true);
  assert.equal(await value("select contact_id from square_booking_records where booking_id='second'"), null);
  assert.equal(await save({ bookingId: "second", version: 1, status: "NO_SHOW" }, null), true);
  await db.exec("update square_booking_jobs set finished_at=now(),lease=null where booking_id='second'");
  await scan();
  assert.deepEqual(await claim(), []);
  assert.equal(await save({ bookingId: "third" }, null), true);
  assert.equal(await save({ bookingId: "third" }), true);
  assert.equal(await save({ bookingId: "third" }, null), false);
  assert.equal(await value("select contact_id from square_booking_records where booking_id='third'"), contact);
  assert.equal((await rows(visible)).length, 3);
  // Install the lead migration after live confirmations already exist.
  await db.exec(`reset role;
    alter table contacts add column first_name text, add column last_name text,
      add column created_at timestamptz, add column marketing_consent text default 'unknown';
    create table pipelines(id uuid primary key default gen_random_uuid(), organization_id uuid, client_id uuid, is_default boolean);
    create table pipeline_stages(id uuid primary key default gen_random_uuid(), pipeline_id uuid, organization_id uuid, slug text);
    insert into pipelines(organization_id,is_default) select id,true from organizations;
    insert into pipeline_stages(pipeline_id,organization_id,slug) select id,organization_id,'appointment-booked' from pipelines;
    create table leads(id uuid primary key default gen_random_uuid(), organization_id uuid, client_id uuid,
      contact_id uuid references contacts(id), pipeline_id uuid, stage_id uuid, service_requested text,
      source text, status text, created_at timestamptz, consent_status text, meta_eligible boolean,
      meta_eligibility_reason text, archived_at timestamptz);
    grant select,insert on leads,contacts to service_role;
    grant select on pipelines,pipeline_stages to service_role;
    insert into leads(organization_id,client_id,contact_id,source,status)
      select organization_id,client_id,id,'Website','QUALIFIED' from contacts where email='PAT@example.org';
  `);
  const fresh = { bookingId: "fresh", customerId: "new-buyer" };
  const person = { name: "Taylor Van Example", email: "taylor@example.org", phone: "+15555550108" };
  assert.equal(await save(fresh, person), true);
  await db.exec(migration("20261219023427_square_booking_leads"));
  await db.exec("set role service_role");
  const linkedId = key => value("select lead_id from square_booking_records where booking_id=$1", key);
  assert.equal(await linkedId("appt"), null);
  assert.equal(await linkedId("unseen"), null);
  assert.equal(await linkedId("second"), null);
  assert.equal(await linkedId("third"), await value("select id from leads where source='Website' and status='QUALIFIED'"));
  const [lead] = await rows("select * from leads where source='Square'");
  assert.equal(lead.id, await linkedId("fresh"));
  assert.equal(lead.client_id, a.id);
  assert.equal(lead.status, "APPOINTMENT_BOOKED");
  assert.equal(lead.stage_id, await value("select id from pipeline_stages"));
  assert.equal(lead.meta_eligible, false);
  assert.equal(lead.consent_status, "unknown");
  assert.equal(lead.created_at.toISOString(), new Date(snapshot.createdAt).toISOString());
  assert.deepEqual(await rows("select first_name,last_name,email,phone,marketing_consent from contacts where id=$1", lead.contact_id),
    [{first_name:"Taylor",last_name:"Van Example",email:null,phone:null,marketing_consent:"unknown"}]);
  assert.equal(await save(fresh, person), false);
  assert.equal(await save({ ...fresh, version: 2, startsAt: "2026-12-20T08:15:00Z" }, person), true);
  assert.equal(await save({ ...fresh, version: 1, customerId: "late" }, person), false);
  assert.equal(await save({ ...fresh, bookingId: "repeat" }, person), true);
  assert.equal(await linkedId("repeat"), lead.id);
  assert.equal(await save({ ...fresh, version: 3, status:"CANCELED" }, null), true);
  assert.equal(await linkedId("fresh"), lead.id);
  assert.equal(await value("select count(*)::int from leads"), 2);
  const retry = { bookingId:"retry", customerId:"other-buyer" };
  assert.equal(await save(retry, null), true);
  assert.equal(await linkedId("retry"), null);
  assert.equal(await save(retry, person), true);
  assert.ok(await linkedId("retry"));
  assert.notEqual(await linkedId("retry"), lead.id);
  await db.exec("reset role; delete from leads where id=(select lead_id from square_booking_records where booking_id='retry'); set role service_role");
  assert.equal(await save({ ...retry, version: 1 }, person), true);
  assert.equal(await linkedId("retry"), null);
  await db.exec("reset role; update square_connections set environment='sandbox'; set role service_role");
  await rows("update square_connections set booking_paused=false,booking_since=$1,booking_location_id='loc'", since);
  assert.equal(await value("select save_square_booking($1,'sandbox','seller','loc',$2,$3,$4)", id,since,JSON.stringify(snapshot),JSON.stringify(person)), true);
  assert.equal(await linkedId("appt"), null);
  assert.equal(await value("select count(*)::int from leads"), 2);
  await db.exec("reset role; update square_connections set environment='production'; set role service_role");
  await rows("update square_connections set booking_paused=false,booking_since=$1,booking_location_id='loc'", since);
  await db.exec("update square_connections set booking_paused=true");
  assert.equal(await enqueue("later"), false);
  assert.equal(await save({ version: 4 }), false);
  await db.exec(`update square_connections set status='revoked',disconnected_at=now(),
    access_token_ciphertext=null,access_token_iv=null,refresh_token_ciphertext=null,refresh_token_iv=null`);
  await scan();
  assert.equal(await save({ version: 4 }), false);
  assert.equal(await value("select count(*)::int from square_booking_records"), 0);
  assert.equal(await value("select count(*)::int from square_booking_jobs"), 0);
  assert.equal(await value("select count(*)::int from contacts"), 4);
  assert.equal(await value("select count(*)::int from leads"), 2);
  assert.equal(await value("select booking_since from square_connections"), null);
});
