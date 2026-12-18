import assert from "node:assert/strict";
import test from "node:test";
import type {
  DunningDashboard,
  DunningCaseSummary,
} from "../../src/lib/ops/dunning";
import {
  callQueue,
  canClarifyByPhone,
  deliveryCheck,
  reviewedTerms,
  olderThanTwoMonths,
  reminder,
  invoiceCopy,
  invoiceBlock,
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
  assert.match(reminder(past, true).body, /Trotz unserer Zahlungserinnerung sind für die Rechnung #NEONT1 noch 123,45/);
  assert.doesNotMatch(reminder(base, false).body, /Zahlungsnachweis|Gerichtskosten/);
  const multiple = reminder(past, true, true);
  for (const text of [multiple.body, multiple.html]) {
    assert.match(text, /Trotz unserer mehrfachen Zahlungserinnerungen/);
    assert.match(text, /Gerichtskosten.*Anwaltskosten.*Gerichtsvollzieherkosten/);
    assert.match(text, /sofort.*Zahlungsnachweis/);
  }
  assert.match(reminder(past, true).html, /Mika Zangane/);
  assert.match(reminder(past, true).html, /tel:\+4921154257240/);
  assert.doesNotMatch(
    reminder({ ...base, easybillInvoiceNumber: "<img onerror=alert()>" }, true)
      .html,
    /onerror=alert\(\)>/,
  );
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
import {
  verifiedBrief,
  signaturePhones,
  messageText,
  summarize,
} from "../../src/lib/ops/dunning-call-brief";
test("Signatur mit H und Mobil ohne zitierte eigene Rufnummer", () => {
  assert.deepEqual(
    signaturePhones(
      "H: +49 176 12345678\nMobil: +49(0)15140168111\nFax: 0309999999\nVon: Support\nTel: 03077777777",
    ),
    ["+4917612345678", "+4915140168111"],
  );
  assert.equal(messageText("Info [cid:1234]\nFrom: example"), "Info");
});
test("Zahlungsgrund nur aus einer belegten Kundenmail", () => {
  const m = {
    out: false,
    day: "10.12.",
    subject: "AW",
    party: "Kunde",
    text: "Wir zahlen nicht, weil die Rechnung fehlt.",
  };
  const value = {
    verlauf: "Test",
    grund: "Rechnung fehlt",
    beleg: m.text,
    nummer: 1,
    frage: "Kopie angekommen?",
  };
  assert.equal(verifiedBrief(value, [m]).reason, value.grund);
  assert.equal(verifiedBrief(value, [{ ...m, out: true }]).reason, "");
  assert.equal(
    verifiedBrief({ ...value, beleg: "Zahlung wurde vergessen" }, [m]).reason,
    "",
  );
  assert.equal(
    verifiedBrief({ ...value, beleg: "die Rechnung fehlt." }, [m]).reason,
    "",
  );
});
test("KI erhält alle Nachrichten und keine Werkzeuge, Ausfall bleibt erkennbar", async () => {
  const old = process.env.COMPANY_BRAIN_OPENAI_API_KEY,
    original = global.fetch;
  process.env.COMPANY_BRAIN_OPENAI_API_KEY = "test";
  const m = {
    out: false,
    day: "10.12.",
    subject: "AW",
    party: "Kunde",
    text: "Bitte Kopie senden.",
  };
  let body: any;
  try {
    global.fetch = async (_, options) => {
      body = JSON.parse(String(options?.body));
      return Response.json({
        output_text: JSON.stringify({
          verlauf: "Kopie erbeten",
          grund: "",
          beleg: "",
          nummer: 0,
          frage: "Angekommen?",
        }),
      });
    };
    const result = await summarize("NEONT1", "a", Array(28).fill(m));
    assert.equal(result?.story, "Kopie erbeten");
    assert.equal(JSON.parse(body.input).mails.length, 28);
    assert.equal(body.store, false);
    assert.equal(body.tools, undefined);
    global.fetch = async () => new Response(null, { status: 503 });
    assert.equal(await summarize("NEONT1", "b", [m]), null);
  } finally {
    global.fetch = original;
    if (old === undefined) delete process.env.COMPANY_BRAIN_OPENAI_API_KEY;
    else process.env.COMPANY_BRAIN_OPENAI_API_KEY = old;
  }
});

import { mailOverview } from "../../src/lib/ops/dunning-call-brief";
test("Überblick bei KI-Ausfall verbindet Rechnungsversand und Kundenwunsch ohne Signatur", () => {
  const m = {
    day: "08.09.",
    out: false,
    subject: "AW",
    party: "a@example.com",
    text: "Bitte Rechnung an b@example.com Danke Maria Muster GmbH H: +49 123456789",
  };
  const x = mailOverview([
    m,
    {
      ...m,
      out: true,
      subject: "Rechnung #NEONT1",
      party: "b@example.com",
      text: "anbei",
    },
  ]);
  assert.match(x.story, /ging die Rechnungs-Mail an b@example.com/);
  assert.match(x.story, /Bitte Rechnung/);
  assert.doesNotMatch(x.story, /Maria/);
  assert.match(x.question, /08.09./);
});
test("Nur bei 404 alternativer strukturierter Abruf mit identischem Verlauf", async () => {
  const old = process.env.COMPANY_BRAIN_OPENAI_API_KEY,
    original = global.fetch;
  process.env.COMPANY_BRAIN_OPENAI_API_KEY = "test";
  const m = {
    out: false,
    day: "10.12.",
    subject: "AW",
    party: "Kunde",
    text: "Bitte Kopie senden.",
  };
  const calls: any[] = [];
  try {
    global.fetch = async (url, options) => {
      calls.push([String(url), JSON.parse(String(options?.body))]);
      return calls.length === 1
        ? new Response(null, { status: 404 })
        : Response.json({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    verlauf: "Kopie erbeten",
                    grund: "",
                    beleg: "",
                    nummer: 0,
                    frage: "Angekommen?",
                  }),
                },
              },
            ],
          });
    };
    assert.equal(
      (await summarize("NEONT1", "404-test", [m]))?.story,
      "Kopie erbeten",
    );
    assert.equal(calls.length, 2);
    assert.equal(calls[1][0], "https://api.openai.com/v1/chat/completions");
    assert.equal(calls[1][1].store, false);
    assert.equal(calls[1][1].messages[1].content, calls[0][1].input);
  } finally {
    global.fetch = original;
    if (old === undefined) delete process.env.COMPANY_BRAIN_OPENAI_API_KEY;
    else process.env.COMPANY_BRAIN_OPENAI_API_KEY = old;
  }
});

test("December prepayment calls allow pending delivery but guard other terms", () => {
  const pending = {
    fulfillmentStatus: "unfulfilled",
    carrierDeliveryConfirmed: false,
  };
  assert.equal(
    deliveryCheck(pending, ["Versand nach Zahlung"], today),
    "prepayment",
  );
  for (const t of [
    "Sie zahlen nach Erhalt",
    "Kauf auf Rechnung",
    "Zahlungsziel 30 Tage",
  ])
    assert.equal(deliveryCheck(pending, [t], today), "check");
  assert.equal(deliveryCheck(pending, [], Date.parse("2026-12-18")), "prepayment");
  assert.equal(
    deliveryCheck({ ...pending, carrierDeliveryConfirmed: true }, [], today),
    "delivered",
  );
});

test("exclusions count each order once without exposing contact data", () => {
  const q = callQueue(
    {
      ...dashboard,
      cases: [
        base,
        { ...base, key: "A", paused: true, customerReplied: true },
        { ...base, key: "B", stopTag: true },
      ],
    },
    today,
  );
  assert.deepEqual(Object.values(q.excluded).flat().sort(), ["A", "B"]);
  assert.equal(q.withheld, 2);
});
test("negative Easybill entry only qualifies for clarification without other payment evidence", () => {
  const c = {
    ...base,
    bankPaymentsCents: 0,
    reviewedPaymentCents: 0,
    orderTotalCents: 12345,
  };
  assert.ok(canClarifyByPhone(c, 12345, -12345));
  for (const patch of [
    { financialStatus: "partially_paid" },
    { bankPaymentsCents: 1 },
    { reviewedPaymentCents: 1 },
    { paymentReviewNote: "check" },
    { orderTotalCents: 12346 },
  ])
    assert.ok(!canClarifyByPhone({ ...c, ...patch }, 12345, -12345));
  assert.ok(!canClarifyByPhone(c, 12345, 100));
  assert.ok(!canClarifyByPhone(c, 12346, -100));
});
test("reviewed callbacks expire and never bypass holds, payment or a changed document", () => {
  const c = {
    ...base,
    key: "NEONT4586",
    shopifyOrderId: "8442136297739",
    easybillDocumentId: "3647234356",
    easybillInvoiceNumber: "#NEONT4586",
    amountCents: 4760,
    orderTotalCents: 4760,
    pauseVersion: 0,
    bankPaymentsCents: 0,
    reviewedPaymentCents: 0,
    preliminaryOnly: true,
    state: "data_issue",
    blockers: [
      "Versand blockiert: Bestandskundenschutz: bezahlter Vorauftrag derselben Firma",
      "Automatischer Versand blockiert; letzten Prüfgrund prüfen",
    ],
  } as DunningCaseSummary;
  const check = (patch: Partial<DunningCaseSummary>, now = today) =>
    callQueue({ ...dashboard, cases: [{ ...c, ...patch }] }, now).rows.length;
  assert.equal(check({}), 1);
  for (const patch of [
    { paused: true },
    { customerReplied: true },
    { bankPaymentsCents: 1 },
    { easybillDocumentId: "999" },
    { blockers: [...c.blockers, "Stop"] },
    { pauseVersion: 1 },
    { key: "NEONT7777" },
  ])
    assert.equal(check(patch), 0);
  assert.equal(check({}, Date.parse("2026-12-18")), 0);
});

test("immediate payment boilerplate preserves any separate deferred agreement", () => {
  const terms =
    "Zahlbar sofort. Falls wir Ihnen schriftlich eine Zahlung nach Zustellung bestätigt haben, gilt stattdessen diese Vereinbarung.";
  assert.equal(
    deliveryCheck(base, [reviewedTerms(terms)], today),
    "prepayment",
  );
  assert.equal(
    deliveryCheck(
      base,
      [reviewedTerms(terms + " Zahlung nach Lieferung vereinbart.")],
      today,
    ),
    "check",
  );
});

import {
  excludedCases,
  type ReviewRecord,
} from "../../src/lib/ops/dunning-excluded";
test("review data only appears for currently excluded cases matching both identifiers", () => {
  const record = { case_key: base.key, shopify_order_id: "42" } as ReviewRecord;
  const entry = { ...base, shopifyOrderId: "42" };
  const reasons = { Pause: [entry.key] };
  assert.deepEqual(excludedCases([entry], {}, [record]), []);
  assert.equal(excludedCases([entry], reasons, [record])[0].record, record);
  assert.equal(
    excludedCases([entry], reasons, [{ ...record, case_key: "other" }])[0]
      .record,
    undefined,
  );
  assert.equal(
    excludedCases([{ ...entry, shopifyOrderId: "43" }], reasons, [record])[0]
      .record,
    undefined,
  );
  assert.equal(excludedCases([entry], reasons, [])[0].reason, "Pause");
});

import { callFlag } from "../../src/lib/ops/dunning-call-flags";
test("review flags are internal and deduplicate nominations across reviewers", () => {
  const a = callFlag(base, "A", "letter", "one")!;
  assert.equal(a.action, "ops_dunning_call_review_flag");
  assert.equal(a.id, callFlag(base, "B", "letter", "two")!.id);
  assert.notEqual(
    a.id,
    callFlag({ ...base, key: "other" }, "A", "letter", "one")!.id,
  );
  assert.equal(callFlag(base, "A", "send", "mail"), undefined);
  assert.equal(callFlag(base, "A", "court", "test"), undefined);
  assert.equal(callFlag(base, "A", "clarify", " "), undefined);
  assert.equal(callFlag(base, "A", "memo", "x".repeat(361)), undefined);
  assert.equal(callFlag(base, "A", "memo", " Notiz ")!.metadata.note, "Notiz");
});

test("Telefonaktion: relative Frist und separate Rechnung ohne CC", () => {
  const last = reminder(base, true);
  assert.match(last.body, /nächsten Werktag/);
  assert.doesNotMatch(last.subject + last.html + reminder(base, false).body, /Freitag|1[78]\.12\.2026/);
  const copy = invoiceCopy(base, " Buchhaltung+1@Firma.de ");
  assert.ok(copy);
  assert.equal(copy.to, "buchhaltung+1@firma.de");
  assert.deepEqual(copy.cc, []);
  assert.match(copy.subject, /#NEONT1/);
  assert.match(copy.html, /Anhang.*umgehend/);
  assert.doesNotMatch(copy.html + copy.subject, /Inkasso|Gericht|Mahnung|Werktag/);
  for (const address of ["", "a@b.de,c@d.de", "a@b.de\nBcc:x@y.de", "support@neontrip.de", "x@a..de", null])
    assert.equal(invoiceCopy(base, address), null);
});

test("Invoice copies ignore reminder scheduling only and keep contact holds", () => {
  const hidden = { ...base, state: "data_issue" as const, blockers: ["Nächste Stufe ist noch nicht fällig"] };
  assert.equal(callQueue({...dashboard, cases:[hidden]}, today).rows.length, 0);
  assert.equal(invoiceBlock(hidden), null);
  assert.equal(invoiceBlock({...hidden, preliminaryOnly:true, blockers:["Automatik ausgeschlossen: final_stage_review"]}), null);
  assert.ok(invoiceBlock({...hidden, preliminaryOnly:true, blockers:["Versand blockiert: Bestandskundenschutz"]}));
  for (const change of [{paused:true}, {customerReplied:true}, {bankPaymentsCents:100},
      {state:"closed" as const}, {financialStatus:"paid"}, {blockers:["Unbekannte Sperre"]}])
    assert.ok(invoiceBlock({...hidden,...change}));
  assert.ok(invoiceBlock(hidden, "Reklamation"));
});
