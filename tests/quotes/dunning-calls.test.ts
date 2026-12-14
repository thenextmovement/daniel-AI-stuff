import assert from "node:assert/strict";
import test from "node:test";
import type {
  DunningDashboard,
  DunningCaseSummary,
} from "../../src/lib/ops/dunning";
import {
  callQueue,
  olderThanTwoMonths,
  reminder,
} from "../../src/lib/ops/dunning-calls";
const today = Date.parse("2026-12-14T10:00:00Z");
const base = {
  key: "NEONT1",
  orderNumber: "#NEONT1",
  easybillInvoiceNumber: "#NEONT1",
  orderCreatedAt: "2026-10-13T21:59:59Z",
  courtEvents: [],
  amountCents: 12345,
  daysOverdue: 30,
  financialStatus: "pending",
  state: "action_required",
  shopifyOrderId: "1",
  currency: "EUR",
  easybillDocumentId: "123",
  blockers: [],
  lastSentAt: null,
} as unknown as DunningCaseSummary;
const dashboard = {
  sourceHealth: {
    bankComplete: true,
    bankFresh: true,
    shopifyLive: true,
    shopifyMirrorFresh: true,
    intakeComplete: true,
    intakeFresh: true,
    historicalFresh: true,
  },
  cases: [base],
} as DunningDashboard;
test("Berlin calendar boundaries include only strictly older orders", () => {
  assert.equal(olderThanTwoMonths(base.orderCreatedAt, today), true);
  for (const date of ["2026-10-13T22:00:00Z", "2026-11-16", "bad", null])
    assert.equal(olderThanTwoMonths(date, today), false);
  assert.equal(
    olderThanTwoMonths("2026-12-31", Date.parse("2027-02-28")),
    false,
  );
});
test("newest first with or without prior email", () => {
  const past = {
    ...base,
    key: "NEONT2",
    orderCreatedAt: "2025-03-11",
    lastSentAt: "2025-06-11",
  };
  assert.deepEqual(
    callQueue({ ...dashboard, cases: [past, base] }, today).rows,
    [base, past],
  );
  assert.doesNotMatch(reminder(base, false).body, /Gericht|bisherige|Trotz/);
  assert.match(
    reminder(past, true).subject,
    /^Bevorstehendes Gerichtsverfahren/,
  );
  assert.match(reminder(past, true).body, /123,45/);
});
test("paid, blocked, submitted and nominated stay out even if otherwise eligible", () => {
  for (const change of [
    { paused: true },
    { stopTag: true },
    { amountCents: 0 },
    { financialStatus: "paid" },
    { customerReplied: true },
    { paymentException: true },
    { courtEvents: [{ eventType: "application_submitted" }] },
    { courtNomination: {} },
    { blockers: ["Unklare Zahlung"] },
    { insolvencyCheck: { matchCount: 1 } },
    { preliminaryOnly: true },
  ])
    assert.equal(
      callQueue(
        { ...dashboard, cases: [{ ...base, ...change } as DunningCaseSummary] },
        today,
      ).rows.length,
      0,
    );
  assert.throws(() =>
    callQueue(
      {
        ...dashboard,
        sourceHealth: { ...dashboard.sourceHealth, bankFresh: false },
      },
      today,
    ),
  );
});
