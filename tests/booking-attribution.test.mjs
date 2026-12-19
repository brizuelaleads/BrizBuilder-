import { readFileSync } from "node:fs";
import { studio, studioData } from "../app/dashboard/demo/studio.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { attributeBookings, captureBookingTouch } from "../lib/booking-attribution.ts";
import { bookingTracker } from "../lib/booking-tracker.ts";

const day = 86400000;
const at = Date.parse("2026-12-07T08:00:00Z");
const iso = time => new Date(time).toISOString();
const click = { campaign:"12345", ad:"67890", at };
const ad = { clientId:"a", campaignId:click.campaign, adId:click.ad, date:"2026-12-07", campaignName:"Winter", adName:"Studio" };
const lead = { id:"lead", clientId:"a", contactId:"contact", createdAt:iso(at), bookingTouch:{ click } };
const appointment = { id:"one", source:"square", clientId:"a", contactId:"contact", status:"CONFIRMED", metaStatus:"sent" };
const rows = (elapsed, leads=[lead], insights=[ad], patch={}) => attributeBookings(
  [{...appointment,bookedAt:iso(at+elapsed), ...patch}], leads, insights, "a", "2026-12-01", at+30*day);

test("same day and Friday bookings qualify, ten days expires, cutoff includes exactly 168 hours", () => {
  for(const hours of [1,96,168]) assert.equal(rows(hours*3600000)[0].credit,"Tracked");
  for(const elapsed of [7*day+1,10*day]) assert.equal(rows(elapsed)[0].credit,"Expired");
});
test("a view, delivery receipt, untagged lead or missing ad cannot establish credit", () => {
  assert.equal(rows(day,[])[0].credit,"Unknown");
  assert.equal(rows(day,[{...lead,bookingTouch:undefined,metaCampaignId:click.campaign}])[0].credit,"Unknown");
  assert.equal(rows(day,[lead],[])[0].credit,"Unknown");
});
test("known organic visit does not receive credit and returning via Google keeps the original clock", () => {
  const google = { ...lead, createdAt:iso(at+day), bookingTouch:{google:{at:at+day,organic:true}} };
  assert.equal(rows(2*day,[google])[0].credit,"No credit");
  const row = rows(2*day,[google,lead])[0];
  assert.equal(row.credit,"Tracked");
  assert.equal(row.returned,true);
  assert.equal(row.elapsed,2*day);
  assert.equal(rows(9*day,[google,lead])[0].credit,"Expired");
});
test("uses latest pre-booking click across leads and can match by explicit lead link before the report range", () => {
  const later = {...lead,id:"later",createdAt:iso(at+6*day),bookingTouch:{click:{...click,at:at+6*day}}};
  assert.equal(rows(10*day,[lead,later])[0].elapsed,4*day);
  assert.equal(rows(day,[later])[0].credit,"Unknown");
  const result = attributeBookings([{...appointment,contactId:"",leadId:"lead",bookedAt:iso(at+2*day)}],
    [lead],[ad],"a","2026-12-09",at+3*day);
  assert.equal(result[0].credit,"Tracked");
});
test("no name matching, other businesses, canceled bookings, or subsequent appointments leaking into the report", () => {
  assert.equal(rows(day,[{...lead,clientId:"b"}])[0].credit,"Unknown");
  assert.equal(rows(day,[lead],[{...ad,clientId:"b"}])[0].credit,"Unknown");
  assert.equal(rows(day,[lead],[ad],{contactId:"other",leadId:lead.id})[0].credit,"Unknown");
  for(const patch of [{clientId:"b"},{status:"CANCELED"},{source:"manual"},{bookedAt:null},{bookedAt:iso(at+31*day)}])
    assert.deepEqual(rows(day,[lead],[ad],patch),[]);
  const combined = attributeBookings([{...appointment,bookedAt:iso(at+day)}],[{...lead,clientId:"b"}],[ad],"all",null,at+2*day);
  assert.equal(combined[0].credit,"Unknown");
});
test("capture checks consent, click ID and timestamp and discards private identifiers", () => {
  const capture = (patch={},consent=true) => captureBookingTouch({consent,bookingTouch:{
    click:{...click,fbclid:"abcde1234567890xyz",...patch},email:"not retained"}},at);
  assert.deepEqual(capture(),{click});
  for(const patch of [{fbclid:"bad"},{at:at+1},{at:at-31*day},{campaign:"forged"}]) assert.equal(capture(patch),undefined);
  assert.equal(capture({},false),undefined);
});
test("browser tracker keeps the original click across reloads and Google returns, supports withdrawal and expiry", () => {
  const storage = new Map();
  function visit(search,time,site="one"){
    const window = {};
    runInNewContext(bookingTracker(site),{window,location:{search},document:{referrer:""},URL,URLSearchParams,
      Date:{now:()=>time},localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}});
    return window;
  }
  const url="?utm_source=meta&utm_medium=paid&utm_campaign=12345&utm_content=67890&fbclid=abcdefghijklmnop";
  assert.equal(visit(url.replace("paid","organic"),at).bbBookingTouch().click,undefined);
  assert.equal(visit(url,at).bbBookingTouch().click.at,at);
  assert.equal(visit(url,at+day).bbBookingTouch().click.at,at);
  assert.equal(visit("",at+day,"two").bbBookingTouch().click,undefined);
  const returned=visit("?utm_source=google&utm_medium=organic",at+2*day);
  assert.equal(returned.bbBookingTouch().click.at,at);
  assert.ok(returned.bbBookingTouch().google.organic);
  assert.equal(visit("",at+31*day).bbBookingTouch().click,undefined);
  returned.bbClearBookingTouch();
  assert.equal(storage.size,0);
});

test("Val's Studio stays isolated and exercises all six journeys throughout the week", () => {
  for (let i = 0; i < 7; i++) {
    const now = at + i * day;
    const { appointments, leads, insights, square } = studioData(now);
    const rows = attributeBookings(appointments, leads, insights, studio, iso(now - 30 * day), now);
    assert.equal(rows.length, 6);
    assert.deepEqual(Object.fromEntries(rows.map(r => [r.booking.contactName.split(" ")[0], r.credit])), {
      Jessica: "Tracked", Maria: "Tracked", Ashley: "Expired", Jennifer: "Unknown", Sarah: "No credit", Emily: "Tracked",
    });
    assert.equal(rows.reduce((sum, r) => sum + r.booking.valueCents, 0), 86000);
    assert.equal(insights.reduce((sum, r) => sum + r.schedules, 0), 4);
    assert.equal(square.canInvoice || square.canEditServices || square.canConnect, false);
    assert.deepEqual(attributeBookings(appointments, leads, insights, "other", null, now), []);
  }
});

test("the standalone demo is owner-gated and receives no production workspace or mutation handler", () => {
  const source = file => readFileSync(new URL("../app/dashboard/demo/" + file, import.meta.url), "utf8");
  const route = source("page.tsx");
  assert.match(route, /if \(!user\) return .*SignInPanel/);
  assert.match(route, /!viewer \|\| viewer.clientId \|\| !\["LB_OWNER", "AGENCY_OWNER", "SUPER_ADMIN"\].includes\(viewer.role\)/);
  assert.ok(route.includes("<StudioDemo now={requestTime()} permissions={fullAccessPermissions} />"));
  assert.ok(source("StudioDemo.tsx").includes("<CrmApp initialData={session.initial}"));
  assert.doesNotMatch(source("StudioDemo.tsx") + source("studio.ts"), /fetch\(|mutate=|\/api\//);
});

import { createSession } from "../app/dashboard/demo/session.ts";
import { mountDemo, workspaceFetch } from "../app/workspace-fetch.ts";

test("the full demo simulates changes across tabs, blocks live actions and resets per visit", async () => {
  const now = Date.now();
  const session = createSession(now, []);
  const unmount = mountDemo(session.request);
  const post = (url, body) => workspaceFetch(url, {method:"POST",body:JSON.stringify(body)});
  const read = async url => (await workspaceFetch(url)).json();
  try {
    const {tasks, leads, contacts, squareAppointments} = session.initial;
    assert.ok(leads.length > 6 && contacts.length === leads.length);
    assert.equal(squareAppointments.length, 6);
    await post("/api/crm", {action:"toggle_task", taskId:tasks[0].id});
    await post("/api/crm", {action:"move_lead", leadId:leads[6].id, stageId:"won"});
    const current = (await read("/api/crm")).data;
    assert.equal(current.tasks[0].status, "COMPLETED");
    assert.equal(current.leads[6].stageName,"Won");
    const service = (await read("/api/square?view=services")).services[0];
    await post("/api/square", {action:"save_service",id:service.id,variationId:service.variations[0].id, name:"Test trim"});
    assert.equal((await read("/api/square?view=services")).services[0].name, "Test trim");
    await post("/api/square", {action:"create_invoice",invoice:{title:"Trim",send:false,lineItems:[{name:"Trim",unitPrice:"30",quantity:2}]}});
    assert.equal((await read("/api/square")).data.invoices[0].amountCents,6000);
    assert.equal((await post("/api/crm",{action:"change_own_password"})).status,403);
    assert.equal((await post("/api/social",{action:"meta_connect"})).status,403);
    assert.equal((await post("/api/integrations/stripe/account-session",{})).status,403);
    assert.deepEqual(createSession(now,[]).initial,session.initial);
    assert.equal(session.initial.tasks[0].status,"OPEN");
  } finally { unmount(); }
});
