import assert from "node:assert/strict";
import test from "node:test";
import { changePercent, matchesFilter, matchesSearch, paymentState, paymentTimeline } from "../lib/payments-list.ts";

const TODAY = "2026-12-19";
const invoice = (over = {}) => ({
  id: "0f1c-uuid", invoiceNumber: "1042", title: "Volume set", recipientName: "Ana Cruz", recipientEmail: "ana@example.com",
  amountCents: 124050, paidCents: 0, dueDate: "2026-12-28", status: "unpaid", publicUrl: "https://example.com/pay",
  lastError: null, createdAt: "2026-12-10T15:00:00Z", sentAt: "2026-12-10T15:01:00Z", paidAt: null, actionable: true,
  recurringPlanId: null, ...over,
});
const state = (over, canAct = true) => paymentState(invoice(over), TODAY, canAct);

test("only a problem is loud, and each state shows the date that matters", () => {
  assert.deepEqual([state({}).tone, state({}).date.verb, state({}).next], ["neutral", "Due", null]);
  const paid = state({ status: "paid", paidCents: 124050, paidAt: "2026-12-12T10:00:00Z", dueDate: "2026-12-01" });
  assert.deepEqual([paid.tone, paid.date.verb, paid.balanceCents, paid.needsAttention], ["quiet", "Paid", 0, false]);
  const late = state({ dueDate: "2026-12-14" });
  assert.deepEqual([late.label, late.tone, late.daysLate, late.next], ["Overdue", "alert", 5, "copy_link"]);
  // Due today is not late yet.
  assert.equal(state({ dueDate: TODAY }).group, "pending");
  assert.equal(state({ status: "something_new" }).label, "Unknown");
});

test("the next step is only one BrizBuilder can do", () => {
  assert.equal(state({ status: "draft" }).next, "send");
  assert.equal(state({ status: "draft" }, false).next, null);
  assert.equal(state({ status: "draft", actionable: false }).next, null);
  assert.equal(state({ status: "failed" }).next, "review");
  assert.equal(state({ dueDate: "2026-12-01", publicUrl: null }).next, null);
  const part = state({ status: "partially_paid", paidCents: 24050 });
  assert.deepEqual([part.next, part.balanceCents], ["view_balance", 100000]);
});

test("filters and search find by name, email, invoice ID and amount", () => {
  const one = invoice();
  for (const text of ["ana", "ANA cruz", "example.com", "1042", "#1042", "0f1c", "1240.50", "$1,240", "ana 1240", ""])
    assert.ok(matchesSearch(one, text), text);
  for (const text of ["maya", "2405", "ana 99"]) assert.ok(!matchesSearch(one, text), text);
  const late = invoice({ dueDate: "2026-12-14" });
  const at = paymentState(late, TODAY, true);
  assert.deepEqual(["all", "attention", "overdue", "pending", "paid"].map((id) => matchesFilter(late, at, id)), [true, true, true, false, false]);
});

test("the timeline never makes up a time", () => {
  const part = invoice({ status: "partially_paid", paidCents: 100 });
  const events = paymentTimeline(part, paymentState(part, TODAY, true));
  assert.equal(events.find((event) => event.label === "Part of it was paid").at, null);
  const draft = invoice({ status: "draft", sentAt: null });
  assert.deepEqual(paymentTimeline(draft, paymentState(draft, TODAY, true)).map((event) => event.label), ["Created"]);
});

test("a comparison appears only when the earlier period was fully recorded", () => {
  assert.equal(changePercent(150, 100, "2026-01-01T00:00:00Z", "2026-10-01"), 50);
  assert.equal(changePercent(50, 100, "2026-01-01T00:00:00Z", "2026-10-01"), -50);
  assert.equal(changePercent(150, 0, "2026-01-01T00:00:00Z", "2026-10-01"), null);
  assert.equal(changePercent(150, 100, "2026-10-20T00:00:00Z", "2026-10-01"), null);
  assert.equal(changePercent(150, 100, null, "2026-10-01"), null);
});
