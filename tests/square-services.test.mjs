import { registerHooks } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
import { requestedSquareScopes } from "../lib/square-bookings.ts";
import { serviceView, updateService } from "../lib/square-services.ts";

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "./supabase-crm")
      return {shortCircuit:true, url:"data:text/javascript," + encodeURIComponent(
        "export const getSupabaseTenantContext = user => user;" +
        "export function requireSupabaseClientAccess(ctx,id){ if(id!==ctx.clientId) throw Error('Forbidden') }" +
        "export function writeSupabaseAuditEvent(){}")};
    if (specifier === "../lib/supabase/server")
      return {shortCircuit:true, url:"data:text/javascript," + encodeURIComponent(
        "export const getSupabaseAdminClient = () => globalThis.serviceTestDb")};
    if (specifier === "./supabase/env")
      return {shortCircuit:true, url:"data:text/javascript," + encodeURIComponent(
        "export const readRuntimeValue = key => key === 'SQUARE_ENVIRONMENT' ? 'sandbox' : 'test'")};
    try { return next(specifier, context); } catch (error) {
      if (!specifier.startsWith(".")) throw error;
      return next(specifier + ".ts", context);
    }
  }
});
const { listSquareServices, saveSquareService } = await import("../lib/square.ts");
const service = {
  type: "ITEM", id: "svc", version: 42, present_at_all_locations: true,
  item_data: {
    name: "Cut", product_type: "APPOINTMENTS_SERVICE", description: "Keep this",
    variations: [
      { type: "ITEM_VARIATION", id: "regular", version: 40, item_variation_data: {
        name: "Regular", service_duration: 1800000, team_member_ids: ["a"],
        pricing_type: "FIXED_PRICING", price_money: { amount: 2000, currency: "USD" },
      } },
      { type: "ITEM_VARIATION", id: "other", version: 42, absent_at_location_ids: ["shop"],
        item_variation_data: { name: "Other", pricing_type: "VARIABLE_PRICING" } },
    ],
  },
};
const edit = { id:"svc", version:42, variationId:"regular", variationVersion:40,
  name:"Haircut", minutes:45, amount:0 };

test("write grant is opt-in and survives adding another Square feature", () => {
  const basic = requestedSquareScopes([], [], "bookings");
  assert.ok(!basic.includes("ITEMS_WRITE"));
  const editor = requestedSquareScopes([], basic, "services");
  assert.deepEqual(editor, [...basic, "ITEMS_WRITE"]);
  assert.ok(requestedSquareScopes(["INVOICES_WRITE"], editor, "invoices").includes("ITEMS_WRITE"));
});

test("only booking services available at the selected location are returned", () => {
  const view = serviceView(service, "shop");
  assert.equal(view.variations.length, 1);
  assert.equal(view.variations[0].minutes, 30);
  assert.ok(!JSON.stringify(view).includes("team_member_ids"));
  assert.equal(serviceView({...service, absent_at_location_ids:["shop"]}, "shop"), null);
  assert.equal(serviceView({...service, item_data:{...service.item_data, product_type:"REGULAR"}}, "shop"), null);
  assert.equal(serviceView({...service, is_deleted:true}, "shop"), null);
});

test("updates preserve fields and sibling variations and ignore client-supplied catalog objects", () => {
  const saved = updateService(service, "shop", {...edit, item_data: {}, team_member_ids: []});
  assert.equal(saved.item_data.name, "Haircut");
  assert.equal(saved.item_data.description, "Keep this");
  assert.deepEqual(saved.item_data.variations[1], service.item_data.variations[1]);
  const info = saved.item_data.variations[0].item_variation_data;
  assert.equal(info.service_duration, 2700000);
  assert.deepEqual(info.price_money, {amount:0,currency:"USD"});
  assert.deepEqual(info.team_member_ids, ["a"]);
  assert.equal(service.item_data.name, "Cut");
});

test("rejects stale edits, out-of-location variations, invalid prices, names and durations", () => {
  for (const change of [{version:41},{variationVersion:39},{variationId:"other"},{amount:-1},
    {amount:2.5},{name:" "},{minutes:0},{minutes:1.5},{minutes:1441}])
    assert.throws(() => updateService(service,"shop",{...edit,...change}));
});

test("does not overwrite variable prices or location overrides", () => {
  const custom = structuredClone(service);
  custom.item_data.variations[0].item_variation_data.location_overrides = [
    {location_id:"shop",price_money:{amount:500,currency:"USD"}}];
  assert.throws(() => updateService(custom,"shop",edit), /location-specific/);
  assert.throws(() => updateService(service,"second",{...edit,variationId:"other",variationVersion:42}),/variable/);
});

test("catalog requests search the booking location and save a fresh copy using Square versions", async t => {
  const calls = [];
  t.mock.method(globalThis,"fetch",async (url, init) => {
    const path = new URL(url).pathname;
    assert.equal(new URL(url).hostname, "connect.squareupsandbox.com");
    calls.push(path);
    if (path.endsWith("search-catalog-items")) {
      const body = JSON.parse(init.body);
      assert.deepEqual(body.enabled_location_ids, ["shop"]);
      assert.deepEqual(body.product_types, ["APPOINTMENTS_SERVICE"]);
      assert.equal(body.text_filter, "Cut");
      return Response.json({items:[service],cursor:"more"});
    }
    if (path.endsWith("/svc")) return Response.json({object:service});
    const body = JSON.parse(init.body);
    assert.ok(body.idempotency_key);
    assert.equal(body.object.version,42);
    return Response.json({catalog_object:{...body.object,version:43}});
  });
  const page = await listSquareServices("fake","shop","","Cut");
  assert.equal(page.cursor,"more");
  assert.equal(page.services.length,1);
  const saved = await saveSquareService("fake","shop",edit);
  assert.equal(saved.version,43);
  assert.equal(saved.name,"Haircut");
  assert.deepEqual(calls,["/v2/catalog/search-catalog-items","/v2/catalog/object/svc","/v2/catalog/object"]);
});

test("service access rejects other businesses, non-owners, and missing write grants before contacting Square", async t => {
  const { squareServicesForScope } = await import("../db/supabase-square.ts");
  const user = {role:"CLIENT_OWNER",organizationId:"org",clientId:"shop"};
  const scope = {kind:"client",clientId:"shop"};
  const save = {mode:"save",input:edit};
  globalThis.serviceTestDb = {
    from(name) { assert.equal(name,"square_connections"); return this; },
    select(){return this;},
    eq(key,value){assert.equal(value,key==="organization_id"?"org":"shop");return this;},
    maybeSingle(){return {data:{
      status:"connected",access_token_ciphertext:"fake",refresh_token_ciphertext:"fake",
      booking_since:"2026-01-01",booking_location_id:"loc",
      scopes:requestedSquareScopes([],[],"bookings"),
    }};},
  };
  t.after(()=>{delete globalThis.serviceTestDb;});
  const network = t.mock.method(globalThis,"fetch",()=>assert.fail("No network expected"));
  await assert.rejects(squareServicesForScope(user,{...scope,clientId:"other"},{mode:"list"}), /Forbidden/);
  await assert.rejects(squareServicesForScope({...user,role:"CLIENT_MANAGER"},scope,save), /Forbidden/);
  await assert.rejects(squareServicesForScope(user,scope,save), /Forbidden/);
  assert.equal(network.mock.callCount(),0);
});
