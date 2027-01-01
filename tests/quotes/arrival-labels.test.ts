import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Temporal } from "@js-temporal/polyfill";
import { isArrivalLabelsRequestAuthorized, isArrivalLabelsRunRequestAuthorized, isArrivalPrintWorkerAuthorized } from "../../src/lib/ops/arrival-labels/auth";
import {
  ArrivalIntegrationError,
  berlinDayBounds,
  collectDhlOutlookMessages,
  collectShopifyOrderNodes,
  fetchWithRetry,
  type ArrivalDataClients,
} from "../../src/lib/ops/arrival-labels/clients";
import {
  ARRIVAL_LABEL_CREATE_INVOICE_LIST_ID,
  ARRIVAL_LABEL_CREATE_INVOICE_LIST_NAME,
  ARRIVAL_LABEL_DEFAULT_TRELLO_BOARD_ID,
  ARRIVAL_LABEL_SIGN_SHIPPED_LIST_ID,
  ARRIVAL_LABEL_TRELLO_TITLE_PATTERN_VERSION,
  arrivalsFromDhlMessages,
  arrivalsFromTrelloSignShipped,
  assessDestinationGate,
  assessShopifyAutomationGate,
  assessTrelloAutomationGate,
  buildIdempotencyKey,
  classifyShipping,
  decideArrivalCase,
  extractDhlTrackingNumbers,
  extractTrailingDhlExpressTracking,
  findTrelloCardForTracking,
  isAutomationSafeOrderNote,
  isDimmerSpecialCase,
  lastSixOfTracking,
  mergeDhlArrivals,
  relevantOrderNote,
  resolveShopifyOrder,
  selectDpdProduct,
  type DhlMailEvidence,
  type ProductConfig,
  type ShopifyOrderEvidence,
  type TrelloCardEvidence,
  type TrelloSignShippedTriggerSettings,
} from "../../src/lib/ops/arrival-labels/domain";
import { runArrivalLabels } from "../../src/lib/ops/arrival-labels/service";

const standardOrder: ShopifyOrderEvidence = {
  id: "gid://shopify/Order/100",
  name: "#NEONT100",
  adminUrl: "https://neontrip.myshopify.com/admin/orders/100",
  customerName: "Ada Beispiel",
  financialStatus: "paid",
  note: null,
  shippingAddress: {
    name: "Ada Beispiel",
    company: null,
    address1: "Musterstrasse 1",
    address2: null,
    zip: "10115",
    city: "Berlin",
    provinceCode: "BE",
    country: "Deutschland",
    countryCodeV2: "DE",
  },
  customAttributes: [],
  tags: [],
  lineItems: [{ title: "Neonschild", quantity: 1 }],
  shippingLines: [{ title: "Standard Versand", code: "standard" }],
  fulfillments: [],
};

const config: ProductConfig = {
  version: "test-v1",
  enabled: true,
  standardProductCode: "DPD_CLASSIC_TEST",
  expressProductMapping: {
    express: "DPD_EXPRESS_TEST",
    express_09: "DPD_EXPRESS_09_TEST",
    express_12: "DPD_EXPRESS_12_TEST",
    urgent: "DPD_URGENT_TEST",
  },
  euProductMapping: {
    standard: "DPD_EU_CLASSIC_TEST",
    express: "DPD_EU_EXPRESS_TEST",
  },
  printerKey: "shipping-a6",
  printMedia: "A6",
  deliveryNotePrinterKey: "office-a4",
  deliveryNotePrintMedia: "A4",
};

const trelloTriggerSettings: TrelloSignShippedTriggerSettings = {
  enabled: true,
  enabledAfter: "2026-07-20T08:00:00Z",
  boardId: ARRIVAL_LABEL_DEFAULT_TRELLO_BOARD_ID,
  sourceListId: ARRIVAL_LABEL_SIGN_SHIPPED_LIST_ID,
  sourceListName: "Sign SHIPPED (NEON TRIP)",
  titlePatternVersion: ARRIVAL_LABEL_TRELLO_TITLE_PATTERN_VERSION,
};

function arrival(trackingNumber = "1234567890") {
  return {
    trackingNumber,
    lastSix: trackingNumber.slice(-6),
    localDate: "2026-07-20",
    deliveryState: "due_today" as const,
    expectedArrivalAt: null,
    messageIds: ["mail-1"],
    sourceKinds: ["outlook_dhl" as const],
    trelloTrigger: null,
  };
}

function card(name = "1234567890 | #NEONT100 | Ada Beispiel"): TrelloCardEvidence {
  return { id: "card-1", name, url: "https://trello.example.invalid/card-1" };
}

function signShippedCard(name = "#NEONT100 | Ada Beispiel | 1234567890"): TrelloCardEvidence {
  return {
    id: "66a000000000000000000001",
    name,
    url: "https://trello.example.invalid/sign-shipped",
    boardId: ARRIVAL_LABEL_DEFAULT_TRELLO_BOARD_ID,
    listId: ARRIVAL_LABEL_SIGN_SHIPPED_LIST_ID,
    listName: "Sign SHIPPED (NEON TRIP)",
    dateLastActivity: "2026-07-20T08:01:00Z",
  };
}

test("DHL tracking extraction is contextual, complete and deduplicated", () => {
  const text = "DHL Express Sendungsnummer: 2619 113 486; Tracking number 2619113486; Rechnung 1234567890";
  assert.deepEqual(extractDhlTrackingNumbers(text), ["2619113486"]);
  assert.equal(lastSixOfTracking("2619113486"), "113486");
  assert.equal(lastSixOfTracking("2619000486"), "000486");
  assert.throws(() => lastSixOfTracking("12345"), /mindestens sechs/);
});

test("today arrivals are deduplicated and retain all Outlook evidence", () => {
  const messages: DhlMailEvidence[] = ["a", "b"].map((messageId) => ({
    messageId,
    receivedAt: "2026-07-20T06:00:00Z",
    senderAddress: "DHL Express <tracking@example.invalid>",
    subject: "Ihre DHL Express Sendung kommt HEUTE",
    bodyText: "Sendungsnummer: 2619113486",
  }));
  const result = arrivalsFromDhlMessages(messages, "2026-07-20");
  assert.equal(result.length, 1);
  assert.deepEqual(result[0].messageIds, ["a", "b"]);
});

test("DHL relative dates are evaluated in Europe/Berlin, not by server UTC", () => {
  const messages: DhlMailEvidence[] = [{
    messageId: "tomorrow",
    receivedAt: "2026-07-19T21:30:00Z",
    senderAddress: "DHL Express <tracking@example.invalid>",
    subject: "Ihre Sendung kommt MORGEN",
    bodyText: "DHL Express Sendungsnummer: 1234567890",
  }];
  assert.equal(arrivalsFromDhlMessages(messages, "2026-07-20").length, 1);
  assert.equal(arrivalsFromDhlMessages(messages, "2026-07-19").length, 0);
});

test("confirmed German and English delivery mails become delivered_today, future notices do not", () => {
  const base = {
    receivedAt: "2026-07-20T08:00:00Z",
    senderAddress: "DHL Express <tracking@express.dhl.com>",
    bodyText: "DHL Express Sendungsnummer: 2619113486",
  };
  for (const subject of ["Ihre Sendung wurde zugestellt", "Your shipment has been delivered", "Delivery complete"]) {
    const result = arrivalsFromDhlMessages([{ ...base, messageId: subject, subject }], "2026-07-20");
    assert.equal(result[0]?.deliveryState, "delivered_today", subject);
  }
  for (const subject of ["Ihre Sendung wird heute zugestellt", "Your shipment is out for delivery"]) {
    const result = arrivalsFromDhlMessages([{ ...base, messageId: subject, subject }], "2026-07-20");
    assert.notEqual(result[0]?.deliveryState, "delivered_today", subject);
  }
});

test("Trello matching requires the complete incoming DHL number", () => {
  const cards = [card("2619113486 | #NEONT100"), card("3486 | falscher Kurztreffer")];
  assert.equal(findTrelloCardForTracking(cards, "2619113486").card?.name, cards[0].name);
  assert.equal(findTrelloCardForTracking(cards, "9999993486").card, null);
});

test("Sign SHIPPED accepts only an exact ten-digit DHL number at the title end", () => {
  assert.equal(extractTrailingDhlExpressTracking("#NEONT100 | 2619113486"), "2619113486");
  for (const invalid of [
    "#NEONT100 | 2619113486 | Eilig",
    "#NEONT100 | 12619113486",
    "#NEONT100 | 261911348",
    "#NEONT100x2619113486",
  ]) {
    assert.equal(extractTrailingDhlExpressTracking(invalid), null, invalid);
  }

  const result = arrivalsFromTrelloSignShipped(
    [signShippedCard("#NEONT100 | Ada Beispiel | 2619113486")],
    "2026-07-20",
    trelloTriggerSettings,
  );
  assert.equal(result.length, 1);
  assert.equal(result[0].trackingNumber, "2619113486");
  assert.equal(result[0].lastSix, "113486");
  assert.equal(result[0].deliveryState, "unknown");
  assert.deepEqual(result[0].messageIds, []);
  assert.deepEqual(result[0].sourceKinds, ["trello_sign_shipped"]);
});

test("Create Invoice with valid tracking no longer triggers label purchase", () => {
  const createInvoiceCard = {
    ...signShippedCard("50cm | #NEONT4568 Thomas Rehberg | 8109922111"),
    listId: ARRIVAL_LABEL_CREATE_INVOICE_LIST_ID,
    listName: ARRIVAL_LABEL_CREATE_INVOICE_LIST_NAME,
  };
  const result = arrivalsFromTrelloSignShipped(
    [createInvoiceCard],
    "2026-08-12",
    trelloTriggerSettings,
  );
  assert.deepEqual(result, []);
});

test("Sign SHIPPED uses current list membership even for cards last changed before activation", () => {
  const historical = { ...signShippedCard(), dateLastActivity: "2026-07-20T07:59:59Z" };
  const withoutActivity = { ...signShippedCard(), dateLastActivity: null };
  assert.equal(arrivalsFromTrelloSignShipped([historical], "2026-07-20", trelloTriggerSettings).length, 1);
  assert.equal(arrivalsFromTrelloSignShipped([withoutActivity], "2026-07-20", trelloTriggerSettings).length, 1);
});

test("Sign SHIPPED fails closed for disabled, wrong-board and wrong-list cards", () => {
  const valid = signShippedCard();
  const variants = [
    { ...valid, boardId: "66b000000000000000000001" },
    { ...valid, listId: "66c000000000000000000001" },
    { ...valid, listName: "Sign Arrived" },
  ];
  assert.deepEqual(arrivalsFromTrelloSignShipped([valid], "2026-07-20", { ...trelloTriggerSettings, enabled: false }), []);
  for (const variant of variants) {
    assert.deepEqual(arrivalsFromTrelloSignShipped([variant], "2026-07-20", trelloTriggerSettings), []);
  }
});

test("Create Invoice also remains ineligible with a spoofed list name or list id", () => {
  const valid = {
    ...signShippedCard("#NEONT4568 | Thomas Rehberg | 8109922111"),
    listId: ARRIVAL_LABEL_CREATE_INVOICE_LIST_ID,
    listName: ARRIVAL_LABEL_CREATE_INVOICE_LIST_NAME,
  };
  const variants = [
    { ...valid, listName: "Create Invoice" },
    { ...valid, listId: "66c000000000000000000001" },
  ];
  for (const variant of variants) {
    assert.deepEqual(arrivalsFromTrelloSignShipped([variant], "2026-08-12", trelloTriggerSettings), []);
  }
});

test("Outlook pagination reaches a DHL message after the former five-page boundary", async () => {
  let calls = 0;
  const messages = await collectDhlOutlookMessages(
    "https://graph.microsoft.com/v1.0/users/support%40neontrip.de/mailFolders/inbox/messages?$top=100",
    "test-token",
    {
      allowedDomains: ["dhl.com"],
      maxPages: 10,
      async fetchPage() {
        calls += 1;
        if (calls < 6) {
          return Response.json({
            value: [],
            "@odata.nextLink": `https://graph.microsoft.com/v1.0/users/support@neontrip.de/mailFolders('inbox')/messages?$skiptoken=${calls}`,
          });
        }
        return Response.json({
          value: [{
            id: "late-dhl-mail",
            subject: "DHL Express Zustellung heute",
            body: { content: "Sendungsnummer 1234567890", contentType: "text" },
            receivedDateTime: "2026-08-10T08:00:00Z",
            from: { emailAddress: { address: "tracking@express.dhl.com", name: "DHL Express" } },
          }],
        });
      },
    },
  );
  assert.equal(calls, 6);
  assert.equal(messages[0]?.messageId, "late-dhl-mail");
});

test("Outlook next links stay in the original mailbox and inbox", async () => {
  const initial = "https://graph.microsoft.com/v1.0/users/support%40neontrip.de/mailFolders/inbox/messages";
  for (const link of [
    initial.replace("support", "other"),
    initial.replace("/inbox", "('sentitems')"),
    initial.replace("graph.microsoft.com", "example.org"),
    initial.replace("graph.microsoft.com", "graph.microsoft.com:8443"),
  ]) {
    let calls = 0;
    await assert.rejects(
      () => collectDhlOutlookMessages(initial, "test-token", {
        allowedDomains: ["dhl.com"],
        maxPages: 2,
        async fetchPage() {
          calls += 1;
          return Response.json({ value: [], "@odata.nextLink": link });
        },
      }),
      (error: unknown) => error instanceof ArrivalIntegrationError && error.code === "graph_outlook_next_link_invalid",
    );
    assert.equal(calls, 1);
  }
});

test("Outlook pagination fails visibly instead of silently truncating", async () => {
  await assert.rejects(
    () => collectDhlOutlookMessages(
      "https://graph.microsoft.com/v1.0/users/support%40neontrip.de/mailFolders/inbox/messages?$top=100",
      "test-token",
      {
        allowedDomains: ["dhl.com"],
        maxPages: 2,
        async fetchPage() {
          return Response.json({
            value: [],
            "@odata.nextLink": "https://graph.microsoft.com/v1.0/users/support%40neontrip.de/mailFolders/inbox/messages?$skiptoken=next",
          });
        },
      },
    ),
    (error: unknown) => error instanceof ArrivalIntegrationError && error.code === "graph_outlook_page_limit_exceeded",
  );
});

test("Shopify pagination includes orders after the first 250 results", async () => {
  const cursors: Array<string | null> = [];
  const nodes = await collectShopifyOrderNodes("created_at:>=2026-04-12", async (_query, after) => {
    cursors.push(after);
    if (after === null) {
      return {
        nodes: [{ id: "gid://shopify/Order/first-page" }],
        pageInfo: { hasNextPage: true, endCursor: "cursor-250" },
      };
    }
    return {
      nodes: [{ id: "gid://shopify/Order/second-page" }],
      pageInfo: { hasNextPage: false, endCursor: null },
    };
  });
  assert.deepEqual(cursors, [null, "cursor-250"]);
  assert.deepEqual(nodes.map((node) => node.id), [
    "gid://shopify/Order/first-page",
    "gid://shopify/Order/second-page",
  ]);
});

test("Shopify pagination fails visibly instead of silently truncating", async () => {
  await assert.rejects(
    () => collectShopifyOrderNodes(
      "created_at:>=2026-04-12",
      async (_query, after) => ({
        nodes: [],
        pageInfo: { hasNextPage: true, endCursor: after === null ? "cursor-1" : "cursor-2" },
      }),
      2,
    ),
    (error: unknown) => error instanceof ArrivalIntegrationError && error.code === "shopify_page_limit_exceeded",
  );
});

test("Outlook and Trello signals merge by full DHL number and preserve delivery evidence", () => {
  const outlook = arrivalsFromDhlMessages([{
    messageId: "mail-merge",
    receivedAt: "2026-07-20T08:05:00Z",
    senderAddress: "DHL Express <tracking@express.dhl.com>",
    subject: "Ihre DHL Express Sendung kommt HEUTE",
    bodyText: "Sendungsnummer: 1234567890",
  }], "2026-07-20");
  const trello = arrivalsFromTrelloSignShipped([signShippedCard()], "2026-07-20", trelloTriggerSettings);
  const merged = mergeDhlArrivals(outlook, trello);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].deliveryState, "due_today");
  assert.deepEqual(merged[0].sourceKinds, ["outlook_dhl", "trello_sign_shipped"]);
  assert.deepEqual(merged[0].messageIds, ["mail-merge"]);
  assert.deepEqual(merged[0].trelloTrigger?.cardIds, ["66a000000000000000000001"]);
});

test("Shopify matching prefers an explicit exact order number and rejects ambiguity", () => {
  const explicit = resolveShopifyOrder({ card: card(), orders: [standardOrder], customerNameHints: [] });
  assert.equal(explicit.order?.id, standardOrder.id);
  const ambiguous = resolveShopifyOrder({
    card: card("1234567890 | Ada Beispiel"),
    orders: [standardOrder, { ...standardOrder, id: "gid://shopify/Order/101", name: "#NEONT101" }],
    customerNameHints: ["Ada Beispiel"],
  });
  assert.equal(ambiguous.order, null);
  assert.match(ambiguous.error || "", /2 Shopify/);
});

test("Shopify matching uses exact Trello Card ID before customer-name fallback", () => {
  const trelloCard = card("6282003033 | UPDATE: OUTDOOR | David Thom");
  trelloCard.id = "6a4f3ae8fa1d99955edebf3f";
  const wrongSameCustomer: ShopifyOrderEvidence = {
    ...standardOrder,
    id: "gid://shopify/Order/4527",
    name: "#NEONT4527",
    customerName: "David Thom",
    customAttributes: [{ key: "Trello Card ID", value: "6a509e3710385084448c0b42" }],
  };
  const rightSameCustomer: ShopifyOrderEvidence = {
    ...standardOrder,
    id: "gid://shopify/Order/4528",
    name: "#NEONT4528",
    customerName: "David Thom",
    customAttributes: [{ key: "Trello Card ID", value: "6a4f3ae8fa1d99955edebf3f" }],
  };
  const result = resolveShopifyOrder({
    card: trelloCard,
    orders: [wrongSameCustomer, rightSameCustomer],
    customerNameHints: ["David Thom"],
  });
  assert.equal(result.order?.id, "gid://shopify/Order/4528");
  assert.equal(result.error, null);
});

test("100 pieces single color dimmers are a special case without Shopify", () => {
  const special = card("5538051234 | 100 pieces Single color Dimmers");
  assert.equal(isDimmerSpecialCase(special), true);
  const decision = decideArrivalCase({
    arrival: arrival("5538051234"),
    trelloCards: [special],
    shopifyOrders: [],
    productConfig: config,
  });
  assert.equal(decision.status, "special_case");
  assert.equal(decision.shopifyOrder, null);
  assert.equal(decision.selectedDpdProduct, null);
});

test("manual Trello lists are hard stops and can only block automation", () => {
  for (const listName of ["Problem with Sign", "Problems with Signs", "Problem mit Schild", "Manual Review", "Manuelle Prüfung", "Sonderfälle"]) {
    assert.equal(assessTrelloAutomationGate({ ...card(), listName }).blocked, true, listName);
  }
  const manualCard = { ...card(), listName: "Problem with Sign" };
  const decision = decideArrivalCase({
    arrival: arrival(),
    trelloCards: [manualCard],
    shopifyOrders: [standardOrder],
    productConfig: config,
  });
  assert.equal(decision.status, "manual_review");
  assert.equal(decision.shopifyOrder?.id, standardOrder.id);
  assert.equal(decision.selectedDpdProduct, null);
  assert.deepEqual(decision.reasons, ["trello_manual_list"]);
});

test("Shopify express shipping and rush selections choose DPD Express 12", () => {
  for (const title of [
    "Express-Versand",
    "Express Versand Aufpreis 1.7.26",
    "3D Expressversand ca. 14 Werktage",
    "Eilauftrag / Prio",
    "Eilauftrag 4 Tage",
    "Express-Produktion 7 Tage",
  ]) {
    const result = classifyShipping({ ...standardOrder, lineItems: [{ title, quantity: 1 }], shippingLines: [] });
    assert.deepEqual(result, { shippingClass: "express_12", conflict: null }, title);
  }

  const expressShippingLine = classifyShipping({
    ...standardOrder,
    lineItems: [{ title: "Neonschild", quantity: 1 }],
    shippingLines: [{ title: "Express", code: "express" }],
  });
  assert.deepEqual(expressShippingLine, { shippingClass: "express_12", conflict: null });

  const standardAndExpress = classifyShipping({
    ...standardOrder,
    lineItems: [
      { title: "Standard-Versand", quantity: 2 },
      { title: "Express-Versand", quantity: 1 },
    ],
    shippingLines: [],
  });
  assert.deepEqual(standardAndExpress, { shippingClass: "express_12", conflict: null });

  for (const title of ["Priorisierte Produktion 12 Tage", "Express Design Neon Logo"]) {
    const result = classifyShipping({ ...standardOrder, lineItems: [{ title, quantity: 1 }], shippingLines: [] });
    assert.deepEqual(result, { shippingClass: "standard", conflict: null }, title);
  }

  const ignoredNonShopifyEvidence = classifyShipping(
    { ...standardOrder, note: "Expressversand", lineItems: [{ title: "Neonschild", quantity: 1 }], shippingLines: [] },
    { ...card(), description: "Eilauftrag, bitte Express" },
  );
  assert.deepEqual(ignoredNonShopifyEvidence, { shippingClass: "standard", conflict: null });

  const unsupportedShipping = classifyShipping({
    ...standardOrder,
    lineItems: [{ title: "Direktfahrt Lieferung Koeln", quantity: 1 }],
    shippingLines: [],
  });
  assert.deepEqual(unsupportedShipping, { shippingClass: "unknown", conflict: null });

  const wrongDeadline = classifyShipping({
    ...standardOrder,
    lineItems: [{ title: "Neonschild", quantity: 1 }],
    shippingLines: [{ title: "DPD Express 18:00", code: "express" }],
  });
  assert.equal(wrongDeadline.shippingClass, "unknown");
  assert.match(wrongDeadline.conflict || "", /nicht 12:00 Uhr/);

  const unsupportedServiceCode = classifyShipping({
    ...standardOrder,
    lineItems: [{ title: "Neonschild", quantity: 1 }],
    shippingLines: [{ title: "Express", code: "DPD_DE_EXPRESS_0830" }],
  });
  assert.equal(unsupportedServiceCode.shippingClass, "unknown");
  assert.match(unsupportedServiceCode.conflict || "", /nicht 12:00 Uhr/);

  assert.equal(selectDpdProduct("express_09", config), "DPD_EXPRESS_09_TEST");
  assert.equal(selectDpdProduct("express_12", config), "DPD_EXPRESS_12_TEST");
  assert.equal(selectDpdProduct("express_18", config), null);
});

test("an Express-Versand order plans the approved DPD Express 12 product", () => {
  const expressOrder: ShopifyOrderEvidence = {
    ...standardOrder,
    lineItems: [
      { title: "Neonschild", quantity: 1 },
      { title: "Express-Versand", quantity: 1 },
    ],
    shippingLines: [],
  };
  const decision = decideArrivalCase({
    arrival: arrival(),
    trelloCards: [card()],
    shopifyOrders: [expressOrder],
    productConfig: config,
  });
  assert.equal(decision.status, "label_planned");
  assert.equal(decision.shippingClass, "express_12");
  assert.equal(decision.selectedDpdProduct, "DPD_EXPRESS_12_TEST");
});

test("an Eilauftrag order plans the approved DPD Express 12 product", () => {
  const rushOrder: ShopifyOrderEvidence = {
    ...standardOrder,
    lineItems: [
      { title: "Neonschild", quantity: 1 },
      { title: "Eilauftrag 4 Tage", quantity: 1 },
    ],
    shippingLines: [],
  };
  const decision = decideArrivalCase({
    arrival: arrival(),
    trelloCards: [card()],
    shopifyOrders: [rushOrder],
    productConfig: config,
  });
  assert.equal(decision.status, "label_planned");
  assert.equal(decision.shippingClass, "express_12");
  assert.equal(decision.selectedDpdProduct, "DPD_EXPRESS_12_TEST");
});

test("an older order fulfillment does not block a different incoming DHL shipment", () => {
  const reference: ShopifyOrderEvidence = {
    ...standardOrder,
    id: "gid://shopify/Order/4498",
    name: "#NEONT4498",
    customerName: "Alexander Walden",
    fulfillments: [{
      id: "gid://shopify/Fulfillment/reference",
      status: "SUCCESS",
      trackingCompany: "DPD",
      trackingNumber: "01476817678011",
      trackingUrl: null,
    }],
  };
  const decision = decideArrivalCase({
    arrival: arrival("2619113486"),
    trelloCards: [card("2619113486 | #NEONT4498 | Alexander Walden")],
    shopifyOrders: [reference],
    productConfig: config,
  });
  assert.equal(decision.status, "label_planned");
  assert.equal(decision.existingDpdTracking, null);
  assert.equal(decision.selectedDpdProduct, "DPD_CLASSIC_TEST");
});

test("ordinary Shopify notes allow labels while missing product mapping still holds", () => {
  const withNote = decideArrivalCase({
    arrival: arrival(), trelloCards: [card()], shopifyOrders: [{ ...standardOrder, note: "Bitte andere Farbe" }], productConfig: config,
  });
  assert.equal(withNote.status, "label_planned");
  assert.equal(withNote.manualReviewReason, null);
  const noConfig = decideArrivalCase({ arrival: arrival(), trelloCards: [card()], shopifyOrders: [standardOrder], productConfig: null });
  assert.equal(noConfig.status, "manual_review");
  assert.match(noConfig.manualReviewReason || "", /DPD-Produkt/);
});

test("open Shopify payment status is audit-only and never blocks an otherwise valid arrival label", () => {
  for (const financialStatus of ["pending", "authorized", "partially_paid", "unknown"] as const) {
    const order: ShopifyOrderEvidence = { ...standardOrder, financialStatus };
    const decision = decideArrivalCase({
      arrival: arrival(),
      trelloCards: [card()],
      shopifyOrders: [order],
      productConfig: config,
    });
    assert.equal(decision.status, "label_planned", financialStatus);
    assert.equal(decision.selectedDpdProduct, "DPD_CLASSIC_TEST", financialStatus);
    assert.equal(decision.shopifyOrder?.financialStatus, financialStatus);
    assert.deepEqual(decision.reasons, []);
  }
});

test("refunded, voided and expired orders remain manual-review cases", () => {
  for (const financialStatus of ["refunded", "voided", "expired"] as const) {
    const decision = decideArrivalCase({
      arrival: arrival(),
      trelloCards: [card()],
      shopifyOrders: [{ ...standardOrder, financialStatus }],
      productConfig: config,
    });
    assert.equal(decision.status, "manual_review", financialStatus);
    assert.equal(decision.selectedDpdProduct, null, financialStatus);
    assert.ok(decision.reasons.includes("payment_terminal_status"), financialStatus);
  }
});

test("NEONTRIP offer metadata and unrelated additions do not hold parcel automation", () => {
  const offerId = "cmabc123456789";
  const publicToken = "_xRsfRkigEtPxgkXGBn7uDigErOGrmodund2IhoRALI";
  const note = [
    "NEONTRIP Angebot: A/N 14258",
    `Angebotslink: https://angebote.neontrip.de/offer/${publicToken}`,
    `PDF Snapshot: https://angebote.neontrip.de/offer/${publicToken}/pdf`,
    "Netto: 903 / MwSt: 171.57 / Brutto: 1074.57",
  ].join("\n");
  const customAttributes = [
    { key: "NEONTRIP Offer ID", value: offerId },
    { key: "NEONTRIP Offer Number", value: "A/N 14258" },
    { key: "NEONTRIP Offer URL", value: `https://angebote.neontrip.de/offer/${publicToken}` },
    { key: "NEONTRIP PDF Snapshot", value: `https://angebote.neontrip.de/offer/${publicToken}/pdf` },
    { key: "Trello Card ID", value: "0123456789abcdef01234567" },
    { key: "Idempotency Key", value: `offer:${offerId}:shopify-sale:v1` },
    { key: "Invoice Mail Intended", value: "customer_email_suppressed_for_billing_cutover" },
  ];
  assert.equal(assessShopifyAutomationGate({ ...standardOrder, note, customAttributes }).blocked, false);
  assert.equal(assessShopifyAutomationGate({
    ...standardOrder,
    note,
    customAttributes: customAttributes.filter((attribute) => attribute.key !== "Invoice Mail Intended"),
  }).blocked, false);
  const legacyPdfUrl = `https://angebote.neontrip.de/api/public/offers/${publicToken}/pdf`;
  const legacyNote = note.replace(`https://angebote.neontrip.de/offer/${publicToken}/pdf`, legacyPdfUrl);
  const legacyAttributes = customAttributes.map((attribute) => attribute.key === "NEONTRIP PDF Snapshot"
    ? { ...attribute, value: legacyPdfUrl }
    : attribute);
  assert.equal(assessShopifyAutomationGate({ ...standardOrder, note: legacyNote, customAttributes: legacyAttributes }).blocked, false);
  const mismatchedPdfToken = assessShopifyAutomationGate({
    ...standardOrder,
    note,
    customAttributes: customAttributes.map((attribute) => attribute.key === "NEONTRIP PDF Snapshot"
      ? { ...attribute, value: "https://angebote.neontrip.de/offer/differentToken123/pdf" }
      : attribute),
  });
  assert.equal(mismatchedPdfToken.blocked, false);
  const billingOnlyAdditions = assessShopifyAutomationGate({
    ...standardOrder,
    note: ["Lagerware", note, "Projektnummer: Interne Referenz"].join("\n"),
    customAttributes: [
      ...customAttributes,
      { key: "Rechnungs-E-Mail", value: "billing@example.invalid" },
      { key: "Projektnummer", value: "Interne Referenz" },
    ],
  });
  assert.equal(billingOnlyAdditions.blocked, false);
  const extraLine = assessShopifyAutomationGate({ ...standardOrder, note: `${note}\nBitte hinten ablegen`, customAttributes });
  assert.equal(extraLine.blocked, false);
  const unknownAttribute = assessShopifyAutomationGate({
    ...standardOrder,
    note,
    customAttributes: [...customAttributes, { key: "Abweichung", value: "manuell" }],
  });
  assert.equal(unknownAttribute.blocked, false);
});

test("billing and internal contact metadata can plan standard and Express 12 arrival labels", () => {
  const offerId = "cmabc123456789";
  const publicToken = "_xRsfRkigEtPxgkXGBn7uDigErOGrmodund2IhoRALI";
  const note = [
    "Lagerware",
    "NEONTRIP Angebot: A/N 14258",
    "Projektnummer: Interne Referenz",
    "Nerdy-Forms_ID: 101dcb01-291d-4a22-a624-5fb0f2dbcccd",
    `Angebotslink: https://angebote.neontrip.de/offer/${publicToken}`,
    `PDF Snapshot: https://angebote.neontrip.de/offer/${publicToken}/pdf`,
    "Netto: 903 / MwSt: 171.57 / Brutto: 1074.57",
  ].join("\n");
  const customAttributes = [
    { key: "NEONTRIP Offer ID", value: offerId },
    { key: "NEONTRIP Offer Number", value: "A/N 14258" },
    { key: "NEONTRIP Offer URL", value: `https://angebote.neontrip.de/offer/${publicToken}` },
    { key: "NEONTRIP PDF Snapshot", value: `https://angebote.neontrip.de/offer/${publicToken}/pdf` },
    { key: "Trello Card ID", value: "0123456789abcdef01234567" },
    { key: "Idempotency Key", value: `offer:${offerId}:shopify-sale:v1` },
    { key: "Invoice Mail Intended", value: "customer_email_suppressed_for_billing_cutover" },
    { key: "Nerdy-Forms_ID", value: "101dcb01-291d-4a22-a624-5fb0f2dbcccd" },
    { key: "Rechnungs-E-Mail", value: "billing@example.invalid" },
    { key: "Projektnummer", value: "Interne Referenz" },
    { key: "NEONTRIP Admin URL", value: "https://angebote.neontrip.de/admin/offers/internal-reference" },
    { key: "NEONTRIP Contact Fallback", value: "yes" },
    { key: "NEONTRIP Contact Omitted", value: "phone_invalid" },
  ];

  for (const [title, expectedClass, expectedProduct] of [
    ["Standard-Versand", "standard", "DPD_CLASSIC_TEST"],
    ["Eilauftrag 4 Tage", "express_12", "DPD_EXPRESS_12_TEST"],
  ] as const) {
    const order: ShopifyOrderEvidence = {
      ...standardOrder,
      note,
      customAttributes,
      lineItems: [{ title: "Neonschild", quantity: 1 }, { title, quantity: 1 }],
      shippingLines: [],
    };
    const decision = decideArrivalCase({ arrival: arrival(), trelloCards: [card()], shopifyOrders: [order], productConfig: config });
    assert.equal(decision.status, "label_planned", title);
    assert.equal(decision.shippingClass, expectedClass, title);
    assert.equal(decision.selectedDpdProduct, expectedProduct, title);

    const pickup = assessShopifyAutomationGate({ ...order, note: `${note}\nSelbstabholung` });
    assert.equal(pickup.blocked, false);

    const unknownShippingAttribute = assessShopifyAutomationGate({
      ...order,
      customAttributes: [...customAttributes, { key: "NEONTRIP Shipping Override", value: "alternate_address" }],
    });
    assert.equal(unknownShippingAttribute.blocked, false);
  }
});

test("validated form and reverse-charge metadata stay consistent while sales segmentation is audit-only", () => {
  const offerId = "cmabc123456789";
  const publicToken = "_xRsfRkigEtPxgkXGBn7uDigErOGrmodund2IhoRALI";
  const baseNote = [
    "NEONTRIP Angebot: A/N 14258",
    `Angebotslink: https://angebote.neontrip.de/offer/${publicToken}`,
    `PDF Snapshot: https://angebote.neontrip.de/offer/${publicToken}/pdf`,
    "Netto: 903 / MwSt: 171.57 / Brutto: 1074.57",
  ];
  const baseAttributes = [
    { key: "NEONTRIP Offer ID", value: offerId },
    { key: "NEONTRIP Offer Number", value: "A/N 14258" },
    { key: "NEONTRIP Offer URL", value: `https://angebote.neontrip.de/offer/${publicToken}` },
    { key: "NEONTRIP PDF Snapshot", value: `https://angebote.neontrip.de/offer/${publicToken}/pdf` },
    { key: "Trello Card ID", value: "0123456789abcdef01234567" },
    { key: "Idempotency Key", value: `offer:${offerId}:shopify-sale:v1` },
  ];
  const formId = "101dcb01-291d-4a22-a624-5fb0f2dbcccd";

  const formOrder = {
    ...standardOrder,
    note: [baseNote[0], `Nerdy-Forms_ID: ${formId}`, ...baseNote.slice(1)].join("\n"),
    customAttributes: [
      ...baseAttributes,
      { key: "Invoice Mail Intended", value: "yes_private_email" },
      { key: "Nerdy-Forms_ID", value: formId },
    ],
  };
  assert.equal(assessShopifyAutomationGate(formOrder).blocked, false);

  const reverseChargeOrder = {
    ...standardOrder,
    note: [...baseNote, "Reverse Charge / steuerfrei mit USt-IdNr.: ATU70010347"].join("\n"),
    customAttributes: [
      ...baseAttributes,
      { key: "Invoice Mail Intended", value: "business_email_no_shopify_receipt" },
      { key: "Reverse Charge", value: "yes_vies_validated" },
      { key: "USt-IdNr.", value: "ATU70010347" },
    ],
  };
  assert.equal(assessShopifyAutomationGate(reverseChargeOrder).blocked, false);

  const segmentOrder = {
    ...formOrder,
    customAttributes: [
      ...baseAttributes,
      { key: "Invoice Mail Intended", value: "segment_nt-2_no_shopify_receipt" },
      { key: "Nerdy-Forms_ID", value: formId },
      { key: "Request Segment", value: "NT-2" },
      { key: "Request S-Kategorie", value: "S3" },
      { key: "Request Segment Status", value: "accepted" },
    ],
  };
  assert.equal(assessShopifyAutomationGate(segmentOrder).blocked, false);

  const mismatchedForm = {
    ...formOrder,
    customAttributes: formOrder.customAttributes.map((attribute) => attribute.key === "Nerdy-Forms_ID"
      ? { ...attribute, value: "201dcb01-291d-4a22-a624-5fb0f2dbcccd" }
      : attribute),
  };
  assert.equal(assessShopifyAutomationGate(mismatchedForm).blocked, false);
  const incompleteReverseCharge = {
    ...reverseChargeOrder,
    customAttributes: reverseChargeOrder.customAttributes.filter((attribute) => attribute.key !== "Reverse Charge"),
  };
  assert.equal(assessShopifyAutomationGate(incompleteReverseCharge).blocked, false);
  const incompleteSegment = {
    ...segmentOrder,
    customAttributes: segmentOrder.customAttributes.filter((attribute) => attribute.key !== "Request Segment Status"),
  };
  assert.equal(assessShopifyAutomationGate(incompleteSegment).blocked, false);
});

test("sales classification and ordinary Shopify notes permit arrival labels", () => {
  const offerId = "cmabc123456789";
  const token = "_xRsfRkigEtPxgkXGBn7uDigErOGrmodund2IhoRALI";
  const formId = "101dcb01-291d-4a22-a624-5fb0f2dbcccd";
  const order: ShopifyOrderEvidence = {
    ...standardOrder,
    note: [
      "NEONTRIP Angebot: A/N 14258",
      `Nerdy-Forms_ID: ${formId}`,
      `Angebotslink: https://angebote.neontrip.de/offer/${token}`,
      `PDF Snapshot: https://angebote.neontrip.de/api/public/offers/${token}/pdf`,
      "Netto: 903 / MwSt: 171.57 / Brutto: 1074.57",
    ].join("\n"),
    customAttributes: [
      { key: "NEONTRIP Offer ID", value: offerId },
      { key: "NEONTRIP Offer Number", value: "A/N 14258" },
      { key: "NEONTRIP Offer URL", value: `https://angebote.neontrip.de/offer/${token}` },
      { key: "NEONTRIP PDF Snapshot", value: `https://angebote.neontrip.de/api/public/offers/${token}/pdf` },
      { key: "Trello Card ID", value: "0123456789abcdef01234567" },
      { key: "Nerdy-Forms_ID", value: formId },
      { key: "Idempotency Key", value: `offer:${offerId}:shopify-sale:v1` },
      { key: "Invoice Mail Intended", value: "customer_email_suppressed_for_billing_cutover" },
      { key: "Request Segment Status", value: "pending" },
    ],
  };
  for (const financialStatus of ["paid", "pending"] as const) {
    const decision = decideArrivalCase({
      arrival: arrival(), trelloCards: [card()],
      shopifyOrders: [{ ...order, financialStatus }], productConfig: config,
    });
    assert.equal(decision.status, "label_planned", financialStatus);
    assert.equal(decision.selectedDpdProduct, "DPD_CLASSIC_TEST", financialStatus);
    assert.deepEqual(decision.reasons, [], financialStatus);
  }
  for (const note of ["Kunde holt ab", "Bitte an eine andere Adresse versenden"]) {
    const decision = decideArrivalCase({
      arrival: arrival(), trelloCards: [card()],
      shopifyOrders: [{ ...order, note: `${order.note}\n${note}` }], productConfig: config,
    });
    assert.equal(decision.status, "label_planned", note);
    assert.equal(decision.selectedDpdProduct, "DPD_CLASSIC_TEST", note);
  }
  for (const addition of [
    { key: "Request Segment", value: "NT-2" },
    { key: "Request S-Kategorie", value: "S3" },
    { key: "Request Segment", value: "" },
  ]) {
    const gate = assessShopifyAutomationGate({ ...order, customAttributes: [...order.customAttributes, addition] });
    assert.equal(gate.blocked, false, addition.key);
  }
  for (const value of ["accepted", "needs_review", "", "unknown"]) {
    const gate = assessShopifyAutomationGate({
      ...order,
      customAttributes: order.customAttributes.map((attribute) => attribute.key === "Request Segment Status"
        ? { ...attribute, value } : attribute),
    });
    assert.equal(gate.blocked, false, value);
  }
});

test("bare internal UUID and ordinary human notes do not hold parcel automation", () => {
  const note = "101dcb01-291d-4a22-a624-5fb0f2dbcccd";
  assert.equal(isAutomationSafeOrderNote(note), true);
  assert.equal(relevantOrderNote(note), null);
  assert.equal(assessShopifyAutomationGate({ ...standardOrder, note }).blocked, false);

  const humanNote = `${note}\nBitte andere Adresse verwenden`;
  const gate = assessShopifyAutomationGate({ ...standardOrder, note: humanNote });
  assert.equal(gate.blocked, false);
  assert.equal(relevantOrderNote(humanNote), humanNote);
});

test("pickup wording alone does not hold planning despite unrelated fulfillment metadata", () => {
  const order = {
    ...standardOrder,
    note: "Ladenlokal holt ab – nicht versenden",
    fulfillments: [{
      id: "gid://shopify/Fulfillment/1",
      status: "SUCCESS",
      trackingCompany: "DPD",
      trackingNumber: "01476817678011",
      trackingUrl: null,
    }],
  };
  const decision = decideArrivalCase({ arrival: arrival(), trelloCards: [card()], shopifyOrders: [order], productConfig: config });
  assert.equal(decision.status, "label_planned");
  assert.equal(decision.selectedDpdProduct, "DPD_CLASSIC_TEST");
});

test("pickup words alone are not package-opening instructions", () => {
  for (const note of ["Abholer", "Selbstabholung", "zur Abholung bereit", "Kunde holt ab", "wird abgeholt", "Laden lokal", "vor Ort", "Local pickup"]) {
    const gate = assessShopifyAutomationGate({ ...standardOrder, note });
    assert.equal(gate.blocked, false, note);
  }
});

test("Switzerland and other non-EU destinations are always routed to manual review", () => {
  for (const [countryCodeV2, country, expectedCode] of [
    ["CH", "Schweiz", "destination_switzerland_manual"],
    ["GB", "Vereinigtes Koenigreich", "destination_non_eu_manual"],
  ] as const) {
    const order: ShopifyOrderEvidence = {
      ...standardOrder,
      shippingAddress: { ...standardOrder.shippingAddress!, countryCodeV2, country },
    };
    const gate = assessDestinationGate(order, config);
    assert.equal(gate.blocked, true);
    assert.equal(gate.reasonCode, expectedCode);
    const decision = decideArrivalCase({ arrival: arrival(), trelloCards: [card()], shopifyOrders: [order], productConfig: config });
    assert.equal(decision.status, "manual_review");
    assert.equal(decision.selectedDpdProduct, null);
    assert.ok(decision.reasons.includes(expectedCode));
  }
});

test("missing Shopify destination country fails closed before any existing-label shortcut", () => {
  const order: ShopifyOrderEvidence = {
    ...standardOrder,
    shippingAddress: null,
    fulfillments: [{
      id: "gid://shopify/Fulfillment/1",
      status: "SUCCESS",
      trackingCompany: "DPD",
      trackingNumber: "01476817678011",
      trackingUrl: null,
    }],
  };
  const decision = decideArrivalCase({ arrival: arrival(), trelloCards: [card()], shopifyOrders: [order], productConfig: config });
  assert.equal(decision.status, "manual_review");
  assert.equal(decision.destinationClass, "unknown");
  assert.equal(decision.existingDpdTracking, null);
  assert.ok(decision.reasons.includes("destination_country_missing"));
});

test("all non-German EU destinations remain manual even with configured A4 and EU products", () => {
  for (const countryCodeV2 of ["AT", "FR", "NL", "ES", "IT", "PL"]) {
    const order = { ...standardOrder, shippingAddress: { ...standardOrder.shippingAddress!, countryCodeV2, zip: "1010", city: "Test" } };
    for (const productConfig of [config, { ...config, deliveryNotePrinterKey: null }]) {
      const decision = decideArrivalCase({ arrival: arrival(), trelloCards: [card()], shopifyOrders: [order], productConfig });
      assert.equal(decision.status, "manual_review", countryCodeV2);
      assert.equal(decision.destinationClass, "eu");
      assert.equal(decision.deliveryNoteStatus, "manual_review");
      assert.equal(decision.selectedDpdProduct, null);
      assert.ok(decision.reasons.includes("destination_eu_manual"));
    }
  }
});

test("EU tax and customs special territories remain manual even with an EU country code", () => {
  const canaryIslands: ShopifyOrderEvidence = {
    ...standardOrder,
    shippingAddress: {
      ...standardOrder.shippingAddress!,
      zip: "35001",
      city: "Las Palmas de Gran Canaria",
      country: "Spanien",
      countryCodeV2: "ES",
    },
  };
  const decision = decideArrivalCase({ arrival: arrival(), trelloCards: [card()], shopifyOrders: [canaryIslands], productConfig: config });
  assert.equal(decision.status, "manual_review");
  assert.equal(decision.destinationClass, "special_territory");
  assert.ok(decision.reasons.includes("destination_special_territory_manual"));
});

test("idempotency key uses Shopify order ID plus the full DHL tracking number", () => {
  const key = buildIdempotencyKey("gid://shopify/Order/4498", "2619113486");
  assert.equal(key, "shopify:gid://shopify/Order/4498:dhl:2619113486");
  assert.notEqual(key, buildIdempotencyKey("gid://shopify/Order/4498", "9999993486"));
});

test("repeated dry runs produce the same decisions and idempotency keys", async () => {
  const messages: DhlMailEvidence[] = [{
    messageId: "mail-1", receivedAt: "2026-07-20T06:00:00Z", senderAddress: "DHL Express <tracking@example.invalid>",
    subject: "DHL Express kommt HEUTE", bodyText: "Sendungsnummer: 1234567890",
  }];
  const clients: ArrivalDataClients = {
    outlook: { async listMessagesForLocalDate() { return messages; } },
    trello: { async listQuentinCards() { return [signShippedCard()]; } },
    shopify: { async listRecentOrders() { return [standardOrder]; } },
    existingLabels: { async findForOrders() { return new Map(); } },
  };
  const first = await runArrivalLabels({ localDate: "2026-07-20", clients, productConfig: config, trelloTriggerSettings });
  const second = await runArrivalLabels({ localDate: "2026-07-20", clients, productConfig: config, trelloTriggerSettings });
  assert.deepEqual(first.cases, second.cases);
  assert.equal(first.cases[0].status, "label_planned");
  assert.equal(first.summary.found, 1);
  assert.equal(first.summary.outlookTriggered, 1);
  assert.equal(first.summary.trelloSignShippedTriggered, 1);
});

test("a previously handled DHL tracking is never planned again when Shopify history is outside the live search", async () => {
  const clients: ArrivalDataClients = {
    outlook: { async listMessagesForLocalDate() { return []; } },
    trello: { async listQuentinCards() { return [signShippedCard()]; } },
    shopify: { async listRecentOrders() { return []; } },
    existingLabels: {
      async findForOrders() { return new Map(); },
      async findHandledCasesForIncomingTrackings() {
        return new Map([["1234567890", {
          caseId: "case-completed",
          idempotencyKey: "shopify:gid://shopify/Order/100:dhl:1234567890",
          trackingNumber: "1234567890",
          status: "completed",
          existingDpdTracking: "01476817890573",
          shopifyOrderId: "gid://shopify/Order/100",
          shopifyOrderName: "#NEONT100",
        }]]);
      },
    },
  };
  const result = await runArrivalLabels({
    localDate: "2026-07-20",
    clients,
    productConfig: config,
    trelloTriggerSettings,
  });
  assert.equal(result.cases[0].status, "existing_label");
  assert.equal(result.cases[0].existingDpdTracking, "01476817890573");
  assert.equal(result.cases[0].idempotencyKey, "shopify:gid://shopify/Order/100:dhl:1234567890");
  assert.equal(result.summary.labelPlanned, 0);
  assert.equal(result.summary.existingLabel, 1);
});

test("Sign SHIPPED alone plans the label immediately while retaining unknown delivery state", async () => {
  const clients: ArrivalDataClients = {
    outlook: { async listMessagesForLocalDate() { return []; } },
    trello: { async listQuentinCards() { return [signShippedCard()]; } },
    shopify: { async listRecentOrders() { return [standardOrder]; } },
    existingLabels: { async findForOrders() { return new Map(); } },
  };
  const result = await runArrivalLabels({
    localDate: "2026-07-20",
    clients,
    productConfig: config,
    trelloTriggerSettings,
  });
  assert.equal(result.cases[0].status, "label_planned");
  assert.equal(result.cases[0].lastSix, "567890");
  assert.match(result.cases[0].expectedArrival, /\(unknown\)$/);
  assert.equal(result.summary.outlookTriggered, 0);
  assert.equal(result.summary.trelloSignShippedTriggered, 1);
});

test("Create Invoice never plans a label, with or without a DHL email, until moved to Sign SHIPPED", async () => {
  const createInvoiceCard = {
    ...signShippedCard("#NEONT100 | Ada Beispiel | 1234567890"),
    listId: ARRIVAL_LABEL_CREATE_INVOICE_LIST_ID,
    listName: ARRIVAL_LABEL_CREATE_INVOICE_LIST_NAME,
  };
  let currentCard: TrelloCardEvidence = createInvoiceCard;
  let messages: DhlMailEvidence[] = [];
  const clients: ArrivalDataClients = {
    outlook: { async listMessagesForLocalDate() { return messages; } },
    trello: { async listQuentinCards() { return [currentCard]; } },
    shopify: { async listRecentOrders() { return [standardOrder]; } },
    existingLabels: { async findForOrders() { return new Map(); } },
  };
  const options = {
    localDate: "2026-08-12",
    clients,
    productConfig: config,
    trelloTriggerSettings,
  };
  const beforeMail = await runArrivalLabels(options);
  assert.deepEqual(beforeMail.cases, []);
  assert.equal(beforeMail.summary.labelPlanned, 0);
  messages = [{
    messageId: "mail-before-shipped", receivedAt: "2026-08-12T06:00:00Z", senderAddress: "DHL Express <tracking@example.invalid>",
    subject: "DHL Express wurde zugestellt", bodyText: "Sendungsnummer: 1234567890",
  }];
  const withMail = await runArrivalLabels(options);
  assert.deepEqual(withMail.cases, []);
  assert.equal(withMail.summary.labelPlanned, 0);
  assert.equal(withMail.summary.reviewNotifications, 0);
  currentCard = { ...createInvoiceCard, listId: ARRIVAL_LABEL_SIGN_SHIPPED_LIST_ID, listName: "Sign SHIPPED (NEON TRIP)" };
  const result = await runArrivalLabels(options);
  assert.equal(result.cases.length, 1);
  assert.equal(result.cases[0].status, "label_planned");
  assert.equal(result.cases[0].lastSix, "567890");
  assert.equal(result.summary.trelloSignShippedTriggered, 1);
  assert.equal(result.summary.trelloCreateInvoiceTriggered, 0);
  assert.equal(result.summary.outlookTriggered, 1);
});

test("DHL mail cannot bypass missing or disabled Sign SHIPPED settings", async () => {
  const clients: ArrivalDataClients = {
    outlook: { async listMessagesForLocalDate() { return [{
      messageId: "mail-no-release", receivedAt: "2026-07-20T06:00:00Z", senderAddress: "DHL Express <tracking@example.invalid>",
      subject: "DHL Express kommt HEUTE", bodyText: "Sendungsnummer: 1234567890",
    }]; } },
    trello: { async listQuentinCards() { return [signShippedCard()]; } },
    shopify: { async listRecentOrders() { return [standardOrder]; } },
    existingLabels: { async findForOrders() { return new Map(); } },
  };
  for (const settings of [null, { ...trelloTriggerSettings, enabled: false }]) {
    const result = await runArrivalLabels({ localDate: "2026-07-20", clients, productConfig: config, trelloTriggerSettings: settings });
    assert.deepEqual(result.cases, []);
    assert.equal(result.summary.labelPlanned, 0);
  }
});

test("handled cases still reconcile later DHL mail outside Sign SHIPPED without another label", async () => {
  const clients: ArrivalDataClients = {
    outlook: { async listMessagesForLocalDate() { return [{
      messageId: "mail-after-print", receivedAt: "2026-07-20T06:00:00Z", senderAddress: "DHL Express <tracking@example.invalid>",
      subject: "DHL Express wurde zugestellt", bodyText: "Sendungsnummer: 1234567890",
    }]; } },
    trello: { async listQuentinCards() { return [{ ...signShippedCard(), listId: "arrived-list", listName: "Sign Arrived" }]; } },
    shopify: { async listRecentOrders() { return []; } },
    existingLabels: {
      async findForOrders() { return new Map(); },
      async findHandledCasesForIncomingTrackings(trackings) {
        assert.deepEqual(trackings, ["1234567890"]);
        return new Map([["1234567890", {
          caseId: "case-completed", idempotencyKey: "shopify:gid://shopify/Order/100:dhl:1234567890",
          trackingNumber: "1234567890", status: "completed", existingDpdTracking: "01476817890573",
          shopifyOrderId: "gid://shopify/Order/100", shopifyOrderName: "#NEONT100",
        }]]);
      },
    },
  };
  const result = await runArrivalLabels({
    localDate: "2026-07-20", clients, productConfig: config, trelloTriggerSettings,
  });
  assert.equal(result.cases.length, 1);
  assert.equal(result.cases[0].status, "existing_label");
  assert.equal(result.cases[0].selectedDpdProduct, null);
  assert.equal(result.cases[0].existingDpdTracking, "01476817890573");
  assert.match(result.cases[0].expectedArrival, /\(delivered_today\)$/);
  assert.equal(result.summary.labelPlanned, 0);
  assert.equal(result.summary.outlookTriggered, 1);
  assert.equal(result.summary.trelloSignShippedTriggered, 0);
});

test("a package-opening instruction produces no label plan and one internal review notification preview", async () => {
  const messages: DhlMailEvidence[] = [{
    messageId: "mail-pickup", receivedAt: "2026-07-20T06:00:00Z", senderAddress: "DHL Express <tracking@example.invalid>",
    subject: "DHL Express kommt HEUTE", bodyText: "Sendungsnummer: 1234567890",
  }];
  const clients: ArrivalDataClients = {
    outlook: { async listMessagesForLocalDate() { return messages; } },
    trello: { async listQuentinCards() { return [signShippedCard()]; } },
    shopify: { async listRecentOrders() { return [{ ...standardOrder, note: "Bitte Paket öffnen und Lieferschein beilegen" }]; } },
    existingLabels: { async findForOrders() { return new Map(); } },
  };
  const result = await runArrivalLabels({ localDate: "2026-07-20", clients, productConfig: config, trelloTriggerSettings });
  assert.equal(result.cases[0].status, "manual_review");
  assert.equal(result.cases[0].selectedDpdProduct, null);
  assert.equal(result.summary.reviewNotifications, 1);
  assert.equal(result.reviewNotifications[0].recipientEmail, "info@neontrip.de");
  assert.equal(result.reviewNotifications[0].shopifyOrderUrl, standardOrder.adminUrl);
});

test("Berlin day bounds remain correct across daylight saving transitions", () => {
  const winter = berlinDayBounds("2026-01-20");
  const summer = berlinDayBounds("2026-07-20");
  assert.equal(Temporal.Instant.from(winter.startUtc).toZonedDateTimeISO("Europe/Berlin").hour, 0);
  assert.equal(Temporal.Instant.from(summer.startUtc).toZonedDateTimeISO("Europe/Berlin").hour, 0);
  assert.match(winter.startUtc, /23:00:00Z$/);
  assert.match(summer.startUtc, /22:00:00Z$/);
});

test("external integration failures retain a sanitized source in the audit error", async () => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("unauthorized", { status: 401 });
  try {
    await assert.rejects(
      fetchWithRetry("https://example.invalid", {}, {
        attempts: 1,
        integration: "microsoft graph token/../../secret",
      }),
      (error: unknown) => {
        assert.ok(error instanceof ArrivalIntegrationError);
        assert.equal(error.code, "microsoft_graph_token_______secret_http_error");
        assert.match(error.message, /^microsoft_graph_token_______secret: Externe API antwortete mit HTTP 401\.$/);
        assert.doesNotMatch(error.message, /example\.invalid/);
        return true;
      },
    );
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("saved reference fixture contains the protected NEONT4498 tracking evidence", async () => {
  const fixture = JSON.parse(await readFile("tests/fixtures/arrival-labels/reference-dry-run.json", "utf8"));
  assert.equal(fixture.orders[0].name, "#NEONT4498");
  assert.equal(fixture.orders[0].fulfillments[0].trackingNumber, "01476817678011");
});

test("internal arrival-label API requires its dedicated sufficiently long bearer token", () => {
  const previous = process.env.ARRIVAL_LABEL_AGENT_API_TOKEN;
  const previousLocal = process.env.ARRIVAL_LABEL_LOCAL_SCHEDULER_API_TOKEN;
  try {
    process.env.ARRIVAL_LABEL_AGENT_API_TOKEN = "arrival-label-test-token-at-least-24";
    process.env.ARRIVAL_LABEL_LOCAL_SCHEDULER_API_TOKEN = "local-scheduler-test-token-at-least-24";
    assert.equal(isArrivalLabelsRequestAuthorized(new Headers({ Authorization: "Bearer wrong-token" })), false);
    assert.equal(isArrivalLabelsRequestAuthorized(new Headers({ Authorization: "Bearer arrival-label-test-token-at-least-24" })), true);
    assert.equal(isArrivalLabelsRequestAuthorized(new Headers({ Authorization: "Bearer local-scheduler-test-token-at-least-24" })), false);
    assert.equal(isArrivalLabelsRunRequestAuthorized(new Headers({ Authorization: "Bearer local-scheduler-test-token-at-least-24" })), true);
  } finally {
    if (previous === undefined) delete process.env.ARRIVAL_LABEL_AGENT_API_TOKEN;
    else process.env.ARRIVAL_LABEL_AGENT_API_TOKEN = previous;
    if (previousLocal === undefined) delete process.env.ARRIVAL_LABEL_LOCAL_SCHEDULER_API_TOKEN;
    else process.env.ARRIVAL_LABEL_LOCAL_SCHEDULER_API_TOKEN = previousLocal;
  }
});

test("execute mode remains fail-closed without a persisted audit even when the feature flag is set", async () => {
  const previous = process.env.ARRIVAL_LABEL_WRITES_ENABLED;
  process.env.ARRIVAL_LABEL_WRITES_ENABLED = "true";
  try {
    const clients: ArrivalDataClients = {
      outlook: { async listMessagesForLocalDate() { return []; } },
      trello: { async listQuentinCards() { return []; } },
      shopify: { async listRecentOrders() { return []; } },
      existingLabels: { async findForOrders() { return new Map(); } },
    };
    await assert.rejects(
      runArrivalLabels({ mode: "execute", localDate: "2026-07-20", clients, productConfig: config }),
      /persistiertes Audit/,
    );
  } finally {
    if (previous === undefined) delete process.env.ARRIVAL_LABEL_WRITES_ENABLED;
    else process.env.ARRIVAL_LABEL_WRITES_ENABLED = previous;
  }
});

test("local print API uses a separate 32-character bearer secret", () => {
  const previous = process.env.ARRIVAL_LABEL_PRINT_API_TOKEN;
  try {
    process.env.ARRIVAL_LABEL_PRINT_API_TOKEN = "print-worker-test-token-at-least-32-characters";
    assert.equal(isArrivalPrintWorkerAuthorized(new Headers({ Authorization: "Bearer arrival-label-test-token-at-least-24" })), false);
    assert.equal(isArrivalPrintWorkerAuthorized(new Headers({ Authorization: "Bearer print-worker-test-token-at-least-32-characters" })), true);
  } finally {
    if (previous === undefined) delete process.env.ARRIVAL_LABEL_PRINT_API_TOKEN;
    else process.env.ARRIVAL_LABEL_PRINT_API_TOKEN = previous;
  }
});


test("existing label evidence never prevents planning a fresh arrival purchase", () => {
  for (const incomingDhlTrackingNumber of [undefined, "9999999999", "1234567890"]) {
    const decision = decideArrivalCase({
      arrival: arrival(), trelloCards: [card()], shopifyOrders: [standardOrder], productConfig: config,
      existingDpdEvidence: [{ trackingNumber: "01470000000001", source: "database", incomingDhlTrackingNumber }],
    });
    assert.equal(decision.status, "label_planned");
    assert.equal(decision.existingDpdTracking, null);
    assert.equal(decision.selectedDpdProduct, "DPD_CLASSIC_TEST");
  }
});


test("new arrivals are planned without querying previously purchased order labels", async () => {
  const clients: ArrivalDataClients = {
    outlook: { async listMessagesForLocalDate() { return []; } },
    trello: { async listQuentinCards() { return [signShippedCard()]; } },
    shopify: { async listRecentOrders() { return [{ ...standardOrder, fulfillments: [{
      id: "gid://shopify/Fulfillment/1", status: "SUCCESS", trackingCompany: "DPD",
      trackingNumber: "01470000000001", trackingUrl: null,
    }] }]; } },
    existingLabels: {
      async findForOrders() { throw new Error("Previous order labels must not be queried for permission to purchase"); },
      async findHandledCasesForIncomingTrackings() { return new Map(); },
    },
  };
  const result = await runArrivalLabels({ localDate: "2026-07-20", clients, productConfig: config, trelloTriggerSettings });
  assert.equal(result.cases[0].status, "label_planned");
  assert.equal(result.cases[0].selectedDpdProduct, "DPD_CLASSIC_TEST");
});


test("NEONT4806 checkout metadata permits planning a standard label for 15 working days", () => {
  const decision = decideArrivalCase({
    arrival: arrival(), trelloCards: [card()], productConfig: config,
    shopifyOrders: [{ ...standardOrder,
      lineItems: [{ title: "NEONTRIP Konfiguration", quantity: 1 }],
      shippingLines: [{ title: "Expressversand", code: "Expressversand" }], customAttributes: [
      { key: "NEONTRIP Entwurf", value: "52998dca9740f8074c66f8c05ecdaf7f9d8989114396073c471032e4ea249cce" },
      { key: "Kalkulationsversion", value: "neontrip-led-20261008-min189" },
      { key: "NEONTRIP Messwiderruf", value: "2f8112ef990ec666854ee0919a982885094e876cae3f19b4f96776a0859d24d6" },
      { key: "Wunschliefertermin", value: "2026-11-17" },
      { key: "Lieferzeit (Werktage)", value: "15" },
      { key: "Lieferkalkulation", value: "neontrip-delivery-20261006" },
    ] }],
  });
  assert.equal(decision.status, "label_planned");
  assert.equal(decision.selectedDpdProduct, "DPD_CLASSIC_TEST");
});

test("neon configurator uses working days for the generic Expressversand profile only", () => {
  const order = {
    ...standardOrder,
    lineItems: [{ title: "NEONTRIP Konfiguration", quantity: 1 }, { title: "NEONTRIP Konfiguration", quantity: 1 }],
    shippingLines: [{ title: "Expressversand", code: "Expressversand" }],
  };
  const attributes = (...days: string[]) => [
    { key: "NEONTRIP Entwurf", value: "a".repeat(64) },
    { key: "Kalkulationsversion", value: "neontrip-led-20261008-min189" },
    ...days.map(value => ({ key: "Lieferzeit (Werktage)", value })),
  ];
  for (const days of [1, 10, 11, 13, 14, 15]) {
    const result = classifyShipping({ ...order, customAttributes: attributes(String(days)) });
    assert.deepEqual(result, { shippingClass: days <= 10 ? "express_12" : "standard", conflict: null });
  }
  for (const days of [[], ["0"], ["16"], ["1.5"], ["15 Tage"], ["10", "15"]]) {
    const result = classifyShipping({ ...order, customAttributes: attributes(...days) });
    assert.equal(result.shippingClass, "unknown");
    assert.ok(result.conflict);
  }

  const long = { ...order, customAttributes: attributes("15") };
  assert.equal(classifyShipping({ ...long, lineItems: [{ title: "NEONTRIP custom neon sign", quantity: 1 }] }).shippingClass, "standard");
  assert.equal(classifyShipping({ ...long, lineItems: standardOrder.lineItems }).shippingClass, "express_12");
  assert.equal(classifyShipping({ ...long, customAttributes: [] }).shippingClass, "express_12");
  assert.equal(classifyShipping({ ...long, shippingLines: [{ title: "Express 09:00", code: "express" }] }).shippingClass, "unknown");
});

test("package handling gate stops clear opening and enclosed-item instructions only in Notes or Additional details", () => {
  for (const text of [
    "Paket öffnen", "Paket öffnen und gegebenenfalls Lieferschein beilegen", "Paket oeffnen", "Bitte Paket öffnen ohne die Verpackung zu beschädigen",
    "Fernbedienung befindet sich im Paket", "Bitte das Paket aufmachen und den Dimmer herausnehmen",
    "Das Paket muss geöffnet werden", "Karton bitte aufschneiden",
    "Bitte einen Lieferschein ins Paket legen", "Dimmer wurde ins Paket gelegt",
    "Bitte Fernbedienung beilegen", "Lieferschein liegt im Paket", "Dem Paket liegt ein Dimmer bei",
    "Nicht vergessen: Fernbedienung beilegen", "Paket nicht öffnen, aber Lieferschein beilegen",
    "Please open the package", "Please put the remote into the parcel",
    "Invoice has been placed inside the package",
  ]) {
    for (const source of ["note", "details"] as const) {
      const gate = assessShopifyAutomationGate({ ...standardOrder,
        note: source === "note" ? text : null,
        customAttributes: source === "details" ? [{ key: "Versandhinweis", value: text }] : [],
      });
      assert.equal(gate.blocked, true, `${source}: ${text}`);
      assert.deepEqual(gate.reasonCodes, ["package_handling_required"], text);
    }
  }
  const otherSources = assessShopifyAutomationGate({ ...standardOrder,
    tags: ["Paket öffnen"], lineItems: [{ title: "Paket öffnen", quantity: 1 }],
    shippingLines: [{ title: "Paket öffnen", code: "Paket öffnen" }],
  });
  assert.equal(otherSources.blocked, false);
});

test("package handling gate ignores links, ordinary metadata, ambiguous text and negated handling", () => {
  for (const note of [
    "Bitte andere Farbe", "Bitte dem Angebot ein Foto beilegen",
    "Bitte der E-Mail den Link beilegen", "Paket bitte öffnen, falls noch etwas fehlt", "Ladenlokal holt ab", "Bitte an andere Adresse versenden",
    "Paket", "Zubehör", "Paket ungeöffnet weiterleiten", "Bitte Paket nicht öffnen",
    "Paket muss nicht geöffnet werden", "Keinen Lieferschein beilegen",
    "Lieferschein liegt nicht im Paket", "Nicht das Paket öffnen",
    "Do not open the package", "Paket öffnen: Nein", "Paket öffnen: false", "Paket öffnen?: Nein", "Paket öffnen?: false", "Please do not put the remote into the package",
    "https://example.invalid/paket-oeffnen?instruction=beilegen",
    "https://example.invalid/open-the-package", "Liefertermin: 2026-11-17",
  ]) {
    const gate = assessShopifyAutomationGate({ ...standardOrder, note });
    assert.equal(gate.blocked, false, note);
  }
  assert.equal(assessShopifyAutomationGate({ ...standardOrder,
    note: "Paket nicht öffnen. Bitte Fernbedienung beilegen.",
  }).blocked, true);
});

test('fulfilled first shipment stays visible without planning another purchase or review email', async () => {
  const { buildArrivalReviewNotification } = await import('../../src/lib/ops/arrival-labels/review-notifications');
  const order = { ...standardOrder, fulfillmentStatus: 'FULFILLED' };
  const result = decideArrivalCase({ arrival: arrival(), trelloCards: [card()], shopifyOrders: [order], productConfig: config });
  assert.equal(result.status, 'manual_review');
  assert.equal(result.selectedDpdProduct, null);
  assert.deepEqual(result.reasons, ['shopify_already_fulfilled']);
  assert.equal(buildArrivalReviewNotification(result), null);
});

test('unfulfilled and partially fulfilled orders retain normal label planning', () => {
  for (const fulfillmentStatus of ['UNFULFILLED', 'PARTIALLY_FULFILLED']) {
    const result = decideArrivalCase({ arrival: arrival(), trelloCards: [card()], shopifyOrders: [{...standardOrder, fulfillmentStatus}], productConfig: config });
    assert.equal(result.status, 'label_planned');
  }
});

test('fulfilled order still permits a separately verified replacement round', () => {
  const replacementRound = {previousTrackingNumbers:['9999999999'], trackingNumbers:['1234567890'],
    previousArrivedAt:'2026-07-01T10:00:00Z', arrivalActionId:'arrival',
    addedAt:'2026-07-02T10:00:00Z', trackingActionId:'tracking'};
  const c = {...card(), name:'#NEONT100 | Ada Beispiel', trackingField:'9999999999|1234567890', replacementRound};
  const result = decideArrivalCase({ arrival: arrival(), trelloCards: [c], shopifyOrders: [{...standardOrder, fulfillmentStatus:'FULFILLED'}], productConfig: config });
  assert.equal(result.status, 'label_planned');
});

for (const trackingCompany of ['DPD', 'DPD Germany']) test(`fulfilled first shipment with ${trackingCompany} plans label reuse`, () => {
  const order = {...standardOrder, fulfillmentStatus:'FULFILLED', fulfillments:[{
    id:'f1', status:'SUCCESS', trackingCompany, trackingNumber:'01476814750251', trackingUrl:null,
  }]};
  const result = decideArrivalCase({arrival:arrival(),trelloCards:[card()],shopifyOrders:[order],productConfig:config});
  assert.equal(result.status,'label_planned');
  assert.equal(result.reuseExistingDpdTracking,'01476814750251');
  assert.equal(result.manualReviewReason,null);
});
test('conflicting existing DPD labels do not select an arbitrary reprint', () => {
  const fulfillments=['01476814750251','01476814750252'].map(trackingNumber=>({
    id:trackingNumber,status:'SUCCESS',trackingCompany:'DPD',trackingNumber,trackingUrl:null,
  }));
  const result=decideArrivalCase({arrival:arrival(),trelloCards:[card()],shopifyOrders:[{...standardOrder,fulfillmentStatus:'FULFILLED',fulfillments}],productConfig:config});
  assert.equal(result.status,'manual_review');
  assert.equal(result.reuseExistingDpdTracking,undefined);
});


test("configurator immutable order and position bypass same-name cancelled order", () => {
  const current = {...standardOrder, id:'gid://shopify/Order/8728440996107', name:'#NEONT4895',
    lineItems:[{id:'gid://shopify/LineItem/19988702462219',title:'NEONTRIP Konfiguration',quantity:1}]};
  const cancelled = {...standardOrder,id:'gid://shopify/Order/8707697639691',name:'#NEONT4882',financialStatus:'refunded' as const};
  const c = {...card('KONF | Ada Beispiel | 2262381833'),description:'[SHOPIFY-CONFIGURATOR:8728440996107:19988702462219]'};
  const resolve = (description = c.description, orders = [cancelled,current], title = c.name) => resolveShopifyOrder({card:{...c,name:title,description},orders,customerNameHints:['Ada Beispiel']});
  assert.equal(resolve().order?.id,current.id);
  assert.equal(resolve().error,null);
  assert.equal(resolve(c.description,[cancelled]).order,null);
  assert.equal(resolve('[SHOPIFY-CONFIGURATOR:8728440996107:123]').order,null);
  assert.equal(resolve('[SHOPIFY-CONFIGURATOR:invalid]').order,null);
  assert.equal(resolve(c.description+'\n'+c.description).order,null);
  assert.equal(resolve(c.description,[cancelled,current],'#NEONT4882 | Ada Beispiel').order,null);
  assert.equal(resolve(c.description,[{...current,lineItems:current.lineItems.map(item=>({...item,quantity:0}))}]).order,null);
  const conflictCard={...c,id:'0123456789abcdef01234567'};
  assert.equal(resolveShopifyOrder({card:conflictCard,orders:[current,{...cancelled,customAttributes:[{key:'Trello Card ID',value:conflictCard.id}]}]}).order,null);
  // Selecting a bound order must not bypass the existing terminal-payment gate.
  const refunded = resolve(c.description,[{...current,financialStatus:'refunded'}]);
  assert.equal(refunded.order?.id,current.id);
  assert.equal(assessShopifyAutomationGate(refunded.order!).blocked,true);
});


test("German postal codes must be exactly five digits before label planning", () => {
  for (const zip of ["080641", "8064", "08O64", "080 64", "", null]) {
    const order = { ...standardOrder, shippingAddress: { ...standardOrder.shippingAddress!, zip } };
    const gate = assessDestinationGate(order, config);
    assert.equal(gate.blocked, true, String(zip));
    assert.equal(gate.reasonCode, "destination_postal_code_invalid");
    const decision = decideArrivalCase({ arrival: arrival(), trelloCards: [card()], shopifyOrders: [order], productConfig: config });
    assert.equal(decision.status, "manual_review");
    assert.equal(decision.selectedDpdProduct, null);
  }
  for (const zip of ["08064", "10115"]) {
    const order = { ...standardOrder, shippingAddress: { ...standardOrder.shippingAddress!, zip } };
    assert.equal(assessDestinationGate(order, config).blocked, false);
    assert.equal(order.shippingAddress.zip, zip);
  }
});
