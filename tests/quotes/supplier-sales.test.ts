import assert from "node:assert/strict";
import { createHmac, createHash } from "node:crypto";
import { defaultReviewApproval, type ProductionReview, type ReviewDraft, type ReviewDraftInput, QUENTIN_REVIEW_BOARD } from "@/lib/ops/supplier-sale-review";
import test from "node:test";
import { QuoteValidationError } from "@/lib/quotes/validation";
import { NextRequest } from "next/server";

import { GET as supplierSalesGET, POST as supplierSalesPOST } from "@/app/api/ops/supplier-sales/route";
import {
  acknowledgeSupplierSalePostOrderChange,
  applyNoPaymentReminderShopifyTag,
  assignSupplierSale,
  productionOrderHash,
  prepareSupplierSaleProductionReview,
  prepareNextSupplierSaleProductionReview,
  reviewPreparationStatus,
  saveSupplierSaleReviewDraft,
  readSupplierSaleProductionReview,
  ProductionReviewError,
  buildShopifyOrderTrelloTitle,
  buildSupplierSaleBoardFromRows,
  buildSupplierSalesDiagnostics,
  buildSupplierSaleInputFromPayload,
  cleanupSupplierAssignmentTasks,
  deriveAssignmentStatus,
  derivePaymentDecisionStatus,
  deriveSupplierRecommendation,
  detectSupplierSalePublicInstitution,
  enrichSupplierSalesFromQuentinBoard,
  enrichSupplierSalesWithUniqueRequestTrelloCards,
  generateSupplierOrderConfirmationPdf,
  listSupplierSalesBoard,
  lookupSupplierSaleTrelloDescription,
  markSupplierSaleInProduction,
  normalizeDateOnly,
  normalizeShopifyPaymentStatus,
  prependSupplierSaleTrelloDescription,
  readSupplierSaleTrelloDescription,
  requestSupplierPaymentReminder,
  retrySupplierSaleShopifyTag,
  retrySupplierSaleTrelloProjection,
  runSupplierSalesLiveCheck,
  sendSupplierOrderConfirmationEmail,
  setSupplierSaleQuentinTrelloCard,
  supplierApprovedDesignSelection,
  supplierProductionDescription,
  supplierSaleQuentinTrelloCandidates,
  supplierSaleCompletionHideAt,
  supplierSaleNeedsDeadlineTask,
  supplierSaleReadyForProduction,
  supplierSaleShopifyConfirmed,
  supplierSaleTrelloConfirmed,
  supplierSaleVisibleInActiveOverview,
  syncCompletedOffersFromOffersApp,
  syncSupplierSalesShopifyTags,
  uploadSupplierSaleApprovedDesign,
  upsertSupplierSale,
  type SupplierSaleItemRow,
  type SupplierSaleRow,
} from "@/lib/ops/supplier-sales";

function saleRow(overrides: Partial<SupplierSaleRow>): SupplierSaleRow {
  return {
    id: "sale-1",
    sale_key: "shopify:order:1001",
    source: "shopify",
    shopify_order_id: "1001",
    shopify_order_name: "#1001",
    shopify_order_url: "https://admin.shopify.test/orders/1001",
    shopify_payment_status: "paid",
    payment_decision_status: "paid_confirmed",
    payment_due_at: null,
    last_payment_reminder_at: null,
    payment_reminder_count: 0,
    offer_id: "offer-1",
    offer_number: "A-1001",
    document_reference: "A/N 1001",
    offer_public_url: "https://angebote.test/o/1",
    final_pdf_url: "https://angebote.test/o/1/pdf",
    trello_card_id: "trello-1",
    request_id: "req-1",
    customer_name: "Ada Lovelace",
    customer_email: "ada@example.com",
    customer_phone: null,
    customer_company: "Ada GmbH",
    currency: "EUR",
    subtotal_price: 1000,
    total_price: 1190,
    customer_due_date: "2026-06-20",
    supplier_due_date: "2026-06-20",
    due_date_source: "payload",
    due_date_note: "2026-06-20",
    recommended_supplier: "said",
    recommendation_reasons: ["supplier_rules_v1_20260609:standard_neon_flex"],
    assigned_supplier: null,
    special_supplier_name: null,
    assignment_status: "ready_to_assign",
    assignment_note: null,
    assigned_at: null,
    assigned_by: null,
    shopify_tag_sync_status: "not_started",
    shopify_tag_value: null,
    shopify_tag_synced_at: null,
    shopify_tag_error: null,
    trello_projection_status: "not_started",
    supplier_trello_card_id: null,
    supplier_trello_card_url: null,
    trello_projection_error: null,
    task_sync_status: "not_started",
    active_task_id: null,
    task_sync_error: null,
    product_summary: "LED Neon Logo",
    primary_image_url: "https://cdn.test/mockup.jpg",
    raw_shopify: {},
    offer_snapshot: {},
    metadata: {},
    created_at: "2026-06-09T10:00:00.000Z",
    updated_at: "2026-06-09T10:00:00.000Z",
    ...overrides,
  };
}

function itemRow(overrides: Partial<SupplierSaleItemRow>): SupplierSaleItemRow {
  return {
    id: "item-1",
    sale_id: "sale-1",
    line_item_key: "line-1",
    title: "LED Neon Logo",
    sku: null,
    variant_title: null,
    quantity: 1,
    product_type: "products",
    image_url: "https://cdn.test/mockup.jpg",
    requires_quentin: false,
    rule_reasons: [],
    raw_line_item: {},
    created_at: "2026-06-09T10:00:00.000Z",
    updated_at: "2026-06-09T10:00:00.000Z",
    ...overrides,
  };
}

async function withMockedAssignmentFetch<T>(
  handler: (url: URL, init?: RequestInit) => Response | Promise<Response>,
  callback: () => Promise<T>,
) {
  const originalFetch = globalThis.fetch;
  const envKeys = [
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
    "TRELLO_API_KEY",
    "TRELLO_TOKEN",
    "SUPPLIER_TRELLO_PROJECTION_ENABLED",
    "SUPPLIER_TRELLO_SAID_LIST_ID",
    "SHOPIFY_ADMIN_API_ACCESS_TOKEN",
    "SHOPIFY_ADMIN_TOKEN",
    "SHOPIFY_ADMIN_API_TOKEN",
    "SHOPIFY_ACCESS_TOKEN",
    "SHOPIFY_SHOP_DOMAIN",
    "SHOPIFY_STORE_DOMAIN",
    "SHOPIFY_SHOP",
    "SUPPLIER_PAYMENT_REMINDER_WEBHOOK_URL",
    "N8N_SUPPLIER_PAYMENT_REMINDER_WEBHOOK_URL",
    "SUPPLIER_ORDER_CONFIRMATION_WEBHOOK_URL",
    "N8N_SUPPLIER_ORDER_CONFIRMATION_WEBHOOK_URL",
    "ORDER_CONFIRMATION_WEBHOOK_URL",
    "SHOPIFY_NO_PAYMENT_REMINDER_TAG",
    "SUPPLIER_NO_PAYMENT_REMINDER_TAG",
    "SUPPLIER_ASSIGNMENT_TASKS_ENABLED",
    "NEONTRIP_OFFERS_BASE_URL",
    "OFFERS_BASE_URL",
    "NEXT_PUBLIC_OFFERS_BASE_URL",
    "NEONTRIP_OFFERS_INTERNAL_API_KEY",
    "OFFERS_INTERNAL_API_KEY",
    "QUOTE_INTERNAL_API_TOKEN",
    "OPS_INTERNAL_API_KEY",
    "OPS_PORTAL_TOKEN",
    "OPS_CLOUDFLARE_ACCESS_ISSUER",
    "OPS_CLOUDFLARE_ACCESS_AUD",
    "OPS_REQUIRE_CLOUDFLARE_ACCESS",
    "SUPPLIER_SALES_WEBHOOK_SECRET",
    "SUPPLIER_SALES_AGENT_API_TOKEN",
    "MICROSOFT_GRAPH_MAILBOX",
    "MICROSOFT_GRAPH_TENANT_ID",
    "MICROSOFT_GRAPH_CLIENT_ID",
    "MICROSOFT_GRAPH_CLIENT_SECRET",
    "MICROSOFT_GRAPH_CLIENT_ID_NEXT",
    "MICROSOFT_GRAPH_CLIENT_SECRET_NEXT",
    "OPS_OPENAI_API_KEY",
  ];
  const previousEnv = new Map(envKeys.map((key) => [key, process.env[key]]));

  process.env.SUPABASE_URL = "https://supabase.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
  process.env.TRELLO_API_KEY = "trello-key";
  process.env.TRELLO_TOKEN = "trello-token";
  process.env.SUPPLIER_TRELLO_SAID_LIST_ID = "said-list";
  delete process.env.SHOPIFY_ADMIN_API_ACCESS_TOKEN;
  delete process.env.SHOPIFY_ADMIN_TOKEN;
  delete process.env.SHOPIFY_ADMIN_API_TOKEN;
  delete process.env.SHOPIFY_ACCESS_TOKEN;
  delete process.env.SHOPIFY_SHOP_DOMAIN;
  delete process.env.SHOPIFY_STORE_DOMAIN;
  delete process.env.SHOPIFY_SHOP;

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === "string" || input instanceof URL ? input.toString() : input.url);
    return handler(url, init);
  }) as typeof fetch;

  try {
    return await callback();
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of envKeys) {
      const value = previousEnv.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test("supplier recommendation sends UV print, outdoor, 3D and acrylic light boxes to Quentin", () => {
  const result = deriveSupplierRecommendation([
    { title: "UV-Print auf Acryl-Light-Box fuer aussen" },
    { title: "3D Buchstaben rueckbeleuchtet" },
  ]);

  assert.equal(result.recommendedSupplier, "quentin");
  assert.deepEqual(
    new Set(result.recommendationReasons.filter((reason) => !reason.includes(":quentin"))),
    new Set(["uv_print", "acryl_light_box", "outdoor", "three_d_letters", "backlit_letters"]),
  );
  assert.equal(result.lineItems[0].requiresQuentin, true);
});

test("supplier recommendation keeps standard LED neon flex with Quentin by default", () => {
  const result = deriveSupplierRecommendation([
    { title: "LED Neon Flex Schild", description: "Standard LED-Neon-Flex warmweiss" },
    { title: "Standard-Versand", section: "shipping" },
  ]);

  assert.equal(result.recommendedSupplier, "quentin");
  assert.ok(result.recommendationReasons.includes("standard_neon_flex"));
  assert.equal(result.lineItems[0].requiresQuentin, false);
});

test("supplier recommendation does not silently send unknown production types to Saeid", () => {
  const result = deriveSupplierRecommendation([{ title: "Metallbuchstaben ohne Neon" }]);

  assert.equal(result.recommendedSupplier, "quentin");
  assert.ok(result.recommendationReasons.includes("three_d_letters"));
});

test("supplier recommendation treats explicit non-neon production as Quentin work", () => {
  const result = deriveSupplierRecommendation([{ title: "Metallschild ohne Neon" }]);

  assert.equal(result.recommendedSupplier, "quentin");
  assert.ok(result.recommendationReasons.includes("non_standard_neon"));
});

test("payment and assignment states separate paid, unpaid approval and waiting", () => {
  assert.equal(normalizeShopifyPaymentStatus("pending_payment"), "pending");
  assert.equal(derivePaymentDecisionStatus("paid"), "paid_confirmed");
  assert.equal(derivePaymentDecisionStatus("pending", "manual_approved_unpaid"), "manual_approved_unpaid");
  assert.equal(deriveAssignmentStatus({ paymentDecisionStatus: "paid_confirmed" }), "ready_to_assign");
  assert.equal(deriveAssignmentStatus({ paymentDecisionStatus: "manual_approved_unpaid" }), "ready_to_assign");
  assert.equal(deriveAssignmentStatus({ paymentDecisionStatus: "pending", completedOfferSource: true }), "ready_to_assign");
  assert.equal(deriveAssignmentStatus({ paymentDecisionStatus: "wait_for_payment" }), "payment_open");
  assert.equal(deriveAssignmentStatus({ paymentDecisionStatus: "wait_for_payment", completedOfferSource: true }), "payment_open");
  assert.equal(deriveAssignmentStatus({ paymentDecisionStatus: "paid_confirmed", assignedSupplier: "quentin" }), "assigned");
});

test("public institution detection uses exact domains, subdomains and separate unverified patterns", () => {
  for (const email of ["office@memmingen.de", "office@sandersdorf-brehna.de", "office@solingen.de", "office@wernigerode.de", "OFFICE@FIT.FRAUNHOFER.DE ", "office@verwaltung.uni-koeln.de", "office@hu-berlin.de", "office@tu-berlin.de", "office@tum.de"]) {
    assert.equal(detectSupplierSalePublicInstitution(email)?.matchBasis, "known_domain", email);
  }
  for (const email of ["office@uni-bonn.de", "office@tu-dresden.de", "office@stadt-beispiel.de", "office@gemeinde-beispiel.at", "office@institut-beispiel.de", "office@bmi.gv.at", "office@admin.ch"]) {
    assert.equal(detectSupplierSalePublicInstitution(email)?.matchBasis, "domain_pattern", email);
  }
  for (const email of [null, "", "broken", "a@@uni-koeln.de", "a@-uni-koeln.de", "a@uni-koeln.de.", "a@uni-koeln..de", "uni-koeln.de@gmail.com", "universitaet@gmx.de", "office@notfraunhofer.de", "office@fraunhofer.de.example.com", "office@uni-koeln.de.example.de", "office@stadt-solingen.de.example.com", "office@institute-consulting.com", "office@community.de", "Name <office@uni-koeln.de>"]) {
    assert.equal(detectSupplierSalePublicInstitution(email), null, String(email));
  }
});

test("institution marker is derived for existing sales without changing payment, assignment or source data", () => {
  const rows = [saleRow({ id: "institution", customer_email: "office@fit.fraunhofer.de", shopify_payment_status: "pending", payment_decision_status: "wait_for_payment", assignment_status: "payment_open" }), saleRow({ id: "private", customer_email: "office@gmail.com" })];
  const before = structuredClone(rows);
  const board = buildSupplierSaleBoardFromRows(rows, []);
  const institution = board.items.find((item) => item.id === "institution")!;
  assert.equal(institution.publicInstitution?.institution, "Fraunhofer-Gesellschaft");
  assert.equal(institution.publicInstitution?.domain, "fit.fraunhofer.de");
  assert.equal(institution.shopifyPaymentStatus, "pending");
  assert.equal(institution.paymentDecisionStatus, "wait_for_payment");
  assert.equal(institution.assignmentStatus, "payment_open");
  assert.equal(board.items.find((item) => item.id === "private")?.publicInstitution, null);
  assert.deepEqual(rows, before);
  assert.equal(board.counts.paidUnassigned, 1);
});

test("institution assignment still needs explicit unpaid approval and keeps customer-change guard", async () => {
  let currentRow = saleRow({ id: "institution", customer_email: "office@uni-koeln.de", shopify_payment_status: "pending", payment_decision_status: "wait_for_payment", assignment_status: "payment_open" });
  const writes: string[] = [];
  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET");
    if (method !== "GET") writes.push(url.pathname);
    if (url.pathname.endsWith("/supplier_sales")) {
      if (method === "PATCH") currentRow = { ...currentRow, ...JSON.parse(String(init?.body)) };
      return Response.json([currentRow]);
    }
    if (url.pathname.endsWith("/supplier_sale_items")) return Response.json([itemRow({ sale_id: currentRow.id })]);
    return Response.json([]);
  }, async () => {
    process.env.SUPPLIER_TRELLO_PROJECTION_ENABLED = "false";
    process.env.SUPPLIER_ASSIGNMENT_TASKS_ENABLED = "false";
    const input = { saleId: currentRow.id, supplier: "quentin" as const, requestedDeliveryDate: "2026-11-20", operatorName: "QA" };
    await assert.rejects(assignSupplierSale(input), /Unbezahlte Vergabe braucht Freigabe/);
    assert.equal(writes.length, 0);
    currentRow.metadata = { post_order_review: { status: "change_requested", changeRequestedAt: "2026-10-22T12:00:00Z" } };
    await assert.rejects(assignSupplierSale({ ...input, paymentDecisionStatus: "manual_approved_unpaid" }), /Kunden-Aenderung muss geprueft werden/);
    assert.equal(writes.length, 0);
    currentRow.metadata = {};
    const result = await assignSupplierSale({ ...input, paymentDecisionStatus: "manual_approved_unpaid" });
    assert.equal(result.assignmentStatus, "assigned");
    assert.equal(result.paymentDecisionStatus, "manual_approved_unpaid");
    assert.equal(result.shopifyPaymentStatus, "pending");
    assert.equal(writes.filter((path) => path.endsWith("/supplier_assignment_attempts")).length, 2);
  });
});

test("date normalization accepts Shopify note dates and German operator dates", () => {
  assert.equal(normalizeDateOnly("2026-06-20T12:00:00+02:00"), "2026-06-20");
  assert.equal(normalizeDateOnly("20.06.2026"), "2026-06-20");
  assert.equal(normalizeDateOnly("kein Datum"), null);
});

test("offer.completed preserves the Offers inquiry reference before commission capture", () => {
  const payload = (offer: Record<string, unknown>) => ({
    source: "neontrip-offers", event: "offer.completed", offer,
    customer: { email: "same@example.test" },
  });
  for (const requestId of [undefined, null, "", "  "]) {
    const parsed = buildSupplierSaleInputFromPayload(payload({ id: "first", requestId, nerdyFormsId: "request-from-offers" }));
    assert.equal(parsed.sale.requestId, "request-from-offers");
    assert.equal(parsed.sale.saleKey, "offer:first");
  }
  assert.equal(buildSupplierSaleInputFromPayload(payload({ id: "first", requestId: "explicit", nerdyFormsId: "legacy" })).sale.requestId, "explicit");
  assert.equal(buildSupplierSaleInputFromPayload(payload({ id: "first" })).sale.requestId, null);
  const second = buildSupplierSaleInputFromPayload(payload({ id: "second", nerdyFormsId: "another-request" }));
  assert.equal(second.sale.requestId, "another-request");
  assert.equal(second.sale.saleKey, "offer:second");
});

test("offer.completed payload becomes a supplier sale with snapshot links and due date", () => {
  const parsed = buildSupplierSaleInputFromPayload({
    schemaVersion: 1,
    source: "neontrip-offers",
    event: "offer.completed",
    idempotencyKey: "offer:offer_123:shopify-sale:v1",
    deliveryDateIso: "2026-06-20",
    delivery: { requestedDate: "2026-06-20", requestedDays: 15, source: "accepted_offer_delivery_line" },
    offer: {
      id: "offer_123",
      offerNumber: "A-123",
      documentReference: "A/N 123",
      trelloCardId: "trello-card-123",
      publicUrl: "https://angebote.test/o/share",
      finalPdfUrl: "https://angebote.test/o/share/pdf",
      currency: "EUR",
      acceptedAt: "2026-06-16T13:45:00.000Z",
      signedAt: "2026-06-16T13:44:30.000Z",
    },
    customer: {
      firstName: "Ada",
      lastName: "Lovelace",
      email: "ADA@EXAMPLE.COM",
      phone: "+49 123",
      company: "Ada GmbH",
    },
    totals: {
      subtotalNet: 1000,
      totalGross: 1190,
    },
    postOrderReview: {
      status: "open",
      signedAt: "2026-06-16T13:44:30.000Z",
      expiresAt: "2026-06-17T13:44:30.000Z",
      changeRequestedAt: null,
      message: null,
      eventId: null,
    },
    lineItems: [
      {
        id: "line-1",
        section: "products",
        title: "LED Neon Flex Logo",
        description: "Leuchtfarbe: Kaltweiss",
        quantity: 1,
        imageUrl: "https://angebote.test/api/public/offers/share/images/design-2?w=1800",
      },
    ],
    media: {
      mockups: [{ url: "https://cdn.test/mockup.jpg" }],
    },
  });

  assert.equal(parsed.sale.saleKey, "offer:offer_123");
  assert.equal(parsed.sale.offerPublicUrl, "https://angebote.test/o/share");
  assert.equal(parsed.sale.finalPdfUrl, "https://angebote.test/o/share/pdf");
  assert.equal(parsed.sale.customerName, "Ada Lovelace");
  assert.equal(parsed.sale.customerEmail, "ADA@EXAMPLE.COM");
  assert.equal(parsed.sale.customerDueDate, "2026-06-20");
  assert.equal(parsed.sale.dueDateSource, "payload");
  assert.equal(parsed.sale.primaryImageUrl, "https://cdn.test/mockup.jpg");
  assert.equal(parsed.sale.lineItems[0]?.imageUrl, "https://angebote.test/api/public/offers/share/images/design-2?w=1800");
  assert.equal(parsed.sale.metadata?.accepted_at, "2026-06-16T13:45:00.000Z");
  assert.equal(parsed.sale.metadata?.signed_at, "2026-06-16T13:44:30.000Z");
  assert.deepEqual(parsed.sale.metadata?.post_order_review, {
    status: "open",
    signedAt: "2026-06-16T13:44:30.000Z",
    expiresAt: "2026-06-17T13:44:30.000Z",
    changeRequestedAt: null,
    message: null,
    eventId: null,
  });
  assert.equal(deriveSupplierRecommendation(parsed.sale.lineItems).recommendedSupplier, "quentin");
});

test("supplier sale board exposes post-order review status and change message", () => {
  const board = buildSupplierSaleBoardFromRows([
    saleRow({
      id: "sale-post-order-change",
      metadata: {
        post_order_review: {
          status: "change_requested",
          signedAt: "2026-06-16T13:44:30.000Z",
          expiresAt: "2026-06-17T13:44:30.000Z",
          changeRequestedAt: "2026-06-16T14:00:00.000Z",
          message: "Bitte ohne UV-Druck produzieren.",
          eventId: "event-post-order-change",
        },
      },
    }),
  ], [], []);

  assert.equal(board.items[0]?.postOrderReview.status, "change_requested");
  assert.equal(board.items[0]?.postOrderReview.message, "Bitte ohne UV-Druck produzieren.");
});

test("supplier sale board treats acknowledged post-order change as closed while keeping message", () => {
  const board = buildSupplierSaleBoardFromRows([
    saleRow({
      id: "sale-post-order-change-closed",
      metadata: {
        post_order_review: {
          status: "closed",
          signedAt: "2026-06-16T13:44:30.000Z",
          expiresAt: "2026-06-17T13:44:30.000Z",
          changeRequestedAt: "2026-06-16T14:00:00.000Z",
          reviewedAt: "2026-06-16T14:15:00.000Z",
          reviewedBy: "Daniel",
          reviewNote: "Ohne UV-Druck eingetragen.",
          message: "Bitte ohne UV-Druck produzieren.",
          eventId: "event-post-order-change",
        },
      },
    }),
  ], [], []);

  assert.equal(board.items[0]?.postOrderReview.status, "closed");
  assert.equal(board.items[0]?.postOrderReview.message, "Bitte ohne UV-Druck produzieren.");
  assert.equal(board.items[0]?.postOrderReview.reviewedBy, "Daniel");
});

test("supplier post-order change can be acknowledged for later assignment", async () => {
  let row = saleRow({
    id: "sale-post-order-change-ack",
    metadata: {
      post_order_review: {
        status: "change_requested",
        signedAt: "2026-06-16T13:44:30.000Z",
        expiresAt: "2026-06-17T13:44:30.000Z",
        changeRequestedAt: "2026-06-16T14:00:00.000Z",
        message: "Bitte ohne UV-Druck produzieren.",
        eventId: "event-post-order-change",
      },
    },
  });
  let patchedMetadata: any = null;
  let eventPayload: any = null;

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") return Response.json([row]);
    if (url.pathname.endsWith("/supplier_sales") && method === "PATCH") {
      const patch = JSON.parse(String(init?.body || "{}")) as Partial<SupplierSaleRow>;
      patchedMetadata = patch.metadata as Record<string, unknown>;
      row = { ...row, ...patch, updated_at: "2026-06-16T14:15:00.000Z" };
      return Response.json([row]);
    }
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") return Response.json([itemRow({ sale_id: row.id })]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "GET") return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "POST") {
      eventPayload = JSON.parse(String(init?.body || "{}")) as Record<string, unknown>;
      return Response.json({});
    }
    return Response.json([]);
  }, async () => {
    const sale = await acknowledgeSupplierSalePostOrderChange({
      saleId: row.id,
      operatorName: "Daniel",
      reviewNote: "Ohne UV-Druck eingetragen.",
    });

    assert.equal(sale.postOrderReview.status, "closed");
    assert.equal(sale.postOrderReview.reviewedBy, "Daniel");
    assert.equal(sale.postOrderReview.reviewNote, "Ohne UV-Druck eingetragen.");
  });

  const review = patchedMetadata?.post_order_review as Record<string, unknown>;
  assert.equal(review.status, "closed");
  assert.equal(review.reviewedBy, "Daniel");
  assert.equal(review.reviewNote, "Ohne UV-Druck eingetragen.");
  assert.equal(eventPayload?.event_type, "post_order_change_acknowledged");
});

test("neontrip offer events other than offer.completed are rejected for supplier sales", () => {
  assert.throws(() => buildSupplierSaleInputFromPayload({
    source: "neontrip-offers",
    event: "offer.viewed",
    offer: { id: "offer_123" },
  }), /offer\.completed/);
});

test("neontrip offer completed image fallback reads nested line item images", () => {
  const parsed = buildSupplierSaleInputFromPayload({
    source: "neontrip-offers",
    event: "offer.completed",
    offer: { id: "offer_nested_image", offerNumber: "A/N 16001" },
    customer: { email: "kunde@example.com" },
    totals: { totalGross: 595 },
    lineItems: [
      {
        id: "line-1",
        title: "LED Neon Flex Logo",
        quantity: 1,
        image: { url: "https://cdn.test/nested-line.webp" },
      },
    ],
  });

  assert.equal(parsed.sale.primaryImageUrl, "https://cdn.test/nested-line.webp");
  assert.equal(parsed.sale.lineItems[0]?.imageUrl, "https://cdn.test/nested-line.webp");
});

test("neontrip offer does not stamp one generic offer image onto every purchased line item", () => {
  const parsed = buildSupplierSaleInputFromPayload({
    source: "neontrip-offers",
    event: "offer.completed",
    offer: { id: "offer_generic_image", offerNumber: "A/N 16002" },
    customer: { email: "kunde@example.com" },
    totals: { totalGross: 595 },
    media: { mockups: [{ url: "https://cdn.test/general-offer-preview.webp" }] },
    lineItems: [{ id: "line-1", title: "Design 1", quantity: 1 }],
  });

  assert.equal(parsed.sale.primaryImageUrl, "https://cdn.test/general-offer-preview.webp");
  assert.equal(parsed.sale.lineItems[0]?.imageUrl, null);
});

test("shopify order payload preserves payment, images, customer and Quentin recommendation", () => {
  const parsed = buildSupplierSaleInputFromPayload({
    id: 123456,
    admin_graphql_api_id: "gid://shopify/Order/123456",
    name: "#1234",
    financial_status: "paid",
    total_price: "1480.00",
    currency: "EUR",
    email: "kunde@example.com",
    customer: { first_name: "Max", last_name: "Mustermann" },
    note_attributes: [{ name: "deadline", value: "2026-06-22" }],
    line_items: [
      {
        id: 1,
        title: "Acryl Light Box Outdoor",
        quantity: 1,
        image: { src: "https://cdn.test/box.jpg" },
      },
    ],
  });

  assert.equal(parsed.sale.saleKey, "shopify:order:123456");
  assert.equal(parsed.sale.shopifyPaymentStatus, "paid");
  assert.equal(parsed.sale.customerName, "Max Mustermann");
  assert.equal(parsed.sale.customerDueDate, "2026-06-22");
  assert.equal(parsed.sale.primaryImageUrl, "https://cdn.test/box.jpg");
  assert.equal(deriveSupplierRecommendation(parsed.sale.lineItems).recommendedSupplier, "quentin");
});

test("shopify order payload extracts customer payment links from common Shopify fields", () => {
  const parsed = buildSupplierSaleInputFromPayload({
    id: 123456,
    name: "#1234",
    financial_status: "pending",
    order_status_url: "https://neontrip.test/orders/123456/status",
    checkout: { web_url: "https://neontrip.test/checkouts/abc" },
    total_price: "1480.00",
    currency: "EUR",
    email: "kunde@example.com",
    note_attributes: [{ name: "deadline", value: "2026-06-22" }],
    line_items: [
      {
        id: 1,
        title: "LED Neon Flex Logo",
        quantity: 1,
      },
    ],
  });

  assert.equal(parsed.sale.metadata?.payment_link, "https://neontrip.test/orders/123456/status");
});

test("shopify order payload extracts NEONTRIP offer references from note attributes", () => {
  const parsed = buildSupplierSaleInputFromPayload({
    id: 8281257672971,
    admin_graphql_api_id: "gid://shopify/Order/8281257672971",
    name: "#NEONT4426",
    financial_status: "paid",
    total_price: "913.92",
    currency: "EUR",
    note_attributes: [
      { name: "NEONTRIP Offer ID", value: "cmq4yn9gu006fqm39t1si9xam" },
      { name: "NEONTRIP Offer Number", value: "A/N 14061" },
      { name: "NEONTRIP Offer URL", value: "https://angebote.neontrip.de/offer/ZMLrH8YijasUM6AKq3lwId2Nh-Y4V5I8oJ-o1cII4Mg" },
      { name: "NEONTRIP PDF Snapshot", value: "https://angebote.neontrip.de/offer/ZMLrH8YijasUM6AKq3lwId2Nh-Y4V5I8oJ-o1cII4Mg/pdf" },
      { name: "Trello Card ID", value: "6a267a745c0826d898eec8fd" },
      { name: "Nerdy-Forms_ID", value: "nerdy-request-123" },
      { name: "Idempotency Key", value: "offer:cmq4yn9gu006fqm39t1si9xam:shopify-sale:v1" },
    ],
    line_items: [
      {
        id: 1,
        title: "Acryl Light Box Outdoor",
        quantity: 1,
      },
    ],
  });

  assert.equal(parsed.sale.offerId, "cmq4yn9gu006fqm39t1si9xam");
  assert.equal(parsed.sale.offerNumber, "A/N 14061");
  assert.equal(parsed.sale.offerPublicUrl, "https://angebote.neontrip.de/offer/ZMLrH8YijasUM6AKq3lwId2Nh-Y4V5I8oJ-o1cII4Mg");
  assert.equal(parsed.sale.finalPdfUrl, "https://angebote.neontrip.de/offer/ZMLrH8YijasUM6AKq3lwId2Nh-Y4V5I8oJ-o1cII4Mg/pdf");
  assert.equal(parsed.sale.trelloCardId, "6a267a745c0826d898eec8fd");
  assert.equal(parsed.sale.requestId, "nerdy-request-123");
  assert.equal(parsed.sale.idempotencyKey, "offer:cmq4yn9gu006fqm39t1si9xam:shopify-sale:v1");
  assert.equal(parsed.sale.metadata?.idempotency_key, "offer:cmq4yn9gu006fqm39t1si9xam:shopify-sale:v1");
});

test("shopify order title helper prefixes once and replaces stale order prefixes", () => {
  assert.equal(buildShopifyOrderTrelloTitle("Check Info Ada", "#NEONT4426"), "#NEONT4426 | Check Info Ada");
  assert.equal(buildShopifyOrderTrelloTitle("#NEONT4426 | Check Info Ada", "#NEONT4426"), "#NEONT4426 | Check Info Ada");
  assert.equal(buildShopifyOrderTrelloTitle("#NEONT4426 Check Info Ada", "#NEONT4426"), "#NEONT4426 | Check Info Ada");
  assert.equal(buildShopifyOrderTrelloTitle("#NEONT4000 Check Info Ada", "#NEONT4426"), "#NEONT4426 | Check Info Ada");
  assert.equal(
    buildShopifyOrderTrelloTitle("KEY KUNDE | Check Info Ada", "#NEONT4426"),
    "KEY KUNDE | #NEONT4426 | Check Info Ada",
  );
  assert.equal(
    buildShopifyOrderTrelloTitle("KEY KUNDE | #NEONT4000 | Check Info Ada", "#NEONT4426"),
    "KEY KUNDE | #NEONT4426 | Check Info Ada",
  );
});

test("shopify sale upsert prefixes all source Trello cards sharing the Nerdyforms request id", async () => {
  const currentRow = saleRow({
    id: "sale-shopify-title-sync",
    sale_key: "shopify:order:8281257672971",
    shopify_order_id: "8281257672971",
    shopify_order_name: "#NEONT4426",
    request_id: "nerdy-request-123",
    trello_card_id: "carda1234",
  });
  const trelloUpdates: Array<{ cardId: string; name: string | null }> = [];
  const eventTypes: string[] = [];

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.hostname === "api.trello.com") {
      if (method === "GET" && url.pathname.includes("/cards/carda1234")) {
        return Response.json({ id: "carda1234", idBoard: "board-1", name: "Check Info Ada", customFieldItems: [] });
      }
      if (method === "GET" && url.pathname.includes("/cards/cardb1234")) {
        return Response.json({ id: "cardb1234", idBoard: "board-1", name: "#NEONT4426 Check Info Ada Update", customFieldItems: [] });
      }
      if (method === "GET" && url.pathname.includes("/boards/board-1/customFields")) {
        return Response.json([]);
      }
      if (method === "PUT" && url.pathname.includes("/cards/")) {
        trelloUpdates.push({
          cardId: url.pathname.split("/").pop() || "",
          name: url.searchParams.get("name"),
        });
        return Response.json({});
      }
    }

    assert.equal(url.origin, "https://supabase.test");
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") {
      if (url.searchParams.get("id") === `eq.${currentRow.id}`) return Response.json([currentRow]);
      return Response.json([]);
    }
    if (url.pathname.endsWith("/supplier_sales") && method === "POST") {
      const payload = JSON.parse(String(init?.body || "{}"));
      assert.equal(payload.request_id, "nerdy-request-123");
      assert.equal(payload.shopify_order_name, "#NEONT4426");
      return Response.json([currentRow]);
    }
    if (url.pathname.endsWith("/supplier_sales") && method === "PATCH") {
      return Response.json([{ ...currentRow, ...JSON.parse(String(init?.body || "{}")) }]);
    }
    if (url.pathname.endsWith("/master_requests") && method === "GET") {
      assert.equal(url.searchParams.get("request_id"), "eq.nerdy-request-123");
      return Response.json([
        { request_id: "nerdy-request-123", trello_card_id: "carda1234", trello_card_url: null },
        { request_id: "nerdy-request-123", trello_card_id: null, trello_card_url: "https://trello.com/c/cardb1234/check-info-ada" },
      ]);
    }
    if (url.pathname.endsWith("/supplier_sale_items") && method === "DELETE") return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "POST") return Response.json([itemRow({ sale_id: currentRow.id })]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") return Response.json([itemRow({ sale_id: currentRow.id })]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "POST") {
      const payload = JSON.parse(String(init?.body || "{}"));
      eventTypes.push(payload.event_type);
      return Response.json({});
    }
    if (url.pathname.endsWith("/supplier_sale_events") && method === "GET") return Response.json([]);
    return Response.json([]);
  }, async () => {
    const sale = await upsertSupplierSale({
      saleKey: "shopify:order:8281257672971",
      source: "shopify",
      shopifyOrderId: "8281257672971",
      shopifyOrderName: "#NEONT4426",
      requestId: "nerdy-request-123",
      trelloCardId: "carda1234",
      shopifyPaymentStatus: "paid",
      lineItems: [{ title: "LED Neon Logo", quantity: 1 }],
    }, { operatorName: "Shopify Webhook" });

    assert.equal(sale.id, currentRow.id);
  });

  assert.deepEqual(trelloUpdates, [
    { cardId: "carda1234", name: "#NEONT4426 | Check Info Ada" },
    { cardId: "cardb1234", name: "#NEONT4426 | Check Info Ada Update" },
  ]);
  assert.ok(eventTypes.includes("source_trello_order_title_synced"));
});

test("selected prioritized delivery is Express with purchased days in details and counts", () => {
  for (const title of ["Priorisierte Produktion 12 Tage", "Priorisierte Lieferung 12 Tage"]) {
    const row = saleRow({ offer_snapshot: { lineItems: [{ title, section: "Versand", quantity: 1 }],
      delivery: { source: "accepted_offer_delivery_line", requestedDays: 12, requestedDate: "2026-12-18" } },
      customer_due_date: "2026-12-18" });
    const before = structuredClone(row);
    const board = buildSupplierSaleBoardFromRows([row], []);
    assert.equal(board.items[0].rushOrder, true);
    assert.equal(board.items[0].rushOrderDetails?.label, "Express");
    assert.equal(board.items[0].rushOrderDetails?.serviceDays, 12);
    assert.equal(board.items[0].rushOrderDetails?.deliveryDate, "2026-12-18");
    assert.equal(board.counts.rushOrders, 1);
    assert.deepEqual(row, before, "Classification must not rewrite the sale or stored draft");
    const titleOnly = buildSupplierSaleBoardFromRows([{ ...row, offer_snapshot: { lineItems: row.offer_snapshot.lineItems } }], []);
    assert.equal(titleOnly.items[0].rushOrderDetails?.serviceDays, 12);
  }
});

test("prioritized delivery ignores unselected alternatives, zero quantity, standard dates and free text", () => {
  const line = { title: "Priorisierte Produktion 12 Tage", section: "Versand", quantity: 1 };
  for (const snapshot of [
    { lineItems: [{ ...line, selected: false }] },
    { lineItems: [{ ...line, selectedFinal: false }] },
    { lineItems: [{ ...line, quantity: 0 }] },
    { lineItems: [{ ...line, section: "Produkte" }] },
    { lineItems: [{ ...line, title: "Keine priorisierte Produktion 12 Tage" }] },
    { lineItems: [{ ...line, title: "Standardlieferung 12 Tage" }], delivery: { requestedDays: 12 } },
    { notes: line.title, offer: { items: [line] } },
  ]) {
    const board = buildSupplierSaleBoardFromRows([saleRow({ offer_snapshot: snapshot })], []);
    assert.equal(board.items[0].rushOrder, false);
    assert.equal(board.items[0].rushOrderDetails, null);
    assert.equal(board.counts.rushOrders, 0);
  }
});

test("supplier sales board counts deadlines, payment, assignment and sync issues", () => {
  const board = buildSupplierSaleBoardFromRows(
    [
      saleRow({ id: "sale-ready", assignment_status: "ready_to_assign", shopify_payment_status: "paid", supplier_due_date: "2026-06-10" }),
      saleRow({
        id: "sale-payment",
        assignment_status: "payment_open",
        shopify_payment_status: "pending",
        payment_decision_status: "wait_for_payment",
        customer_due_date: "2026-06-08",
        supplier_due_date: "2026-06-08",
        product_summary: "Express 7 Werktage LED Neon Logo",
        raw_shopify: { created_at: "2026-06-01T09:30:00.000Z" },
        offer_snapshot: { delivery: { requestedDays: 7 } },
      }),
      saleRow({ id: "sale-assigned", assignment_status: "assigned", assigned_supplier: "quentin", recommended_supplier: "quentin", shopify_tag_sync_status: "failed", supplier_due_date: "2026-06-11" }),
    ],
    [
      itemRow({ sale_id: "sale-ready" }),
      itemRow({ id: "item-2", sale_id: "sale-payment" }),
      itemRow({ id: "item-3", sale_id: "sale-assigned", requires_quentin: true, rule_reasons: ["outdoor"] }),
    ],
    [],
    new Date("2026-06-09T12:00:00.000Z"),
  );

  assert.equal(board.counts.total, 3);
  assert.equal(board.counts.paidUnassigned, 1);
  assert.equal(board.counts.readyToAssign, 1);
  assert.equal(board.counts.paymentOpen, 1);
  assert.equal(board.counts.assigned, 1);
  assert.equal(board.counts.overdue, 1);
  assert.equal(board.counts.dueSoon, 2);
  assert.equal(board.counts.rushOrders, 1);
  assert.equal(board.counts.missingPaymentLinks, 1);
  assert.equal(board.counts.quentinRecommended, 1);
  assert.equal(board.counts.syncIssues, 1);
  assert.equal(board.items.find((item) => item.id === "sale-payment")?.rushOrder, true);
  assert.deepEqual(board.items.find((item) => item.id === "sale-payment")?.rushOrderDetails, {
    label: "Express",
    serviceDays: 7,
    orderedAt: "2026-06-01T09:30:00.000Z",
    deliveryDate: "2026-06-08",
  });
  assert.equal(board.items[0].id, "sale-ready");
  assert.ok(board.diagnostics.items.length);
});

test("supplier sales board exposes snapshot selection details and Trello lookup links", () => {
  const board = buildSupplierSaleBoardFromRows(
    [
      saleRow({
        id: "sale-selection-details",
        shopify_order_name: "#NEONT7777",
        request_id: "nerdy-request-7777",
        trello_card_id: "6a267a745c0826d898eec8fd",
      }),
    ],
    [
      itemRow({
        sale_id: "sale-selection-details",
        raw_line_item: {
          description: "Ausgewaehlte Produktion laut Snapshot.",
          section: "LED Neon",
          size: "120cm",
          color: "warmweiss",
          cutType: "Konturschnitt",
          options: [{ name: "Rueckwand", value: "Acryl klar" }],
        },
      }),
    ],
    [],
  );

  const sale = board.items[0];
  assert.equal(sale?.sourceTrelloCardUrl, "https://trello.com/c/6a267a745c0826d898eec8fd");
  assert.equal(sale?.quentinTrelloBoardUrl, "https://trello.com/b/9QNAfkv4/quentin-neon-signs");
  assert.match(sale?.quentinTrelloSearchUrl || "", /board%3A62bae9b97705e7419ed64593/);
  assert.match(decodeURIComponent(sale?.quentinTrelloSearchUrl || ""), /nerdy-request-7777 board:62bae9b97705e7419ed64593/);
  assert.doesNotMatch(decodeURIComponent(sale?.quentinTrelloSearchUrl || ""), /#NEONT7777/);
  assert.equal(sale?.items[0]?.description, "Ausgewaehlte Produktion laut Snapshot.");
  assert.ok(sale?.items[0]?.selectionDetails.includes("Product Type: LED Neon Flex"));
  assert.ok(sale?.items[0]?.selectionDetails.includes("Size: 120cm"));
  assert.ok(sale?.items[0]?.selectionDetails.includes("Color: Warm white"));
  assert.ok(sale?.items[0]?.selectionDetails.includes("Cut: Cut to shape"));
  assert.ok(sale?.items[0]?.selectionDetails.includes("Backboard: Acrylic clear"));
});

test("supplier sales expose multiline Shopify description properties for existing sales", () => {
  const board = buildSupplierSaleBoardFromRows(
    [saleRow({ id: "sale-existing-description-property", shopify_order_name: "#NEONT4459" })],
    [
      itemRow({
        sale_id: "sale-existing-description-property",
        title: "Leuchtschild Design",
        product_type: "LED-Leuchtschild",
        raw_line_item: {
          properties: [
            {
              name: "Beschreibung",
              value: [
                "Größe: 140x31cm",
                "Rückplatte: Formzuschnitt / Mit UV Druck",
                "Leuchtfarbe: Kaltweiß",
                "Einsatzort: Innenbereich",
                "Kabelabgang: Kabelabgang egal",
              ].join("\n"),
            },
            { name: "Bereich", value: "LED-Leuchtschild" },
          ],
        },
      }),
    ],
    [],
  );

  assert.deepEqual(board.items[0]?.items[0]?.selectionDetails, [
    "Product Type: LED Sign",
    "Size: 140x31cm",
    "Backboard: Cut to shape / With UV print",
    "Color: Cold white",
    "Use: Indoor",
    "Cable Position: Any position ❗",
  ]);
});

test("supplier sales resolve one exact Trello card from the Nerdyforms request id and keep ambiguity closed", () => {
  const rows = enrichSupplierSalesWithUniqueRequestTrelloCards(
    [
      saleRow({ id: "sale-exact", request_id: "request-exact", trello_card_id: null }),
      saleRow({ id: "sale-ambiguous", request_id: "request-ambiguous", trello_card_id: null }),
      saleRow({ id: "sale-stored", request_id: "request-exact", trello_card_id: "stored-card" }),
    ],
    [
      { request_id: "request-exact", trello_card_url: "https://trello.com/c/abc12345/the-card" },
      { request_id: "request-ambiguous", trello_card_id: "first-card" },
      { request_id: "request-ambiguous", trello_card_id: "second-card" },
    ],
  );

  assert.equal(rows[0]?.trello_card_id, "abc12345");
  assert.equal(rows[1]?.trello_card_id, null);
  assert.equal(rows[2]?.trello_card_id, "stored-card");
});

test("supplier sales resolve a single Quentin card by request id or customer name and keep multiple matches unresolved", () => {
  const rows = enrichSupplierSalesFromQuentinBoard(
    [
      saleRow({ id: "sale-request", request_id: "Nerdy-ABC-77", customer_name: "Wrong Person", trello_card_id: null }),
      saleRow({ id: "sale-order", request_id: null, shopify_order_name: "#NEONT4536", customer_name: "Carole Bropsom", trello_card_id: null }),
      saleRow({ id: "sale-name", request_id: null, shopify_order_name: null, customer_name: "Anna Müller", trello_card_id: null }),
      saleRow({ id: "sale-stored", request_id: "Nerdy-ABC-77", trello_card_id: "stored-card" }),
    ],
    [
      { id: "request-card", name: "Request", desc: "", idBoard: "62bae9b97705e7419ed64593", url: null, closed: false, dateLastActivity: "2026-07-20T10:00:00Z", customFieldValues: ["Nerdy-ABC-77"] },
      { id: "order-card", name: "#NEONT4536 | KONF | Carole Bropsom", desc: "", idBoard: "62bae9b97705e7419ed64593", url: null, closed: false, dateLastActivity: "2026-07-21T10:00:00Z", customFieldValues: [] },
      { id: "old-name-card", name: "Müller Anna | LED Neon", desc: "", idBoard: "62bae9b97705e7419ed64593", url: null, closed: false, dateLastActivity: "2026-07-19T10:00:00Z", customFieldValues: [] },
      { id: "new-name-card", name: "Anna Müller | 3D", desc: "", idBoard: "62bae9b97705e7419ed64593", url: null, closed: false, dateLastActivity: "2026-07-22T10:00:00Z", customFieldValues: [] },
      { id: "wrong-board", name: "Anna Müller", desc: "Nerdy-ABC-77", idBoard: "other-board", url: null, closed: false, dateLastActivity: "2026-07-23T10:00:00Z", customFieldValues: [] },
    ],
  );

  assert.equal(rows[0]?.trello_card_id, null);
  assert.equal(rows[0]?.quentin_trello_card_id, "request-card");
  assert.equal(rows[1]?.quentin_trello_card_id, "order-card");
  assert.equal(rows[2]?.quentin_trello_card_id ?? null, null);
  assert.equal(rows[3]?.trello_card_id, "stored-card", "the Anfrage Management source card must remain intact");
  assert.equal(rows[3]?.quentin_trello_card_id, "request-card", "the Quentin card is tracked separately");
});

test("Quentin candidates prefer request id over customer name and list every match newest first", () => {
  const candidates = supplierSaleQuentinTrelloCandidates(
    saleRow({ request_id: "Nerdy-ABC-77", customer_name: "Anna Müller", trello_card_id: null }),
    [
      { id: "request-old", name: "Request old", desc: "Nerdy-ABC-77", idBoard: "62bae9b97705e7419ed64593", url: null, closed: false, dateLastActivity: "2026-07-20T10:00:00Z", customFieldValues: [] },
      { id: "request-new", name: "Request new", desc: "", idBoard: "62bae9b97705e7419ed64593", url: null, closed: false, dateLastActivity: "2026-07-22T10:00:00Z", customFieldValues: ["Nerdy-ABC-77"] },
      { id: "name-newest", name: "Anna Müller | 3D", desc: "", idBoard: "62bae9b97705e7419ed64593", url: null, closed: false, dateLastActivity: "2026-07-23T10:00:00Z", customFieldValues: [] },
    ],
  );

  assert.deepEqual(candidates.map((candidate) => candidate.cardId), ["request-new", "request-old"]);
  assert.ok(candidates.every((candidate) => candidate.matchBasis === "request_id"));
  assert.ok(candidates.every((candidate) => candidate.cardUrl.startsWith("https://trello.com/c/")));
});

test("Quentin lookup uses direct search and leaves multiple name matches for staff selection", async () => {
  const olderCardId = "60f000000000000000000001";
  const newestCardId = "70f000000000000000000002";
  const row = saleRow({
    id: "sale-direct-trello-search",
    request_id: null,
    shopify_order_name: null,
    customer_name: "Antonia Lindner",
    trello_card_id: null,
    quentin_trello_card_id: null,
    supplier_trello_card_id: null,
  });

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.hostname === "api.trello.com") {
      if (url.pathname === "/1/search") {
        assert.equal(url.searchParams.get("query"), "Antonia Lindner");
        assert.equal(url.searchParams.get("idBoards"), "62bae9b97705e7419ed64593");
        return Response.json({ cards: [
          { id: olderCardId, name: "Antonia Lindner | old", idBoard: "62bae9b97705e7419ed64593" },
          { id: newestCardId, name: "Antonia Lindner | current", idBoard: "62bae9b97705e7419ed64593" },
        ] });
      }
      if (url.pathname.endsWith("/customFields")) return Response.json([]);
      const cardId = url.pathname.split("/").at(-1);
      return Response.json({
        id: cardId,
        idBoard: "62bae9b97705e7419ed64593",
        idList: "quentin-list",
        name: cardId === newestCardId ? "Antonia Lindner | current" : "Antonia Lindner | old",
        desc: cardId === newestCardId ? "Current description" : "Old description",
        customFieldItems: [],
        attachments: [],
        actions: [],
      });
    }
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") return Response.json([row]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "GET") return Response.json([]);
    return Response.json([]);
  }, async () => {
    const result = await lookupSupplierSaleTrelloDescription(row.id);
    assert.equal(result.trelloDescription, null);
    assert.deepEqual(result.trelloCandidates.map(card => card.cardId), [newestCardId, olderCardId]);
  });
});

test("supplier sales keep an equally current name-only Trello match unresolved", () => {
  const rows = enrichSupplierSalesFromQuentinBoard(
    [saleRow({ id: "sale-ambiguous-name", request_id: null, shopify_order_name: null, customer_name: "Same Name", trello_card_id: null })],
    [
      { id: "same-a", name: "Same Name | A", desc: "", idBoard: "62bae9b97705e7419ed64593", url: null, closed: false, dateLastActivity: "2026-07-22T10:00:00Z", customFieldValues: [] },
      { id: "same-b", name: "Name Same | B", desc: "", idBoard: "62bae9b97705e7419ed64593", url: null, closed: false, dateLastActivity: "2026-07-22T10:00:00Z", customFieldValues: [] },
    ],
  );

  assert.equal(rows[0]?.quentin_trello_card_id ?? null, null);
});

test("supplier production details keep all manufacturing options and remove non-production data", () => {
  const board = buildSupplierSaleBoardFromRows(
    [saleRow({ id: "sale-configurator", customer_name: "Must not reach supplier", total_price: 379 })],
    [
      itemRow({
        sale_id: "sale-configurator",
        title: "Neon Schriftzug Konfigurator",
        product_type: "Neon Schriftzug Konfigurator",
        raw_line_item: {
          properties: [
            { name: "Text", value: "Frederik" },
            { name: "Größe", value: "Medium" },
            { name: "Höhe", value: "10-30cm" },
            { name: "Breite", value: "75cm" },
            { name: "Farbe", value: "warm_white" },
            { name: "Schriftart", value: "Avante" },
            { name: "Nutzung", value: "Drinnen" },
            { name: "Hintergrund Zuschnitt", value: "Formzuschnitt" },
            { name: "Stromstecker", value: "Deutschland/Europa" },
            { name: "Hintergrund", value: "Transparent" },
            { name: "Klebeset", value: "JA" },
            { name: "Hängeset", value: "NEIN" },
            { name: "Sonderangebot", value: "JA" },
            { name: "Price", value: "379" },
          ],
        },
      }),
    ],
    [],
  );
  const item = board.items[0]?.items[0];
  assert.ok(item);
  assert.deepEqual(item.selectionDetails, [
    "Product Type: LED Neon Flex",
    "Text: Frederik",
    "Size: 75cm",
    "Color: Warm white",
    "Font: Avante",
    "Use: Indoor",
    "Cut: Cut to shape",
    "Backboard: Transparent",
    "Adhesive mounting kit: YES ❗",
  ]);

  const description = supplierProductionDescription([item]);
  assert.ok(description.startsWith("Size: 75cm ❗"));
  assert.match(description, /Product Type: LED Neon Flex/);
  assert.match(description, /^Adhesive Strips ❗/m);
  assert.doesNotMatch(description, /Must not reach supplier|379|Hanging set|Height|Sonderangebot|Power plug/);
});

test("purchased mounting template survives production detail normalization without inventing optional accessories", () => {
  for (const [description, expected] of [
    ["Inklusive: Montageschablone", true],
    ["Inklusive: Schrauben, Montageschablone", true],
    ["Included: Mounting template", true],
    ["Inklusive: keine Montageschablone", false],
    ["Inklusive: Montageschablone optional", false],
    ["Optional: Montageschablone", false],
    ["Beschreibung: Montageschablone auf Anfrage", false],
  ] as const) {
    const board = buildSupplierSaleBoardFromRows([saleRow({ id: "sale-template" })], [itemRow({
      sale_id: "sale-template", title: "3D Schild", product_type: "3D-Leuchtschild", raw_line_item: { description },
    })]);
    const item = board.items[0].items[0];
    assert.equal(item.selectionDetails.includes("Included: Mounting template"), expected, description);
    assert.equal(supplierProductionDescription([item]).includes("Included: Mounting template"), expected, description);
  }
});

test("supplier production description supports normal offers and multiple products", () => {
  const board = buildSupplierSaleBoardFromRows(
    [saleRow({ id: "sale-normal-offer", source: "neontrip-offers" })],
    [
      itemRow({
        id: "item-backlit",
        sale_id: "sale-normal-offer",
        title: "3D letters",
        product_type: "Leuchtschilder",
        raw_line_item: { description: "Produktart: 3D\nBeleuchtungsart: Backlit / rückbeleuchtet\nGröße: 150x132cm\nFarbe: Gold\nStromstecker: United Kingdom" },
      }),
      itemRow({
        id: "item-addon",
        sale_id: "sale-normal-offer",
        title: "Dimmer with remote control",
        product_type: "Zusatzoptionen",
      }),
    ],
    [],
  );
  const description = supplierProductionDescription(board.items[0]?.items || []);
  assert.match(description, /Product Type: 3D Backlit/);
  assert.match(description, /Size: 150x132cm/);
  assert.match(description, /Color: Gold/);
  assert.match(description, /Power plug: United Kingdom/);
  assert.doesNotMatch(description, /Dimmer|remote control/);
  assert.doesNotMatch(description, /Kunde|E-Mail|Shopify-Link|Preis/);
});

test("supplier production description keeps only real products and essential English production details", () => {
  const board = buildSupplierSaleBoardFromRows(
    [saleRow({ id: "sale-clean-production-description", source: "neontrip-offers" })],
    [
      itemRow({
        id: "item-priority-production",
        sale_id: "sale-clean-production-description",
        title: "Priorisierte Produktion 12 Tage",
        product_type: "Priorisierte Produktion 12 Tage",
      }),
      itemRow({
        id: "item-generic-sign",
        sale_id: "sale-clean-production-description",
        title: "Leuchtschild Design",
        product_type: "Leuchtschild Design",
      }),
      itemRow({
        id: "item-adhesive",
        sale_id: "sale-clean-production-description",
        title: "Klebe-Set",
        product_type: "Klebe-Set",
        quantity: 2,
      }),
      itemRow({
        id: "item-white-power-supply",
        sale_id: "sale-clean-production-description",
        title: "Weißes Netzteil Premium-Version",
        product_type: "Zusatzoptionen",
      }),
      itemRow({
        id: "item-standard-dimmer",
        sale_id: "sale-clean-production-description",
        title: "Dimmer mit Bluetooth und Fernbedienung",
        product_type: "Zusatzoptionen",
      }),
      itemRow({
        id: "item-shipping",
        sale_id: "sale-clean-production-description",
        title: "Standardversand 20 Werktage",
        product_type: "Liefertermin",
      }),
    ],
    [],
  );

  assert.equal(
    supplierProductionDescription(board.items[0]?.items || []),
    "2x Adhesive Strips ❗\nPower Supply: White",
  );
});

test("supplier production description prioritizes cable position and keeps outdoor, RGB and product quantity", () => {
  const board = buildSupplierSaleBoardFromRows(
    [saleRow({ id: "sale-special-production-details", source: "neontrip-offers" })],
    [
      itemRow({
        id: "item-rgb-outdoor",
        sale_id: "sale-special-production-details",
        title: "Neon Schriftzug Konfigurator",
        product_type: "Neon Schriftzug Konfigurator",
        quantity: 2,
        raw_line_item: {
          properties: [
            { name: "Farbe", value: "RGB" },
            { name: "Nutzung", value: "Draußen" },
            { name: "Kabelabgang", value: "unten mittig" },
          ],
        },
      }),
    ],
    [],
  );

  assert.equal(
    supplierProductionDescription(board.items[0]?.items || []),
    [
      "Cable Position: Bottom center ❗",
      "Color: RGB ❗",
      "Use: Outdoor ❗",
      "Product Type: LED Neon Flex",
      "Quantity: 2 Pieces",
    ].join("\n"),
  );
});

test("supplier production description translates German cable position order and emits one alert", () => {
  const board = buildSupplierSaleBoardFromRows(
    [saleRow({ id: "sale-german-cable-position", source: "neontrip-offers" })],
    [
      itemRow({
        id: "item-german-cable-position",
        sale_id: "sale-german-cable-position",
        title: "LED Neonschild - FOOD EXPLORER",
        product_type: "LED Neon Flex",
        raw_line_item: {
          properties: [
            { name: "Kabelabgang", value: "Links unten ❗" },
          ],
        },
      }),
    ],
    [],
  );

  const description = supplierProductionDescription(board.items[0]?.items || []);
  assert.match(description, /^Cable Position: Bottom left ❗$/m);
  assert.doesNotMatch(description, /Links unten|❗\s*❗/);
});

test("supplier production description translates all common German cable position variants", () => {
  const expected = [
    ["rechts unten", "Bottom right"],
    ["links oben", "Top left"],
    ["rechts oben", "Top right"],
    ["mittig unten", "Bottom center"],
    ["mittig oben", "Top center"],
  ];

  for (const [position, english] of expected) {
    const board = buildSupplierSaleBoardFromRows(
      [saleRow({ id: `sale-${position}`, source: "neontrip-offers" })],
      [
        itemRow({
          id: `item-${position}`,
          sale_id: `sale-${position}`,
          title: "LED Neon Flex",
          product_type: "LED Neon Flex",
          raw_line_item: { properties: [{ name: "Kabelabgang", value: position }] },
        }),
      ],
      [],
    );

    assert.match(
      supplierProductionDescription(board.items[0]?.items || []),
      new RegExp(`^Cable Position: ${english} ❗$`, "m"),
    );
  }
});

test("supplier production description does not turn outdoor and hanging options into products and translates values", () => {
  const board = buildSupplierSaleBoardFromRows(
    [saleRow({ id: "sale-one-sign-with-production-options", source: "neontrip-offers" })],
    [
      itemRow({
        id: "item-main-sign",
        sale_id: "sale-one-sign-with-production-options",
        title: "Leuchtschild Design",
        product_type: "LED Neon Flex",
        raw_line_item: {
          properties: [
            { name: "Größe", value: "120x51cm" },
            { name: "Rückplatte", value: "Formzuschnitt / Mit UV Druck" },
            { name: "Leuchtfarbe", value: "Eisblau" },
            { name: "Einsatzort", value: "Außenbereich IP67" },
            { name: "Kabelabgang", value: "Kabelabgang egal" },
          ],
        },
      }),
      itemRow({
        id: "item-outdoor-option",
        sale_id: "sale-one-sign-with-production-options",
        title: "Outdoor/IP67 wasserfeste Ausführung",
        product_type: "Zusatzoptionen",
      }),
      itemRow({
        id: "item-hanging-option",
        sale_id: "sale-one-sign-with-production-options",
        title: "Deckenabhängung Drahtseile",
        product_type: "Zusatzoptionen",
      }),
      itemRow({
        id: "item-wall-mounting-option",
        sale_id: "sale-one-sign-with-production-options",
        title: "Wandmontage Set",
        product_type: "Zusatzoptionen",
      }),
      itemRow({
        id: "item-power-supply-option",
        sale_id: "sale-one-sign-with-production-options",
        title: "Weißes Netzteil Premium-Version",
        product_type: "Zusatzoptionen",
      }),
    ],
    [],
  );

  const description = supplierProductionDescription(
    board.items[0]?.items || [],
    "Do not split!\nOutdoor use + outdoor power supplies\nSign is for hanging",
  );

  assert.equal(
    description,
    [
      "Size: 120x51cm ❗",
      "Hanging Set ❗",
      "Wall Mounting Set ❗",
      "Use: Outdoor IP67 ❗",
      "Backboard: Cut to shape / With UV print ❗",
      "Product Type: LED Neon Flex",
      "Color: Ice blue",
      "Additional Information:",
      "Do not split!",
      "Outdoor use + outdoor power supplies",
      "Sign is for hanging",
      "Power Supply: White",
    ].join("\n"),
  );
  assert.doesNotMatch(description, /Product [123]|Any position|Außenbereich|Eisblau|Formzuschnitt|UV Druck|Kabelabgang|Drahtseile|Netzteil/);
  assert.throws(
    () => supplierProductionDescription(board.items[0]?.items || [], "Bitte nicht teilen"),
    /must be written in English/,
  );
});

test("approved design selection uses only real purchased products and names the exact preview", () => {
  const board = buildSupplierSaleBoardFromRows(
    [saleRow({ id: "sale-approved-design" })],
    [
      itemRow({
        id: "item-design",
        sale_id: "sale-approved-design",
        line_item_key: "line-design",
        title: "LED Neon Flex Logo",
        image_url: "https://cdn.test/customer-approved-design.png",
        raw_line_item: { image: { url: "https://cdn.test/customer-approved-design.png" } },
      }),
      itemRow({
        id: "item-shipping",
        sale_id: "sale-approved-design",
        title: "Express Versand 12 Tage",
        product_type: "Liefertermin",
        image_url: "https://cdn.test/shipping.png",
      }),
      itemRow({
        id: "item-addon",
        sale_id: "sale-approved-design",
        title: "Klebe-Set",
        product_type: "Zusatzoptionen",
        image_url: "https://cdn.test/adhesive.png",
      }),
    ],
    [],
  );

  assert.deepEqual(supplierApprovedDesignSelection(board.items[0]?.items || []), {
    designs: [{
      itemId: "item-design",
      lineItemKey: "line-design",
      title: "LED Neon Flex Logo",
      imageUrl: "https://cdn.test/customer-approved-design.png",
      attachmentName: "Approved Design",
    }],
    issue: null,
  });
});

test("approved design selection fails closed when multiple products share one fallback image", () => {
  const board = buildSupplierSaleBoardFromRows(
    [saleRow({ id: "sale-ambiguous-designs" })],
    [
      itemRow({ id: "design-1", sale_id: "sale-ambiguous-designs", title: "Design 1", image_url: "https://cdn.test/fallback.jpg", raw_line_item: { image: { url: "https://cdn.test/fallback.jpg" } } }),
      itemRow({ id: "design-2", sale_id: "sale-ambiguous-designs", title: "Design 2", image_url: "https://cdn.test/fallback.jpg", raw_line_item: { image: { url: "https://cdn.test/fallback.jpg" } } }),
    ],
    [],
  );

  const selection = supplierApprovedDesignSelection(board.items[0]?.items || []);
  assert.deepEqual(selection.designs, []);
  assert.match(selection.issue || "", /nicht eindeutig zugeordnet/);
});

for (const race of ["none", "once", "exhausted", "rebound"] as const) {
test(`approved design upload targets only the verified Quentin card and is idempotent (${race})`, async () => {
  const cardId = "abcdef1234567890abcdef12";
  let currentRow = saleRow({
    id: "sale-approved-design-upload",
    trello_card_id: "source-anfrage-card",
    supplier_trello_card_id: cardId,
    supplier_trello_card_url: `https://trello.com/c/${cardId}`,
    assigned_supplier: "quentin",
    assignment_status: "assigned",
  });
  const attachments: Array<Record<string, unknown>> = [];
  let attachmentPostCount = 0;
  let coverId = "previous-cover";
  let coverWrites = 0;

  let metadataPatchCount = 0;
  const concurrentMetadata = { production_preparation: { attemptId: "parallel-preparation", status: "running" }, production_review_draft: { revision: 4 }, unrelated_note: "Keep the newer note" };
  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.hostname === "api.trello.com") {
      if (url.pathname.endsWith("/customFields")) return Response.json([]);
      if (method === "PUT") {
        assert.equal(url.pathname, `/1/cards/${cardId}`);
        assert.equal(url.searchParams.has("name") || url.searchParams.has("desc") || url.searchParams.has("idList"), false);
        coverWrites++;
        coverId = url.searchParams.get("idAttachmentCover")!;
        return Response.json({});
      }
      if (url.pathname.endsWith("/attachments") && method === "POST") {
        assert.equal(url.searchParams.get("setCover"), "false");
        attachmentPostCount += 1;
        const attachment = {
          id: `approved-attachment-${attachmentPostCount}`,
          name: url.searchParams.get("name"),
          fileName: null,
          url: url.searchParams.get("url"),
          mimeType: "image/png",
          previews: [],
        };
        attachments.push(attachment);
        return Response.json(attachment);
      }
      return Response.json({
        id: cardId,
        idBoard: "62bae9b97705e7419ed64593",
        idList: "new-sketch",
        idAttachmentCover: coverId,
        name: "Exact Quentin production card",
        desc: "Existing supplier note",
        customFieldItems: [],
        attachments,
        actions: [],
      });
    }

    assert.equal(url.origin, "https://supabase.test");
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") return Response.json([currentRow]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") {
      return Response.json([itemRow({
        id: "item-exact-design",
        sale_id: currentRow.id,
        line_item_key: "line-exact-design",
        title: "Purchased LED Neon Design",
        image_url: "https://cdn.test/exact-purchased-design.png",
        raw_line_item: { image: { url: "https://cdn.test/exact-purchased-design.png" } },
      })]);
    }
    if (url.pathname.endsWith("/supplier_sale_events") && method === "GET") return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "POST") return Response.json({});
    if (url.pathname.endsWith("/supplier_sales") && method === "PATCH") {
      metadataPatchCount++;
      if ((race !== "none" && metadataPatchCount === 1) || (race === "exhausted" && metadataPatchCount <= 3)) {
        currentRow = { ...currentRow, updated_at: `2026-12-01T10:00:0${metadataPatchCount}.000Z`,
          ...(race === "rebound" ? { supplier_trello_card_id: "newer-linked-card", supplier_trello_card_url: "https://trello.com/c/newer-linked-card" } : {}),
          metadata: { ...currentRow.metadata, ...concurrentMetadata } };
      }
      assert.equal(url.searchParams.has("updated_at"), true);
      if (url.searchParams.get("updated_at") !== `eq.${currentRow.updated_at}`) return Response.json([]);
      currentRow = { ...currentRow, ...JSON.parse(String(init?.body || "{}")) };
      return Response.json([currentRow]);
    }
    return Response.json([]);
  }, async () => {
    if (race === "exhausted" || race === "rebound") {
      await assert.rejects(uploadSupplierSaleApprovedDesign({ saleId: currentRow.id, operatorName: "Rahim" }),
        race === "rebound" ? /Kartenverknüpfung wurde gleichzeitig geändert/ : /gleichzeitig geändert/);
      assert.equal(metadataPatchCount, race === "rebound" ? 1 : 3);
      assert.equal(attachmentPostCount, 1);
      assert.equal(currentRow.metadata.approved_design_card_id, undefined);
      if (race === "rebound") return;
    }
    const first = await uploadSupplierSaleApprovedDesign({ saleId: currentRow.id, operatorName: "Rahim" });
    assert.equal(first.approvedDesignUpload.uploaded, race === "exhausted" ? 0 : 1);
    assert.equal(first.approvedDesignUpload.alreadyPresent, race === "exhausted" ? 1 : 0);
    assert.equal(first.approvedDesignUpload.attachments[0]?.name, "Approved Design");

    const second = await uploadSupplierSaleApprovedDesign({ saleId: currentRow.id, operatorName: "Rahim" });
    assert.equal(second.approvedDesignUpload.uploaded, 0);
    assert.equal(second.approvedDesignUpload.alreadyPresent, 1);
  });

  assert.equal(coverId, "approved-attachment-1");
  assert.equal(coverWrites, 1, "retries must not reset the already correct cover");
  assert.equal(attachmentPostCount, 1, "a retry must not create a duplicate attachment");
  assert.equal(currentRow.trello_card_id, "source-anfrage-card", "the Anfrage Management source card must stay unchanged");
  assert.equal(currentRow.metadata.approved_design_card_id, race === "rebound" ? undefined : cardId);
  if (race !== "none") {
    for (const [key, value] of Object.entries(concurrentMetadata)) assert.deepEqual(currentRow.metadata[key], value);
  }
  if (race === "rebound") {
    assert.equal(currentRow.supplier_trello_card_id, "newer-linked-card");
    assert.equal(currentRow.supplier_trello_card_url, "https://trello.com/c/newer-linked-card");
  }
});
}

test("approved design preview and upload resolve the accepted image by Offer Item ID", async () => {
  const cardId = "abcdef1234567890abcdef12";
  let row = saleRow({ id: "accepted-design", supplier_trello_card_id: cardId,
    offer_snapshot: { lineItems: [{ id: "offer-item", quantity: 1, purchasedImageId: "bought-image", purchasedImageUrl: "https://cdn.test/accepted.png" }] } });
  const item = itemRow({ id: "reimported-row", sale_id: row.id, line_item_key: "shopify-line", title: "Purchased LED Neon Design",
    image_url: "https://cdn.test/stale.png", raw_line_item: { properties: [{ name: "Offer Item ID", value: "offer-item" }] } });
  const attachments: Array<Record<string, unknown>> = [];
  let uploads = 0;
  let coverId: string | null = null;
  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET");
    if (url.hostname === "api.trello.com") {
      if (url.pathname.endsWith("/customFields")) return Response.json([]);
      if (url.pathname.endsWith("/attachments") && method === "POST") {
        assert.equal(url.searchParams.get("url"), "https://cdn.test/accepted.png");
        const attachment = { id: `attachment-${++uploads}`, name: url.searchParams.get("name"), url: url.searchParams.get("url"), previews: [] };
        attachments.push(attachment); return Response.json(attachment);
      }
      if (method === "PUT") { coverId = url.searchParams.get("idAttachmentCover"); return Response.json({}); }
      assert.equal(method, "GET");
      return Response.json({ id: cardId, idBoard: QUENTIN_REVIEW_BOARD, idAttachmentCover: coverId, name: "Order", desc: "Keep note", customFieldItems: [], attachments, actions: [] });
    }
    assert.equal(url.origin, "https://supabase.test");
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") return Response.json([row]);
    if (url.pathname.endsWith("/supplier_sale_items")) return Response.json([item]);
    if (url.pathname.endsWith("/supplier_sales") && method === "PATCH") { row = { ...row, ...JSON.parse(String(init?.body)) }; return Response.json([row]); }
    return Response.json([]);
  }, async () => {
    const preview = await readSupplierSaleTrelloDescription(row.id);
    assert.equal(preview.approvedDesignIssue, null);
    assert.equal(preview.approvedDesigns[0].imageUrl, "https://cdn.test/accepted.png");
    assert.equal(preview.approvedDesigns[0].itemId, "reimported-row");
    assert.equal(preview.approvedDesigns[0].lineItemKey, "shopify-line");
    assert.equal(uploads, 0, "preview is read only");
    assert.equal((await uploadSupplierSaleApprovedDesign({ saleId: row.id })).approvedDesignUpload.uploaded, 1);
    assert.equal((await uploadSupplierSaleApprovedDesign({ saleId: row.id })).approvedDesignUpload.alreadyPresent, 1);
  });
  assert.equal(uploads, 1);
  assert.equal(coverId, "attachment-1");
});

test("accepted design mismatches block both preview selection and upload before any Trello write", async () => {
  const accepted = { id: "offer-item", quantity: 1, purchasedImageId: "bought-image", purchasedImageUrl: "https://cdn.test/accepted.png" };
  for (const lineItems of [
    [{ ...accepted, purchasedImageId: null }],
    [{ ...accepted, quantity: 2 }],
    [accepted, accepted],
    [accepted, { ...accepted, id: "removed-item" }],
    [{ ...accepted, id: "other-item" }],
  ]) {
    const row = saleRow({ id: "invalid-accepted-design", supplier_trello_card_id: "abcdef1234567890abcdef12", offer_snapshot: { lineItems } });
    let trelloReads = 0;
    await withMockedAssignmentFetch(async (url, init) => {
      assert.equal(init?.method || "GET", "GET", "no external write on invalid mapping");
      if (url.hostname === "api.trello.com") {
        trelloReads++;
        if (url.pathname.endsWith("/customFields")) return Response.json([]);
        return Response.json({ id: row.supplier_trello_card_id, idBoard: QUENTIN_REVIEW_BOARD, name: "Order", desc: "", customFieldItems: [], attachments: [], actions: [] });
      }
      if (url.pathname.endsWith("/supplier_sales")) return Response.json([row]);
      if (url.pathname.endsWith("/supplier_sale_items")) return Response.json([itemRow({ raw_line_item: { properties: [{ name: "Offer Item ID", value: "offer-item" }] } })]);
      return Response.json([]);
    }, async () => {
      const preview = await readSupplierSaleTrelloDescription(row.id);
      assert.ok(preview.approvedDesignIssue);
      assert.deepEqual(preview.approvedDesigns, []);
      const readsBeforeUpload = trelloReads;
      await assert.rejects(uploadSupplierSaleApprovedDesign({ saleId: row.id }), /nicht eindeutig zugeordnet/);
      assert.equal(trelloReads, readsBeforeUpload, "invalid upload stops before Trello access");
    });
  }
});

test("approved design upload stops before Trello access when the product image is missing", async () => {
  const row = saleRow({ id: "sale-approved-design-missing", supplier_trello_card_id: "abcdef1234567890abcdef12" });
  let trelloRequestCount = 0;

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.hostname === "api.trello.com") trelloRequestCount += 1;
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") return Response.json([row]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") {
      return Response.json([itemRow({ sale_id: row.id, image_url: null })]);
    }
    return Response.json([]);
  }, async () => {
    await assert.rejects(
      uploadSupplierSaleApprovedDesign({ saleId: row.id }),
      /nicht eindeutig zugeordnet/,
    );
  });

  assert.equal(trelloRequestCount, 0);
});

for (const marker of ["Neon Schriftzug Konfigurator", "Text Configurator", "Custom _cpc text", "NEONTRIP Konfiguration"]) {
test(`configurator placeholder cannot be uploaded manually or through a stored review: ${marker}`, async () => {
  const cardId = "abcdef1234567890abcdef12";
  const row = saleRow({ id: "config-placeholder", supplier_trello_card_id: cardId, product_summary: marker,
    payment_decision_status: "paid_confirmed", assignment_status: "ready_to_assign" });
  const item = itemRow({ sale_id: row.id, image_url: "https://cdn.test/placeholder.png",
    raw_line_item: { image: { url: "https://cdn.test/placeholder.png" } } });
  let trelloReads = 0;
  await withMockedAssignmentFetch(async (url, init) => {
    assert.equal(String(init?.method || "GET"), "GET", "no writes, claims or uploads for a configurator placeholder");
    if (url.hostname === "api.trello.com") {
      trelloReads++;
      if (url.pathname.endsWith("/customFields")) return Response.json([]);
      return Response.json({ id: cardId, idBoard: QUENTIN_REVIEW_BOARD, name: "Order", desc: "Original", attachments: [], actions: [] });
    }
    if (url.pathname.endsWith("/supplier_sales")) return Response.json([row]);
    if (url.pathname.endsWith("/supplier_sale_items")) return Response.json([item]);
    return Response.json([]);
  }, async () => {
    const preview = await readSupplierSaleTrelloDescription(row.id);
    assert.deepEqual(preview.approvedDesigns, []);
    assert.match(preview.approvedDesignIssue || "", /Konfigurator.*Platzhalterbild/);
    const before = trelloReads;
    await assert.rejects(uploadSupplierSaleApprovedDesign({ saleId: row.id }), /nicht eindeutig zugeordnet/);
    await assert.rejects(assignSupplierSale({ saleId: row.id, supplier: "quentin", requestedDeliveryDate: "2026-08-13",
      paymentDecisionStatus: "paid_confirmed", productionApproval: {} as never }), /Konfigurator-Aufträge/);
    assert.equal(trelloReads, before);
  });
});
}

for (const mode of ["first", "preserve-second", "ignored", "response-lost"] as const) {
test(`approved design cover is verified and existing attachments are reused: ${mode}`, async () => {
  const cardId = "abcdef1234567890abcdef12";
  let row = saleRow({ id: "cover-readback", supplier_trello_card_id: cardId });
  const items = [1, 2].map(n => itemRow({ id: `item-${n}`, sale_id: row.id, line_item_key: `line-${n}`,
    title: `Purchased neon ${n}`, image_url: `https://cdn.test/design-${n}.png`,
    raw_line_item: { image: { url: `https://cdn.test/design-${n}.png` } } }));
  const attachments = [1, 2].map(n => ({ id: `attachment-${n}`, name: `Approved Design ${n}`, url: `https://cdn.test/design-${n}.png`, previews: [] }));
  let coverId = mode === "preserve-second" ? "attachment-2" : "old-cover";
  let coverWrites = 0;
  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET");
    if (url.hostname === "api.trello.com") {
      assert.notEqual(method, "POST", "existing images must never be uploaded again");
      if (method === "PUT") {
        coverWrites++;
        assert.equal(url.searchParams.get("idAttachmentCover"), "attachment-1");
        assert.equal(url.searchParams.has("name") || url.searchParams.has("desc") || url.searchParams.has("idList"), false);
        if (!(mode === "ignored" && coverWrites === 1)) coverId = url.searchParams.get("idAttachmentCover")!;
        if (mode === "response-lost" && coverWrites === 1) throw new Error("response lost after cover update");
        return Response.json({});
      }
      if (url.pathname.endsWith("/customFields")) return Response.json([]);
      return Response.json({ id: cardId, idBoard: QUENTIN_REVIEW_BOARD, name: "Original", desc: "Original", idAttachmentCover: coverId, attachments, actions: [] });
    }
    if (url.pathname.endsWith("/supplier_sales")) {
      if (method === "PATCH") row = { ...row, ...JSON.parse(String(init?.body)) };
      return Response.json([row]);
    }
    if (url.pathname.endsWith("/supplier_sale_items")) return Response.json(items);
    return Response.json([]);
  }, async () => {
    if (mode === "ignored" || mode === "response-lost") {
      await assert.rejects(uploadSupplierSaleApprovedDesign({ saleId: row.id }), mode === "ignored" ? /Titelbild bestätigt/ : /response lost/);
      assert.equal(row.metadata.approved_design_uploaded_at, undefined, "unconfirmed cover is not reported as success");
    }
    const result = await uploadSupplierSaleApprovedDesign({ saleId: row.id });
    assert.equal(result.approvedDesignUpload.uploaded, 0);
    assert.equal(result.approvedDesignUpload.alreadyPresent, 2);
    await uploadSupplierSaleApprovedDesign({ saleId: row.id });
  });
  assert.equal(coverId, mode === "preserve-second" ? "attachment-2" : "attachment-1");
  assert.equal(coverWrites, mode === "preserve-second" ? 0 : mode === "ignored" ? 2 : 1);
});
}

for (const configurator of [false, true]) {
test(`Quentin assignment and retry preserve title and description; configurator=${configurator}`, async () => {
  const cardId = "70f000000000000000000099";
  let currentRow = saleRow({
    id: "sale-complete-quentin-projection",
    request_id: "Nerdy-Complete-99",
    customer_name: "Antonia Lindner",
    assignment_status: "ready_to_assign",
    payment_decision_status: "paid_confirmed",
    quentin_trello_card_id: cardId,
    trello_card_id: null,
  });
  const purchasedItem = itemRow({
    id: "item-approved-140",
    title: configurator ? "Neon Schriftzug Konfigurator" : "Purchased LED Neon Design",
    sale_id: currentRow.id,
    line_item_key: "line-approved-140",
    image_url: "https://cdn.test/approved-140.png",
    raw_line_item: {
      image: { url: "https://cdn.test/approved-140.png" },
      properties: [
        { name: "Größe", value: "140x31cm" },
        { name: "Rückplatte", value: "Formzuschnitt / Mit UV Druck" },
        { name: "Leuchtfarbe", value: "Kaltweiß" },
        { name: "Einsatzort", value: "Innenbereich" },
      ],
    },
  });
  let cardName = "Update size 90cm | Antonia Lindner | Color as logo";
  let cardDescription = "Existing production note";
  let cardPatchCount = 0;
  let coverId = "existing-cover";
  let titleWriteCount = 0;
  let descriptionWriteCount = 0;
  const attachments: Array<Record<string, unknown>> = [];

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.hostname === "api.trello.com") {
      if (url.pathname.endsWith("/customFields")) return Response.json([]);
      if (url.pathname.endsWith("/attachments") && method === "POST") {
        const attachment = {
          id: "approved-140-attachment",
          name: url.searchParams.get("name"),
          url: url.searchParams.get("url"),
          fileName: null,
          mimeType: "image/png",
          previews: [],
        };
        attachments.push(attachment);
        return Response.json(attachment);
      }
      if (url.pathname.endsWith(`/${cardId}`) && method === "PUT") {
        cardPatchCount += 1;
        coverId = url.searchParams.get("idAttachmentCover") || coverId;
        if (url.searchParams.has("name")) titleWriteCount += 1;
        cardName = url.searchParams.get("name") || cardName;
        if (url.searchParams.has("desc")) {
          descriptionWriteCount += 1;
          cardDescription = url.searchParams.get("desc") || cardDescription;
        }
        return Response.json({});
      }
      return Response.json({
        id: cardId,
        idBoard: "62bae9b97705e7419ed64593",
        idList: "quentin-production",
        idAttachmentCover: coverId,
        name: cardName,
        desc: cardDescription,
        customFieldItems: [],
        attachments,
        actions: [],
      });
    }
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") return Response.json([currentRow]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") return Response.json([purchasedItem]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "GET") return Response.json([]);
    if (url.pathname.endsWith("/supplier_assignment_attempts") && method === "POST") return Response.json({});
    if (url.pathname.endsWith("/supplier_assignment_attempts") && method === "PATCH") return Response.json({});
    if (url.pathname.endsWith("/supplier_sale_events") && method === "POST") return Response.json({});
    if (url.pathname.endsWith("/supplier_sales") && method === "PATCH") {
      currentRow = { ...currentRow, ...JSON.parse(String(init?.body || "{}")) };
      return Response.json([currentRow]);
    }
    return Response.json([]);
  }, async () => {
    process.env.SUPPLIER_TRELLO_PROJECTION_ENABLED = "true";
    const sale = await assignSupplierSale({
      saleId: currentRow.id,
      supplier: "quentin",
      requestedDeliveryDate: "2026-08-13",
      paymentDecisionStatus: "paid_confirmed",
      operatorName: "Rahim",
    });
    assert.equal(sale.trelloProjectionStatus, "synced");
    const retried = await retrySupplierSaleTrelloProjection({ saleId: currentRow.id, operatorName: "Rahim" });
    assert.equal(retried.trelloProjectionStatus, "synced");
  });

  assert.equal(cardName, "Update size 90cm | Antonia Lindner | Color as logo");
  assert.equal(cardDescription, "Existing production note");
  assert.equal(cardPatchCount, configurator ? 0 : 1);
  assert.equal(coverId, configurator ? "existing-cover" : "approved-140-attachment");
  assert.equal(titleWriteCount, 0);
  assert.equal(descriptionWriteCount, 0);
  assert.equal(attachments.length, configurator ? 0 : 1);
  assert.equal(attachments[0]?.name, configurator ? undefined : "Approved Design");
  assert.equal(currentRow.metadata.approved_design_card_id, configurator ? undefined : cardId);
});

}

for (const race of ["none", "once", "exhausted", "rebound"] as const) {
test(`supplier Trello description is freshly read and prepended without deleting existing text (${race})`, async () => {
  const originalDescription = "Manual supplier note\nDo not remove this line.";
  let currentDescription = originalDescription;
  let currentRow = saleRow({
    id: "sale-trello-description",
    trello_card_id: "abcdef1234567890abcdef12",
    assignment_status: "assigned",
    assigned_supplier: "quentin",
  });
  let trelloPutCount = 0;
  const eventPayload: { current?: Record<string, unknown> } = {};

  let metadataPatchCount = 0;
  const concurrentMetadata = { production_preparation: { attemptId: "parallel-preparation", status: "running" }, production_review_draft: { revision: 4 }, unrelated_note: "Keep the newer note" };
  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.hostname === "api.trello.com") {
      if (url.pathname.endsWith("/customFields")) return Response.json([]);
      if (method === "PUT") {
        trelloPutCount += 1;
        currentDescription = String(url.searchParams.get("desc") || "");
        return Response.json({ id: currentRow.trello_card_id });
      }
      return Response.json({
        id: currentRow.trello_card_id,
        idBoard: "62bae9b97705e7419ed64593",
        idList: "new-sketch",
        name: "KONF | Example",
        desc: currentDescription,
        customFieldItems: [],
        attachments: [],
        actions: [],
      });
    }

    assert.equal(url.origin, "https://supabase.test");
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") return Response.json([currentRow]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") {
      return Response.json([itemRow({ sale_id: currentRow.id, raw_line_item: { size: "75cm", color: "warm white" } })]);
    }
    if (url.pathname.endsWith("/supplier_sale_events") && method === "GET") return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "POST") {
      eventPayload.current = JSON.parse(String(init?.body || "{}")).payload;
      return Response.json({});
    }
    if (url.pathname.endsWith("/supplier_sales") && method === "PATCH") {
      metadataPatchCount++;
      if ((race !== "none" && metadataPatchCount === 1) || (race === "exhausted" && metadataPatchCount <= 3)) {
        currentRow = { ...currentRow, updated_at: `2026-12-01T10:00:0${metadataPatchCount}.000Z`,
          ...(race === "rebound" ? { supplier_trello_card_id: "newer-linked-card", supplier_trello_card_url: "https://trello.com/c/newer-linked-card" } : {}),
          metadata: { ...currentRow.metadata, ...concurrentMetadata } };
      }
      assert.equal(url.searchParams.has("updated_at"), true);
      if (url.searchParams.get("updated_at") !== `eq.${currentRow.updated_at}`) return Response.json([]);
      currentRow = { ...currentRow, ...JSON.parse(String(init?.body || "{}")) };
      return Response.json([currentRow]);
    }
    return Response.json([]);
  }, async () => {
    const loaded = await readSupplierSaleTrelloDescription(currentRow.id);
    assert.equal(loaded.description, "Manual supplier note\nDo not remove this line.");
    assert.match(loaded.suggestedPrependText, /Product Type:/);

    if (race === "exhausted" || race === "rebound") {
      await assert.rejects(prependSupplierSaleTrelloDescription({ saleId: currentRow.id,
        prependText: "Product Type: LED Neon Flex\nSize: 75cm", operatorName: "Rahim" }),
        race === "rebound" ? /Kartenverknüpfung wurde gleichzeitig geändert/ : /gleichzeitig geändert/);
      assert.equal(metadataPatchCount, race === "rebound" ? 1 : 3);
      assert.equal(trelloPutCount, 1);
      assert.equal(currentRow.metadata.trello_description_confirmed_card_id, undefined);
      if (race === "rebound") return;
    }
    const result = await prependSupplierSaleTrelloDescription({
      saleId: currentRow.id,
      prependText: "Product Type: LED Neon Flex\nSize: 75cm",
      operatorName: "Rahim",
    });
    assert.equal(result.trelloDescription.description, "Product Type: LED Neon Flex\nSize: 75cm\n\nManual supplier note\nDo not remove this line.");
    assert.equal(result.sale.trelloProjectionStatus, "synced");
    assert.equal(result.sale.supplierTrelloCardId, currentRow.trello_card_id);

    await prependSupplierSaleTrelloDescription({
      saleId: currentRow.id,
      prependText: "Product Type: LED Neon Flex\nSize: 75cm",
      operatorName: "Rahim",
    });
  });

  assert.equal(trelloPutCount, 1, "the exact same confirmed block must be idempotent");
  assert.equal(currentDescription.endsWith("Manual supplier note\nDo not remove this line."), true);
  assert.equal(eventPayload.current?.previous_description_length, race === "rebound" ? undefined : currentDescription.length);
  if (race !== "none") {
    for (const [key, value] of Object.entries(concurrentMetadata)) assert.deepEqual(currentRow.metadata[key], value);
  }
  if (race === "rebound") {
    assert.equal(currentRow.supplier_trello_card_id, "newer-linked-card");
    assert.equal(currentRow.supplier_trello_card_url, "https://trello.com/c/newer-linked-card");
  }
});
}

test("supplier Trello description blocks a card outside the exact Quentin board", async () => {
  let trelloPutCount = 0;
  const row = saleRow({ id: "sale-wrong-trello-board", trello_card_id: "abcdef1234567890abcdef12" });

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.hostname === "api.trello.com") {
      if (method === "PUT") trelloPutCount += 1;
      if (url.pathname.endsWith("/customFields")) return Response.json([]);
      return Response.json({
        id: row.trello_card_id,
        idBoard: "another-board",
        name: "Wrong board",
        desc: "Keep me",
        customFieldItems: [],
        attachments: [],
        actions: [],
      });
    }
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") return Response.json([row]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") return Response.json([]);
    return Response.json([]);
  }, async () => {
    await assert.rejects(
      prependSupplierSaleTrelloDescription({ saleId: row.id, prependText: "Do not write" }),
      /gehoert nicht zum Quentin-Board/,
    );
  });

  assert.equal(trelloPutCount, 0);
});

test("supplier Trello description ignores an Anfrage Management source card and resolves the Quentin card", async () => {
  const sourceCardId = "aaaaaaaaaaaaaaaaaaaaaaaa";
  const quentinCardId = "bbbbbbbbbbbbbbbbbbbbbbbb";
  const row = saleRow({
    id: "sale-source-and-quentin",
    trello_card_id: sourceCardId,
    supplier_trello_card_id: null,
    request_id: "Nerdy-Quentin-991",
  });

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.hostname === "api.trello.com") {
      if (url.pathname.endsWith("/customFields")) return Response.json([]);
      if (url.pathname.includes("/boards/62bae9b97705e7419ed64593/cards/open")) {
        return Response.json([{
          id: quentinCardId,
          idBoard: "62bae9b97705e7419ed64593",
          name: "Nerdy-Quentin-991 | Production",
          desc: "Existing Quentin production note",
          closed: false,
          dateLastActivity: "2026-07-22T14:00:00.000Z",
          customFieldItems: [],
        }]);
      }
      const requestedId = url.pathname.split("/").filter(Boolean).at(-1);
      return Response.json({
        id: requestedId,
        idBoard: requestedId === quentinCardId ? "62bae9b97705e7419ed64593" : "anfrage-management-board",
        idList: "list-1",
        name: requestedId === quentinCardId ? "Nerdy-Quentin-991 | Production" : "Anfrage Management source",
        desc: requestedId === quentinCardId ? "Existing Quentin production note" : "Customer intake note",
        customFieldItems: [],
        attachments: [],
        actions: [],
      });
    }
    assert.equal(url.origin, "https://supabase.test");
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") return Response.json([row]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") return Response.json([]);
    return Response.json([]);
  }, async () => {
    const result = await readSupplierSaleTrelloDescription(row.id);
    assert.equal(result.cardId, quentinCardId);
    assert.equal(result.cardUrl, `https://trello.com/c/${quentinCardId}`);
    assert.equal(result.description, "Existing Quentin production note");
  });
});

test("manual Quentin Trello link is verified, stored separately and invalidates the old confirmation", async () => {
  const sourceCardId = "aaaaaaaaaaaaaaaaaaaaaaaa";
  const previousSupplierCardId = "bbbbbbbbbbbbbbbbbbbbbbbb";
  const nextSupplierCardId = "cccccccccccccccccccccccc";
  let currentRow = saleRow({
    id: "sale-manual-trello-link",
    trello_card_id: sourceCardId,
    supplier_trello_card_id: previousSupplierCardId,
    supplier_trello_card_url: `https://trello.com/c/${previousSupplierCardId}`,
    trello_projection_status: "synced",
    assignment_status: "assigned",
    assigned_supplier: "quentin",
    metadata: {
      trello_description_confirmed_at: "2026-07-22T12:00:00.000Z",
      trello_description_confirmed_card_id: previousSupplierCardId,
    },
  });
  let trelloWriteCount = 0;
  let eventType: string | null = null;

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.hostname === "api.trello.com") {
      if (method !== "GET") trelloWriteCount += 1;
      if (url.pathname.endsWith("/customFields")) return Response.json([]);
      return Response.json({
        id: nextSupplierCardId,
        idBoard: "62bae9b97705e7419ed64593",
        idList: "new-sketch",
        name: "Correct Quentin production card",
        desc: "Existing supplier note",
        customFieldItems: [],
        attachments: [],
        actions: [],
      });
    }

    assert.equal(url.origin, "https://supabase.test");
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") return Response.json([currentRow]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "GET") return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "POST") {
      eventType = JSON.parse(String(init?.body || "{}")).event_type;
      return Response.json({});
    }
    if (url.pathname.endsWith("/supplier_sales") && method === "PATCH") {
      currentRow = { ...currentRow, ...JSON.parse(String(init?.body || "{}")) };
      return Response.json([currentRow]);
    }
    return Response.json([]);
  }, async () => {
    const result = await setSupplierSaleQuentinTrelloCard({
      saleId: currentRow.id,
      trelloCard: `https://trello.com/c/${nextSupplierCardId}/correct-card`,
      operatorName: "Rahim",
    });
    assert.equal(result.changed, true);
    assert.equal(result.trelloDescription.cardId, nextSupplierCardId);
    assert.equal(result.trelloDescription.description, "Existing supplier note");
  });

  assert.equal(trelloWriteCount, 0, "relinking must not modify the Trello card itself");
  assert.equal(currentRow.trello_card_id, sourceCardId, "the Anfrage Management source card must stay intact");
  assert.equal(currentRow.supplier_trello_card_id, nextSupplierCardId);
  assert.equal(currentRow.trello_projection_status, "not_started");
  assert.equal(currentRow.metadata.trello_description_confirmed_card_id, null);
  assert.equal(eventType, "supplier_trello_card_relinked");
});

test("manual Quentin Trello link rejects a foreign board without changing the stored card", async () => {
  const previousSupplierCardId = "bbbbbbbbbbbbbbbbbbbbbbbb";
  const foreignCardId = "dddddddddddddddddddddddd";
  const row = saleRow({
    id: "sale-foreign-manual-trello-link",
    supplier_trello_card_id: previousSupplierCardId,
    supplier_trello_card_url: `https://trello.com/c/${previousSupplierCardId}`,
  });
  let supplierSalePatchCount = 0;

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.hostname === "api.trello.com") {
      if (url.pathname.endsWith("/customFields")) return Response.json([]);
      return Response.json({
        id: foreignCardId,
        idBoard: "anfrage-management-board",
        name: "Wrong board",
        desc: "Do not use",
        customFieldItems: [],
        attachments: [],
        actions: [],
      });
    }
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") return Response.json([row]);
    if (url.pathname.endsWith("/supplier_sales") && method === "PATCH") supplierSalePatchCount += 1;
    return Response.json([]);
  }, async () => {
    await assert.rejects(
      setSupplierSaleQuentinTrelloCard({ saleId: row.id, trelloCard: `https://trello.com/c/${foreignCardId}` }),
      /gehoert nicht zum Quentin-Board/,
    );
  });

  assert.equal(supplierSalePatchCount, 0);
  assert.equal(row.supplier_trello_card_id, previousSupplierCardId);
});

test("manual Quentin Trello link rejects malformed input before Trello access", async () => {
  const row = saleRow({ id: "sale-invalid-manual-trello-link" });
  let trelloRequestCount = 0;

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.hostname === "api.trello.com") trelloRequestCount += 1;
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") return Response.json([row]);
    return Response.json([]);
  }, async () => {
    await assert.rejects(
      setSupplierSaleQuentinTrelloCard({ saleId: row.id, trelloCard: "not a Trello link" }),
      /ungueltig/,
    );
  });

  assert.equal(trelloRequestCount, 0);
});

test("supplier sales board sorts newest sales first by accepted snapshot", () => {
  const board = buildSupplierSaleBoardFromRows(
    [
      saleRow({
        id: "sale-old",
        offer_snapshot: { offer: { acceptedAt: "2026-06-14T10:00:00.000Z" } },
        created_at: "2026-06-16T12:00:00.000Z",
        supplier_due_date: "2026-06-18",
      }),
      saleRow({
        id: "sale-new",
        offer_snapshot: { offer: { acceptedAt: "2026-06-16T13:30:00.000Z" } },
        created_at: "2026-06-16T11:00:00.000Z",
        supplier_due_date: "2026-06-30",
      }),
    ],
    [],
    [],
    new Date("2026-06-16T14:00:00.000Z"),
  );

  assert.equal(board.items[0].id, "sale-new");
});

test("supplier sales board prioritizes open repeat customers after paid sales", () => {
  const board = buildSupplierSaleBoardFromRows(
    [
      saleRow({
        id: "sale-new-unpaid",
        customer_email: "new@example.com",
        shopify_payment_status: "pending",
        payment_decision_status: "wait_for_payment",
        assignment_status: "payment_open",
        created_at: "2026-06-18T10:00:00.000Z",
      }),
      saleRow({
        id: "sale-repeat-unpaid",
        customer_email: "repeat@example.com",
        shopify_payment_status: "pending",
        payment_decision_status: "wait_for_payment",
        assignment_status: "payment_open",
        created_at: "2026-06-17T10:00:00.000Z",
        metadata: {
          prior_paid_customer: {
            has_prior_paid_order: true,
            paid_order_count: 2,
            last_paid_at: "2026-05-20T10:00:00.000Z",
            last_paid_order_name: "#1000",
          },
        },
      }),
      saleRow({
        id: "sale-paid",
        shopify_payment_status: "paid",
        payment_decision_status: "paid_confirmed",
        assignment_status: "ready_to_assign",
        created_at: "2026-06-16T10:00:00.000Z",
      }),
    ],
    [],
    [],
    new Date("2026-06-18T12:00:00.000Z"),
  );

  assert.deepEqual(board.items.map((item) => item.id), ["sale-paid", "sale-repeat-unpaid", "sale-new-unpaid"]);
  assert.equal(board.items[1]?.priorPaidCustomer.hasPriorPaidOrder, true);
  assert.equal(board.items[1]?.priorPaidCustomer.lastPaidOrderName, "#1000");
  assert.equal(board.counts.priorPaidCustomerOpen, 1);
});

test("supplier sales deadline board keeps due-date priority", () => {
  const board = buildSupplierSaleBoardFromRows(
    [
      saleRow({
        id: "sale-new-later",
        offer_snapshot: { offer: { acceptedAt: "2026-06-16T13:30:00.000Z" } },
        supplier_due_date: "2026-06-30",
      }),
      saleRow({
        id: "sale-old-sooner",
        offer_snapshot: { offer: { acceptedAt: "2026-06-14T10:00:00.000Z" } },
        supplier_due_date: "2026-06-18",
      }),
    ],
    [],
    [],
    new Date("2026-06-16T14:00:00.000Z"),
    "deadline",
  );

  assert.equal(board.items[0].id, "sale-old-sooner");
});

test("supplier sale deadline task eligibility is due-date based and idempotent", () => {
  const now = new Date("2026-06-11T10:00:00.000Z");

  assert.equal(supplierSaleNeedsDeadlineTask(saleRow({ supplier_due_date: "2026-06-11" }), now), true);
  assert.equal(supplierSaleNeedsDeadlineTask(saleRow({ supplier_due_date: "2026-06-12" }), now), false);
  assert.equal(supplierSaleNeedsDeadlineTask(saleRow({ supplier_due_date: "2026-06-10", assignment_status: "completed" }), now), false);
  assert.equal(supplierSaleNeedsDeadlineTask(saleRow({ supplier_due_date: "2026-06-10", metadata: { deadline_task_id: "task-1" } }), now), false);
});

test("additional supplier assignment requires and audits the manual Shopify tag confirmation", async () => {
  let currentRow = saleRow({
    id: "sale-additional-supplier",
    assignment_status: "ready_to_assign",
    payment_decision_status: "paid_confirmed",
    assigned_supplier: null,
    special_supplier_name: null,
  });
  let externalWriteCount = 0;
  const attemptMetadata: Array<Record<string, unknown>> = [];

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.origin !== "https://supabase.test") {
      externalWriteCount += 1;
      return Response.json({});
    }
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") return Response.json([currentRow]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") return Response.json([itemRow({ sale_id: currentRow.id })]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "GET") return Response.json([]);
    if (url.pathname.endsWith("/supplier_assignment_attempts") && method === "POST") {
      const metadata = JSON.parse(String(init?.body || "{}")).metadata;
      if (metadata && typeof metadata === "object") attemptMetadata.push(metadata);
      return Response.json({});
    }
    if (url.pathname.endsWith("/supplier_assignment_attempts") && method === "PATCH") return Response.json({});
    if (url.pathname.endsWith("/supplier_sale_events") && method === "POST") return Response.json({});
    if (url.pathname.endsWith("/supplier_sales") && method === "PATCH") {
      currentRow = { ...currentRow, ...JSON.parse(String(init?.body || "{}")) };
      return Response.json([currentRow]);
    }
    return Response.json([]);
  }, async () => {
    await assert.rejects(
      assignSupplierSale({
        saleId: currentRow.id,
        supplier: "special",
        specialSupplierName: "Supplier Test",
        requestedDeliveryDate: "2026-07-30",
        paymentDecisionStatus: "paid_confirmed",
      }),
      /Shopify-Supplier-Tag ist nicht bestaetigt/,
    );

    const assigned = await assignSupplierSale({
      saleId: currentRow.id,
      supplier: "special",
      specialSupplierName: "Supplier Test",
      shopifySupplierTagConfirmed: true,
      requestedDeliveryDate: "2026-07-30",
      paymentDecisionStatus: "paid_confirmed",
    });

    assert.equal(assigned.assignedSupplier, "special");
    assert.equal(assigned.specialSupplierName, "Supplier Test");
    assert.equal(assigned.shopifyTagValue, null);
    assert.equal(assigned.shopifyTagSyncStatus, "skipped");
    assert.equal(assigned.shopifyTagError, null);
  });

  assert.equal(externalWriteCount, 0);
  assert.equal(attemptMetadata[0]?.shopify_supplier_tag_confirmed, true);
});

test("supplier assignment duplicate attempt does not rerun projections", async () => {
  let supplierSalePatchCount = 0;
  let attemptPostCount = 0;
  let trelloPostCount = 0;
  const assignedRow = saleRow({
    assigned_supplier: "said",
    assignment_status: "assigned",
    supplier_due_date: "2026-06-20",
    trello_projection_status: "synced",
    supplier_trello_card_id: "trello-existing",
    supplier_trello_card_url: "https://trello.test/c/existing",
    task_sync_status: "synced",
    active_task_id: "task-existing",
  });

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.hostname === "api.trello.com") {
      trelloPostCount += 1;
      return Response.json({ id: "trello-new", url: "https://trello.test/c/new" });
    }
    assert.equal(url.origin, "https://supabase.test");

    if (url.pathname.endsWith("/supplier_sales") && method === "GET") {
      return Response.json([assignedRow]);
    }
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") {
      return Response.json([]);
    }
    if (url.pathname.endsWith("/supplier_sale_events") && method === "GET") {
      return Response.json([]);
    }
    if (url.pathname.endsWith("/supplier_assignment_attempts") && method === "POST") {
      attemptPostCount += 1;
      return Response.json({ message: "duplicate attempt" }, { status: 409 });
    }
    if (url.pathname.endsWith("/supplier_sales") && method === "PATCH") {
      supplierSalePatchCount += 1;
      return Response.json([assignedRow]);
    }
    if (url.pathname.endsWith("/supplier_sale_events") && method === "POST") {
      return Response.json({ message: "duplicate event" }, { status: 409 });
    }
    return Response.json([]);
  }, async () => {
    const sale = await assignSupplierSale({
      saleId: "sale-1",
      supplier: "said",
      requestedDeliveryDate: "2026-06-20",
      paymentDecisionStatus: "paid_confirmed",
      operatorName: "Fabienne",
    });

    assert.equal(sale.supplierTrelloCardId, "trello-existing");
  });

  assert.equal(attemptPostCount, 1);
  assert.equal(supplierSalePatchCount, 0);
  assert.equal(trelloPostCount, 0);
});

test("supplier assignment finds Shopify order by offer reference before tagging", async () => {
  let shopifyLookupCount = 0;
  let shopifyTagCount = 0;
  let assignmentTaskWriteCount = 0;
  let currentRow = saleRow({
    id: "sale-offer-shopify-lookup",
    sale_key: "offer:offer-shopify-lookup",
    source: "neontrip-offers",
    shopify_order_id: null,
    shopify_order_name: null,
    offer_id: "offer-shopify-lookup",
    offer_number: "A/N 15101",
    document_reference: "A-N-15101-ABCDEF",
    customer_name: "Mia Muster",
    customer_email: "mia@example.com",
    assignment_status: "ready_to_assign",
    payment_decision_status: "manual_approved_unpaid",
    active_task_id: "task-existing",
    task_sync_status: "synced",
  });

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.hostname === "galaxybuzzdk.myshopify.com") {
      const body = JSON.parse(String(init?.body || "{}"));
      if (String(body.query || "").includes("orders(")) {
        shopifyLookupCount += 1;
        assert.equal(body.variables.query, "A-N-15101-ABCDEF");
        return Response.json({
          data: {
            orders: {
              nodes: [{ id: "gid://shopify/Order/987654321", name: "#1234", email: "mia@example.com", tags: [] }],
            },
          },
        });
      }
      shopifyTagCount += 1;
      assert.equal(body.variables.id, "gid://shopify/Order/987654321");
      assert.deepEqual(body.variables.tags, ["Quentin (noch bezahlen)"]);
      return Response.json({ data: { tagsAdd: { node: { id: "gid://shopify/Order/987654321" }, userErrors: [] } } });
    }

    assert.equal(url.origin, "https://supabase.test");
    if ((url.pathname.endsWith("/ops_internal_tasks") || url.pathname.endsWith("/sales_tasks")) && method === "POST") {
      assignmentTaskWriteCount += 1;
      return Response.json({});
    }
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") return Response.json([currentRow]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") return Response.json([itemRow({ sale_id: currentRow.id })]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "GET") return Response.json([]);
    if (url.pathname.endsWith("/supplier_assignment_attempts") && method === "POST") return Response.json({});
    if (url.pathname.endsWith("/supplier_assignment_attempts") && method === "PATCH") return Response.json({});
    if (url.pathname.endsWith("/supplier_sale_events") && method === "POST") return Response.json({});
    if (url.pathname.endsWith("/supplier_sales") && method === "PATCH") {
      currentRow = { ...currentRow, ...JSON.parse(String(init?.body || "{}")) };
      return Response.json([currentRow]);
    }
    return Response.json([]);
  }, async () => {
    process.env.SHOPIFY_ADMIN_API_ACCESS_TOKEN = "shopify-token";
    process.env.SHOPIFY_SHOP_DOMAIN = "galaxybuzzdk.myshopify.com";
    const sale = await assignSupplierSale({
      saleId: currentRow.id,
      supplier: "quentin",
      requestedDeliveryDate: "2026-07-13",
      paymentDecisionStatus: "manual_approved_unpaid",
      operatorName: "Ops",
    });

    assert.equal(sale.assignmentStatus, "assigned");
    assert.equal(sale.shopifyOrderId, "gid://shopify/Order/987654321");
    assert.equal(sale.shopifyTagSyncStatus, "synced");
    assert.equal(sale.shopifyTagError, null);
    assert.equal(sale.taskSyncStatus, "skipped");
    assert.equal(sale.activeTaskId, null);
  });

  assert.equal(shopifyLookupCount, 1);
  assert.equal(shopifyTagCount, 1);
  assert.equal(assignmentTaskWriteCount, 0);
});

test("supplier assignment is allowed while post-order review window is open", async () => {
  let attemptPostCount = 0;
  let trelloPostCount = 0;
  let currentRow = saleRow({
    id: "sale-open-post-order-review",
    source: "neontrip-offers",
    payment_decision_status: "paid_confirmed",
    assignment_status: "ready_to_assign",
    metadata: {
      post_order_review: {
        status: "open",
        signedAt: "2026-06-16T13:44:30.000Z",
        expiresAt: "2099-06-17T13:44:30.000Z",
      },
    },
  });

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.hostname === "api.trello.com") {
      trelloPostCount += 1;
      return Response.json({ id: "trello-open-review", url: "https://trello.test/c/open-review" });
    }
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") return Response.json([currentRow]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") return Response.json([itemRow({ sale_id: currentRow.id })]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "GET") return Response.json([]);
    if (url.pathname.endsWith("/supplier_assignment_attempts") && method === "POST") {
      attemptPostCount += 1;
      return Response.json({});
    }
    if (url.pathname.endsWith("/supplier_assignment_attempts") && method === "PATCH") return Response.json({});
    if (url.pathname.endsWith("/supplier_sales") && method === "PATCH") {
      currentRow = { ...currentRow, ...JSON.parse(String(init?.body || "{}")) };
      return Response.json([currentRow]);
    }
    if (url.pathname.endsWith("/supplier_sale_events") && method === "POST") return Response.json({});
    return Response.json([]);
  }, async () => {
    const sale = await assignSupplierSale({
      saleId: currentRow.id,
      supplier: "said",
      requestedDeliveryDate: "2026-07-13",
      paymentDecisionStatus: "paid_confirmed",
      operatorName: "Ops",
    });

    assert.equal(sale.assignmentStatus, "assigned");
    assert.equal(sale.assignedSupplier, "said");
    assert.equal(sale.trelloProjectionStatus, "skipped");
    assert.equal(sale.supplierTrelloCardId, null);
    assert.equal(sale.postOrderReview.status, "open");
  });

  assert.equal(attemptPostCount, 1);
  assert.equal(trelloPostCount, 0);
});

test("supplier assignment task cleanup archives only supplier sale projections", async () => {
  let dedicatedPatchCount = 0;
  let fallbackPatchCount = 0;
  let supplierSalesPatchCount = 0;

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    assert.equal(url.origin, "https://supabase.test");

    if (url.pathname.endsWith("/ops_internal_tasks") && method === "GET") {
      assert.equal(url.searchParams.get("source_app"), "eq.supplier_sales");
      assert.equal(url.searchParams.get("source_ref"), "like.supplier_sale:%");
      assert.equal(url.searchParams.get("status"), "in.(open,in_progress,waiting)");
      return Response.json([{ id: "task-dedicated-1" }, { id: "task-dedicated-2" }]);
    }
    if (url.pathname.endsWith("/ops_internal_tasks") && method === "PATCH") {
      dedicatedPatchCount += 1;
      const body = JSON.parse(String(init?.body || "{}"));
      assert.equal(body.status, "archived");
      assert.equal(url.searchParams.get("id"), "in.(task-dedicated-1,task-dedicated-2)");
      return Response.json({});
    }

    if (url.pathname.endsWith("/sales_tasks") && method === "GET") {
      assert.equal(url.searchParams.get("source"), "eq.ops_internal");
      assert.equal(url.searchParams.get("source_ref"), "like.supplier_sale:%");
      assert.equal(url.searchParams.get("status"), "in.(open,waiting,blocked)");
      return Response.json([{ id: "task-fallback-1" }]);
    }
    if (url.pathname.endsWith("/sales_tasks") && method === "PATCH") {
      fallbackPatchCount += 1;
      const body = JSON.parse(String(init?.body || "{}"));
      assert.equal(body.status, "closed");
      assert.equal(url.searchParams.get("id"), "in.(task-fallback-1)");
      return Response.json({});
    }

    if (url.pathname.endsWith("/supplier_sales") && method === "GET") {
      assert.equal(url.searchParams.get("active_task_id"), "not.is.null");
      return Response.json([{ id: "sale-task-1" }, { id: "sale-task-2" }]);
    }
    if (url.pathname.endsWith("/supplier_sales") && method === "PATCH") {
      supplierSalesPatchCount += 1;
      const body = JSON.parse(String(init?.body || "{}"));
      assert.equal(body.active_task_id, null);
      assert.equal(body.task_sync_status, "skipped");
      assert.equal(url.searchParams.get("id"), "in.(sale-task-1,sale-task-2)");
      return Response.json({});
    }

    return Response.json([]);
  }, async () => {
    const result = await cleanupSupplierAssignmentTasks();
    assert.deepEqual(result, {
      archivedDedicatedTasks: 2,
      closedFallbackTasks: 1,
      clearedSales: 2,
    });
  });

  assert.equal(dedicatedPatchCount, 1);
  assert.equal(fallbackPatchCount, 1);
  assert.equal(supplierSalesPatchCount, 1);
});

test("supplier sales active board hides rows already tagged in Shopify and uses bounded source pages", async () => {
  const unassignedRow = saleRow({
    id: "sale-visible",
    sale_key: "shopify:order:visible",
    shopify_order_id: "visible",
    shopify_order_name: "#2001",
    primary_image_url: null,
    metadata: {},
    raw_shopify: { tags: [], statusPageUrl: "https://shopify.test/orders/visible/status" },
  });
  const taggedRow = saleRow({
    id: "sale-tagged",
    sale_key: "shopify:order:tagged",
    shopify_order_id: "tagged",
    shopify_order_name: "#2002",
    assignment_status: "ready_to_assign",
    assigned_supplier: null,
    shopify_tag_value: null,
    shopify_tag_sync_status: "not_started",
    raw_shopify: { tags: ["Quentin (schon bezahlt)"] },
  });
  const internalRow = saleRow({
    id: "sale-internal",
    sale_key: "shopify:order:internal",
    shopify_order_id: "internal",
    shopify_order_name: "#INTERNAL",
    assignment_status: "payment_open",
    raw_shopify: { tags: ["internal_only", "do_not_fulfill"] },
  });
  const fulfilledRow = saleRow({
    id: "sale-fulfilled",
    sale_key: "shopify:order:fulfilled",
    shopify_order_id: "fulfilled",
    shopify_order_name: "#2003",
    assignment_status: "ready_to_assign",
    raw_shopify: { tags: [], displayFulfillmentStatus: "FULFILLED" },
  });
  const similarTagRow = saleRow({
    id: "sale-similar-tag",
    sale_key: "shopify:order:similar-tag",
    shopify_order_id: "similar-tag",
    shopify_order_name: "#2004",
    assignment_status: "ready_to_assign",
    raw_shopify: { tags: ["Quentin - schon bezahlt"] },
  });
  const assignedTaggedRow = saleRow({
    id: "sale-assigned-tagged",
    sale_key: "shopify:order:assigned-tagged",
    shopify_order_id: "assigned-tagged",
    assignment_status: "assigned",
    assigned_supplier: "quentin",
    shopify_tag_sync_status: "failed",
    trello_projection_status: "skipped",
    raw_shopify: { tags: ["Quentin (noch zahlen)"] },
  });
  const assignedSaidTaggedRow = saleRow({
    id: "sale-assigned-said-tagged",
    sale_key: "shopify:order:assigned-said-tagged",
    shopify_order_id: "assigned-said-tagged",
    assignment_status: "assigned",
    assigned_supplier: "said",
    shopify_tag_sync_status: "failed",
    trello_projection_status: "skipped",
    raw_shopify: { tags: ["Saed"] },
  });
  const assignedWithoutTagRow = saleRow({
    id: "sale-assigned-without-tag",
    sale_key: "shopify:order:assigned-without-tag",
    shopify_order_id: "assigned-without-tag",
    assignment_status: "assigned",
    assigned_supplier: "quentin",
    shopify_tag_sync_status: "failed",
    trello_projection_status: "skipped",
    raw_shopify: { tags: [] },
  });
  const supplierSalesGetLimits: string[] = [];
  let itemSaleFilter: string | null = null;

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    assert.equal(url.origin, "https://supabase.test");
    if (url.pathname.endsWith("/supplier_sales") && Number(url.searchParams.get("offset") || 0) > 0) return Response.json([]);
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") {
      const limit = url.searchParams.get("limit");
      supplierSalesGetLimits.push(limit || "");
      if (limit === "200") assert.equal(url.searchParams.get("assignment_status"), "not.in.(completed,canceled)");
      return Response.json([
        internalRow,
        taggedRow,
        fulfilledRow,
        similarTagRow,
        assignedTaggedRow,
        assignedSaidTaggedRow,
        assignedWithoutTagRow,
        unassignedRow,
      ]);
    }
    if (url.pathname.endsWith("/supplier_sale_items") && Number(url.searchParams.get("offset") || 0) > 0) return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") {
      itemSaleFilter = url.searchParams.get("sale_id");
      return Response.json([
        itemRow({ sale_id: unassignedRow.id, image_url: "https://cdn.test/item-fallback.jpg" }),
        itemRow({ id: "item-similar", sale_id: similarTagRow.id }),
      ]);
    }
    if (url.pathname.endsWith("/supplier_sale_events") && Number(url.searchParams.get("offset") || 0) > 0) return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "GET") return Response.json([]);
    return Response.json([]);
  }, async () => {
    const board = await listSupplierSalesBoard({ scope: "active" });
    assert.deepEqual(
      new Set(board.items.map((item) => item.id)),
      new Set(["sale-visible", "sale-similar-tag", "sale-assigned-without-tag"]),
    );
    const visible = board.items.find((item) => item.id === "sale-visible");
    assert.equal(visible?.primaryImageUrl, "https://cdn.test/item-fallback.jpg");
    assert.equal(visible?.paymentLink, "https://shopify.test/orders/visible/status");
  });

  assert.deepEqual(supplierSalesGetLimits, ["500", "500"]);
  assert.deepEqual(new Set(String(itemSaleFilter).slice(4, -1).split(",")), new Set(["sale-similar-tag", "sale-assigned-without-tag", "sale-visible"]));
});

test("supplier production completion is fail-closed and remains visible for exactly ten minutes", () => {
  const confirmedAt = "2026-07-22T12:00:00.000Z";
  const sale = buildSupplierSaleBoardFromRows([
    saleRow({
      assignment_status: "assigned",
      assigned_supplier: "quentin",
      shopify_tag_sync_status: "synced",
      trello_projection_status: "synced",
      supplier_trello_card_id: "trello-confirmed",
      supplier_trello_card_url: "https://trello.test/c/confirmed",
    }),
  ], []).items[0];
  assert.ok(sale);
  assert.equal(supplierSaleShopifyConfirmed(sale), true);
  assert.equal(supplierSaleTrelloConfirmed(sale), true);
  assert.equal(supplierSaleReadyForProduction(sale), true);

  const missingTrello = { ...sale, trelloProjectionStatus: "failed" as const, supplierTrelloCardId: null, supplierTrelloCardUrl: null };
  assert.equal(supplierSaleReadyForProduction(missingTrello), false);

  const specialWithoutConfirmation = { ...sale, assignedSupplier: "special" as const, shopifyTagSyncStatus: "skipped" as const, manualShopifySupplierTagConfirmedAt: null };
  assert.equal(supplierSaleShopifyConfirmed(specialWithoutConfirmation), false);
  assert.equal(supplierSaleShopifyConfirmed({ ...specialWithoutConfirmation, manualShopifySupplierTagConfirmedAt: confirmedAt }), true);

  const inProduction = { ...sale, assignmentStatus: "in_production" as const, productionConfirmedAt: confirmedAt };
  assert.equal(supplierSaleCompletionHideAt(inProduction), "2026-07-22T12:10:00.000Z");
  assert.equal(supplierSaleVisibleInActiveOverview(inProduction, new Date("2026-07-22T12:09:59.999Z")), true);
  assert.equal(supplierSaleVisibleInActiveOverview(inProduction, new Date("2026-07-22T12:10:00.000Z")), false);
});

test("supplier sales active board hides fully assigned rows but keeps failed assignments and recent production confirmations", async () => {
  const now = Date.now();
  const assigned = saleRow({
    id: "sale-assigned-hidden",
    assignment_status: "assigned",
    assigned_supplier: "quentin",
    shopify_tag_sync_status: "synced",
    trello_projection_status: "synced",
    supplier_trello_card_id: "assigned-card",
    supplier_trello_card_url: "https://trello.test/c/assigned-card",
  });
  const failedAssignment = saleRow({
    id: "sale-assigned-failed-visible",
    assignment_status: "assigned",
    assigned_supplier: "quentin",
    shopify_tag_sync_status: "synced",
    trello_projection_status: "failed",
  });
  const recentProduction = saleRow({
    id: "sale-production-recent",
    assignment_status: "in_production",
    assigned_supplier: "quentin",
    metadata: { production_confirmed_at: new Date(now - 9 * 60 * 1000).toISOString() },
  });
  const expiredProduction = saleRow({
    id: "sale-production-expired",
    assignment_status: "in_production",
    assigned_supplier: "quentin",
    metadata: { production_confirmed_at: new Date(now - 11 * 60 * 1000).toISOString() },
  });

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.pathname.endsWith("/supplier_sales") && Number(url.searchParams.get("offset") || 0) > 0) return Response.json([]);
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") {
      return Response.json([assigned, failedAssignment, recentProduction, expiredProduction]);
    }
    if (url.pathname.endsWith("/supplier_sale_items") && Number(url.searchParams.get("offset") || 0) > 0) return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_events") && Number(url.searchParams.get("offset") || 0) > 0) return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "GET") return Response.json([]);
    return Response.json([]);
  }, async () => {
    const board = await listSupplierSalesBoard({ scope: "active" });
    assert.deepEqual(new Set(board.items.map((item) => item.id)), new Set([failedAssignment.id, recentProduction.id]));
  });
});

test("production confirmation is persisted once and duplicate clicks are idempotent", async () => {
  let currentRow = saleRow({
    id: "sale-production-confirm",
    assignment_status: "assigned",
    assigned_supplier: "quentin",
    assigned_at: "2026-07-22T12:00:00.000Z",
    shopify_tag_sync_status: "synced",
    trello_projection_status: "synced",
    supplier_trello_card_id: "trello-production-confirm",
    supplier_trello_card_url: "https://trello.test/c/production-confirm",
  });
  let patchCount = 0;

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") return Response.json([currentRow]);
    if (url.pathname.endsWith("/supplier_sales") && method === "PATCH") {
      patchCount += 1;
      currentRow = { ...currentRow, ...JSON.parse(String(init?.body || "{}")) };
      return Response.json([currentRow]);
    }
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "GET") return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "POST") return Response.json({});
    return Response.json([]);
  }, async () => {
    const first = await markSupplierSaleInProduction({ saleId: currentRow.id, operatorName: "Rahim" });
    assert.equal(first.assignmentStatus, "in_production");
    assert.ok(first.productionConfirmedAt);
    assert.equal(first.productionConfirmedBy, "Rahim");

    const second = await markSupplierSaleInProduction({ saleId: currentRow.id, operatorName: "Rahim" });
    assert.equal(second.productionConfirmedAt, first.productionConfirmedAt);
  });

  assert.equal(patchCount, 1);
});

test("supplier sales board reads payment link from offer snapshot fallback", async () => {
  const snapshotPaymentRow = saleRow({
    id: "sale-snapshot-payment",
    sale_key: "offer:snapshot-payment",
    source: "neontrip-offers",
    shopify_order_id: null,
    shopify_order_name: null,
    raw_shopify: {},
    metadata: {},
    offer_snapshot: {
      shopifyOrder: {
        statusPageUrl: "https://galaxybuzzdk.myshopify.com/orders/snapshot-payment/status",
      },
    },
  });

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    assert.equal(url.origin, "https://supabase.test");
    if (url.pathname.endsWith("/supplier_sales") && Number(url.searchParams.get("offset") || 0) > 0) return Response.json([]);
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") return Response.json([snapshotPaymentRow]);
    if (url.pathname.endsWith("/supplier_sale_items") && Number(url.searchParams.get("offset") || 0) > 0) return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") return Response.json([itemRow({ sale_id: snapshotPaymentRow.id })]);
    if (url.pathname.endsWith("/supplier_sale_events") && Number(url.searchParams.get("offset") || 0) > 0) return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "GET") return Response.json([]);
    return Response.json([]);
  }, async () => {
    const board = await listSupplierSalesBoard({ scope: "active" });
    assert.equal(board.items[0]?.paymentLink, "https://galaxybuzzdk.myshopify.com/orders/snapshot-payment/status");
  });
});

test("supplier sales board marks unpaid active rows when the same customer paid before", async () => {
  const repeatOpenRow = saleRow({
    id: "sale-repeat-open",
    sale_key: "offer:repeat-open",
    customer_email: "repeat@example.com",
    customer_name: "Repeat Customer",
    shopify_payment_status: "pending",
    payment_decision_status: "wait_for_payment",
    assignment_status: "payment_open",
    created_at: "2026-06-21T10:00:00.000Z",
    updated_at: "2026-06-21T10:00:00.000Z",
  });
  const newOpenRow = saleRow({
    id: "sale-new-open",
    sale_key: "offer:new-open",
    customer_email: "new@other.test",
    customer_name: "New Customer",
    shopify_payment_status: "pending",
    payment_decision_status: "wait_for_payment",
    assignment_status: "payment_open",
    created_at: "2026-06-22T10:00:00.000Z",
    updated_at: "2026-06-22T10:00:00.000Z",
  });
  const priorPaidRow = saleRow({
    id: "sale-repeat-paid-before",
    sale_key: "shopify:order:repeat-before",
    customer_email: "repeat@example.com",
    customer_name: "Repeat Customer",
    shopify_order_name: "#9001",
    shopify_order_url: "https://galaxybuzzdk.myshopify.com/admin/orders/9001",
    shopify_payment_status: "paid",
    payment_decision_status: "paid_confirmed",
    assignment_status: "completed",
    created_at: "2026-05-20T10:00:00.000Z",
    updated_at: "2026-05-20T10:00:00.000Z",
  });

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    assert.equal(url.origin, "https://supabase.test");
    if (url.pathname.endsWith("/supplier_sales") && Number(url.searchParams.get("offset") || 0) > 0) return Response.json([]);
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") {
      if (url.searchParams.get("or") === "(shopify_payment_status.eq.paid,payment_decision_status.eq.paid_confirmed)") {
        return Response.json([priorPaidRow]);
      }
      return Response.json([newOpenRow, repeatOpenRow]);
    }
    if (url.pathname.endsWith("/supplier_sale_items") && Number(url.searchParams.get("offset") || 0) > 0) return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_events") && Number(url.searchParams.get("offset") || 0) > 0) return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "GET") return Response.json([]);
    return Response.json([]);
  }, async () => {
    const board = await listSupplierSalesBoard({ scope: "active" });
    assert.deepEqual(board.items.map((item) => item.id), ["sale-repeat-open", "sale-new-open"]);
    assert.equal(board.items[0]?.priorPaidCustomer.hasPriorPaidOrder, true);
    assert.equal(board.items[0]?.priorPaidCustomer.lastPaidOrderName, "#9001");
    assert.equal(board.items[0]?.priorPaidCustomer.lastPaidOrderUrl, "https://galaxybuzzdk.myshopify.com/admin/orders/9001");
    assert.equal(board.counts.priorPaidCustomerOpen, 1);
  });
});

test("supplier sales board finds prior paid Shopify orders through a real exact-email filter", async () => {
  const repeatOpenRow = saleRow({
    id: "sale-repeat-email-open",
    sale_key: "shopify:NEONT4586",
    customer_email: "nadine.mohamed@wearesocial.net",
    customer_name: "Nadine Mohamed",
    shopify_order_name: "#NEONT4586",
    shopify_payment_status: "pending",
    payment_decision_status: "pending",
    assignment_status: "payment_open",
    created_at: "2026-08-11T13:51:22.683Z",
    updated_at: "2026-08-12T09:41:48.442Z",
  });
  let exactEmailFilter: string | null = null;

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    assert.equal(url.origin, "https://supabase.test");
    if (url.pathname.endsWith("/supplier_sales") && Number(url.searchParams.get("offset") || 0) > 0) return Response.json([]);
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") {
      if (url.searchParams.get("or") === "(shopify_payment_status.eq.paid,payment_decision_status.eq.paid_confirmed)") {
        return Response.json([]);
      }
      return Response.json([repeatOpenRow]);
    }
    if (url.pathname.endsWith("/v_orders_by_email") && method === "GET") {
      const filter = url.searchParams.get("email");
      if (filter) {
        exactEmailFilter = filter;
        if (filter === "in.(nadine.mohamed@wearesocial.net)") {
          return Response.json([
            {
              email: "nadine.mohamed@wearesocial.net",
              order_number: "#NEONT3520",
              financial_status: "paid",
              created_at: "2025-07-29T14:02:00.000Z",
            },
          ]);
        }
      }
      return Response.json([]);
    }
    if (url.pathname.endsWith("/crm_sales") && method === "GET") return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_items") && Number(url.searchParams.get("offset") || 0) > 0) return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_events") && Number(url.searchParams.get("offset") || 0) > 0) return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "GET") return Response.json([]);
    return Response.json([]);
  }, async () => {
    const board = await listSupplierSalesBoard({ scope: "active" });
    const sale = board.items.find((item) => item.id === repeatOpenRow.id);
    assert.equal(exactEmailFilter, "in.(nadine.mohamed@wearesocial.net)");
    assert.equal(exactEmailFilter?.includes("%40"), false);
    assert.equal(sale?.priorPaidCustomer.hasPriorPaidOrder, true);
    assert.equal(sale?.priorPaidCustomer.matchBasis, "exact_email");
    assert.equal(sale?.priorPaidCustomer.lastPaidOrderName, "#NEONT3520");
    assert.equal(board.counts.priorPaidCustomerOpen, 1);
  });
});

test("supplier sales board uses internal paid history by business domain and customer name", async () => {
  const businessOpenRow = saleRow({
    id: "sale-internal-business-open",
    sale_key: "offer:internal-business-open",
    customer_email: "buyer@company.test",
    customer_name: "Business Buyer",
    shopify_payment_status: "pending",
    payment_decision_status: "wait_for_payment",
    assignment_status: "payment_open",
    created_at: "2026-06-24T10:00:00.000Z",
    updated_at: "2026-06-24T10:00:00.000Z",
  });
  const nameOpenRow = saleRow({
    id: "sale-internal-name-open",
    sale_key: "offer:internal-name-open",
    customer_email: null,
    customer_name: "Filippo Melena",
    shopify_payment_status: "pending",
    payment_decision_status: "wait_for_payment",
    assignment_status: "payment_open",
    created_at: "2026-06-23T10:00:00.000Z",
    updated_at: "2026-06-23T10:00:00.000Z",
  });
  const paidDomainRow = saleRow({
    id: "sale-internal-business-paid-before",
    sale_key: "shopify:order:internal-business-before",
    customer_email: "finance@company.test",
    customer_name: "Company Finance",
    shopify_order_id: "9002",
    shopify_order_name: "#9002",
    shopify_order_url: "https://galaxybuzzdk.myshopify.com/admin/orders/9002",
    shopify_payment_status: "paid",
    payment_decision_status: "paid_confirmed",
    assignment_status: "completed",
    created_at: "2026-05-20T10:00:00.000Z",
    updated_at: "2026-05-20T10:00:00.000Z",
  });
  const paidNameRow = saleRow({
    id: "sale-internal-name-paid-before",
    sale_key: "shopify:order:internal-name-before",
    customer_email: "old.email@example.test",
    customer_name: "Filippo Melena",
    shopify_order_id: "9003",
    shopify_order_name: "#9003",
    shopify_order_url: "https://galaxybuzzdk.myshopify.com/admin/orders/9003",
    shopify_payment_status: "paid",
    payment_decision_status: "paid_confirmed",
    assignment_status: "completed",
    created_at: "2026-05-21T10:00:00.000Z",
    updated_at: "2026-05-21T10:00:00.000Z",
  });

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    assert.equal(url.origin, "https://supabase.test");
    if (url.pathname.endsWith("/supplier_sales") && Number(url.searchParams.get("offset") || 0) > 0) return Response.json([]);
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") {
      const or = url.searchParams.get("or") || "";
      if (or.includes("customer_email.ilike")) return Response.json([paidDomainRow]);
      if (or.includes("customer_name.ilike")) return Response.json([paidNameRow]);
      if (or === "(shopify_payment_status.eq.paid,payment_decision_status.eq.paid_confirmed)") return Response.json([]);
      return Response.json([businessOpenRow, nameOpenRow]);
    }
    if (url.pathname.endsWith("/v_orders_by_email") && method === "GET") return Response.json([]);
    if (url.pathname.endsWith("/crm_sales") && method === "GET") return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_items") && Number(url.searchParams.get("offset") || 0) > 0) return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_events") && Number(url.searchParams.get("offset") || 0) > 0) return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "GET") return Response.json([]);
    return Response.json([]);
  }, async () => {
    const board = await listSupplierSalesBoard({ scope: "active" });
    const byId = new Map(board.items.map((item) => [item.id, item]));
    assert.equal(byId.get("sale-internal-business-open")?.priorPaidCustomer.hasPriorPaidOrder, true);
    assert.equal(byId.get("sale-internal-business-open")?.priorPaidCustomer.matchBasis, "company_domain");
    assert.equal(byId.get("sale-internal-business-open")?.priorPaidCustomer.lastPaidOrderName, "#9002");
    assert.equal(byId.get("sale-internal-business-open")?.priorPaidCustomer.lastPaidOrderUrl, "https://galaxybuzzdk.myshopify.com/admin/orders/9002");
    assert.equal(byId.get("sale-internal-name-open")?.priorPaidCustomer.hasPriorPaidOrder, true);
    assert.equal(byId.get("sale-internal-name-open")?.priorPaidCustomer.matchBasis, "customer_name");
    assert.equal(byId.get("sale-internal-name-open")?.priorPaidCustomer.lastPaidOrderName, "#9003");
    assert.equal(board.counts.priorPaidCustomerOpen, 2);
  });
});

test("supplier sales board recovers missing paid history from shopify_orders before pagination", async () => {
  const open = (id: string, customer_email: string) => saleRow({
    id, customer_email, customer_name: null, shopify_order_id: "gid://shopify/Order/1001",
    shopify_payment_status: "pending", payment_decision_status: "wait_for_payment", assignment_status: "payment_open",
  });
  const sales = [
    open("company", "new@company.at"),
    open("private", "buyer+shop@gmail.com"),
    open("unrelated", "other@gmail.com"),
    open("invalid", "buyer@other.test"),
    open("existing", "orders@known.test"),
  ];
  const order = (id: string, email: string) => ({
    shopify_order_id: id, name: `#${id}`, email, financial_status: "paid",
    created_at: "2024-05-02T09:12:45Z", is_test: false, cancelled_at: null,
  });
  let filter: URLSearchParams | undefined;
  await withMockedAssignmentFetch(async (url, init) => {
    assert.equal(init?.method || "GET", "GET");
    if (Number(url.searchParams.get("offset")) > 0) return Response.json([]);
    if (url.pathname.endsWith("/supplier_sales") && !url.searchParams.has("or")) return Response.json(sales);
    if (url.pathname.endsWith("/v_orders_by_email")) return Response.json([
      { email: "orders@known.test", order_number: "#800", financial_status: "paid", created_at: "2024-02-01T10:00:00Z" },
    ]);
    if (url.pathname.endsWith("/shopify_orders")) {
      filter = url.searchParams;
      const invalid = "old@other.test";
      return Response.json([
        order("701", "Old@Company.AT"), order("702", "buyer+shop@gmail.com"), order("703", "another@gmail.com"),
        order("800", "orders@known.test"), order("1001", invalid),
        { ...order("704", invalid), cancelled_at: "2024-05-03T10:00:00Z" },
        { ...order("705", invalid), is_test: true },
        { ...order("706", invalid), financial_status: "refunded" },
        { ...order("707", invalid), created_at: "2026-07-01T10:00:00Z" },
        { ...order("708", invalid), created_at: null },
        order("709", "old@notother.test"),
      ]);
    }
    return Response.json([]);
  }, async () => {
    const board = await listSupplierSalesBoard({ scope: "active", limit: 3 });
    const byId = new Map(board.items.map((item) => [item.id, item]));
    const company = byId.get("company");
    assert.equal(company?.priorPaidCustomer.matchBasis, "company_domain");
    assert.equal(company.priorPaidCustomer.lastPaidOrderName, "#701");
    assert.equal(company.priorPaidCustomer.lastPaidOrderUrl, "https://neontrip.myshopify.com/admin/orders/701");
    assert.equal(company.assignmentStatus, "payment_open");
    assert.equal(company.paymentDecisionStatus, "wait_for_payment");
    assert.equal(company.shopifyPaymentStatus, "pending");
    assert.equal(byId.get("private")?.priorPaidCustomer.matchBasis, "exact_email");
    assert.equal(byId.get("existing")?.priorPaidCustomer.paidOrderCount, 1);
    assert.equal(board.counts.priorPaidCustomerOpen, 3);
    assert.equal(board.pagination?.total, 5);
    assert.equal(filter?.get("financial_status"), "eq.paid");
    assert.equal(filter?.get("is_test"), "eq.false");
    assert.equal(filter?.get("cancelled_at"), "is.null");
    assert.match(filter?.get("or") || "", /email[.]ilike[.][*]@company[.]at/);
    assert.ok(filter?.get("or")?.includes("buyer+shop@gmail.com"));
    assert.doesNotMatch(filter?.get("or") || "", /[*]@gmail|known[.]test/);
  });
});

test("supplier sales board uses Shopify paid history by business domain, exact private email and name", async () => {
  const businessOpenRow = saleRow({
    id: "sale-business-open",
    sale_key: "offer:business-open",
    customer_email: "buyer@company.test",
    customer_name: "Business Buyer",
    shopify_payment_status: "pending",
    payment_decision_status: "wait_for_payment",
    assignment_status: "payment_open",
    created_at: "2026-06-24T10:00:00.000Z",
    updated_at: "2026-06-24T10:00:00.000Z",
  });
  const privateExactOpenRow = saleRow({
    id: "sale-private-exact-open",
    sale_key: "offer:private-exact-open",
    customer_email: "buyer@gmail.com",
    customer_name: "Private Exact",
    shopify_payment_status: "pending",
    payment_decision_status: "wait_for_payment",
    assignment_status: "payment_open",
    created_at: "2026-06-23T10:00:00.000Z",
    updated_at: "2026-06-23T10:00:00.000Z",
  });
  const privateDomainOnlyOpenRow = saleRow({
    id: "sale-private-domain-open",
    sale_key: "offer:private-domain-open",
    customer_email: "someone@gmail.com",
    customer_name: "Private Domain Only",
    shopify_payment_status: "pending",
    payment_decision_status: "wait_for_payment",
    assignment_status: "payment_open",
    created_at: "2026-06-25T10:00:00.000Z",
    updated_at: "2026-06-25T10:00:00.000Z",
  });
  const nameOpenRow = saleRow({
    id: "sale-name-open",
    sale_key: "offer:name-open",
    customer_email: null,
    customer_name: "Filippo Melena",
    shopify_payment_status: "pending",
    payment_decision_status: "wait_for_payment",
    assignment_status: "payment_open",
    created_at: "2026-06-22T10:00:00.000Z",
    updated_at: "2026-06-22T10:00:00.000Z",
  });

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    assert.equal(url.origin, "https://supabase.test");
    if (url.pathname.endsWith("/supplier_sales") && Number(url.searchParams.get("offset") || 0) > 0) return Response.json([]);
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") {
      if (url.searchParams.get("or") === "(shopify_payment_status.eq.paid,payment_decision_status.eq.paid_confirmed)") {
        return Response.json([]);
      }
      return Response.json([privateDomainOnlyOpenRow, businessOpenRow, privateExactOpenRow, nameOpenRow]);
    }
    if (url.pathname.endsWith("/v_orders_by_email") && method === "GET") {
      return Response.json([
        { email: "finance@company.test", order_number: "#BIZ-OLD", financial_status: "paid", created_at: "2026-05-01T10:00:00.000Z" },
        { email: "other@gmail.com", order_number: "#GMAIL-OTHER", financial_status: "paid", created_at: "2026-05-02T10:00:00.000Z" },
        { email: "buyer@gmail.com", order_number: "#GMAIL-EXACT", financial_status: "paid", created_at: "2026-05-03T10:00:00.000Z" },
      ]);
    }
    if (url.pathname.endsWith("/crm_sales") && method === "GET") {
      return Response.json([
        {
          id: "crm-paid-name",
          shopify_order_id: "123456789",
          shopify_order_name: "#NAME-OLD",
          financial_status: "paid",
          customer_name: "Filippo Melena",
          customer_email: "old.customer@example.test",
          shopify_created_at: "2026-05-04T10:00:00.000Z",
          created_at: "2026-05-04T10:00:00.000Z",
        },
      ]);
    }
    if (url.pathname.endsWith("/supplier_sale_items") && Number(url.searchParams.get("offset") || 0) > 0) return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_events") && Number(url.searchParams.get("offset") || 0) > 0) return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "GET") return Response.json([]);
    return Response.json([]);
  }, async () => {
    const board = await listSupplierSalesBoard({ scope: "active" });
    const byId = new Map(board.items.map((item) => [item.id, item]));
    assert.equal(byId.get("sale-business-open")?.priorPaidCustomer.hasPriorPaidOrder, true);
    assert.equal(byId.get("sale-business-open")?.priorPaidCustomer.matchBasis, "company_domain");
    assert.equal(byId.get("sale-business-open")?.priorPaidCustomer.lastPaidOrderName, "#BIZ-OLD");
    assert.equal(byId.get("sale-business-open")?.priorPaidCustomer.lastPaidOrderUrl, "https://neontrip.myshopify.com/admin/orders?query=%23BIZ-OLD");
    assert.equal(byId.get("sale-private-exact-open")?.priorPaidCustomer.hasPriorPaidOrder, true);
    assert.equal(byId.get("sale-private-exact-open")?.priorPaidCustomer.matchBasis, "exact_email");
    assert.equal(byId.get("sale-private-domain-open")?.priorPaidCustomer.hasPriorPaidOrder, false);
    assert.equal(byId.get("sale-name-open")?.priorPaidCustomer.hasPriorPaidOrder, true);
    assert.equal(byId.get("sale-name-open")?.priorPaidCustomer.matchBasis, "customer_name");
    assert.equal(byId.get("sale-name-open")?.priorPaidCustomer.lastPaidOrderUrl, "https://neontrip.myshopify.com/admin/orders/123456789");
    assert.equal(board.counts.priorPaidCustomerOpen, 3);
  });
});

test("supplier sales board filters express and rush orders", async () => {
  const rushRow = saleRow({
    id: "sale-rush",
    sale_key: "shopify:order:rush",
    product_summary: "Eilauftrag LED Neon Logo",
    raw_shopify: { tags: [] },
  });
  const standardRow = saleRow({
    id: "sale-standard",
    sale_key: "shopify:order:standard",
    product_summary: "Standard LED Neon Logo",
    raw_shopify: { tags: [] },
  });
  const prioritizedRow = saleRow({ id: "sale-prioritized", sale_key: "offer:prioritized",
    offer_snapshot: { lineItems: [{ title: "Priorisierte Produktion 12 Tage", section: "Versand", quantity: 1 }] } });
  standardRow.offer_snapshot = { lineItems: [{ title: "Priorisierte Produktion 12 Tage", section: "Versand", quantity: 1, selected: false }] };
  const supplierSalesGetLimits: string[] = [];
  let itemSaleFilter: string | null = null;

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    assert.equal(url.origin, "https://supabase.test");
    if (url.pathname.endsWith("/supplier_sales") && Number(url.searchParams.get("offset") || 0) > 0) return Response.json([]);
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") {
      supplierSalesGetLimits.push(url.searchParams.get("limit") || "");
      return Response.json([standardRow, rushRow, prioritizedRow]);
    }
    if (url.pathname.endsWith("/supplier_sale_items") && Number(url.searchParams.get("offset") || 0) > 0) return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") {
      itemSaleFilter = url.searchParams.get("sale_id");
      return Response.json([itemRow({ sale_id: rushRow.id })]);
    }
    if (url.pathname.endsWith("/supplier_sale_events") && Number(url.searchParams.get("offset") || 0) > 0) return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "GET") return Response.json([]);
    return Response.json([]);
  }, async () => {
    const board = await listSupplierSalesBoard({ scope: "active", urgency: "rush" });
    assert.deepEqual(board.items.map((item) => item.id).sort(), ["sale-prioritized", "sale-rush"]);
    assert.equal(board.items[0]?.rushOrder, true);
    assert.equal(board.counts.rushOrders, 2);
    assert.equal(board.counts.readyToAssign, 2);
  });

  assert.deepEqual(supplierSalesGetLimits, ["500", "500"]);
  assert.deepEqual(String(itemSaleFilter).slice(4, -1).split(",").sort(), ["sale-prioritized", "sale-rush"]);
});

test("supplier Shopify tag retry resolves existing assigned offer sale", async () => {
  let shopifyLookupCount = 0;
  let shopifyTagCount = 0;
  let currentRow = saleRow({
    id: "sale-offer-shopify-retry",
    sale_key: "offer:offer-shopify-retry",
    source: "neontrip-offers",
    shopify_order_id: null,
    shopify_order_name: null,
    offer_id: "offer-shopify-retry",
    offer_number: "A/N 15102",
    document_reference: "A-N-15102-ABCDEF",
    customer_name: "Mia Muster",
    customer_email: "mia@example.com",
    assigned_supplier: "quentin",
    assignment_status: "assigned",
    shopify_tag_value: "Quentin (schon bezahlt)",
    shopify_tag_sync_status: "skipped",
    shopify_tag_error: "Shopify Order-ID fehlt.",
  });

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.hostname === "galaxybuzzdk.myshopify.com") {
      const body = JSON.parse(String(init?.body || "{}"));
      if (String(body.query || "").includes("orders(")) {
        shopifyLookupCount += 1;
        assert.equal(body.variables.query, "A-N-15102-ABCDEF");
        return Response.json({
          data: {
            orders: {
              nodes: [{ id: "gid://shopify/Order/987654322", name: "#1235", email: "mia@example.com", tags: [] }],
            },
          },
        });
      }
      shopifyTagCount += 1;
      assert.equal(body.variables.id, "gid://shopify/Order/987654322");
      assert.deepEqual(body.variables.tags, ["Quentin (noch bezahlen)"]);
      return Response.json({ data: { tagsAdd: { node: { id: "gid://shopify/Order/987654322" }, userErrors: [] } } });
    }

    assert.equal(url.origin, "https://supabase.test");
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") return Response.json([currentRow]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") return Response.json([itemRow({ sale_id: currentRow.id })]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "GET") return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "POST") return Response.json({});
    if (url.pathname.endsWith("/supplier_sales") && method === "PATCH") {
      currentRow = { ...currentRow, ...JSON.parse(String(init?.body || "{}")) };
      return Response.json([currentRow]);
    }
    return Response.json([]);
  }, async () => {
    process.env.SHOPIFY_ADMIN_API_ACCESS_TOKEN = "shopify-token";
    process.env.SHOPIFY_SHOP_DOMAIN = "galaxybuzzdk.myshopify.com";
    const sale = await retrySupplierSaleShopifyTag({ saleId: currentRow.id, operatorName: "Ops" });

    assert.equal(sale.shopifyOrderId, "gid://shopify/Order/987654322");
    assert.equal(sale.shopifyTagSyncStatus, "synced");
    assert.equal(sale.shopifyTagError, null);
  });

  assert.equal(shopifyLookupCount, 1);
  assert.equal(shopifyTagCount, 1);
});

test("supplier payment reminder duplicate reservation does not resend webhook", async () => {
  let reminderReservationCount = 0;
  let reminderWebhookCount = 0;
  let supplierSalePatchCount = 0;
  const pendingRow = saleRow({
    shopify_payment_status: "pending",
    payment_decision_status: "wait_for_payment",
    assignment_status: "payment_open",
    customer_email: "kunde@example.com",
    metadata: { payment_link: "https://pay.test/order-1" },
    payment_reminder_count: 1,
  });

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.origin === "https://reminder.test") {
      reminderWebhookCount += 1;
      return Response.json({ messageId: "msg-new" });
    }
    assert.equal(url.origin, "https://supabase.test");

    if (url.pathname.endsWith("/supplier_sales") && method === "GET") {
      return Response.json([pendingRow]);
    }
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") {
      return Response.json([]);
    }
    if (url.pathname.endsWith("/supplier_sale_events") && method === "GET") {
      return Response.json([]);
    }
    if (url.pathname.endsWith("/supplier_payment_reminders") && method === "POST") {
      reminderReservationCount += 1;
      return Response.json({ message: "duplicate reminder" }, { status: 409 });
    }
    if (url.pathname.endsWith("/supplier_sales") && method === "PATCH") {
      supplierSalePatchCount += 1;
      return Response.json([pendingRow]);
    }
    return Response.json([]);
  }, async () => {
    process.env.SUPPLIER_PAYMENT_REMINDER_WEBHOOK_URL = "https://reminder.test/send";
    const sale = await requestSupplierPaymentReminder({
      saleId: "sale-1",
      recipientEmail: "kunde@example.com",
      paymentLink: "https://pay.test/order-1",
      operatorName: "Fabienne",
      idempotencyKey: "reminder:sale-1:today",
    });

    assert.equal(sale.paymentReminderCount, 1);
  });

  assert.equal(reminderReservationCount, 1);
  assert.equal(reminderWebhookCount, 0);
  assert.equal(supplierSalePatchCount, 0);
});

test("offer replays preserve the linked Shopify payment state while Shopify updates remain authoritative", async () => {
  const cases: Array<{
    source: "neontrip-offers" | "shopify";
    linked: boolean;
    current: SupplierSaleRow["shopify_payment_status"];
    decision: SupplierSaleRow["payment_decision_status"];
    incoming: SupplierSaleRow["shopify_payment_status"];
    expected: SupplierSaleRow["shopify_payment_status"];
    expectedDecision: SupplierSaleRow["payment_decision_status"];
  }> = [
    { source: "neontrip-offers", linked: true, current: "paid", decision: "paid_confirmed", incoming: "unknown", expected: "paid", expectedDecision: "paid_confirmed" },
    { source: "neontrip-offers", linked: true, current: "paid", decision: "paid_confirmed", incoming: "pending", expected: "paid", expectedDecision: "paid_confirmed" },
    { source: "neontrip-offers", linked: true, current: "refunded", decision: "refunded", incoming: "paid", expected: "refunded", expectedDecision: "refunded" },
    { source: "neontrip-offers", linked: true, current: "partially_refunded", decision: "refunded", incoming: "unknown", expected: "partially_refunded", expectedDecision: "refunded" },
    { source: "neontrip-offers", linked: true, current: "voided", decision: "canceled", incoming: "unknown", expected: "voided", expectedDecision: "canceled" },
    { source: "neontrip-offers", linked: true, current: "pending", decision: "manual_approved_unpaid", incoming: "unknown", expected: "pending", expectedDecision: "manual_approved_unpaid" },
    { source: "neontrip-offers", linked: true, current: "pending", decision: "wait_for_payment", incoming: "paid", expected: "pending", expectedDecision: "wait_for_payment" },
    { source: "neontrip-offers", linked: true, current: "unknown", decision: "pending", incoming: "unknown", expected: "unknown", expectedDecision: "pending" },
    { source: "neontrip-offers", linked: false, current: "unknown", decision: "pending", incoming: "unknown", expected: "unknown", expectedDecision: "pending" },
    { source: "shopify", linked: true, current: "paid", decision: "paid_confirmed", incoming: "refunded", expected: "refunded", expectedDecision: "refunded" },
    { source: "shopify", linked: true, current: "paid", decision: "paid_confirmed", incoming: "partially_refunded", expected: "partially_refunded", expectedDecision: "refunded" },
    { source: "shopify", linked: true, current: "paid", decision: "paid_confirmed", incoming: "voided", expected: "voided", expectedDecision: "canceled" },
    { source: "shopify", linked: true, current: "paid", decision: "paid_confirmed", incoming: "pending", expected: "pending", expectedDecision: "pending" },
    { source: "shopify", linked: true, current: "pending", decision: "pending", incoming: "paid", expected: "paid", expectedDecision: "paid_confirmed" },
  ];
  for (const scenario of cases) {
    let row = saleRow({ source: "neontrip-offers", shopify_order_id: scenario.linked ? "1001" : null,
      shopify_payment_status: scenario.current, payment_decision_status: scenario.decision,
      raw_shopify: scenario.linked ? { id: "1001", financial_status: scenario.current } : {} });
    const originalMetadata = row.metadata;
    const paymentWrites: Array<[string, string]> = [];
    await withMockedAssignmentFetch(async (url, init) => {
      assert.equal(url.origin, "https://supabase.test", "no customer, supplier or workflow side effects");
      const method = init?.method || "GET";
      if (url.pathname.endsWith("/supplier_sales")) {
        if (method === "GET") return Response.json([row]);
        assert.equal(method, "PATCH", "an offer replay must not create a new sale");
        assert.equal(url.searchParams.get("updated_at"), `eq.${row.updated_at}`);
        const patch = JSON.parse(String(init?.body));
        if (patch.shopify_payment_status) paymentWrites.push([patch.shopify_payment_status, patch.payment_decision_status]);
        row = { ...row, ...patch }; return Response.json([row]);
      }
      if (url.pathname.endsWith("/supplier_sale_items") && method === "POST") return Response.json([itemRow({ sale_id: row.id })]);
      return Response.json([]);
    }, async () => {
      delete process.env.TRELLO_API_KEY;
      process.env.SUPPLIER_ASSIGNMENT_TASKS_ENABLED = "false";
      const parsed = scenario.source === "neontrip-offers"
        ? buildSupplierSaleInputFromPayload({ source: scenario.source, event: "offer.completed", offer: { id: row.offer_id }, financialStatus: scenario.incoming,
          lineItems: [{ id: "item-1", title: "LED Neon Logo", quantity: 1 }], totals: { totalGross: 1190 } })
        : buildSupplierSaleInputFromPayload({ id: "1001", financial_status: scenario.incoming, line_items: [{ id: "item-1", title: "LED Neon Logo", quantity: 1 }] });
      const sale = await upsertSupplierSale(parsed.sale);
      assert.deepEqual(paymentWrites, [[scenario.expected, scenario.expectedDecision]], JSON.stringify(scenario));
      assert.equal(sale.shopifyPaymentStatus, scenario.expected);
      assert.equal(sale.paymentDecisionStatus, scenario.expectedDecision);
      assert.equal(sale.assignedSupplier, null);
      assert.equal(row.shopify_tag_sync_status, "not_started");
      assert.equal(row.metadata.production_handoff, originalMetadata.production_handoff);
      if (scenario.expectedDecision === "refunded" || scenario.expectedDecision === "canceled") assert.equal(sale.assignmentStatus, "canceled");
    });
  }
});

test("completed offers pull imports offer.completed payloads idempotently", async () => {
  let offersFeedCount = 0;
  let salePostCount = 0;
  let itemPostCount = 0;
  let eventPostCount = 0;
  const importedRow = saleRow({
    id: "sale-completed-offer",
    sale_key: "offer:offer-completed-1",
    source: "neontrip-offers",
    shopify_order_id: null,
    shopify_order_name: null,
    offer_id: "offer-completed-1",
    offer_number: "A/N 15099",
    document_reference: "A-N-15099",
    customer_name: "Mia Muster",
    customer_email: "mia@example.com",
    total_price: 595,
    supplier_due_date: "2026-06-30",
    assignment_status: "payment_open",
  });

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.origin === "https://angebote.test") {
      offersFeedCount += 1;
      assert.equal(url.pathname, "/api/internal/offers/completed-sales");
      assert.equal(init?.headers instanceof Headers ? init.headers.get("authorization") : (init?.headers as Record<string, string>).Authorization, "Bearer internal-offers-key");
      return Response.json({
        ok: true,
        sales: [{
          offerId: "offer-completed-1",
          payload: {
            source: "neontrip-offers",
            event: "offer.completed",
            idempotencyKey: "offer:offer-completed-1:supplier-sales:v1",
            deliveryDateIso: "2026-06-30",
            offer: {
              id: "offer-completed-1",
              offerNumber: "A/N 15099",
              documentReference: "A-N-15099",
              publicUrl: "https://angebote.test/offer/public-token",
              finalPdfUrl: "https://angebote.test/offer/public-token/pdf",
              currency: "EUR",
              acceptedAt: "2026-06-16T08:00:00.000Z",
              signedAt: "2026-06-16T08:00:00.000Z"
            },
            customer: {
              firstName: "Mia",
              lastName: "Muster",
              email: "mia@example.com"
            },
            billingAddress: { name: "Mia Muster" },
            deliveryAddress: { name: "Mia Muster" },
            totals: { subtotalNet: 500, vatAmount: 95, totalGross: 595, vatRate: 19 },
            lineItems: [{
              id: "line-1",
              section: "LED-Neon-Flex",
              title: "LED Neon Logo",
              quantity: 1,
              lineNet: 500,
              lineGross: 595
            }]
          }
        }]
      });
    }

    assert.equal(url.origin, "https://supabase.test");
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") {
      if (url.searchParams.get("id") === `eq.${importedRow.id}`) return Response.json([importedRow]);
      return Response.json([]);
    }
    if (url.pathname.endsWith("/supplier_sales") && method === "POST") {
      salePostCount += 1;
      return Response.json([importedRow]);
    }
    if (url.pathname.endsWith("/supplier_sales") && method === "PATCH") {
      return Response.json([importedRow]);
    }
    if (url.pathname.endsWith("/supplier_sale_items") && method === "DELETE") return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "POST") {
      itemPostCount += 1;
      return Response.json([itemRow({ sale_id: importedRow.id, title: "LED Neon Logo" })]);
    }
    if (url.pathname.endsWith("/supplier_sale_events") && method === "POST") {
      eventPostCount += 1;
      return Response.json({});
    }
    return Response.json([]);
  }, async () => {
    process.env.NEONTRIP_OFFERS_BASE_URL = "https://angebote.test";
    process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY = "internal-offers-key";
    const result = await syncCompletedOffersFromOffersApp({ operatorName: "Ops" }, { limit: 25 });
    assert.equal(result.status, "synced", JSON.stringify(result));
    assert.equal(result.checked, 1);
    assert.equal(result.upserted, 1);
    assert.equal(result.failed, 0);
  });

  assert.equal(offersFeedCount, 1);
  assert.equal(salePostCount, 1);
  assert.equal(itemPostCount, 1);
  assert.equal(eventPostCount, 1);
});

test("completed offers pull falls back to service role when the dedicated offers key is rejected", async () => {
  const attemptedAuth: string[] = [];

  await withMockedAssignmentFetch(async (url, init) => {
    assert.equal(url.origin, "https://angebote.test");
    const authorization = init?.headers instanceof Headers ? init.headers.get("authorization") : (init?.headers as Record<string, string>).Authorization;
    attemptedAuth.push(String(authorization || ""));
    if (authorization === "Bearer stale-offers-key") {
      return Response.json({ ok: false, error: { message: "Unauthorized" } }, { status: 401 });
    }
    assert.equal(authorization, "Bearer service-role");
    return Response.json({ ok: true, sales: [], count: 0 });
  }, async () => {
    process.env.NEONTRIP_OFFERS_BASE_URL = "https://angebote.test";
    process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY = "stale-offers-key";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
    const result = await syncCompletedOffersFromOffersApp({ operatorName: "Ops" }, { limit: 25 });
    assert.equal(result.status, "synced", JSON.stringify(result));
    assert.equal(result.checked, 0);
    assert.equal(result.upserted, 0);
    assert.equal(result.warnings.some((warning) => warning.includes("alternativen internen Server-Key")), true);
  });

  assert.deepEqual(attemptedAuth, ["Bearer stale-offers-key", "Bearer service-role"]);
});

test("completed offers sync reports partial when offers import but Shopify fallback fails", async () => {
  let salePostCount = 0;
  const importedRow = saleRow({
    id: "sale-partial-completed-offer",
    sale_key: "offer:offer-partial-1",
    source: "neontrip-offers",
    shopify_order_id: null,
    shopify_order_name: null,
    offer_id: "offer-partial-1",
    offer_number: "A/N 15999",
    document_reference: "A-N-15999",
    customer_email: "partial@example.com",
    total_price: 806,
    assignment_status: "payment_open",
  });

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.origin === "https://angebote.test") {
      return Response.json({
        ok: true,
        sales: [{
          offerId: "offer-partial-1",
          payload: {
            source: "neontrip-offers",
            event: "offer.completed",
            idempotencyKey: "offer:offer-partial-1:supplier-sales:v1",
            offer: {
              id: "offer-partial-1",
              offerNumber: "A/N 15999",
              documentReference: "A-N-15999",
              currency: "EUR",
              acceptedAt: "2026-06-29T08:00:00.000Z",
            },
            customer: { email: "partial@example.com" },
            totals: { totalGross: 806 },
            lineItems: [{ id: "line-1", title: "LED Neon Logo", quantity: 1, lineGross: 806 }],
          },
        }],
      });
    }
    if (url.hostname === "galaxybuzzdk.myshopify.com") {
      return Response.json({ errors: [{ message: "Shopify temporarily unavailable" }] }, { status: 500 });
    }

    assert.equal(url.origin, "https://supabase.test");
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") {
      if (url.searchParams.get("id") === `eq.${importedRow.id}`) return Response.json([importedRow]);
      if (url.searchParams.get("assignment_status") === "not.in.(assigned,in_production,completed,canceled)") return Response.json([]);
      return Response.json([]);
    }
    if (url.pathname.endsWith("/supplier_sales") && method === "POST") {
      salePostCount += 1;
      return Response.json([importedRow]);
    }
    return Response.json([]);
  }, async () => {
    process.env.NEONTRIP_OFFERS_BASE_URL = "https://angebote.test";
    process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY = "internal-offers-key";
    process.env.SHOPIFY_ADMIN_API_ACCESS_TOKEN = "shopify-token";
    process.env.SHOPIFY_SHOP_DOMAIN = "galaxybuzzdk.myshopify.com";
    const result = await syncCompletedOffersFromOffersApp({ operatorName: "Ops" }, { limit: 25 });
    assert.equal(result.status, "partial", JSON.stringify(result));
    assert.equal(result.sources?.completedOffers.upserted, 1);
    assert.equal(result.sources?.shopifyOrders.failed, 1);
    assert.equal(result.upserted, 1);
    assert.equal(result.failed, 1);
  });

  assert.equal(salePostCount, 1);
});

test("completed offers sync imports recent Shopify orders as fallback", async () => {
  let shopifyOrderLookupCount = 0;
  let salePostCount = 0;
  const importedRow = saleRow({
    id: "sale-shopify-fallback",
    sale_key: "shopify:order:987654321",
    source: "shopify",
    shopify_order_id: "987654321",
    shopify_order_name: "#1235",
    customer_name: "Mira Fallback",
    customer_email: "mira@example.com",
    total_price: 238,
    assignment_status: "ready_to_assign",
  });

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.origin === "https://angebote.test") {
      return Response.json({ ok: true, sales: [], count: 0 });
    }
    if (url.hostname === "galaxybuzzdk.myshopify.com") {
      shopifyOrderLookupCount += 1;
      const body = JSON.parse(String(init?.body || "{}"));
      assert.match(body.variables.query, /^created_at:>=20\d{2}-\d{2}-\d{2}$/);
      assert.doesNotMatch(body.query, /billingAddress\s*\{[^}]*\bemail\b/);
      assert.doesNotMatch(body.query, /shippingAddress\s*\{[^}]*\bemail\b/);
      return Response.json({
        data: {
          orders: {
            nodes: [{
              id: "gid://shopify/Order/987654321",
              name: "#1235",
              email: "mira@example.com",
              statusPageUrl: "https://galaxybuzzdk.myshopify.com/orders/987654321/status",
              createdAt: "2026-06-16T12:30:00Z",
              processedAt: "2026-06-16T12:31:00Z",
              displayFinancialStatus: "PAID",
              customAttributes: [{ key: "deadline", value: "2026-06-28" }],
              totalPriceSet: { shopMoney: { amount: "238.00", currencyCode: "EUR" } },
              subtotalPriceSet: { shopMoney: { amount: "200.00", currencyCode: "EUR" } },
              customer: { firstName: "Mira", lastName: "Fallback", email: "mira@example.com", phone: null },
              billingAddress: { name: "Mira Fallback", company: null, email: "mira@example.com", phone: null, address1: null, address2: null, city: null, zip: null, country: "Germany", countryCodeV2: "DE" },
              shippingAddress: null,
              lineItems: {
                nodes: [{
                  id: "gid://shopify/LineItem/1",
                  title: "LED Neon Logo",
                  sku: null,
                  quantity: 1,
                  variantTitle: null,
                  customAttributes: [],
                  image: { url: "https://cdn.test/shopify.jpg" },
                  product: { productType: "LED-Neon-Flex" },
                }],
              },
            }],
          },
        },
      });
    }

    assert.equal(url.origin, "https://supabase.test");
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") {
      if (url.searchParams.get("id") === `eq.${importedRow.id}`) return Response.json([importedRow]);
      return Response.json([]);
    }
    if (url.pathname.endsWith("/supplier_sales") && method === "POST") {
      salePostCount += 1;
      const payload = JSON.parse(String(init?.body || "{}"));
      assert.equal(payload.source, "shopify");
      assert.equal(payload.shopify_order_id, "987654321");
      assert.equal(payload.shopify_payment_status, "paid");
      assert.equal(payload.customer_due_date, "2026-06-28");
      assert.equal(payload.metadata?.payment_link, "https://galaxybuzzdk.myshopify.com/orders/987654321/status");
      return Response.json([importedRow]);
    }
    if (url.pathname.endsWith("/supplier_sales") && method === "PATCH") return Response.json([importedRow]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "DELETE") return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "POST") return Response.json([itemRow({ sale_id: importedRow.id })]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "POST") return Response.json({});
    return Response.json([]);
  }, async () => {
    process.env.NEONTRIP_OFFERS_BASE_URL = "https://angebote.test";
    process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY = "internal-offers-key";
    process.env.SHOPIFY_ADMIN_API_ACCESS_TOKEN = "shopify-token";
    process.env.SHOPIFY_SHOP_DOMAIN = "galaxybuzzdk.myshopify.com";
    const result = await syncCompletedOffersFromOffersApp({ operatorName: "Ops" }, { limit: 25 });
    assert.equal(result.status, "synced", JSON.stringify(result));
    assert.equal(result.checked, 1);
    assert.equal(result.upserted, 1);
    assert.equal(result.sources?.completedOffers.checked, 0);
    assert.equal(result.sources?.shopifyOrders.checked, 1);
  });

  assert.equal(shopifyOrderLookupCount, 1);
  assert.equal(salePostCount, 1);
});

test("copied offer references import distinct Shopify orders without reviving or overwriting the original", async () => {
  const original = saleRow({
    id: "original-offer-sale", sale_key: "offer:offer-1", source: "neontrip-offers",
    shopify_order_id: "1001", shopify_order_name: "#OLD", assignment_status: "canceled",
    payment_decision_status: "canceled", shopify_payment_status: "pending",
    metadata: { shopify_cancelled_at: "2026-10-09T11:00:00Z" },
    offer_snapshot: { lineItems: [{ id: "old-item", title: "Old selection", quantity: 15 }] },
  });
  const originalSnapshot = structuredClone(original);
  const knownGidOrder = saleRow({
    id: "known-gid-order", sale_key: "shopify:order:3001", source: "shopify",
    shopify_order_id: "gid://shopify/Order/3001", offer_id: null,
  });
  const rows = new Map<string, SupplierSaleRow>([[original.id, original], [knownGidOrder.id, knownGidOrder]]);
  const items = new Map<string, SupplierSaleItemRow[]>();
  const eventKeys = new Set<string>();
  const writes: string[] = [];
  const order = (id: string, title = "LED Neonschild", quantity = 12) => ({
    id: `gid://shopify/Order/${id}`, name: `#${id}`, email: "ada@example.com",
    displayFinancialStatus: "PAID", displayFulfillmentStatus: "UNFULFILLED", tags: [],
    customAttributes: [
      { key: "NEONTRIP Offer ID", value: "offer-1" },
      { key: "NEONTRIP Offer Number", value: "A-1001" },
      { key: "Idempotency Key", value: "copied-offer-idempotency-key" },
      { key: "Trello Card ID", value: "source-card" },
    ],
    totalPriceSet: { shopMoney: { amount: "2401.64", currencyCode: "EUR" } },
    lineItems: { nodes: [{
      id: `gid://shopify/LineItem/${id}`, title, quantity,
      customAttributes: [{ key: "Bereich", value: title === "Liefertermin Express" ? "Versand" : "LED-Leuchtschild" }],
    }] },
  });
  const orders = [order("2001"), order("2002"), order("2003", "Liefertermin Express", 1),
    order("2004", "Aufpreis Leuchtschild Design", 1), order("3001")];
  // Real failing shape: a replacement sign includes a mounting template in its
  // description, beside shipping and a separate mounting-rail surcharge.
  const replacementWithTemplate = order("2005", "3D Schild Frontleuchtend – Beju", 1);
  replacementWithTemplate.lineItems.nodes[0].customAttributes = [
    { key: "Bereich", value: "3D-Leuchtschild" },
    { key: "Beschreibung", value: "Produktart: 3D\nInklusive: Montageschablone\nGröße: 120x53cm\nRückplatte: Einzelne Buchstaben" },
  ];
  replacementWithTemplate.lineItems.nodes.push(
    order("2005-shipping", "3D Standardversand ca. 20 Werktage", 1).lineItems.nodes[0],
    order("2005-rail", "Aufpreis für eine Montageschiene", 1).lineItems.nodes[0],
  );
  orders.push(replacementWithTemplate);
  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.hostname === "angebote.test") return Response.json({ ok: true, sales: [] });
    if (url.hostname === "galaxybuzzdk.myshopify.com") {
      return Response.json({ data: { orders: { nodes: orders, pageInfo: { hasNextPage: false } } } });
    }
    assert.equal(url.origin, "https://supabase.test", "No Trello, mail or other external side effect");
    const body = JSON.parse(String(init?.body || "null"));
    if (url.pathname.endsWith("/supplier_sales")) {
      if (method === "GET") {
        if (url.searchParams.has("assignment_status")) return Response.json([]);
        const matched = [...rows.values()].filter((row) => ["id", "shopify_order_id", "offer_id", "offer_number", "document_reference", "sale_key"].every((key) => {
          const filter = url.searchParams.get(key);
          return !filter || filter === `eq.${row[key as keyof SupplierSaleRow]}`;
        }));
        return Response.json(matched);
      }
      if (method === "POST") {
        assert.equal(body.offer_id, null, "Do not steal the unique original offer row");
        assert.equal(body.assignment_status, "ready_to_assign");
        assert.equal(body.shopify_payment_status, "paid");
        assert.equal(body.metadata.shopify_cancelled_at, null);
        assert.deepEqual(body.offer_snapshot, {}, "Do not copy removed products or old quantities");
        const row = saleRow({ ...body, id: `sale-${body.shopify_order_id}` });
        assert.equal([...rows.values()].some((value) => value.sale_key === row.sale_key), false);
        rows.set(row.id, row);
        writes.push(row.id);
        return Response.json([row]);
      }
      if (method === "PATCH") {
        const id = url.searchParams.get("id")!.slice(3);
        assert.notEqual(id, original.id, "A sibling order must never mutate the original");
        const row = { ...rows.get(id)!, ...body };
        rows.set(id, row);
        return Response.json([row]);
      }
    }
    if (url.pathname.endsWith("/supplier_sale_items")) {
      if (method === "POST") {
        const result = body.map((value: Partial<SupplierSaleItemRow>) => itemRow(value));
        items.set(result[0].sale_id, result);
        return Response.json(result);
      }
      if (method === "GET") return Response.json(items.get(url.searchParams.get("sale_id")!.slice(3)) || []);
      return Response.json([]);
    }
    if (url.pathname.endsWith("/supplier_sale_events") && method === "POST") {
      eventKeys.add(body.idempotency_key);
      return Response.json({});
    }
    return Response.json([]);
  }, async () => {
    process.env.NEONTRIP_OFFERS_BASE_URL = "https://angebote.test";
    process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY = "offers-key";
    process.env.SHOPIFY_SHOP_DOMAIN = "galaxybuzzdk.myshopify.com";
    process.env.SHOPIFY_ADMIN_API_ACCESS_TOKEN = "shopify-token";
    process.env.SUPPLIER_ASSIGNMENT_TASKS_ENABLED = "false";
    const first = await syncCompletedOffersFromOffersApp({ operatorName: "Ops" });
    assert.equal(first.failed, 0, JSON.stringify(first));
    assert.equal(first.sources?.shopifyOrders.upserted, 3);
    assert.equal(first.sources?.shopifyOrders.skippedExisting, 3, "Surcharges and a linked GID order stay out of production import");
    const second = await syncCompletedOffersFromOffersApp({ operatorName: "Ops" });
    assert.equal(second.sources?.shopifyOrders.upserted, 0);
    assert.equal(second.sources?.shopifyOrders.skippedExisting, 6);
    assert.equal(items.get("sale-2005")?.length, 3, "Replacement keeps the sign, shipping and surcharge positions");
    assert.equal(rows.get("sale-2005")?.metadata.post_order_review && (rows.get("sale-2005")!.metadata.post_order_review as Record<string, unknown>).status, "change_requested");

    // Direct webhook replay also retains the order identity and a completed review.
    const sibling = rows.get("sale-2001")!;
    sibling.metadata.post_order_review = { status: "closed", reviewedBy: "Ops" };
    const replay = buildSupplierSaleInputFromPayload({
      id: "2001", name: "#2001", offer_id: "offer-1", financial_status: "paid",
      line_items: [{ id: "2001", title: "LED Neonschild", quantity: 12 }],
      idempotencyKey: "copied-offer-idempotency-key",
    });
    const sale = await upsertSupplierSale(replay.sale);
    assert.equal(sale.offerId, null);
    assert.equal(sale.postOrderReview.status, "closed");
    assert.equal(sale.items[0].quantity, 12);
  });
  assert.equal(rows.size, 5);
  assert.deepEqual(rows.get(original.id), originalSnapshot);
  assert.deepEqual(rows.get(knownGidOrder.id), knownGidOrder);
  assert.deepEqual(writes, ["sale-2001", "sale-2002", "sale-2005"]);
  assert.equal(eventKeys.size, 3, "Copied idempotency keys must not collide across orders");
  assert.equal(rows.get("sale-2002")?.metadata.post_order_review && (rows.get("sale-2002")!.metadata.post_order_review as { status: string }).status, "change_requested");
});

test("shopify fallback enriches existing completed offer by unique customer email and total", async () => {
  let salePatchCount = 0;
  let salePostCount = 0;
  const existingOfferRow = saleRow({
    id: "sale-offer-payment-link",
    sale_key: "offer:offer-payment-link",
    source: "neontrip-offers",
    shopify_order_id: null,
    shopify_order_name: null,
    offer_id: "offer-payment-link",
    offer_number: "A/N 16001",
    document_reference: "A-N-16001",
    customer_name: "Filippo Melena",
    customer_email: "giulian.melena@icloud.com",
    total_price: 806,
    assignment_status: "payment_open",
    metadata: {},
    raw_shopify: {},
  });

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.origin === "https://angebote.test") return Response.json({ ok: true, sales: [], count: 0 });
    if (url.hostname === "galaxybuzzdk.myshopify.com") {
      return Response.json({
        data: {
          orders: {
            nodes: [{
              id: "gid://shopify/Order/987654806",
              name: "#1806",
              email: "giulian.melena@icloud.com",
              statusPageUrl: "https://galaxybuzzdk.myshopify.com/orders/987654806/status",
              createdAt: "2026-06-29T08:00:00Z",
              processedAt: "2026-06-29T08:01:00Z",
              displayFinancialStatus: "PENDING",
              displayFulfillmentStatus: "UNFULFILLED",
              customAttributes: [],
              totalPriceSet: { shopMoney: { amount: "806.00", currencyCode: "EUR" } },
              subtotalPriceSet: { shopMoney: { amount: "677.31", currencyCode: "EUR" } },
              customer: { firstName: "Filippo", lastName: "Melena", email: "giulian.melena@icloud.com", phone: null },
              billingAddress: null,
              shippingAddress: null,
              lineItems: {
                nodes: [{
                  id: "gid://shopify/LineItem/806",
                  title: "LED Neon Logo",
                  sku: null,
                  quantity: 1,
                  variantTitle: null,
                  customAttributes: [],
                  image: null,
                  variant: { image: null },
                  product: { productType: "LED-Neon-Flex" },
                }],
              },
            }],
          },
        },
      });
    }

    assert.equal(url.origin, "https://supabase.test");
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") {
      if (url.searchParams.get("shopify_order_id") === "eq.987654806") return Response.json([]);
      if (
        url.searchParams.get("source") === "eq.neontrip-offers" &&
        url.searchParams.get("shopify_order_id") === "is.null" &&
        url.searchParams.get("customer_email") === "eq.giulian.melena@icloud.com" &&
        url.searchParams.get("total_price") === "eq.806"
      ) {
        return Response.json([existingOfferRow]);
      }
      if (url.searchParams.get("id") === `eq.${existingOfferRow.id}`) {
        return Response.json([{
          ...existingOfferRow,
          source: "shopify",
          shopify_order_id: "987654806",
          shopify_order_name: "#1806",
          shopify_payment_status: "pending",
          shopify_order_url: "https://galaxybuzzdk.myshopify.com/orders/987654806/status",
          metadata: {
            payment_link: "https://galaxybuzzdk.myshopify.com/orders/987654806/status",
            admin_graphql_api_id: "gid://shopify/Order/987654806",
          },
        }]);
      }
      return Response.json([]);
    }
    if (url.pathname.endsWith("/supplier_sales") && method === "PATCH") {
      salePatchCount += 1;
      const payload = JSON.parse(String(init?.body || "{}"));
      assert.equal(payload.shopify_order_id, "987654806");
      assert.equal(payload.shopify_order_name, "#1806");
      assert.equal(payload.metadata?.payment_link, "https://galaxybuzzdk.myshopify.com/orders/987654806/status");
      return Response.json([{ ...existingOfferRow, ...payload }]);
    }
    if (url.pathname.endsWith("/supplier_sales") && method === "POST") {
      salePostCount += 1;
      return Response.json([]);
    }
    if (url.pathname.endsWith("/supplier_sale_items") && method === "DELETE") return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "POST") return Response.json([itemRow({ sale_id: existingOfferRow.id })]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") return Response.json([itemRow({ sale_id: existingOfferRow.id })]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "POST") return Response.json({});
    if (url.pathname.endsWith("/supplier_sale_events") && method === "GET") return Response.json([]);
    return Response.json([]);
  }, async () => {
    process.env.NEONTRIP_OFFERS_BASE_URL = "https://angebote.test";
    process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY = "internal-offers-key";
    process.env.SHOPIFY_ADMIN_API_ACCESS_TOKEN = "shopify-token";
    process.env.SHOPIFY_SHOP_DOMAIN = "galaxybuzzdk.myshopify.com";
    const result = await syncCompletedOffersFromOffersApp({ operatorName: "Ops" }, { limit: 25 });
    assert.equal(result.status, "synced", JSON.stringify(result));
    assert.equal(result.sources?.shopifyOrders.checked, 1);
    assert.equal(result.sources?.shopifyOrders.upserted, 1);
  });

  assert.equal(salePatchCount, 1);
  assert.equal(salePostCount, 0);
});

test("shopify fallback skips missing orders that already have a supplier tag", async () => {
  let salePostCount = 0;

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.origin === "https://angebote.test") return Response.json({ ok: true, sales: [], count: 0 });
    if (url.hostname === "galaxybuzzdk.myshopify.com") {
      return Response.json({
        data: {
          orders: {
            nodes: [{
              id: "gid://shopify/Order/987654333",
              name: "#1236",
              email: "tagged@example.com",
              tags: ["Saeid (schon bezahlt)"],
              createdAt: "2026-06-16T12:40:00Z",
              processedAt: "2026-06-16T12:41:00Z",
              displayFinancialStatus: "PAID",
              customAttributes: [{ key: "deadline", value: "2026-06-29" }],
              totalPriceSet: { shopMoney: { amount: "180.00", currencyCode: "EUR" } },
              subtotalPriceSet: { shopMoney: { amount: "151.26", currencyCode: "EUR" } },
              customer: { firstName: "Tagged", lastName: "Sale", email: "tagged@example.com", phone: null },
              billingAddress: null,
              shippingAddress: null,
              lineItems: {
                nodes: [{
                  id: "gid://shopify/LineItem/2",
                  title: "LED Neon Schriftzug",
                  sku: null,
                  quantity: 1,
                  variantTitle: null,
                  customAttributes: [],
                  image: null,
                  product: { productType: "LED-Neon-Flex" },
                }],
              },
            }],
          },
        },
      });
    }

    assert.equal(url.origin, "https://supabase.test");
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") return Response.json([]);
    if (url.pathname.endsWith("/supplier_sales") && method === "POST") {
      salePostCount += 1;
      return Response.json([]);
    }
    if (url.pathname.endsWith("/supplier_sale_items") && method === "DELETE") return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "POST") {
      throw new Error("supplier-tagged Shopify orders must not create sale items");
    }
    if (url.pathname.endsWith("/supplier_sale_events") && method === "POST") return Response.json({});
    return Response.json([]);
  }, async () => {
    process.env.NEONTRIP_OFFERS_BASE_URL = "https://angebote.test";
    process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY = "internal-offers-key";
    process.env.SHOPIFY_ADMIN_API_ACCESS_TOKEN = "shopify-token";
    process.env.SHOPIFY_SHOP_DOMAIN = "galaxybuzzdk.myshopify.com";
    const result = await syncCompletedOffersFromOffersApp({ operatorName: "Ops" }, { limit: 25 });
    assert.equal(result.status, "synced", JSON.stringify(result));
    assert.equal(result.sources?.shopifyOrders.checked, 1);
    assert.equal(result.sources?.shopifyOrders.upserted, 0);
    assert.equal(result.sources?.shopifyOrders.skippedSupplierTagged, 1);
    assert.equal(result.upserted, 0);
  });

  assert.equal(salePostCount, 0);
});

test("shopify fallback skips internal incident orders before creating sales", async () => {
  let supplierSalesRequestCount = 0;

  await withMockedAssignmentFetch(async (url, init) => {
    if (url.origin === "https://angebote.test") return Response.json({ ok: true, sales: [], count: 0 });
    if (url.hostname === "galaxybuzzdk.myshopify.com") {
      return Response.json({
        data: {
          orders: {
            nodes: [{
              id: "gid://shopify/Order/987654399",
              name: "#INTERNAL",
              email: "internal@example.com",
              tags: ["internal_only", "do_not_fulfill", "incident_placeholder", "order_gap_repair"],
              createdAt: "2026-06-16T12:40:00Z",
              processedAt: "2026-06-16T12:41:00Z",
              displayFinancialStatus: "PAID",
              displayFulfillmentStatus: "UNFULFILLED",
              customAttributes: [],
              totalPriceSet: { shopMoney: { amount: "1.00", currencyCode: "EUR" } },
              subtotalPriceSet: { shopMoney: { amount: "0.84", currencyCode: "EUR" } },
              customer: { firstName: "Internal", lastName: "Incident", email: "internal@example.com", phone: null },
              billingAddress: null,
              shippingAddress: null,
              lineItems: {
                nodes: [{
                  id: "gid://shopify/LineItem/99",
                  title: "Internal placeholder",
                  sku: null,
                  quantity: 1,
                  variantTitle: null,
                  customAttributes: [],
                  image: null,
                  variant: { image: null },
                  product: { productType: "Internal" },
                }],
              },
            }],
            pageInfo: { hasNextPage: false, endCursor: null },
          },
        },
      });
    }

    if (url.pathname.endsWith("/supplier_sales") && String(init?.method || "GET").toUpperCase() !== "GET") {
      supplierSalesRequestCount += 1;
    }
    return Response.json([]);
  }, async () => {
    process.env.NEONTRIP_OFFERS_BASE_URL = "https://angebote.test";
    process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY = "internal-offers-key";
    process.env.SHOPIFY_ADMIN_API_ACCESS_TOKEN = "shopify-token";
    process.env.SHOPIFY_SHOP_DOMAIN = "galaxybuzzdk.myshopify.com";
    const result = await syncCompletedOffersFromOffersApp({ operatorName: "Ops" }, { limit: 25 });
    assert.equal(result.status, "synced", JSON.stringify(result));
    assert.equal(result.sources?.shopifyOrders.checked, 1);
    assert.equal(result.sources?.shopifyOrders.upserted, 0);
    assert.equal(result.sources?.shopifyOrders.skippedInternal, 1);
  });

  assert.equal(supplierSalesRequestCount, 0);
});

test("shopify fallback paginates the complete 90-day window", async () => {
  let recentOrdersPageCalls = 0;
  let saleMutationCount = 0;
  const existingRow = saleRow({
    id: "sale-pagination-existing",
    sale_key: "shopify:order:987654336",
    source: "shopify",
    shopify_order_id: "987654336",
    shopify_order_name: "#1239",
  });

  function graphqlOrder(input: { id: string; name: string; tags?: string[] }) {
    return {
      id: `gid://shopify/Order/${input.id}`,
      name: input.name,
      email: `${input.id}@example.com`,
      tags: input.tags || [],
      createdAt: "2026-06-16T12:40:00Z",
      processedAt: "2026-06-16T12:41:00Z",
      displayFinancialStatus: "PAID",
      displayFulfillmentStatus: "UNFULFILLED",
      customAttributes: [],
      totalPriceSet: { shopMoney: { amount: "180.00", currencyCode: "EUR" } },
      subtotalPriceSet: { shopMoney: { amount: "151.26", currencyCode: "EUR" } },
      customer: { firstName: "Page", lastName: input.name, email: `${input.id}@example.com`, phone: null },
      billingAddress: null,
      shippingAddress: null,
      lineItems: {
        nodes: [{
          id: `gid://shopify/LineItem/${input.id}`,
          title: "LED Neon Schriftzug",
          sku: null,
          quantity: 1,
          variantTitle: null,
          customAttributes: [],
          image: null,
          variant: { image: null },
          product: { productType: "LED-Neon-Flex" },
        }],
      },
    };
  }

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.origin === "https://angebote.test") return Response.json({ ok: true, sales: [], count: 0 });
    if (url.hostname === "galaxybuzzdk.myshopify.com") {
      const request = JSON.parse(String(init?.body || "{}"));
      if (String(request.query || "").includes("SupplierSalesRecentOrders")) {
        recentOrdersPageCalls += 1;
        assert.equal(request.variables.first, 100);
        assert.match(request.variables.query, /^created_at:>=\d{4}-\d{2}-\d{2}$/);
        if (recentOrdersPageCalls === 1) {
          assert.equal(request.variables.after, null);
          return Response.json({
            data: {
              orders: {
                nodes: [graphqlOrder({ id: "987654335", name: "#1238", tags: ["Saeid (schon bezahlt)"] })],
                pageInfo: { hasNextPage: true, endCursor: "cursor-page-1" },
              },
            },
          });
        }
        assert.equal(request.variables.after, "cursor-page-1");
        return Response.json({
          data: {
            orders: {
              nodes: [graphqlOrder({ id: "987654336", name: "#1239" })],
              pageInfo: { hasNextPage: false, endCursor: "cursor-page-2" },
            },
          },
        });
      }
      return Response.json({ data: { orders: { nodes: [] } } });
    }

    assert.equal(url.origin, "https://supabase.test");
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") {
      if (url.searchParams.get("shopify_order_id") === "eq.987654336") return Response.json([existingRow]);
      return Response.json([]);
    }
    if (url.pathname.endsWith("/supplier_sales") && ["POST", "PATCH"].includes(method)) {
      saleMutationCount += 1;
      return Response.json([]);
    }
    return Response.json([]);
  }, async () => {
    process.env.NEONTRIP_OFFERS_BASE_URL = "https://angebote.test";
    process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY = "internal-offers-key";
    process.env.SHOPIFY_ADMIN_API_ACCESS_TOKEN = "shopify-token";
    process.env.SHOPIFY_SHOP_DOMAIN = "galaxybuzzdk.myshopify.com";
    const result = await syncCompletedOffersFromOffersApp({ operatorName: "Ops" }, { limit: 25 });
    assert.equal(result.status, "synced", JSON.stringify(result));
    assert.equal(result.sources?.shopifyOrders.checked, 2);
    assert.equal(result.sources?.shopifyOrders.pagesChecked, 2);
    assert.equal(result.sources?.shopifyOrders.daysBack, 90);
    assert.equal(result.sources?.shopifyOrders.truncated, false);
    assert.equal(result.sources?.shopifyOrders.skippedSupplierTagged, 1);
    assert.equal(result.sources?.shopifyOrders.skippedExisting, 1);
  });

  assert.equal(recentOrdersPageCalls, 2);
  assert.equal(saleMutationCount, 0);
});

test("shopify fallback does not duplicate an order already linked in supplier sales", async () => {
  let saleMutationCount = 0;
  const existingRow = saleRow({
    id: "sale-shopify-existing",
    sale_key: "shopify:order:987654334",
    source: "shopify",
    shopify_order_id: "987654334",
    shopify_order_name: "#1237",
    assignment_status: "completed",
  });

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.origin === "https://angebote.test") return Response.json({ ok: true, sales: [], count: 0 });
    if (url.hostname === "galaxybuzzdk.myshopify.com") {
      return Response.json({
        data: {
          orders: {
            nodes: [{
              id: "gid://shopify/Order/987654334",
              name: "#1237",
              email: "existing@example.com",
              tags: [],
              createdAt: "2026-06-16T12:40:00Z",
              processedAt: "2026-06-16T12:41:00Z",
              displayFinancialStatus: "PAID",
              displayFulfillmentStatus: "FULFILLED",
              customAttributes: [],
              totalPriceSet: { shopMoney: { amount: "180.00", currencyCode: "EUR" } },
              subtotalPriceSet: { shopMoney: { amount: "151.26", currencyCode: "EUR" } },
              customer: { firstName: "Existing", lastName: "Sale", email: "existing@example.com", phone: null },
              billingAddress: null,
              shippingAddress: null,
              lineItems: {
                nodes: [{
                  id: "gid://shopify/LineItem/3",
                  title: "LED Neon Schriftzug",
                  sku: null,
                  quantity: 1,
                  variantTitle: null,
                  customAttributes: [],
                  image: null,
                  variant: { image: null },
                  product: { productType: "LED-Neon-Flex" },
                }],
              },
            }],
          },
        },
      });
    }

    assert.equal(url.origin, "https://supabase.test");
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") {
      if (url.searchParams.get("shopify_order_id") === "eq.987654334") return Response.json([existingRow]);
      return Response.json([]);
    }
    if (url.pathname.endsWith("/supplier_sales") && ["POST", "PATCH"].includes(method)) {
      saleMutationCount += 1;
      return Response.json([]);
    }
    return Response.json([]);
  }, async () => {
    process.env.NEONTRIP_OFFERS_BASE_URL = "https://angebote.test";
    process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY = "internal-offers-key";
    process.env.SHOPIFY_ADMIN_API_ACCESS_TOKEN = "shopify-token";
    process.env.SHOPIFY_SHOP_DOMAIN = "galaxybuzzdk.myshopify.com";
    const result = await syncCompletedOffersFromOffersApp({ operatorName: "Ops" }, { limit: 25 });
    assert.equal(result.status, "synced", JSON.stringify(result));
    assert.equal(result.sources?.shopifyOrders.checked, 1);
    assert.equal(result.sources?.shopifyOrders.upserted, 0);
    assert.equal(result.sources?.shopifyOrders.skippedExisting, 1);
  });

  assert.equal(saleMutationCount, 0);
});

test("shopify fallback matches existing offer sale by offer number and default Quentin tag", async () => {
  let salePatchCount = 0;
  let salePostCount = 0;
  const existingRow = saleRow({
    id: "sale-existing-offer-tagged",
    sale_key: "offer:offer-existing-tagged",
    source: "neontrip-offers",
    shopify_order_id: null,
    shopify_order_name: null,
    offer_id: null,
    offer_number: "A/N 15222",
    document_reference: "A-N-15222-ABCDEF",
    assigned_supplier: null,
    assignment_status: "ready_to_assign",
    shopify_tag_value: null,
    shopify_tag_sync_status: "not_started",
  });

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.origin === "https://angebote.test") return Response.json({ ok: true, sales: [], count: 0 });
    if (url.hostname === "galaxybuzzdk.myshopify.com") {
      return Response.json({
        data: {
          orders: {
            nodes: [{
              id: "gid://shopify/Order/987654444",
              name: "#1244",
              email: "tagged@example.com",
              tags: ["Quentin (noch bezahlen)"],
              createdAt: "2026-06-16T12:40:00Z",
              processedAt: "2026-06-16T12:41:00Z",
              statusPageUrl: "https://galaxybuzzdk.myshopify.com/orders/status",
              displayFinancialStatus: "PAID",
              customAttributes: [{ key: "NEONTRIP Offer Number", value: "A/N 15222" }],
              totalPriceSet: { shopMoney: { amount: "180.00", currencyCode: "EUR" } },
              subtotalPriceSet: { shopMoney: { amount: "151.26", currencyCode: "EUR" } },
              customer: { firstName: "Tagged", lastName: "Sale", email: "tagged@example.com", phone: null },
              billingAddress: null,
              shippingAddress: null,
              lineItems: {
                nodes: [{
                  id: "gid://shopify/LineItem/2",
                  title: "LED Neon Schriftzug",
                  sku: null,
                  quantity: 1,
                  variantTitle: null,
                  customAttributes: [],
                  image: null,
                  product: { productType: "LED-Neon-Flex" },
                }],
              },
            }],
          },
        },
      });
    }

    assert.equal(url.origin, "https://supabase.test");
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") {
      if (url.searchParams.get("shopify_order_id") === "eq.987654444") return Response.json([]);
      if (url.searchParams.get("offer_number") === "eq.A/N 15222") return Response.json([existingRow]);
      if (url.searchParams.get("id") === `eq.${existingRow.id}`) return Response.json([existingRow]);
      return Response.json([]);
    }
    if (url.pathname.endsWith("/supplier_sales") && method === "PATCH") {
      salePatchCount += 1;
      const payload = JSON.parse(String(init?.body || "{}"));
      assert.equal(payload.assigned_supplier, "quentin");
      assert.equal(payload.assignment_status, "assigned");
      assert.equal(payload.shopify_tag_value, "Quentin (noch bezahlen)");
      assert.equal(payload.shopify_tag_sync_status, "synced");
      return Response.json([{ ...existingRow, ...payload }]);
    }
    if (url.pathname.endsWith("/supplier_sales") && method === "POST") {
      salePostCount += 1;
      return Response.json([existingRow]);
    }
    if (url.pathname.endsWith("/supplier_sale_items") && method === "DELETE") return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "POST") return Response.json([itemRow({ sale_id: existingRow.id })]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") return Response.json([itemRow({ sale_id: existingRow.id })]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "POST") return Response.json({});
    if (url.pathname.endsWith("/supplier_sale_events") && method === "GET") return Response.json([]);
    return Response.json([]);
  }, async () => {
    process.env.NEONTRIP_OFFERS_BASE_URL = "https://angebote.test";
    process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY = "internal-offers-key";
    process.env.SHOPIFY_ADMIN_API_ACCESS_TOKEN = "shopify-token";
    process.env.SHOPIFY_SHOP_DOMAIN = "galaxybuzzdk.myshopify.com";
    const result = await syncCompletedOffersFromOffersApp({ operatorName: "Ops" }, { limit: 25 });
    assert.equal(result.status, "synced", JSON.stringify(result));
    assert.equal(result.upserted, 1);
  });

  assert.equal(salePatchCount, 1);
  assert.equal(salePostCount, 0);
});

test("completed offers sync resolves old unlinked active offer sales by Shopify offer reference", async () => {
  let unlinkedRowsLookupCount = 0;
  let shopifySearchCount = 0;
  let shopifyNodeLookupCount = 0;
  let salePatchCount = 0;
  const existingRow = saleRow({
    id: "sale-old-unlinked-offer",
    sale_key: "offer:old-unlinked-offer",
    source: "neontrip-offers",
    shopify_order_id: null,
    shopify_order_name: null,
    offer_id: "old-unlinked-offer",
    offer_number: "A/N 14045",
    document_reference: "A-N-14045-EE79E7E5BC",
    customer_email: "denis.rybalchenko@haness.io",
    total_price: 580.72,
    assignment_status: "ready_to_assign",
    offer_snapshot: { offer: { acceptedAt: "2026-06-18T11:45:53Z" } },
    metadata: {
      shopify_link_guard: {
        code: "supplier_shopify_impossible_link",
        fingerprint: "stale-candidate",
        blocked: true,
      },
    },
    raw_shopify: {},
  });

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.origin === "https://angebote.test") return Response.json({ ok: true, sales: [], count: 0 });
    if (url.hostname === "galaxybuzzdk.myshopify.com") {
      const body = JSON.parse(String(init?.body || "{}"));
      if (String(body.query || "").includes("SupplierSalesRecentOrders")) {
        return Response.json({ data: { orders: { nodes: [] } } });
      }
      if (String(body.query || "").includes("SupplierSalesOrderLookup")) {
        shopifySearchCount += 1;
        return Response.json({
          data: {
            orders: { nodes: [] },
          },
        });
      }
      shopifyNodeLookupCount += 1;
      assert.equal(body.variables.id, "gid://shopify/Order/8302046970123");
      return Response.json({
        data: {
          node: {
            id: "gid://shopify/Order/8302046970123",
            name: "#NEONT4454",
            email: "denis.rybalchenko@harness.io",
            tags: ["Quentin (noch bezahlen)"],
            statusPageUrl: "https://galaxybuzzdk.myshopify.com/orders/8302046970123/status",
            createdAt: "2026-06-17T11:45:53Z",
            processedAt: "2026-06-17T11:46:00Z",
            displayFinancialStatus: "PAID",
            displayFulfillmentStatus: "FULFILLED",
            customAttributes: [{ key: "NEONTRIP Offer Number", value: "A/N 14045" }],
            totalPriceSet: { shopMoney: { amount: "580.72", currencyCode: "EUR" } },
            subtotalPriceSet: { shopMoney: { amount: "487.999", currencyCode: "EUR" } },
            customer: { firstName: "Denis", lastName: "Rybalchenko", email: "denis.rybalchenko@harness.io", phone: null },
            billingAddress: null,
            shippingAddress: null,
            lineItems: { nodes: [{ id: "gid://shopify/LineItem/4454", title: "LED Neon", quantity: 1, customAttributes: [], image: null, variant: { image: null }, product: { productType: "LED-Neon-Flex" } }] },
          },
        },
      });
    }

    assert.equal(url.origin, "https://supabase.test");
    if (url.pathname.endsWith("/shopify_orders") && method === "GET") {
      assert.equal(url.searchParams.get("match_text"), "ilike.*a-n-14045-ee79e7e5bc*");
      return Response.json([{
        shopify_order_id: "8302046970123",
        name: "#NEONT4454",
        email: "denis.rybalchenko@harness.io",
        kunde_email: "denis.rybalchenko@harness.io",
        total_price: "580.72",
        match_text: "angebot: a-n-14045-ee79e7e5bc",
        created_at: "2026-06-17T11:45:53Z",
      }]);
    }
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") {
      if (url.searchParams.get("assignment_status") === "not.in.(assigned,in_production,completed,canceled)" && url.searchParams.get("shopify_order_id") === "not.is.null") return Response.json([]);
      if (url.searchParams.get("assignment_status") === "not.in.(assigned,in_production,completed,canceled)" && url.searchParams.get("shopify_order_id") === "is.null") {
        unlinkedRowsLookupCount += 1;
        return Response.json([existingRow]);
      }
      if (url.searchParams.get("shopify_order_id") === "eq.8302046970123") return Response.json([]);
      if (url.searchParams.get("offer_number") === "eq.A/N 14045") return Response.json([existingRow]);
      if (url.searchParams.get("id") === `eq.${existingRow.id}`) {
        return Response.json([{
          ...existingRow,
          source: "shopify",
          shopify_order_id: "8302046970123",
          shopify_order_name: "#NEONT4454",
          shopify_payment_status: "paid",
          assignment_status: "completed",
          metadata: { payment_link: "https://galaxybuzzdk.myshopify.com/orders/8302046970123/status" },
        }]);
      }
      return Response.json([]);
    }
    if (url.pathname.endsWith("/supplier_sales") && method === "PATCH") {
      salePatchCount += 1;
      const payload = JSON.parse(String(init?.body || "{}"));
      assert.equal(payload.shopify_order_id, "8302046970123");
      assert.equal(payload.shopify_order_name, "#NEONT4454");
      assert.equal(payload.shopify_payment_status, "paid");
      assert.equal(payload.assignment_status, "completed");
      assert.equal(payload.metadata?.payment_link, "https://galaxybuzzdk.myshopify.com/orders/8302046970123/status");
      assert.equal(payload.metadata?.shopify_link_guard, undefined);
      return Response.json([{ ...existingRow, ...payload }]);
    }
    if (url.pathname.endsWith("/supplier_sale_items") && method === "DELETE") return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "POST") return Response.json([itemRow({ sale_id: existingRow.id })]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") return Response.json([itemRow({ sale_id: existingRow.id })]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "POST") return Response.json({});
    if (url.pathname.endsWith("/supplier_sale_events") && method === "GET") return Response.json([]);
    return Response.json([]);
  }, async () => {
    process.env.NEONTRIP_OFFERS_BASE_URL = "https://angebote.test";
    process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY = "internal-offers-key";
    process.env.SHOPIFY_ADMIN_API_ACCESS_TOKEN = "shopify-token";
    process.env.SHOPIFY_SHOP_DOMAIN = "galaxybuzzdk.myshopify.com";
    const result = await syncCompletedOffersFromOffersApp({ operatorName: "Ops" }, { limit: 20 });
    assert.equal(result.status, "synced", JSON.stringify(result));
    assert.equal(result.sources?.unlinkedActiveShopifyRows?.checked, 1);
    assert.equal(result.sources?.unlinkedActiveShopifyRows?.upserted, 1);
    assert.equal(result.sources?.unlinkedActiveShopifyRows?.watchdogAlertCount, 0);
    assert.deepEqual(result.watchdogAlerts, []);
  });

  assert.equal(unlinkedRowsLookupCount, 1);
  assert.equal(shopifySearchCount, 0);
  assert.equal(shopifyNodeLookupCount, 1);
  assert.equal(salePatchCount, 1);
});

test("completed offers sync emits one privacy-safe watchdog alert for an impossible historical Shopify link", async () => {
  let shopifySearchCount = 0;
  let guardPatchCount = 0;
  let itemWriteCount = 0;
  const originalRow = saleRow({
    id: "sale-impossible-shopify-link",
    sale_key: "offer:impossible-shopify-link",
    source: "neontrip-offers",
    shopify_order_id: null,
    shopify_order_name: null,
    offer_id: "offer-impossible-shopify-link",
    offer_number: "A/N 15245",
    document_reference: "A-N-15245-92945FC7DA",
    customer_email: "accepted-offer@example.test",
    total_price: 705.67,
    assignment_status: "ready_to_assign",
    offer_snapshot: { offer: { acceptedAt: "2026-08-28T11:29:39.541Z" } },
    metadata: {},
    raw_shopify: {},
  });
  let currentRow = originalRow;

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.origin === "https://angebote.test") return Response.json({ ok: true, sales: [], count: 0 });
    if (url.hostname === "galaxybuzzdk.myshopify.com") {
      const body = JSON.parse(String(init?.body || "{}"));
      if (String(body.query || "").includes("SupplierSalesRecentOrders")) {
        return Response.json({ data: { orders: { nodes: [] } } });
      }
      if (String(body.query || "").includes("SupplierSalesOrderLookup")) {
        shopifySearchCount += 1;
        const query = String(body.variables?.query || "");
        return Response.json({
          data: {
            orders: {
              nodes: query.includes("15245") && !query.includes("92945FC7DA")
                ? [{ id: "gid://shopify/Order/7000000000001", name: "#NEONT3951", email: "historical-order@example.test", tags: ["Saeid (schon bezahlt)"] }]
                : [],
            },
          },
        });
      }
      assert.equal(body.variables.id, "gid://shopify/Order/7000000000001");
      return Response.json({
        data: {
          node: {
            id: "gid://shopify/Order/7000000000001",
            name: "#NEONT3951",
            email: "historical-order@example.test",
            tags: ["Saeid (schon bezahlt)"],
            statusPageUrl: "https://galaxybuzzdk.myshopify.com/orders/7000000000001/status",
            createdAt: "2025-12-15T09:57:59Z",
            processedAt: "2025-12-15T09:58:00Z",
            displayFinancialStatus: "PAID",
            displayFulfillmentStatus: "FULFILLED",
            customAttributes: [],
            totalPriceSet: { shopMoney: { amount: "9103.50", currencyCode: "EUR" } },
            subtotalPriceSet: { shopMoney: { amount: "7649.999", currencyCode: "EUR" } },
            customer: { firstName: "Historical", lastName: "Order", email: "historical-order@example.test", phone: null },
            billingAddress: null,
            shippingAddress: null,
            lineItems: { nodes: [{ id: "gid://shopify/LineItem/3951", title: "LED Neon", quantity: 1, customAttributes: [], image: null, variant: { image: null }, product: { productType: "LED-Neon-Flex" } }] },
          },
        },
      });
    }

    assert.equal(url.origin, "https://supabase.test");
    if (url.pathname.endsWith("/shopify_orders") && method === "GET") return Response.json([]);
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") {
      if (url.searchParams.get("assignment_status") === "not.in.(assigned,in_production,completed,canceled)" && url.searchParams.get("shopify_order_id") === "not.is.null") return Response.json([]);
      if (url.searchParams.get("assignment_status") === "not.in.(assigned,in_production,completed,canceled)" && url.searchParams.get("shopify_order_id") === "is.null") {
        return Response.json([currentRow]);
      }
      if (url.searchParams.get("shopify_order_id") === "eq.7000000000001") return Response.json([]);
      if (url.searchParams.get("offer_number") === "eq.A/N 15245") return Response.json([currentRow]);
      if (url.searchParams.get("id") === `eq.${originalRow.id}`) return Response.json([currentRow]);
      return Response.json([]);
    }
    if (url.pathname.endsWith("/supplier_sales") && method === "PATCH") {
      const payload = JSON.parse(String(init?.body || "{}"));
      assert.equal(payload.shopify_order_id, undefined);
      assert.equal(payload.shopify_order_name, undefined);
      assert.equal(payload.total_price, undefined);
      assert.equal(payload.assignment_status, undefined);
      assert.equal(payload.metadata?.shopify_link_guard?.blocked, true);
      guardPatchCount += 1;
      currentRow = { ...currentRow, ...payload };
      return Response.json([currentRow]);
    }
    if (url.pathname.endsWith("/supplier_sale_items") && ["DELETE", "POST"].includes(method)) {
      itemWriteCount += 1;
      return Response.json([]);
    }
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") return Response.json([itemRow({ sale_id: originalRow.id })]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "POST") return Response.json({});
    if (url.pathname.endsWith("/supplier_sale_events") && method === "GET") return Response.json([]);
    return Response.json([]);
  }, async () => {
    process.env.NEONTRIP_OFFERS_BASE_URL = "https://angebote.test";
    process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY = "internal-offers-key";
    process.env.SHOPIFY_ADMIN_API_ACCESS_TOKEN = "shopify-token";
    process.env.SHOPIFY_SHOP_DOMAIN = "galaxybuzzdk.myshopify.com";

    const first = await syncCompletedOffersFromOffersApp({ operatorName: "Ops" }, { limit: 20 });
    assert.equal(first.status, "synced", JSON.stringify(first));
    assert.equal(first.sources?.unlinkedActiveShopifyRows?.upserted, 0);
    assert.equal(first.sources?.unlinkedActiveShopifyRows?.watchdogAlertCount, 1);
    assert.equal(first.watchdogAlerts.length, 1);
    assert.deepEqual(first.watchdogAlerts[0], {
      code: "supplier_shopify_impossible_link",
      severity: "critical",
      saleId: originalRow.id,
      offerId: originalRow.offer_id,
      offerNumber: "A/N 15245",
      documentReference: "A-N-15245-92945FC7DA",
      shopifyOrderId: "7000000000001",
      shopifyOrderName: "#NEONT3951",
      offerAcceptedAt: "2026-08-28T11:29:39.541Z",
      shopifyCreatedAt: "2025-12-15T09:57:59Z",
      offerTotal: 705.67,
      shopifyTotal: 9103.5,
      orderPredatesAcceptance: true,
      customerMismatch: true,
      totalMismatch: true,
    });
    assert.equal(JSON.stringify(first.watchdogAlerts).includes("@example.test"), false);
    assert.equal(currentRow.shopify_order_id, null);
    assert.equal(currentRow.total_price, 705.67);
    assert.equal(currentRow.assignment_status, "ready_to_assign");
    assert.equal((currentRow.metadata?.shopify_link_guard as { blocked?: boolean } | undefined)?.blocked, true);

    const replay = await syncCompletedOffersFromOffersApp({ operatorName: "Ops" }, { limit: 20 });
    assert.deepEqual(replay.watchdogAlerts, []);
    assert.equal(replay.sources?.unlinkedActiveShopifyRows?.watchdogAlertCount, 0);
    assert.equal(replay.sources?.unlinkedActiveShopifyRows?.upserted, 0);
  });

  assert.equal(shopifySearchCount, 4);
  assert.equal(guardPatchCount, 1);
  assert.equal(itemWriteCount, 0);
});

test("completed offers sync covers every active row with stable pages and preserves concurrent decisions", async (t) => {
  for (const scenario of ["complete", "conflict-and-missing", "budget", "broken-page", "page-error"] as const) {
    await t.test(scenario, async () => {
      const rows = Array.from({ length: 44 }, (_, i) => saleRow({
        id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
        sale_key: `shopify:order:${900000 + i}`,
        shopify_order_id: String(900000 + i), shopify_order_name: `#TEST${i}`,
        offer_id: null, offer_number: null, document_reference: null,
        trello_card_id: null, request_id: null, assigned_supplier: i < 2 ? "quentin" : null,
        assignment_status: i < 2 ? "assigned" : "ready_to_assign",
        shopify_tag_sync_status: i < 2 ? "failed" : "not_started",
        updated_at: `2026-11-30T10:00:${String(i).padStart(2, "0")}.000Z`,
        metadata: { production_preparation: { attemptId: "keep-preparation", status: "running" }, production_review_draft: { revision: 4, assignmentNote: "Keep my decision", approval: { confirmed: false } } },
      }));
      // These states must never become candidates, regardless of their timestamps.
      rows.push(...["canceled", "completed", "in_production"].map((status, i) => saleRow({
        id: `excluded-${i}`, assignment_status: status as SupplierSaleRow["assignment_status"],
      })));
      rows.push(saleRow({ id: "assigned-synced", assignment_status: "assigned", shopify_tag_sync_status: "synced" }));
      const state = new Map(rows.map(r => [r.id, structuredClone(r)]));
      const nodeReads: string[] = [];
      const patchIds: string[] = [];
      const deletedItems: string[] = [];
      const storedItems = new Map<string, Array<{ title: string; quantity: number }>>();
      let candidatePageReads = 0;
      let sawCandidateWrite = false;
      const realNow = Date.now;
      let fakeNow = realNow();
      if (scenario === "budget") Date.now = () => fakeNow;
      try {
        await withMockedAssignmentFetch(async (url, init) => {
          const method = String(init?.method || "GET").toUpperCase();
          if (url.origin === "https://angebote.test") return Response.json({ ok: true, sales: [] });
          if (url.hostname === "galaxybuzzdk.myshopify.com") {
            const body = JSON.parse(String(init?.body || "{}"));
            assert.doesNotMatch(body.query, /\bmutation\b/);
            if (body.query.includes("SupplierSalesRecentOrders")) return Response.json({ data: { orders: { nodes: [], pageInfo: { hasNextPage: false } } } });
            const index = Number(body.variables.id.split("/").at(-1)) - 900000;
            assert.ok(index >= 0 && index < 44);
            const row = rows[index];
            nodeReads.push(row.id);
            if (scenario === "conflict-and-missing" && index === 10) {
              const current = state.get(row.id)!;
              current.updated_at = "2026-12-01T11:00:00.000Z";
              current.metadata = { production_review_draft: { revision: 5, assignmentNote: "New human choice", approval: { confirmed: false } } };
            }
            if (scenario === "conflict-and-missing" && index === 11) return Response.json({ data: { node: null } });
            if (scenario === "budget" && nodeReads.length === 2) fakeNow += 2 * 60_000;
            return Response.json({ data: { node: {
              id: body.variables.id, name: row.shopify_order_name, email: "fixture@example.test",
              createdAt: "2026-11-01T10:00:00Z", displayFinancialStatus: "PAID", displayFulfillmentStatus: "UNFULFILLED",
              tags: index < 2 ? ["Quentin (noch bezahlen)"] : [],
              totalPriceSet: { shopMoney: { amount: "1190", currencyCode: "EUR" } },
              subtotalPriceSet: { shopMoney: { amount: "1000", currencyCode: "EUR" } },
              lineItems: { nodes: [{ id: `gid://shopify/LineItem/${index}`, title: `LED Neon ${index}`, quantity: 2, customAttributes: [], product: { productType: "LED-Neon-Flex" } }] },
            } } });
          }
          assert.equal(url.origin, "https://supabase.test", "no external write target is allowed");
          if (url.pathname.endsWith("/supplier_sales")) {
            if (method === "GET") {
              const status = url.searchParams.get("assignment_status");
              const shopify = url.searchParams.get("shopify_order_id");
              const id = url.searchParams.get("id");
              if (status && shopify === "not.is.null") {
                candidatePageReads += 1;
                if (scenario === "page-error" && candidatePageReads === 3) return Response.json({ error: "read failed" }, { status: 500 });
                assert.equal(sawCandidateWrite, false, "finish candidate enumeration before mutating rows");
                assert.equal(url.searchParams.get("order"), "id.asc");
                assert.equal(url.searchParams.get("offset"), null);
                assert.equal(url.searchParams.get("limit"), "20");
                let eligible = [...state.values()].filter(r => status === "eq.assigned"
                  ? r.assignment_status === "assigned" && r.shopify_tag_sync_status !== "synced"
                  : !["assigned", "in_production", "completed", "canceled"].includes(r.assignment_status));
                eligible.sort((a, b) => a.id.localeCompare(b.id));
                if (id && scenario !== "broken-page") eligible = eligible.filter(r => r.id > id.slice(3));
                // A server-side cap below the requested page size must not truncate the scan.
                return Response.json(eligible.slice(0, 7));
              }
              if (shopify === "is.null") return Response.json([]);
              if (shopify?.startsWith("eq.")) return Response.json([...state.values()].filter(r => r.shopify_order_id === shopify.slice(3)));
              if (id?.startsWith("eq.")) return Response.json([state.get(id.slice(3))].filter(Boolean));
              return Response.json([]);
            }
            assert.equal(method, "PATCH", "existing rows only; no new sales");
            sawCandidateWrite = true;
            const id = url.searchParams.get("id")!.slice(3);
            const current = state.get(id)!;
            patchIds.push(id);
            if (url.searchParams.get("updated_at") !== `eq.${current.updated_at}`) return Response.json([]);
            const payload = JSON.parse(String(init?.body));
            assert.deepEqual(payload.metadata.production_review_draft, current.metadata.production_review_draft);
            assert.deepEqual(payload.metadata.production_preparation, current.metadata.production_preparation);
            assert.equal(payload.assignment_status, current.assignment_status);
            assert.equal(payload.assigned_supplier, current.assigned_supplier);
            // Every write changes the ordering key that previously caused starvation.
            const next = { ...current, ...payload, updated_at: new Date(realNow() + patchIds.length * 1000).toISOString() };
            state.set(id, next);
            return Response.json([next]);
          }
          if (url.pathname.endsWith("/supplier_sale_items")) {
            if (method === "DELETE") {
              const id = url.searchParams.get("sale_id")!.slice(3);
              deletedItems.push(id);
              storedItems.delete(id);
              return Response.json([]);
            }
            if (method === "POST") {
              const items = JSON.parse(String(init?.body));
              storedItems.set(items[0].sale_id, items.map((i: { title: string; quantity: number }) => ({ title: i.title, quantity: i.quantity })));
              return Response.json(items.map((i: object, index: number) => ({ ...i, id: `item-${index}` })));
            }
            return Response.json([]);
          }
          if (url.pathname.endsWith("/supplier_sale_events")) return Response.json([]);
          assert.equal(method, "GET", "no assignment, task, or other write is allowed");
          return Response.json([]);
        }, async () => {
          process.env.NEONTRIP_OFFERS_BASE_URL = "https://angebote.test";
          process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY = "internal-offers-key";
          process.env.SHOPIFY_ADMIN_API_ACCESS_TOKEN = "shopify-token";
          process.env.SHOPIFY_SHOP_DOMAIN = "galaxybuzzdk.myshopify.com";
          const result = await syncCompletedOffersFromOffersApp({ operatorName: "Test" }, { limit: 20 });
          if (scenario === "broken-page" || scenario === "page-error") {
            assert.equal(result.status, "failed");
            assert.equal(result.sources?.activeShopifyRows?.truncated, true);
            assert.match(result.errors[0].error, scenario === "broken-page" ? /eindeutig/ : /Supabase Anfrage fehlgeschlagen/);
            assert.equal(nodeReads.length, 0);
            assert.equal(patchIds.length, 0);
            return;
          }
          assert.equal(result.sources?.activeShopifyRows?.candidates, 44);
          assert.equal(new Set(nodeReads).size, nodeReads.length);
          assert.ok(candidatePageReads > 4);
          if (scenario === "budget") {
            assert.equal(result.status, "partial");
            assert.equal(result.sources?.activeShopifyRows?.checked, 2);
            assert.equal(result.sources?.activeShopifyRows?.remaining, 42);
            assert.equal(result.sources?.activeShopifyRows?.truncated, true);
            assert.equal(storedItems.size, 2, "finish the in-flight write before stopping");
            assert.match(result.errors[0].error, /Zeitbudget/);
          } else {
            assert.equal(result.sources?.activeShopifyRows?.checked, 44);
            assert.equal(result.sources?.activeShopifyRows?.remaining, 0);
            assert.equal(result.sources?.activeShopifyRows?.truncated, false);
            const failures = scenario === "conflict-and-missing" ? 2 : 0;
            assert.equal(result.status, failures ? "partial" : "synced", JSON.stringify(result));
            assert.equal(result.sources?.activeShopifyRows?.failed, failures);
            assert.equal(result.sources?.activeShopifyRows?.upserted, 44 - failures);
            assert.equal(storedItems.size, 44 - failures);
            if (failures) {
              assert.equal(patchIds.filter(id => id === rows[10].id).length, 1, "never blindly retry a conflict");
              assert.equal(deletedItems.includes(rows[10].id), false);
              assert.equal(deletedItems.includes(rows[11].id), false);
              assert.equal((state.get(rows[10].id)!.metadata.production_review_draft as { revision: number }).revision, 5);
              assert.ok(result.errors.some(e => /nicht gefunden/.test(e.error)));
            }
          }
          for (const [id, items] of storedItems) {
            const index = rows.findIndex(r => r.id === id);
            assert.deepEqual(items, [{ title: `LED Neon ${index}`, quantity: 2 }]);
          }
          for (const original of rows.slice(44)) assert.deepEqual(state.get(original.id), original);
          assert.deepEqual(result.watchdogAlerts, []);
        });
      } finally {
        Date.now = realNow;
      }
    });
  }
});

test("completed offers sync reconciles existing active supplier rows against Shopify tags", async () => {
  let activeRowsLookupCount = 0;
  let activeRowsLookupLimit: string | null = null;
  let shopifyNodeLookupCount = 0;
  let salePatchCount = 0;
  const existingRow = saleRow({
    id: "sale-active-stale-tag",
    sale_key: "shopify:order:987654777",
    source: "shopify",
    shopify_order_id: "987654777",
    shopify_order_name: "#1277",
    assigned_supplier: "quentin",
    assignment_status: "assigned",
    shopify_tag_value: "Quentin (noch bezahlen)",
    shopify_tag_sync_status: "failed",
    raw_shopify: { tags: [] },
  });

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.origin === "https://angebote.test") return Response.json({ ok: true, sales: [], count: 0 });
    if (url.hostname === "galaxybuzzdk.myshopify.com") {
      const body = JSON.parse(String(init?.body || "{}"));
      if (String(body.query || "").includes("orders(")) {
        return Response.json({ data: { orders: { nodes: [] } } });
      }
      shopifyNodeLookupCount += 1;
      assert.equal(body.variables.id, "gid://shopify/Order/987654777");
      return Response.json({
        data: {
          node: {
            id: "gid://shopify/Order/987654777",
            name: "#1277",
            email: "tagged@example.com",
            tags: ["Quentin (noch zahlen)"],
            statusPageUrl: "https://galaxybuzzdk.myshopify.com/orders/status",
            createdAt: "2026-05-01T12:00:00Z",
            processedAt: "2026-05-01T12:01:00Z",
            displayFinancialStatus: "PAID",
            displayFulfillmentStatus: "UNFULFILLED",
            customAttributes: [],
            totalPriceSet: { shopMoney: { amount: "180.00", currencyCode: "EUR" } },
            subtotalPriceSet: { shopMoney: { amount: "151.26", currencyCode: "EUR" } },
            customer: { firstName: "Tagged", lastName: "Sale", email: "tagged@example.com", phone: null },
            billingAddress: null,
            shippingAddress: null,
            lineItems: { nodes: [{ id: "gid://shopify/LineItem/7", title: "LED Neon", quantity: 1, customAttributes: [], image: null, variant: { image: null }, product: { productType: "LED-Neon-Flex" } }] },
          },
        },
      });
    }

    assert.equal(url.origin, "https://supabase.test");
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") {
      if (
        url.searchParams.get("assignment_status") === "eq.assigned" &&
        url.searchParams.get("shopify_tag_sync_status") === "not.eq.synced" &&
        url.searchParams.get("shopify_order_id") === "not.is.null"
      ) {
        activeRowsLookupCount += 1;
        activeRowsLookupLimit = url.searchParams.get("limit");
        return Response.json(url.searchParams.has("id") ? [] : [existingRow]);
      }
      if (
        url.searchParams.get("assignment_status") === "not.in.(assigned,in_production,completed,canceled)" &&
        url.searchParams.get("shopify_order_id") === "not.is.null"
      ) return Response.json([]);
      if (
        url.searchParams.get("assignment_status") === "not.in.(assigned,in_production,completed,canceled)" &&
        url.searchParams.get("shopify_order_id") === "is.null"
      ) return Response.json([]);
      if (url.searchParams.get("shopify_order_id") === "eq.987654777") return Response.json([existingRow]);
      if (url.searchParams.get("id") === `eq.${existingRow.id}`) return Response.json([{ ...existingRow, assigned_supplier: "quentin", assignment_status: "assigned", shopify_tag_value: "Quentin (schon bezahlt)", shopify_tag_sync_status: "synced" }]);
      return Response.json([]);
    }
    if (url.pathname.endsWith("/supplier_sales") && method === "PATCH") {
      salePatchCount += 1;
      const payload = JSON.parse(String(init?.body || "{}"));
      assert.equal(payload.assigned_supplier, "quentin");
      assert.equal(payload.assignment_status, "assigned");
      assert.equal(payload.shopify_tag_sync_status, "synced");
      return Response.json([{ ...existingRow, ...payload }]);
    }
    if (url.pathname.endsWith("/supplier_sale_items") && method === "DELETE") return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "POST") return Response.json([itemRow({ sale_id: existingRow.id })]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") return Response.json([itemRow({ sale_id: existingRow.id })]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "POST") return Response.json({});
    if (url.pathname.endsWith("/supplier_sale_events") && method === "GET") return Response.json([]);
    return Response.json([]);
  }, async () => {
    process.env.NEONTRIP_OFFERS_BASE_URL = "https://angebote.test";
    process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY = "internal-offers-key";
    process.env.SHOPIFY_ADMIN_API_ACCESS_TOKEN = "shopify-token";
    process.env.SHOPIFY_SHOP_DOMAIN = "galaxybuzzdk.myshopify.com";
    const result = await syncCompletedOffersFromOffersApp({ operatorName: "Ops" }, { limit: 25 });
    assert.equal(result.status, "synced", JSON.stringify(result));
    assert.equal(result.sources?.activeShopifyRows?.checked, 1);
    assert.equal(result.sources?.activeShopifyRows?.upserted, 1);
  });

  assert.equal(activeRowsLookupCount, 2);
  assert.equal(activeRowsLookupLimit, "25");
  assert.equal(shopifyNodeLookupCount, 1);
  assert.equal(salePatchCount, 1);
});

test("supplier sales sync_shopify_supplier_tags accepts automation bearer access", async () => {
  let activeRowsLookupCount = 0;
  let shopifyNodeLookupCount = 0;
  let salePatchCount = 0;
  const existingRow = saleRow({
    id: "sale-route-active-stale-tag",
    sale_key: "shopify:order:987654778",
    source: "shopify",
    shopify_order_id: "987654778",
    shopify_order_name: "#1278",
    assigned_supplier: null,
    assignment_status: "ready_to_assign",
    shopify_tag_value: null,
    shopify_tag_sync_status: "not_started",
    raw_shopify: { tags: [] },
  });

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.hostname === "galaxybuzzdk.myshopify.com") {
      shopifyNodeLookupCount += 1;
      const body = JSON.parse(String(init?.body || "{}"));
      assert.equal(body.variables.id, "gid://shopify/Order/987654778");
      return Response.json({
        data: {
          node: {
            id: "gid://shopify/Order/987654778",
            name: "#1278",
            email: "tagged-route@example.com",
            tags: ["Quentin (noch bezahlen)"],
            statusPageUrl: "https://galaxybuzzdk.myshopify.com/orders/status",
            createdAt: "2026-05-01T12:00:00Z",
            processedAt: "2026-05-01T12:01:00Z",
            displayFinancialStatus: "PENDING",
            displayFulfillmentStatus: "UNFULFILLED",
            customAttributes: [],
            totalPriceSet: { shopMoney: { amount: "180.00", currencyCode: "EUR" } },
            subtotalPriceSet: { shopMoney: { amount: "151.26", currencyCode: "EUR" } },
            customer: { firstName: "Tagged", lastName: "Route", email: "tagged-route@example.com", phone: null },
            billingAddress: null,
            shippingAddress: null,
            lineItems: { nodes: [{ id: "gid://shopify/LineItem/8", title: "LED Neon", quantity: 1, customAttributes: [], image: null, variant: { image: null }, product: { productType: "LED-Neon-Flex" } }] },
          },
        },
      });
    }

    assert.equal(url.origin, "https://supabase.test");
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") {
      if (
        url.searchParams.get("assignment_status") === "not.in.(assigned,in_production,completed,canceled)" &&
        url.searchParams.get("shopify_order_id") === "not.is.null"
      ) {
        activeRowsLookupCount += 1;
        assert.equal(url.searchParams.get("limit"), "50");
        return Response.json([existingRow]);
      }
      if (
        url.searchParams.get("assignment_status") === "not.in.(assigned,in_production,completed,canceled)" &&
        url.searchParams.get("shopify_order_id") === "is.null"
      ) return Response.json([]);
      if (url.searchParams.get("shopify_order_id") === "eq.987654778") return Response.json([existingRow]);
      if (url.searchParams.get("id") === `eq.${existingRow.id}`) return Response.json([{ ...existingRow, assigned_supplier: "quentin", assignment_status: "assigned", shopify_tag_value: "Quentin (noch bezahlen)", shopify_tag_sync_status: "synced" }]);
      return Response.json([]);
    }
    if (url.pathname.endsWith("/supplier_sales") && method === "PATCH") {
      salePatchCount += 1;
      const payload = JSON.parse(String(init?.body || "{}"));
      assert.equal(payload.assigned_supplier, "quentin");
      assert.equal(payload.assignment_status, "assigned");
      assert.equal(payload.shopify_tag_value, "Quentin (noch bezahlen)");
      return Response.json([{ ...existingRow, ...payload }]);
    }
    if (url.pathname.endsWith("/supplier_sale_items") && method === "DELETE") return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "POST") return Response.json([itemRow({ sale_id: existingRow.id })]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") return Response.json([itemRow({ sale_id: existingRow.id })]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "POST") return Response.json({});
    if (url.pathname.endsWith("/supplier_sale_events") && method === "GET") return Response.json([]);
    return Response.json([]);
  }, async () => {
    process.env.SUPPLIER_SALES_AGENT_API_TOKEN = "stale-agent-key";
    process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY = "internal-offers-key";
    process.env.SHOPIFY_ADMIN_API_ACCESS_TOKEN = "shopify-token";
    process.env.SHOPIFY_SHOP_DOMAIN = "galaxybuzzdk.myshopify.com";
    const response = await supplierSalesPOST(new NextRequest("https://ops.neontrip.de/api/ops/supplier-sales", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer internal-offers-key",
      },
      body: JSON.stringify({ action: "sync_shopify_supplier_tags", limit: 50, operatorName: "n8n Shopify Supplier Tag Sync" }),
    }));
    const payload = await response.json();

    assert.equal(response.status, 200, JSON.stringify(payload));
    assert.equal(payload.ok, true);
    assert.equal(payload.shopifySupplierTagSync.status, "synced", JSON.stringify(payload.shopifySupplierTagSync));
    assert.equal(payload.shopifySupplierTagSync.checked, 1);
    assert.equal(payload.shopifySupplierTagSync.upserted, 1);
  });

  assert.equal(activeRowsLookupCount, 1);
  assert.equal(shopifyNodeLookupCount, 1);
  assert.equal(salePatchCount, 1);
});

test("Shopify tag sync removes a cancelled order and offer recovery keeps it removed", async () => {
  const cancelledAt = "2026-08-25T08:15:00Z";
  let salePatchCount = 0;
  let currentRow = saleRow({
    id: "sale-route-cancelled-order",
    sale_key: "shopify:order:987654779",
    source: "shopify",
    shopify_order_id: "987654779",
    shopify_order_name: "#1279",
    assigned_supplier: null,
    assignment_status: "ready_to_assign",
    payment_decision_status: "pending",
    shopify_payment_status: "pending",
    shopify_tag_value: null,
    shopify_tag_sync_status: "not_started",
    trello_card_id: null,
    request_id: null,
    raw_shopify: { tags: [] },
  });

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.hostname === "galaxybuzzdk.myshopify.com") {
      const body = JSON.parse(String(init?.body || "{}"));
      assert.match(String(body.query || ""), /\bcancelledAt\b/);
      assert.match(String(body.query || ""), /\bcancelReason\b/);
      assert.equal(body.variables.id, "gid://shopify/Order/987654779");
      return Response.json({
        data: {
          node: {
            id: "gid://shopify/Order/987654779",
            name: "#1279",
            cancelledAt,
            cancelReason: "CUSTOMER",
            displayFinancialStatus: "PENDING",
            lineItems: {
              nodes: [{
                id: "gid://shopify/LineItem/9",
                title: "LED Neon",
                quantity: 1,
              }],
            },
          },
        },
      });
    }

    assert.equal(url.origin, "https://supabase.test");
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") {
      if (url.searchParams.get("assignment_status") === "eq.assigned") return Response.json([]);
      if (
        url.searchParams.get("assignment_status") === "not.in.(assigned,in_production,completed,canceled)" &&
        url.searchParams.get("shopify_order_id") === "not.is.null"
      ) return Response.json([currentRow]);
      if (url.searchParams.get("shopify_order_id") === "eq.987654779") return Response.json([currentRow]);
      if (url.searchParams.get("offer_id") === `eq.${currentRow.offer_id}`) return Response.json([currentRow]);
      if (url.searchParams.get("id") === `eq.${currentRow.id}`) return Response.json([currentRow]);
      return Response.json([]);
    }
    if (url.pathname.endsWith("/supplier_sales") && method === "PATCH") {
      salePatchCount += 1;
      const patch = JSON.parse(String(init?.body || "{}"));
      assert.equal(patch.assignment_status, "canceled");
      assert.equal(patch.payment_decision_status, "canceled");
      assert.equal(patch.metadata?.shopify_cancelled_at, cancelledAt);
      assert.equal(patch.metadata?.shopify_cancel_reason, "CUSTOMER");
      currentRow = { ...currentRow, ...patch };
      return Response.json([currentRow]);
    }
    if (url.pathname.endsWith("/supplier_sale_items") && method === "DELETE") return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "POST") {
      return Response.json([itemRow({ sale_id: currentRow.id })]);
    }
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") {
      return Response.json([itemRow({ sale_id: currentRow.id })]);
    }
    if (url.pathname.endsWith("/supplier_sale_events")) return Response.json(method === "GET" ? [] : {});
    return Response.json([]);
  }, async () => {
    process.env.SHOPIFY_ADMIN_API_ACCESS_TOKEN = "shopify-token";
    process.env.SHOPIFY_SHOP_DOMAIN = "galaxybuzzdk.myshopify.com";
    const result = await syncSupplierSalesShopifyTags({ operatorName: "Ops" }, { limit: 50 });
    assert.equal(result.status, "synced", JSON.stringify(result));
    assert.equal(result.checked, 1);
    assert.equal(result.upserted, 1);

    const recoveredSale = await upsertSupplierSale({
      saleKey: currentRow.sale_key,
      source: "neontrip-offers",
      offerId: currentRow.offer_id,
      offerNumber: currentRow.offer_number,
      customerEmail: currentRow.customer_email,
      totalPrice: currentRow.total_price,
      metadata: { source_event: "offer.completed" },
      lineItems: [{ lineItemKey: "offer-line-1", title: "LED Neon", quantity: 1 }],
    });
    assert.equal(recoveredSale.assignmentStatus, "canceled");
    assert.equal(recoveredSale.paymentDecisionStatus, "canceled");
  });

  assert.equal(salePatchCount, 2);
  assert.equal(currentRow.assignment_status, "canceled");
});

test("supplier sale action sets Shopify no payment reminder tag", async () => {
  let shopifyTagCount = 0;
  let currentRow = saleRow({
    id: "sale-no-reminder",
    shopify_order_id: "987654555",
    shopify_order_name: "#1255",
    metadata: {},
  });

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.hostname === "galaxybuzzdk.myshopify.com") {
      shopifyTagCount += 1;
      const body = JSON.parse(String(init?.body || "{}"));
      assert.equal(body.variables.id, "gid://shopify/Order/987654555");
      assert.deepEqual(body.variables.tags, ["Keine Zahlungserinnerung n8n"]);
      return Response.json({ data: { tagsAdd: { node: { id: "gid://shopify/Order/987654555" }, userErrors: [] } } });
    }

    assert.equal(url.origin, "https://supabase.test");
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") return Response.json([currentRow]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") return Response.json([itemRow({ sale_id: currentRow.id })]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "GET") return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "POST") return Response.json({});
    if (url.pathname.endsWith("/supplier_sales") && method === "PATCH") {
      currentRow = { ...currentRow, ...JSON.parse(String(init?.body || "{}")) };
      return Response.json([currentRow]);
    }
    return Response.json([]);
  }, async () => {
    process.env.SHOPIFY_ADMIN_API_ACCESS_TOKEN = "shopify-token";
    process.env.SHOPIFY_SHOP_DOMAIN = "galaxybuzzdk.myshopify.com";
    const result = await applyNoPaymentReminderShopifyTag({ saleId: currentRow.id, operatorName: "Ops" });
    assert.equal(result.tag.status, "synced");
    assert.equal(result.tag.tagValue, "Keine Zahlungserinnerung n8n");
    assert.equal(result.sale.id, currentRow.id);
  });

  assert.equal(shopifyTagCount, 1);
});

test("supplier order confirmation PDF is generated from offer snapshot", async () => {
  const row = saleRow({
    id: "sale-order-confirmation",
    offer_number: "A/N 15333",
    document_reference: "A-N-15333-ABCDEF",
    customer_name: "Mia Muster",
    customer_company: "Muster GmbH",
    customer_email: "mia@muster.de",
    offer_snapshot: {
      acceptedAt: "2026-06-16T12:00:00.000Z",
      offer: {
        offerNumber: "A/N 15333",
        documentReference: "A-N-15333-ABCDEF",
        currency: "EUR",
      },
      customer: {
        signerName: "Mia Muster",
        email: "mia@muster.de",
        company: "Muster GmbH",
      },
      deliveryAddress: {
        company: "Muster GmbH",
        name: "Mia Muster",
        address1: "Musterstrasse 1",
        zip: "10115",
        city: "Berlin",
        country: "Deutschland",
      },
      billingAddress: {
        company: "Muster GmbH",
        name: "Mia Muster",
        address1: "Musterstrasse 1",
        zip: "10115",
        city: "Berlin",
        country: "Deutschland",
      },
      totals: {
        subtotalNet: 1000,
        vatAmount: 190,
        totalGross: 1190,
      },
      lineItems: [
        {
          id: "line-1",
          title: "LED Neon Logo",
          description: "Individuelle Fertigung laut freigegebenem Angebot.",
          quantity: 2,
          unitPriceNet: 500,
          lineNet: 1000,
        },
      ],
    },
  });

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    assert.equal(url.origin, "https://supabase.test");
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") return Response.json([row]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") return Response.json([itemRow({ sale_id: row.id })]);
    return Response.json([]);
  }, async () => {
    const pdf = await generateSupplierOrderConfirmationPdf(row.id);
    const text = Buffer.from(pdf.bytes).toString("utf8");
    assert.equal(pdf.fileName, "auftragsbestaetigung-A-N-15333-ABCDEF.pdf");
    assert.equal(text.startsWith("%PDF-1."), true);
    assert.equal(text.includes("/Type /Catalog"), true);
    assert.equal(text.includes("/BaseFont /Helvetica-Bold"), true);
    assert.equal(text.includes("/Subtype /Image"), true);
    assert.equal(text.includes("þÿ"), false);
    assert.ok(pdf.bytes.length > 1000);
  });
});

test("supplier sales route downloads order confirmation PDF", async () => {
  const row = saleRow({
    id: "sale-order-confirmation-route",
    document_reference: "A-N-15334-ABCDEF",
    offer_snapshot: {
      acceptedAt: "2026-06-16T12:00:00.000Z",
      totals: { subtotalNet: 1000, taxAmount: 190, totalGross: 1190 },
      lineItems: [{ title: "LED Neon Logo", quantity: 1, unitPrice: 1000 }],
    },
  });

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    assert.equal(url.origin, "https://supabase.test");
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") return Response.json([row]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") return Response.json([itemRow({ sale_id: row.id })]);
    return Response.json([]);
  }, async () => {
    const request = new NextRequest(`http://127.0.0.1:3100/api/ops/supplier-sales?action=order_confirmation_pdf&saleId=${row.id}`, {
      headers: { host: "127.0.0.1:3100" },
    });
    const response = await supplierSalesGET(request);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") || "", /^application\/pdf/);
    assert.match(response.headers.get("content-disposition") || "", /auftragsbestaetigung-A-N-15334-ABCDEF\.pdf/);
    const bytes = new Uint8Array(await response.arrayBuffer());
    assert.match(Buffer.from(bytes).toString("utf8", 0, 8), /^%PDF-1\./);

    const snapshotRequest = new NextRequest(`http://127.0.0.1:3100/api/ops/supplier-sales?action=snapshot_pdf&saleId=${row.id}`, {
      headers: { host: "127.0.0.1:3100" },
    });
    const snapshotResponse = await supplierSalesGET(snapshotRequest);
    assert.equal(snapshotResponse.status, 200);
    assert.match(snapshotResponse.headers.get("content-type") || "", /^application\/pdf/);
  });
});

for (const scenario of ["normal", "conflict-once", "conflicts-exhausted", "event-unconfirmed", "event-and-metadata-unconfirmed"] as const) test(`supplier confirmation persists receipt without resending: ${scenario}`, async () => {
  let currentRow = saleRow({
    id: "sale-order-confirmation-email",
    document_reference: "A-N-15335-ABCDEF",
    customer_name: "Mia Muster",
    customer_email: "mia@muster.de",
    offer_snapshot: {
      acceptedAt: "2026-06-16T12:00:00.000Z",
      totals: { subtotalNet: 1000, vatAmount: 190, totalGross: 1190 },
      lineItems: [{ title: "LED Neon Logo", quantity: 1, unitPriceNet: 1000, lineNet: 1000 }],
    },
  });
  let webhookCount = 0;
  let eventCount = 0, metadataWrites = 0;
  const events = new Map<string, Record<string, unknown>>();
  const persistentConflict = scenario === "conflicts-exhausted" || scenario === "event-and-metadata-unconfirmed";
  const unconfirmedEvent = scenario === "event-unconfirmed" || scenario === "event-and-metadata-unconfirmed";
  let patchedMetadata: Record<string, unknown> | null = null;

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.origin === "https://order-confirmation.test") {
      webhookCount += 1;
      const body = JSON.parse(String(init?.body || "{}"));
      assert.equal(body.kind, "supplier_order_confirmation");
      assert.equal(body.recipientEmail, "mia@muster.de");
      assert.equal(body.subject, "Auftragsbestätigung A-N-15335-ABCDEF");
      assert.equal(body.signature, "fabienne_neontrip");
      assert.equal(body.attachment.filename, "auftragsbestaetigung-A-N-15335-ABCDEF.pdf");
      assert.match(Buffer.from(body.attachment.contentBase64, "base64").toString("utf8", 0, 8), /^%PDF-1\./);
      return Response.json({ messageId: "outlook-message-1" });
    }

    assert.equal(url.origin, "https://supabase.test");
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") return Response.json([currentRow]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") return Response.json([itemRow({ sale_id: currentRow.id })]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "GET") return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "POST") {
      eventCount += 1;
      assert.equal(url.searchParams.get("on_conflict"), "idempotency_key");
      assert.equal(url.searchParams.get("select"), "id");
      assert.equal(new Headers(init?.headers).get("Prefer"), "resolution=ignore-duplicates,return=representation");
      const event = JSON.parse(String(init?.body));
      if (events.has(event.idempotency_key)) return Response.json([]);
      if (unconfirmedEvent && event.idempotency_key.endsWith(":result")) return Response.json({});
      events.set(event.idempotency_key, event.payload);
      return Response.json([{ id: "new-audit-event" }]);
    }
    if (url.pathname.endsWith("/supplier_sales") && method === "PATCH") {
      metadataWrites++;
      assert.equal(eventCount, 2, "record the result before projecting it onto the sale");
      if (persistentConflict || (scenario === "conflict-once" && metadataWrites === 1)) {
        currentRow = { ...currentRow, updated_at: new Date(Date.parse(currentRow.updated_at) + 1000).toISOString(),
          metadata: { ...currentRow.metadata, production_preparation: { attemptId: "concurrent" }, production_review_draft: { revision: 4 }, unrelated_note: "Keep this" } };
      }
      if (url.searchParams.get("updated_at") !== "eq." + currentRow.updated_at) return Response.json([]);
      const patch = JSON.parse(String(init?.body || "{}"));
      patchedMetadata = patch.metadata;
      currentRow = { ...currentRow, ...patch };
      return Response.json([currentRow]);
    }
    return Response.json([]);
  }, async () => {
    process.env.SUPPLIER_ORDER_CONFIRMATION_WEBHOOK_URL = "https://order-confirmation.test/send";
    const input = { saleId: currentRow.id, operatorName: "Fabienne", idempotencyKey: "fixture-confirmation" };
    if (persistentConflict) {
      await assert.rejects(sendSupplierOrderConfirmationEmail(input), unconfirmedEvent ? /nicht sicher gespeichert/ : /wurde protokolliert/);
      assert.equal(metadataWrites, 3);
      assert.equal(currentRow.metadata.order_confirmation_email, undefined);
    } else {
      const result = await sendSupplierOrderConfirmationEmail(input);
      assert.equal(result.status, "sent");
      assert.equal(result.providerMessageId, "outlook-message-1");
      assert.equal(result.recipientEmail, "mia@muster.de");
      assert.equal(result.sale.orderConfirmationEmail?.status, "sent");
      assert.equal(metadataWrites, scenario === "conflict-once" ? 2 : 1);
      assert.ok(patchedMetadata);
    }
    if (scenario === "conflict-once" || persistentConflict) {
      assert.deepEqual(currentRow.metadata.production_preparation, { attemptId: "concurrent" });
      assert.deepEqual(currentRow.metadata.production_review_draft, { revision: 4 });
      assert.equal(currentRow.metadata.unrelated_note, "Keep this");
    }
    assert.equal(eventCount, 2);
    if (unconfirmedEvent) assert.equal(events.has("fixture-confirmation:result"), false);
    else assert.equal(events.get("fixture-confirmation:result")?.provider_message_id, "outlook-message-1");
    // Even an ambiguous display update cannot authorize another provider call.
    await sendSupplierOrderConfirmationEmail(input);
    assert.equal(webhookCount, 1);
  });
});

for (const reservation of [
  { name: "duplicate", body: [], status: 201 },
  { name: "unknown insert result", body: {}, status: 201 },
  { name: "database failure", body: { code: "23514" }, status: 400 },
]) test(`supplier order confirmation email ${reservation.name} does not resend webhook`, async () => {
  const row = saleRow({
    id: "sale-order-confirmation-duplicate",
    document_reference: "A-N-15336-ABCDEF",
    customer_email: "mia@muster.de",
    metadata: {
      order_confirmation_email: {
        status: "sent",
        recipient_email: "mia@muster.de",
        requested_at: "2026-06-16T12:00:00.000Z",
        sent_at: "2026-06-16T12:00:01.000Z",
        provider_message_id: "existing-message",
      },
    },
    offer_snapshot: {
      totals: { subtotalNet: 1000, vatAmount: 190, totalGross: 1190 },
      lineItems: [{ title: "LED Neon Logo", quantity: 1, unitPriceNet: 1000, lineNet: 1000 }],
    },
  });
  let webhookCount = 0;
  let reservationCount = 0;
  let patchCount = 0;

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.origin === "https://order-confirmation.test") {
      webhookCount += 1;
      return Response.json({ messageId: "should-not-send" });
    }

    assert.equal(url.origin, "https://supabase.test");
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") return Response.json([row]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "GET") return Response.json([itemRow({ sale_id: row.id })]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "GET") return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "POST") {
      reservationCount += 1;
      assert.equal(url.searchParams.get("on_conflict"), "idempotency_key");
      return Response.json(reservation.body, { status: reservation.status });
    }
    if (url.pathname.endsWith("/supplier_sales") && method === "PATCH") {
      patchCount += 1;
      return Response.json([row]);
    }
    return Response.json([]);
  }, async () => {
    process.env.SUPPLIER_ORDER_CONFIRMATION_WEBHOOK_URL = "https://order-confirmation.test/send";
    const result = await sendSupplierOrderConfirmationEmail({ saleId: row.id, operatorName: "Fabienne" });

    assert.equal(result.status, "sent");
    assert.equal(result.providerMessageId, "existing-message");
  });

  assert.equal(reservationCount, 1);
  assert.equal(webhookCount, 0);
  assert.equal(patchCount, 0);
});

test("supplier sales live check compares latest completed offers with vergabe rows without PII", async () => {
  const latestRow = saleRow({
    id: "sale-live-1",
    sale_key: "offer:offer-live-1:supplier-sales:v1",
    source: "offers",
    shopify_order_id: null,
    shopify_order_name: "#2001",
    offer_id: "offer-live-1",
    offer_number: "A-2001",
    document_reference: "AN-2001",
    created_at: "2026-06-16T12:35:00.000Z",
    updated_at: "2026-06-16T12:35:00.000Z",
  });

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.origin === "https://angebote.test") {
      return Response.json({
        ok: true,
        sales: [
          {
            offerId: "offer-live-1",
            offerNumber: "A-2001",
            documentReference: "AN-2001",
            status: "COMPLETED",
            acceptedAt: "2026-06-16T12:30:00.000Z",
            updatedAt: "2026-06-16T12:31:00.000Z",
            payload: { customerEmail: "secret@example.com" },
          },
          {
            offerId: "offer-live-2",
            offerNumber: "A-2002",
            documentReference: "AN-2002",
            status: "COMPLETED",
            acceptedAt: "2026-06-16T12:20:00.000Z",
            updatedAt: "2026-06-16T12:21:00.000Z",
            payload: { customerEmail: "missing@example.com" },
          },
        ],
      });
    }
    assert.equal(url.origin, "https://supabase.test");
    assert.equal(method, "GET");
    if (url.pathname.endsWith("/supplier_sales") && url.searchParams.get("offer_id")?.includes("offer-live")) {
      return Response.json([latestRow]);
    }
    if (url.pathname.endsWith("/supplier_sales")) {
      return Response.json([latestRow]);
    }
    return Response.json([]);
  }, async () => {
    process.env.NEONTRIP_OFFERS_BASE_URL = "https://angebote.test";
    process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY = "internal-offers-key";
    const result = await runSupplierSalesLiveCheck({ limit: 10 });
    assert.equal(result.status, "warning");
    assert.equal(result.offersFeed.checked, 2);
    assert.equal(result.latestCompletedOffers[0]?.inVergabe, true);
    assert.equal(result.latestCompletedOffers[1]?.inVergabe, false);
    assert.deepEqual(result.missingOfferIds, ["offer-live-2"]);
    assert.equal(result.sortCheck.latestCompletedOfferInTopVergabe, true);
    assert.equal(JSON.stringify(result).includes("secret@example.com"), false);
    assert.equal(JSON.stringify(result).includes("missing@example.com"), false);
  });
});

test("supplier sales sync_completed_offers accepts automation bearer access", async () => {
  let offersFeedCount = 0;
  let salePostCount = 0;
  const importedRow = saleRow({
    id: "sale-route-completed-offer",
    sale_key: "offer:offer-route-completed-1",
    source: "neontrip-offers",
    shopify_order_id: null,
    shopify_order_name: null,
    offer_id: "offer-route-completed-1",
    offer_number: "A/N 15100",
    document_reference: "A-N-15100",
    customer_name: "Max Muster",
    customer_email: "max@example.com",
    total_price: 1190,
    assignment_status: "ready_to_assign",
  });

  await withMockedAssignmentFetch(async (url, init) => {
    const method = String(init?.method || "GET").toUpperCase();
    if (url.origin === "https://angebote.test") {
      offersFeedCount += 1;
      return Response.json({
        ok: true,
        sales: [{
          offerId: "offer-route-completed-1",
          payload: {
            source: "neontrip-offers",
            event: "offer.completed",
            idempotencyKey: "offer:offer-route-completed-1:supplier-sales:v1",
            offer: {
              id: "offer-route-completed-1",
              offerNumber: "A/N 15100",
              documentReference: "A-N-15100",
              publicUrl: "https://angebote.test/offer/public-token",
              finalPdfUrl: "https://angebote.test/offer/public-token/pdf",
              currency: "EUR",
              acceptedAt: "2026-06-16T09:00:00.000Z",
              signedAt: "2026-06-16T09:00:00.000Z",
            },
            customer: {
              firstName: "Max",
              lastName: "Muster",
              email: "max@example.com",
            },
            billingAddress: { name: "Max Muster" },
            deliveryAddress: { name: "Max Muster" },
            totals: { subtotalNet: 1000, vatAmount: 190, totalGross: 1190, vatRate: 19 },
            lineItems: [{
              id: "line-1",
              section: "LED-Neon-Flex",
              title: "LED Neon Logo",
              quantity: 1,
              lineNet: 1000,
              lineGross: 1190,
            }],
          },
        }],
      });
    }

    assert.equal(url.origin, "https://supabase.test");
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") {
      if (url.searchParams.get("id") === `eq.${importedRow.id}`) return Response.json([importedRow]);
      return Response.json([]);
    }
    if (url.pathname.endsWith("/supplier_sales") && method === "POST") {
      salePostCount += 1;
      return Response.json([importedRow]);
    }
    if (url.pathname.endsWith("/supplier_sales") && method === "PATCH") {
      return Response.json([importedRow]);
    }
    if (url.pathname.endsWith("/supplier_sale_items") && method === "DELETE") return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_items") && method === "POST") return Response.json([itemRow({ sale_id: importedRow.id })]);
    if (url.pathname.endsWith("/supplier_sale_events") && method === "POST") return Response.json({});
    if (url.pathname.endsWith("/ops_tasks") && method === "GET") return Response.json([]);
    if (url.pathname.endsWith("/ops_tasks") && method === "POST") return Response.json([]);
    return Response.json([]);
  }, async () => {
    process.env.NEONTRIP_OFFERS_BASE_URL = "https://angebote.test";
    process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY = "internal-offers-key";
    const response = await supplierSalesPOST(new NextRequest("https://ops.neontrip.de/api/ops/supplier-sales", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer internal-offers-key",
      },
      body: JSON.stringify({ action: "sync_completed_offers", limit: 20, operatorName: "Automation" }),
    }));
    const payload = await response.json();

    assert.equal(response.status, 200, JSON.stringify(payload));
    assert.equal(payload.ok, true);
    assert.equal(payload.completedOffersSync.status, "synced", JSON.stringify(payload.completedOffersSync));
    assert.equal(payload.completedOffersSync.upserted, 1);
  });

  assert.equal(offersFeedCount, 1);
  assert.equal(salePostCount, 1);
});

test("supplier sales route rejects stale signed automation requests", async () => {
  await withMockedAssignmentFetch(async () => {
    assert.fail("stale signed request must not reach downstream systems");
  }, async () => {
    process.env.SUPPLIER_SALES_WEBHOOK_SECRET = "supplier-secret";
    const body = JSON.stringify({ action: "sync_completed_offers", limit: 20, operatorName: "Automation" });
    const timestamp = String(Math.floor((Date.now() - 20 * 60 * 1000) / 1000));
    const signature = "sha256=" + createHmac("sha256", "supplier-secret").update(`${timestamp}.${body}`).digest("hex");
    const response = await supplierSalesPOST(new NextRequest("https://ops.neontrip.de/api/ops/supplier-sales", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-neontrip-timestamp": timestamp,
        "x-neontrip-signature": signature,
      },
      body,
    }));
    const payload = await response.json();

    assert.equal(response.status, 401, JSON.stringify(payload));
    assert.equal(payload.error, "unauthorized");
  });
});

test("supplier sales live diagnosis requires an ops session", async () => {
  await withMockedAssignmentFetch(async () => {
    assert.fail("unauthorized live diagnosis must not reach downstream systems");
  }, async () => {
    process.env.OPS_CLOUDFLARE_ACCESS_ISSUER = "https://neontrip.cloudflareaccess.com";
    process.env.OPS_CLOUDFLARE_ACCESS_AUD = "supplier-sales-aud";
    process.env.OPS_REQUIRE_CLOUDFLARE_ACCESS = "true";
    const response = await supplierSalesPOST(new NextRequest("https://ops.neontrip.de/api/ops/supplier-sales", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "diagnose_sales_flow", limit: 10, operatorName: "Automation" }),
    }));
    const payload = await response.json();

    assert.equal(response.status, 401, JSON.stringify(payload));
    assert.equal(payload.error, "unauthorized");
  });
});

test("supplier sales route does not expose raw Supabase details to clients", async () => {
  const originalFetch = globalThis.fetch;
  const originalEnv = {
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
  };
  const originalConsoleError = console.error;
  process.env.SUPABASE_URL = "https://supabase.example.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test";
  console.error = (() => undefined) as typeof console.error;
  globalThis.fetch = (async () =>
    new Response("raw supplier sales database detail", {
      status: 500,
      headers: { "Content-Type": "text/plain" },
    })) as typeof fetch;

  try {
    const response = await supplierSalesGET(new NextRequest("http://127.0.0.1:3100/api/ops/supplier-sales", {
      headers: { host: "127.0.0.1:3100" },
    }));
    const payload = await response.json();

    assert.equal(response.status, 500);
    assert.equal(payload.ok, false);
    assert.equal(payload.error, "Supabase Anfrage fehlgeschlagen.");
    assert.equal("details" in payload, false);
  } finally {
    globalThis.fetch = originalFetch;
    console.error = originalConsoleError;
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("supplier sales diagnostics expose missing and configured production links", () => {
  const keys = [
    "SUPPLIER_SALES_AGENT_API_TOKEN",
    "QUOTE_INTERNAL_API_TOKEN",
    "OPS_INTERNAL_API_KEY",
    "NEONTRIP_OFFERS_INTERNAL_API_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "SUPPLIER_SALES_WEBHOOK_SECRET",
    "SHOPIFY_SALE_WEBHOOK_SECRET",
    "SHOPIFY_ADMIN_API_ACCESS_TOKEN",
    "SHOPIFY_ADMIN_TOKEN",
    "SHOPIFY_ADMIN_API_TOKEN",
    "SHOPIFY_ACCESS_TOKEN",
    "SHOPIFY_SHOP_DOMAIN",
    "SHOPIFY_STORE_DOMAIN",
    "SHOPIFY_SHOP",
    "SUPPLIER_TAG_QUENTIN",
    "SUPPLIER_TAG_SAID",
    "SUPPLIER_TAG_SPECIAL",
    "TRELLO_API_KEY",
    "TRELLO_TOKEN",
    "SUPPLIER_TRELLO_PROJECTION_ENABLED",
    "SUPPLIER_TRELLO_QUENTIN_LIST_ID",
    "SUPPLIER_TRELLO_SAID_LIST_ID",
    "SUPPLIER_TRELLO_SPECIAL_LIST_ID",
    "SUPPLIER_PAYMENT_REMINDER_WEBHOOK_URL",
  ];
  const previous = new Map(keys.map((key) => [key, process.env[key]]));

  try {
    for (const key of keys) delete process.env[key];
    const missing = buildSupplierSalesDiagnostics();
    assert.equal(missing.ready, false);
    assert.ok(missing.missing.includes("incoming_sales_auth"));
    assert.ok(missing.missing.includes("completed_offers_pull"));
    assert.ok(missing.missing.includes("shopify_admin_api"));
    assert.equal(missing.items.find((item) => item.key === "shopify_supplier_tags")?.status, "warning");
    assert.equal(missing.missing.includes("shopify_supplier_tags"), false);
    assert.ok(missing.missing.includes("trello_api_key"));

    process.env.SUPPLIER_SALES_AGENT_API_TOKEN = "agent";
    process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY = "internal-offers-key".repeat(2);
    process.env.SHOPIFY_ADMIN_API_ACCESS_TOKEN = "shopify";
    process.env.SUPPLIER_TAG_QUENTIN = "Quentin (noch bezahlen)";
    process.env.SUPPLIER_TAG_SAID = "Saeid (schon bezahlt)";
    process.env.TRELLO_API_KEY = "trello-key";
    process.env.TRELLO_TOKEN = "trello-token";

    const ready = buildSupplierSalesDiagnostics();
    assert.equal(ready.ready, true);
    assert.equal(ready.items.find((item) => item.key === "incoming_sales_auth")?.status, "ok");
    assert.equal(ready.items.find((item) => item.key === "completed_offers_pull")?.status, "ok");
    assert.equal(ready.items.find((item) => item.key === "shopify_admin_api")?.status, "ok");
    assert.equal(ready.items.find((item) => item.key === "shopify_supplier_tags")?.status, "ok");
    assert.equal(ready.items.find((item) => item.key === "trello_api_key")?.status, "ok");
    assert.equal(ready.items.find((item) => item.key === "supplier_trello_projection")?.status, "ok");
  } finally {
    for (const key of keys) {
      const value = previous.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("supplier sales diagnostics accept internal key alias for incoming sales auth", () => {
  const keys = [
    "SUPPLIER_SALES_AGENT_API_TOKEN",
    "QUOTE_INTERNAL_API_TOKEN",
    "OPS_INTERNAL_API_KEY",
    "NEONTRIP_OFFERS_INTERNAL_API_KEY",
    "SUPPLIER_SALES_WEBHOOK_SECRET",
    "SHOPIFY_SALE_WEBHOOK_SECRET",
  ];
  const previous = new Map(keys.map((key) => [key, process.env[key]]));

  try {
    for (const key of keys) delete process.env[key];
    process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY = "internal-offers-key".repeat(2);

    const diagnostics = buildSupplierSalesDiagnostics();
    assert.equal(diagnostics.items.find((item) => item.key === "incoming_sales_auth")?.status, "ok");
    assert.equal(diagnostics.missing.includes("incoming_sales_auth"), false);
    assert.equal(diagnostics.items.find((item) => item.key === "completed_offers_pull")?.status, "ok");
    assert.equal(diagnostics.missing.includes("completed_offers_pull"), false);
  } finally {
    for (const key of keys) {
      const value = previous.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("sales search and supplier filters reach older matches before paging and count every matching active row", async () => {
  const rows = Array.from({ length: 2403 }, (_, index) => saleRow({
    id: `sale-page-${String(index).padStart(4, "0")}`, customer_name: index < 2200 ? "Other" : "needle", recommended_supplier: index < 2200 ? "said" : "quentin",
  }));
  await withMockedAssignmentFetch((url, init) => {
    assert.equal(init?.method || "GET", "GET");
    if (!url.pathname.endsWith("/supplier_sales")) return Response.json([]);
    const filter = url.searchParams.get("and") || "";
    assert.match(filter, /assigned_supplier\.eq\.quentin/);
    assert.match(filter, /customer_name\.ilike/);
    assert.match(filter, /needle/);
    const filtered = rows.filter((row) => row.customer_name === "needle");
    const offset = Number(url.searchParams.get("offset") || 0);
    return Response.json(filtered.slice(offset, offset + Number(url.searchParams.get("limit"))));
  }, async () => {
    const board = await listSupplierSalesBoard({ scope: "active", query: "needle", supplier: "quentin", limit: 2, offset: 200 });
    assert.deepEqual(board.items.map((item) => item.id), ["sale-page-2400", "sale-page-2401"]);
    assert.equal(board.counts.total, 203);
    assert.equal(board.pagination?.total, 203);
    assert.equal(board.pagination?.nextOffset, 202);
  });
});

test("sales active urgency pages cross the old 500-row boundary without counting only the first 2000", async () => {
  const rows = Array.from({ length: 2103 }, (_, index) => saleRow({
    id: `sale-rush-${String(index).padStart(4, "0")}`, product_summary: "Express Rush Order",
    raw_shopify: index < 2100 ? { tags: ["Quentin (schon bezahlt)"] } : {},
  }));
  await withMockedAssignmentFetch((url) => {
    if (!url.pathname.endsWith("/supplier_sales")) return Response.json([]);
    const offset = Number(url.searchParams.get("offset") || 0);
    // Simulate a database cap smaller than the requested batch: a short page is not EOF.
    const limit = Math.min(100, Number(url.searchParams.get("limit")));
    return Response.json(rows.slice(offset, offset + limit));
  }, async () => {
    const board = await listSupplierSalesBoard({ scope: "active", urgency: "rush", limit: 1, offset: 1 });
    assert.deepEqual(board.items.map((item) => item.id), ["sale-rush-2101"]);
    assert.equal(board.counts.total, 2103);
    assert.equal(board.pagination?.total, 3);
    assert.equal(board.pagination?.nextOffset, 2);
  });
});

test("sales applies the business priority and recency order before splitting pages", async () => {
  const rows = [
    saleRow({ id: "recent-update-old-sale", created_at: "2026-01-01T00:00:00Z", updated_at: "2026-10-29T00:00:00Z" }),
    saleRow({ id: "recent-sale", created_at: "2026-10-20T00:00:00Z", updated_at: "2026-10-20T00:00:00Z" }),
  ];
  await withMockedAssignmentFetch((url) => {
    if (!url.pathname.endsWith("/supplier_sales")) return Response.json([]);
    const offset = Number(url.searchParams.get("offset") || 0);
    return Response.json(rows.slice(offset, offset + Number(url.searchParams.get("limit"))));
  }, async () => {
    const first = await listSupplierSalesBoard({ scope: "active", limit: 1 });
    const second = await listSupplierSalesBoard({ scope: "active", limit: 1, offset: 1 });
    assert.deepEqual([...first.items, ...second.items].map((item) => item.id), ["recent-sale", "recent-update-old-sale"]);
  });
});

test("sales loads complete item details and latest events beyond the old global child cap", async () => {
  await withMockedAssignmentFetch((url) => {
    const offset = Number(url.searchParams.get("offset") || 0);
    const limit = Number(url.searchParams.get("limit"));
    if (url.pathname.endsWith("/supplier_sales")) return Response.json(offset ? [] : [saleRow({ id: "parent" }), saleRow({ id: "second" })]);
    if (url.pathname.endsWith("/supplier_sale_items")) {
      assert.equal(url.searchParams.get("sale_id"), "in.(parent,second)");
      return Response.json(Array.from({ length: Math.max(0, Math.min(limit, 1003 - offset)) }, (_, i) => itemRow({ id: `item-${offset+i}`, sale_id: "parent" })));
    }
    if (url.pathname.endsWith("/supplier_sale_events")) {
      assert.equal(url.searchParams.get("sale_id"), "in.(parent,second)");
      return Response.json(Array.from({ length: Math.max(0, Math.min(limit, 1003 - offset)) }, (_, i) => ({ id: `event-${offset+i}`, sale_id: offset+i === 1002 ? "second" : "parent", event_type: "test_event", actor: "test", idempotency_key: `test-${offset+i}`, payload: {}, created_at: offset+i === 1002 ? "2026-01-01T00:00:00Z" : "2026-10-01T00:00:00Z" })));
    }
    return Response.json([]);
  }, async () => {
    const board = await listSupplierSalesBoard({ limit: 2 });
    assert.equal(board.items[0].items.length, 1003);
    assert.equal(board.items[1].latestEvent?.id, "event-1002");
  });
});

test("sales paid-history enrichment shares the scan deadline and aborts without a partial board", async () => {
  const originalTimeout = AbortSignal.timeout;
  const controller = new AbortController();
  AbortSignal.timeout = () => controller.signal;
  const unpaid = saleRow({ shopify_payment_status: "pending", payment_decision_status: "pending", assignment_status: "payment_open" });
  let historyRead = false;
  try {
    await withMockedAssignmentFetch((url, init) => {
      if (url.pathname.endsWith("/supplier_sales") && !url.searchParams.has("customer_email") && !url.searchParams.has("or")) {
        return Response.json(Number(url.searchParams.get("offset") || 0) ? [] : [unpaid]);
      }
      if (url.pathname.endsWith("/supplier_sales") && url.searchParams.has("customer_email")) {
        historyRead = true;
        assert.equal(init?.signal, controller.signal, "history must receive the same deadline signal");
        controller.abort(new DOMException("test deadline", "TimeoutError"));
        return Response.json([]);
      }
      return Response.json([]);
    }, async () => {
      await assert.rejects(() => listSupplierSalesBoard({ scope: "active", limit: 1 }), (error: Error) => error.name === "TimeoutError");
    });
    assert.equal(historyRead, true);
  } finally { AbortSignal.timeout = originalTimeout; }
});

test("supplier order confirmation uses current billing case for either Shopify ID format", async () => {
  const row = saleRow({ shopify_order_id: "gid://shopify/Order/42", offer_snapshot: {} });
  const billing:any = {shopify_order_name:"#NEONT42",customer:{},billing_address:{name:"Aktuelle Adresse"},delivery_address:{},line_items:[],totals:{},subtotal_net_cents:10000,vat_cents:1900,total_gross_cents:11900,currency:"EUR",created_at:row.created_at,paid_at:row.created_at};
  await withMockedAssignmentFetch(async (url) => {
    if (url.pathname.endsWith("/supplier_sales")) return Response.json([row]);
    if (url.pathname.endsWith("/billing_cases")) {
      const filter=url.searchParams.get("shopify_order_id")||"";
      assert.match(filter,/^in\./);assert.match(filter,/42/);assert.match(filter,/gid:\/\/shopify\/Order\/42/);return Response.json([billing]);
    }
    throw new Error("unexpected read");
  }, async () => {
    const {orderConfirmationFromBillingCase,renderOrderConfirmation}=await import("../../src/lib/ops/order-confirmation");
    const pdf=await generateSupplierOrderConfirmationPdf(row.id);
    assert.deepEqual(pdf.bytes,await renderOrderConfirmation(orderConfirmationFromBillingCase(billing,row)));
  });
});

test("supplier order confirmation without billing case respects confirmed payment", async () => {
  const row = saleRow({shopify_payment_status:"paid",offer_snapshot:{}});
  await withMockedAssignmentFetch(async (url) => url.pathname.endsWith("/supplier_sales")?Response.json([row]):Response.json([]), async () => {
    const {getDocument}=await import("pdfjs-dist/legacy/build/pdf.mjs");
    const pdf=await generateSupplierOrderConfirmationPdf(row.id);
    const document=await getDocument({data:pdf.bytes.slice(),useSystemFonts:true}).promise;
    const content=await(await document.getPage(1)).getTextContent();
    const text=content.items.map((x:any)=>x.str||"").join(" ");
    assert.match(text,/vollständig bezahlt/);assert.doesNotMatch(text,/Gesamtbetrag ist fällig/);
  });
});

test("reviewed assignment rejects pending attempts, changed orders, new mail and a lost row claim before external writes", async () => {
  const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
  const row = saleRow({ customer_email: "customer@example.test" });
  const item = itemRow({});
  const card = { id: "aaaaaaaaaaaaaaaaaaaaaaaa", idBoard: QUENTIN_REVIEW_BOARD, idList: "waiting", name: "Original", desc: "Original description", idAttachmentCover: null, closed: false, attachments: [], pos: 1 };
  const review: ProductionReview = {
    version: 1, id: "review", saleId: row.id, preparedAt: "now", sourceHash: "all", orderHash: "", mailHash: digest([]),
    cardHash: digest({ id: card.id, board: card.idBoard, list: card.idList, name: card.name, desc: card.desc, cover: card.idAttachmentCover, closed: false, attachments: [] }),
    orderName: row.shopify_order_name!, customerName: "Test", requestId: row.request_id,
    cardId: card.id, cardUrl: "https://trello.com/c/fixture", originalTitle: card.name, originalDescription: card.desc, originalListId: card.idList, originalCoverId: null, originalPos: 1,
    products: [{ id: item.id, title: "LED Neon Sign", quantity: 1, fields: [{label:"Size",value:"120 cm"}], imageUrl: "https://angebote.neontrip.de/image", imageId: "image", imageTitle: "Final", imageHash: "hash" }],
    accessories: [], sources: [], analysis: {summary:"Prüfung",changes:[],threads:[]}, attachments: [], priority:"standard", mailCount:1, blockers:[],
  };
  review.orderHash = productionOrderHash(row, [item]);
  row.metadata.production_review = review;
  const approval = {...defaultReviewApproval(review),confirmed:true};
  const input = {saleId:row.id,supplier:"quentin" as const,requestedDeliveryDate:"2026-11-20",productionApproval:approval};
  const writes: string[]=[];
  await withMockedAssignmentFetch((url, init) => {
    const method=init?.method||"GET";
    if (url.host === "login.microsoftonline.com") return Response.json({access_token:"fixture"});
    if(method!=="GET") writes.push(url.pathname);
    if(url.pathname.endsWith("/supplier_sales")) {
      if(method==="PATCH") {assert.equal(url.searchParams.get("updated_at"),"eq."+row.updated_at);return Response.json([]);}
      return Response.json([row]);
    }
    if(url.pathname.endsWith("/supplier_sale_items")) return Response.json([item]);
    if(url.host==="graph.microsoft.com") return Response.json({value:[]});
    if(url.pathname.endsWith("/cards/"+card.id)) return Response.json(card);
    return Response.json([]);
  },async()=>{
    process.env.MICROSOFT_GRAPH_MAILBOX="support@neontrip.de";
    process.env.MICROSOFT_GRAPH_TENANT_ID="fixture";
    process.env.MICROSOFT_GRAPH_CLIENT_ID="fixture";
    process.env.MICROSOFT_GRAPH_CLIENT_SECRET="fixture";
    delete process.env.MICROSOFT_GRAPH_CLIENT_ID_NEXT;delete process.env.MICROSOFT_GRAPH_CLIENT_SECRET_NEXT;
    row.metadata.production_handoff={status:"pending"};
    await assert.rejects(assignSupplierSale(input),/Freigabe läuft bereits/);assert.equal(writes.length,0);
    delete row.metadata.production_handoff;
    const hash=review.orderHash;review.orderHash="old";
    await assert.rejects(assignSupplierSale(input),/Bestellung hat sich geändert/);assert.equal(writes.length,0);
    review.orderHash=hash;review.mailHash="old";
    await assert.rejects(assignSupplierSale(input),/Neue oder geänderte E-Mail/);assert.equal(writes.length,0);
    review.mailHash=digest([]);
    await assert.rejects(assignSupplierSale(input),/andere Prüfung/);
    assert.deepEqual(writes,Array(3).fill("/rest/v1/supplier_sales"));
    row.assignment_status="assigned";row.assigned_supplier="quentin";row.shopify_tag_sync_status="synced";row.trello_projection_status="synced";row.supplier_trello_card_id=card.id;
    await assert.rejects(markSupplierSaleInProduction({saleId:row.id}),/Produktion kann noch nicht/);
    assert.equal(writes.length,3);
  });
});

test("metadata writers cannot erase a preparation reserved after their last read", async () => {
  let row = saleRow({ metadata: {} });
  const preparation = { attemptId: "concurrent-preparation", status: "running" };
  let writes = 0;
  await withMockedAssignmentFetch(async (url, init) => {
    const method = init?.method || "GET";
    if (url.pathname.endsWith("/supplier_sales") && method === "GET") return Response.json([structuredClone(row)]);
    if (url.pathname.endsWith("/supplier_sales") && method === "PATCH") {
      writes++;
      // Another request wins the reservation after the metadata writer's read.
      row = { ...row, updated_at: "2026-12-01T14:00:00.000Z", metadata: { production_preparation: preparation } };
      if (url.searchParams.get("updated_at") && url.searchParams.get("updated_at") !== "eq." + row.updated_at) return Response.json([]);
      row = { ...row, ...JSON.parse(String(init?.body)) };
      return Response.json([structuredClone(row)]);
    }
    if (url.pathname.endsWith("/supplier_sale_events") || url.pathname.endsWith("/supplier_sale_items")) return Response.json([]);
    throw new Error("Unexpected access " + method + " " + url.pathname);
  }, async () => {
    await assert.rejects(acknowledgeSupplierSalePostOrderChange({ saleId: row.id }), /gleichzeitig geändert/);
    assert.deepEqual(row.metadata.production_preparation, preparation);
    assert.equal(writes, 1);
  });
});

test("automatic preparation selects one paid offer, fences parallel starts and never releases production", async (t) => {
  for (const scenario of ["success", "parallel", "ai-failure", "changed", "expired", "replaced", "manual-slow", "automatic-slow", "manual-expired", "manual-replaced"] as const) await t.test(scenario, async () => {
    const card = { id: "aaaaaaaaaaaaaaaaaaaaaaaa", idBoard: QUENTIN_REVIEW_BOARD, idList: "waiting", name: "#NEONT9999", desc: "Ordered design", closed: false, pos: 1, idAttachmentCover: null, attachments: [] };
    const accepted = { id: "design-1", title: "LED Neon", quantity: 1, section: "LED Neon", purchasedImageId: "image-1", purchasedImageUrl: "https://angebote.neontrip.de/design/image-1", description: "Size: 100 x 40 cm" };
    const item = itemRow({ id: "item-fixture", line_item_key: "design-1", product_type: "LED Neon", raw_line_item: { id: "design-1", description: "Size: 100 x 40 cm" } });
    let row = saleRow({ id: "001", recommended_supplier: "quentin", shopify_order_name: "#NEONT9999", trello_card_id: card.id, request_id: null, offer_snapshot: { lineItems: [accepted] } });
    const untouched = saleRow({ id: "002", recommended_supplier: "quentin" });
    let aiCalls = 0, claims = 0;
    const manual = scenario.startsWith("manual-");
    const slow = scenario.endsWith("-slow");
    const realNow = Date.now;
    let now = realNow();
    Date.now = () => now;
    try { await withMockedAssignmentFetch(async (url, init) => {
      const method = init?.method || "GET";
      if (url.pathname.endsWith("/supplier_sales")) {
        if (method === "GET") return Response.json(url.searchParams.get("id")?.startsWith("eq.") ? [structuredClone(row)] : url.searchParams.has("id") ? [] : [structuredClone(row), untouched]);
        assert.equal(method, "PATCH");
        assert.equal(url.searchParams.get("updated_at"), "eq." + row.updated_at);
        const patch = JSON.parse(String(init?.body));
        assert.deepEqual(Object.keys(patch), ["metadata"], "only internal preparation metadata may change");
        if (patch.metadata.production_preparation.status === "running") {
          claims++;
          assert.equal(Date.parse(patch.metadata.production_preparation.expiresAt) - Date.parse(patch.metadata.production_preparation.startedAt), manual ? 180_000 : 150_000);
        }
        row = { ...row, ...patch, updated_at: new Date(Date.parse(row.updated_at) + 1000).toISOString() };
        return Response.json([structuredClone(row)]);
      }
      if (url.pathname.endsWith("/supplier_sale_items")) { assert.equal(method, "GET"); return Response.json([item]); }
      if (url.hostname === "angebote.neontrip.de") { if (slow) now += 20_000; assert.equal(method, "GET"); return new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/png" } }); }
      if (url.hostname === "api.trello.com") { if (slow) now += 15_000; assert.equal(method, "GET", "no Trello mutation"); assert.ok(init?.signal, "preparation Trello reads have the shared deadline"); return Response.json(url.pathname.endsWith("/customFields") ? [] : card); }
      if (url.hostname === "login.microsoftonline.com") return Response.json({ access_token: "fixture" });
      if (url.hostname === "graph.microsoft.com") { if (slow) now += 1_000; assert.equal(method, "GET", "no email send"); return Response.json({ value: [] }); }
      if (url.pathname.endsWith("/bucket/customer-documents")) { assert.equal(method, "GET", "no storage upload"); return Response.json({ id: "customer-documents", public: false }); }
      if (url.hostname === "api.openai.com") {
        aiCalls++;
        if (slow) now += 85_000;
        if (scenario === "manual-expired") now += 181_000;
        assert.equal(claims, 1, "claim precedes paid AI work");
        if (scenario === "parallel") await assert.rejects(prepareSupplierSaleProductionReview(row.id), /bereits vorbereitet/);
        if (scenario === "ai-failure") return Response.json({ error: "failure" }, { status: 500 });
        if (scenario === "changed") row = { ...row, assignment_status: "in_production", updated_at: new Date(Date.parse(row.updated_at) + 1000).toISOString() };
        if (scenario === "expired") now += 151_000;
        if (scenario === "replaced" || scenario === "manual-replaced") row.metadata = { ...row.metadata, production_preparation: { attemptId: "new-owner", status: "running" } };
        return Response.json({ status: "completed", output: [{ content: [{ type: "output_text", text: JSON.stringify({ changes: [], threads: {} }) }] }] });
      }
      throw new Error("Unexpected access " + method + " " + url.hostname + url.pathname);
    }, async () => {
      process.env.OPS_OPENAI_API_KEY = "fixture";
      process.env.MICROSOFT_GRAPH_MAILBOX = "support@neontrip.de";
      process.env.MICROSOFT_GRAPH_TENANT_ID = "fixture";
      process.env.MICROSOFT_GRAPH_CLIENT_ID = "fixture";
      process.env.MICROSOFT_GRAPH_CLIENT_SECRET = "fixture";
      const started = now;
      const result = manual
        ? await prepareSupplierSaleProductionReview(row.id).then(() => ({ status: "prepared" })).catch(() => ({ status: "failed" }))
        : await prepareNextSupplierSaleProductionReview();
      if (slow) assert.equal(now - started, 152_000);
      const success = scenario === "success" || scenario === "parallel" || scenario === "manual-slow";
      assert.equal(result.status, success ? "prepared" : "failed", JSON.stringify(result));
      assert.equal(aiCalls, 1); assert.equal(claims, 1);
      assert.equal(row.metadata.production_review !== undefined, success);
      assert.equal(row.assigned_supplier, null);
      assert.equal(row.metadata.production_handoff, undefined);
      assert.equal(row.metadata.production_review_draft || null, null);
      assert.equal(untouched.metadata.production_review, undefined, "at most one candidate per call");
      if (scenario === "replaced" || scenario === "manual-replaced") assert.equal((row.metadata.production_preparation as { attemptId: string }).attemptId, "new-owner");
      else assert.equal(reviewPreparationStatus(row.metadata)?.status, success ? "prepared" : "failed");
      const read = await readSupplierSaleProductionReview(row.id);
      assert.deepEqual(read.preparation, reviewPreparationStatus(row.metadata));
    }); } finally { Date.now = realNow; }
  });
});

test("automatic preparation skips unpaid, Shopify-only, existing drafts, prior failures and changed orders", async () => {
  const rows = [
    saleRow({ id: "001", recommended_supplier: "quentin", shopify_payment_status: "pending" }),
    saleRow({ id: "002", recommended_supplier: "quentin", offer_id: null }),
    saleRow({ id: "003", recommended_supplier: "quentin", metadata: { production_review: { id: "existing" }, production_review_draft: { revision: 4 } } }),
    saleRow({ id: "004", recommended_supplier: "quentin", metadata: { production_preparation: { status: "failed" } } }),
    saleRow({ id: "005", recommended_supplier: "quentin", metadata: { production_handoff: { status: "partial" } } }),
    saleRow({ id: "006", recommended_supplier: "quentin", metadata: { post_order_review: { status: "change_requested" } } }),
    saleRow({ id: "007", recommended_supplier: "said" }),
  ];
  await withMockedAssignmentFetch((url, init) => {
    assert.equal(url.pathname, "/rest/v1/supplier_sales"); assert.equal(init?.method || "GET", "GET");
    assert.equal(url.searchParams.get("order"), "id.asc");
    return Response.json(url.searchParams.has("id") ? [] : rows);
  }, async () => assert.equal((await prepareNextSupplierSaleProductionReview()).status, "idle"));
});

test("preparation automation cannot select a sale or supply an approval, while existing staff actions stay protected", async () => {
  await withMockedAssignmentFetch((url, init) => {
    assert.equal(url.pathname, "/rest/v1/supplier_sales"); assert.equal(init?.method || "GET", "GET"); return Response.json([]);
  }, async () => {
    process.env.OPS_PORTAL_TOKEN = "staff-only"; process.env.SUPPLIER_SALES_AGENT_API_TOKEN = "automation";
    process.env.OPS_CLOUDFLARE_ACCESS_ISSUER = "https://fixture.cloudflareaccess.com"; process.env.OPS_CLOUDFLARE_ACCESS_AUD = "fixture";
    process.env.OPS_REQUIRE_CLOUDFLARE_ACCESS = "true";
    const post = (body: object, token = "automation") => supplierSalesPOST(new NextRequest("https://ops.neontrip.de/api/ops/supplier-sales", { method: "POST",
      headers: { host: "ops.neontrip.de", authorization: "Bearer " + token, "content-type": "application/json" }, body: JSON.stringify(body) }));
    assert.equal((await post({ action: "prepare_next_production_review" })).status, 200);
    for (const field of ["saleId", "productionApproval", "supplier", "limit"]) assert.equal((await post({ action: "prepare_next_production_review", [field]: "override" })).status, 422);
    assert.equal((await post({ action: "prepare_next_production_review" }, "invalid")).status, 401);
    for (const action of ["prepare_production_review", "save_production_review_draft", "assign_supplier", "send_order_confirmation_email"])
      assert.equal((await post({ action, saleId: "001" })).status, 401);
  });
});

test("new production review and file backup routes require an Ops session, not an automation token", async()=>{
  await withMockedAssignmentFetch(()=>{throw new Error("No provider calls expected");},async()=>{
    process.env.OPS_PORTAL_TOKEN="ops-only";process.env.SUPPLIER_SALES_AGENT_API_TOKEN="automation";
    process.env.OPS_CLOUDFLARE_ACCESS_ISSUER="https://fixture.cloudflareaccess.com";
    process.env.OPS_CLOUDFLARE_ACCESS_AUD="fixture";
    process.env.OPS_REQUIRE_CLOUDFLARE_ACCESS="true";
    const headers={host:"ops.neontrip.de",authorization:"Bearer automation","content-type":"application/json"};
    const post=await supplierSalesPOST(new NextRequest("https://ops.neontrip.de/api/ops/supplier-sales",{method:"POST",headers,body:JSON.stringify({action:"prepare_production_review",saleId:"fixture"})}));
    assert.equal(post.status,401);
    const savePost=await supplierSalesPOST(new NextRequest("https://ops.neontrip.de/api/ops/supplier-sales",{method:"POST",headers,body:JSON.stringify({action:"save_production_review_draft",saleId:"fixture",expectedRevision:0,draft:{}})}));
    assert.equal(savePost.status,401,"draft saving requires the existing Ops session");
    const manualPost=await supplierSalesPOST(new NextRequest("https://ops.neontrip.de/api/ops/supplier-sales",{method:"POST",headers,body:JSON.stringify({action:"assign_supplier",saleId:"fixture",manualTrelloHandoff:{card:"https://trello.com/c/2TpKYpx9",confirmed:true}})}));
    assert.equal(manualPost.status,401,"manual completion requires the existing Ops session");
    for(const action of ["production_review","production_file_backup"]){
      const get=await supplierSalesGET(new NextRequest("https://ops.neontrip.de/api/ops/supplier-sales?action="+action+"&saleId=fixture",{headers}));
      assert.equal(get.status,401);
    }
  });
});

for (const identity of ["order-name", "configurator-numeric", "configurator-gid"] as const) {
test(`manual Trello handoff records ${identity} without AI, mail, file or Trello writes and replays safely`, async () => {
  const configurator = identity !== "order-name";
  const handoffItem = itemRow(configurator ? { title: "NEONTRIP Konfiguration", line_item_key: "gid://shopify/LineItem/2001", raw_line_item: { id: "gid://shopify/LineItem/2001" } } : {});
  const card = { id: "6a560e6b1fa1fcf4f00e76d9", idBoard: QUENTIN_REVIEW_BOARD, idList: "6544ca38c328c64bbcabf4e8",
    name: configurator ? "KONF | Test customer" : "#NEONT4834 | Manually prepared lightbox", desc: configurator ? "[SHOPIFY-CONFIGURATOR:1001:2001]" : "Production brief Rev D", closed: false, pos: 1,
    idAttachmentCover: "final-image", attachments: [{ id: "art", name: "Final.pdf", url: "https://trello.test/final.pdf", bytes: 100 }] };
  let row = saleRow({ shopify_order_name: "#NEONT4834", shopify_order_id: identity === "configurator-gid" ? "gid://shopify/Order/1001" : "1001", product_summary: configurator ? "NEONTRIP Konfiguration" : "Lightbox", recommended_supplier: "quentin", metadata: { production_review: { id: "unused-draft" } } });
  let attempt: Record<string, unknown> | null = null;
  const providerWrites: string[] = [];
  const input = { saleId: row.id, supplier: "quentin" as const, requestedDeliveryDate: "2026-12-03",
    manualTrelloHandoff: { card: "https://trello.com/c/2TpKYpx9", confirmed: true }, operatorName: "Test employee" };
  await withMockedAssignmentFetch((url, init) => {
    const method = init?.method || "GET";
    if (url.host === "api.trello.com") {
      assert.equal(method, "GET", "manual completion must never write to Trello");
      return Response.json(card);
    }
    if (url.host === "shop.test") {
      const body = JSON.parse(String(init?.body));
      assert.match(body.query, /mutation SupplierTagsAdd/);
      assert.equal(body.variables.id, "gid://shopify/Order/1001");
      providerWrites.push("supplier-tag");
      return Response.json({ data: { tagsAdd: { node: { id: body.variables.id }, userErrors: [] } } });
    }
    assert.equal(url.host, "supabase.test", "no AI, email, offer, document or storage access");
    if (url.pathname.endsWith("/supplier_sales")) {
      if (method === "PATCH") {
        if (url.searchParams.has("updated_at")) assert.equal(url.searchParams.get("updated_at"), "eq." + row.updated_at);
        row = { ...row, ...JSON.parse(String(init?.body)), updated_at: new Date(Date.parse(row.updated_at) + 1000).toISOString() };
      }
      return Response.json([row]);
    }
    if (url.pathname.endsWith("/supplier_assignment_attempts")) {
      if (method === "POST") { assert.equal(attempt, null); attempt = JSON.parse(String(init?.body)); }
      if (method === "PATCH") attempt = { ...attempt, ...JSON.parse(String(init?.body)) };
      return method === "GET" ? Response.json(attempt ? [attempt] : []) : Response.json([]);
    }
    if (url.pathname.endsWith("/supplier_sale_events")) return Response.json([]);
    if (url.pathname.endsWith("/supplier_sale_items")) return Response.json([handoffItem]);
    throw new Error("Unexpected request " + url.pathname);
  }, async () => {
    process.env.SHOPIFY_SHOP_DOMAIN = "shop.test";
    process.env.SHOPIFY_ADMIN_API_ACCESS_TOKEN = "fixture";
    process.env.SUPPLIER_ASSIGNMENT_TASKS_ENABLED = "false";
    const response = await supplierSalesPOST(new NextRequest("http://localhost:3000/api/ops/supplier-sales", {
      method: "POST", headers: { host: "localhost:3000", "content-type": "application/json" },
      body: JSON.stringify({ action: "assign_supplier", ...input }),
    }));
    assert.equal(response.status, 200);
    const { sale: result } = await response.json();
    assert.equal(result.assignmentStatus, "in_production");
    assert.equal(result.supplierTrelloCardId, card.id);
    assert.equal(result.trelloProjectionStatus, "synced");
    assert.equal(result.productionReviewStatus, null, "unused draft remains history, not an open handoff");
    assert.ok(result.manualTrelloHandoffAt);
    assert.ok(result.productionConfirmedAt);
    assert.deepEqual(row.metadata.production_review, { id: "unused-draft" }, "preserve existing review history");
    assert.equal(row.metadata.production_handoff, undefined, "never fake an AI-verified handoff");
    assert.equal((row.metadata.manual_trello_handoff as Record<string, unknown>).list_id, card.idList);
    assert.equal((attempt as Record<string, unknown> | null)?.status, "synced");
    await assignSupplierSale({ ...input, requestedDeliveryDate: "2026-12-04" });
    await assert.rejects(prepareSupplierSaleProductionReview(row.id), /gesperrt|Produktion/);
    assert.deepEqual(providerWrites, ["supplier-tag"], "a replay with another date must not repeat side effects");
  });
});

}

test("manual handoff rejects missing confirmation, wrong or archived cards, conflicts and existing handoffs before writes", async () => {
  const original = saleRow({ shopify_order_name: "#NEONT4834", request_id: "000ff1ce-515a-4bb0-8550-5ab9724f5ab7" });
  const originalCard = { id: "6a560e6b1fa1fcf4f00e76d9", idBoard: QUENTIN_REVIEW_BOARD, idList: "production",
    name: "#NEONT4834 | Final", desc: "", closed: false, attachments: [], pos: 1, idAttachmentCover: null };
  let row = original;
  let card = originalCard;
  let existingAttempt = false;
  let handoffItems = [itemRow({ title: "NEONTRIP Konfiguration", line_item_key: "gid://shopify/LineItem/2001", raw_line_item: { id: "gid://shopify/LineItem/2001" } })];
  const input = { saleId: row.id, supplier: "quentin" as const, requestedDeliveryDate: "2026-12-03",
    manualTrelloHandoff: { card: "https://trello.com/c/2TpKYpx9", confirmed: true } };
  await withMockedAssignmentFetch((url, init) => {
    assert.equal(init?.method || "GET", "GET", "invalid manual handoff cannot mutate any system");
    if (url.host === "api.trello.com") return Response.json(card);
    if (url.pathname.endsWith("/supplier_sales")) return Response.json([row]);
    if (url.pathname.endsWith("/supplier_assignment_attempts")) return Response.json(existingAttempt ? [{ attempt_key: "existing" }] : []);
    if (url.pathname.endsWith("/supplier_sale_items")) return Response.json(handoffItems);
    return Response.json([]);
  }, async () => {
    await assert.rejects(assignSupplierSale({ ...input, manualTrelloHandoff: { ...input.manualTrelloHandoff, confirmed: false } }), /bestätigen/);
    await assert.rejects(assignSupplierSale({ ...input, requestedDeliveryDate: "" }), /Lieferdatum/);
    for (const [patch, error] of [
      [{ closed: true }, /archiviert/],
      [{ idBoard: "foreign" }, /Quentin-Board/],
      [{ name: "#NEONT4835 | Different order" }, /widersprechende/],
      [{ name: "Same customer without order marker" }, /nicht eindeutig/],
      [{ desc: "Request-ID: 11111111-1111-1111-1111-111111111111" }, /widersprechende/],
    ] as const) {
      card = { ...originalCard, ...patch };
      await assert.rejects(assignSupplierSale(input), error);
    }
    card = originalCard;
    for (const patch of [
      { assignment_status: "canceled" as const },
      { shopify_payment_status: "refunded" as const },
      { shopify_payment_status: "pending" as const },
      { metadata: { post_order_review: { status: "change_requested" } } },
      { metadata: { production_handoff: { status: "pending" } } },
      { metadata: { production_handoff: { status: "partial" } } },
    ]) {
      row = { ...original, ...patch };
      await assert.rejects(assignSupplierSale(input), /bestätigt|Vergabe|Kunden-Aenderung/);
    }
    row = { ...original, product_summary: "NEONTRIP Konfiguration", shopify_order_id: "1001" };
    for (const desc of ["[SHOPIFY-CONFIGURATOR:1002:2001]", "[SHOPIFY-CONFIGURATOR:1001:2002]", "[SHOPIFY-CONFIGURATOR:1001:2001]\n[SHOPIFY-CONFIGURATOR:1002:2001]"]) {
      card = { ...originalCard, desc };
      await assert.rejects(assignSupplierSale(input), /widersprechende/);
    }
    card = { ...originalCard, name: "KONF | Test customer", desc: "[SHOPIFY-CONFIGURATOR:1001:2001]" };
    for (const items of [[], [handoffItems[0], itemRow({ line_item_key: "2002" })], [{ ...handoffItems[0], quantity: 0 }]]) {
      const previous = handoffItems;
      handoffItems = items;
      await assert.rejects(assignSupplierSale(input), /nicht eindeutig|widersprechende/);
      handoffItems = previous;
    }
    card = { ...card, desc: card.desc + "\nRequest-ID: 11111111-1111-1111-1111-111111111111" };
    await assert.rejects(assignSupplierSale(input), /widersprechende/);
    card = originalCard;
    row = original;
    existingAttempt = true;
    await assert.rejects(assignSupplierSale(input), /Vergabeversuch/);
  });
});

test("manual handoff loses a concurrent row claim without provider writes and releases only its own attempt", async () => {
  const row = saleRow({ shopify_order_name: "#NEONT4834" });
  const writes: string[] = [];
  await withMockedAssignmentFetch((url, init) => {
    const method = init?.method || "GET";
    if (method !== "GET") { assert.equal(url.host, "supabase.test"); writes.push(method + " " + url.pathname); }
    if (url.host === "api.trello.com") return Response.json({ id: "6a560e6b1fa1fcf4f00e76d9", idBoard: QUENTIN_REVIEW_BOARD, idList: "production", name: "#NEONT4834", desc: "", closed: false, attachments: [] });
    if (url.pathname.endsWith("/supplier_sales")) {
      if (method === "PATCH") { assert.equal(url.searchParams.get("updated_at"), "eq." + row.updated_at); return Response.json([]); }
      return Response.json([row]);
    }
    if (method === "DELETE") assert.equal(url.searchParams.get("attempt_key"), "eq.supplier-sale:sale-1:assign:quentin:2026-12-03");
    return Response.json([]);
  }, async () => {
    await assert.rejects(assignSupplierSale({ saleId: row.id, supplier: "quentin", requestedDeliveryDate: "2026-12-03",
      manualTrelloHandoff: { card: "https://trello.com/c/2TpKYpx9", confirmed: true } }), /andere Prüfung/);
    assert.deepEqual(writes, ["POST /rest/v1/supplier_assignment_attempts", "PATCH /rest/v1/supplier_sales", "DELETE /rest/v1/supplier_assignment_attempts"]);
  });
});

test("Quentin search preserves archived state and finds the active order card instead of the old request card", async () => {
  const row = saleRow({ shopify_order_name: "#NEONT4834", request_id: "request-4834", trello_card_id: null });
  const archived = { id: "6ae0ae7ca445a87205ff6b9f", name: "Old request", desc: "request-4834", closed: true, idBoard: QUENTIN_REVIEW_BOARD };
  const active = { id: "6a560e6b1fa1fcf4f00e76d9", name: "#NEONT4834 | Final", desc: "Final brief", closed: false, idBoard: QUENTIN_REVIEW_BOARD };
  let orderSearchEmpty = false;
  await withMockedAssignmentFetch((url, init) => {
    assert.equal(init?.method || "GET", "GET");
    if (url.pathname.endsWith("/supplier_sales")) return Response.json([row]);
    if (url.pathname === "/1/search") {
      const query = url.searchParams.get("query");
      return Response.json({ cards: query === "#NEONT4834" ? (orderSearchEmpty ? [] : [active]) : query === row.request_id ? [archived] : [active] });
    }
    if (url.pathname.endsWith("/customFields")) return Response.json([]);
    if (url.pathname.includes("/cards/")) {
      assert.match(url.searchParams.get("fields") || "", /closed/);
      return Response.json(url.pathname.endsWith(archived.id) ? archived : active);
    }
    return Response.json([]);
  }, async () => {
    assert.equal((await lookupSupplierSaleTrelloDescription(row.id)).trelloDescription?.cardId, active.id);
    // Even when order search misses, the archived request result must not mask a live name result.
    orderSearchEmpty = true;
    active.name += " Ada Lovelace";
    assert.equal((await lookupSupplierSaleTrelloDescription(row.id)).trelloDescription?.cardId, active.id);
  });
});

test("manual handoff keeps a failed Shopify sync recoverable without claiming production or repeating Trello work", async () => {
  let row = saleRow({ shopify_order_name: "#NEONT4834" });
  let attempt: Record<string, unknown> = {};
  await withMockedAssignmentFetch((url, init) => {
    const method = init?.method || "GET";
    if (url.host === "api.trello.com") {
      assert.equal(method, "GET");
      return Response.json({ id: "6a560e6b1fa1fcf4f00e76d9", idBoard: QUENTIN_REVIEW_BOARD, idList: "production", name: "#NEONT4834", desc: "", closed: false, attachments: [] });
    }
    if (url.host === "shop.test") return Response.json({ errors: [{ message: "Fixture tag failure" }] }, { status: 503 });
    assert.equal(url.host, "supabase.test");
    if (url.pathname.endsWith("/supplier_sales")) {
      if (method === "PATCH") row = { ...row, ...JSON.parse(String(init?.body)) };
      return Response.json([row]);
    }
    if (url.pathname.endsWith("/supplier_assignment_attempts") && method !== "GET") attempt = { ...attempt, ...JSON.parse(String(init?.body)) };
    return Response.json([]);
  }, async () => {
    process.env.SHOPIFY_SHOP_DOMAIN = "shop.test";
    process.env.SHOPIFY_ADMIN_API_ACCESS_TOKEN = "fixture";
    process.env.SUPPLIER_ASSIGNMENT_TASKS_ENABLED = "false";
    const result = await assignSupplierSale({ saleId: row.id, supplier: "quentin", requestedDeliveryDate: "2026-12-03",
      manualTrelloHandoff: { card: "https://trello.com/c/2TpKYpx9", confirmed: true } });
    assert.equal(result.assignmentStatus, "assigned");
    assert.equal(result.productionConfirmedAt, null);
    assert.equal(result.shopifyTagSyncStatus, "failed");
    assert.equal(result.trelloProjectionStatus, "synced");
    assert.ok(result.manualTrelloHandoffAt);
    assert.equal(attempt.status, "partial");
    assert.equal(supplierSaleVisibleInActiveOverview(result), true);
    await assert.rejects(markSupplierSaleInProduction({ saleId: row.id }), /noch nicht/);
  });
});


function jsonbRoundTrip<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, (_key, item) => item && typeof item === "object" && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().reverse().map(key => [key, item[key]])) : item));
}

function reviewDraftFixture() {
  const row = saleRow({ customer_email: "customer@example.test" });
  const item = itemRow({});
  const review: ProductionReview = {
    version: 1, id: "draft-review", saleId: row.id, preparedAt: "2026-11-25T10:00:00Z", sourceHash: "all", orderHash: productionOrderHash(row, [item]), mailHash: "mail", cardHash: "card",
    orderName: row.shopify_order_name!, customerName: "Test", requestId: row.request_id,
    cardId: "aaaaaaaaaaaaaaaaaaaaaaaa", cardUrl: "https://trello.com/c/fixture", originalTitle: "Original", originalDescription: "Original", originalListId: "waiting", originalCoverId: null, originalPos: 1,
    products: [{ id: item.id, title: "LED Neon Sign", quantity: 1, fields: [{ label: "Size", value: "120 cm" }], imageUrl: "https://angebote.neontrip.de/image", imageId: "image", imageTitle: "Final", imageHash: "hash" }],
    accessories: [], sources: [], analysis: { summary: "Prüfung", changes: [], threads: [] }, attachments: [], priority: "standard", mailCount: 0, blockers: [],
  };
  row.metadata.production_review = review;
  const input: ReviewDraftInput = { approval: defaultReviewApproval(review), edited: false, assignmentNote: "", requestedDeliveryDate: "2026-12-11", manualTextNeedsReview: false };
  return { row, item, review, input };
}

test("review drafts survive readback, incomplete decisions and lost acknowledgements without provider effects", async () => {
  const { row, input } = reviewDraftFixture();
  input.approval.operatorNote = "x".repeat(4001); input.approval.title = ""; input.approval.confirmed = true;
  let writes = 0;
  await withMockedAssignmentFetch((url, init) => {
    assert.ok(url.pathname.endsWith("/supplier_sales"), "draft saving only accesses the existing sale row");
    if (init?.method === "PATCH") {
      writes++; assert.equal(url.searchParams.get("updated_at"), `eq.${row.updated_at}`);
      Object.assign(row, JSON.parse(String(init.body))); row.updated_at = `revision-${writes}`;
      row.metadata = jsonbRoundTrip(row.metadata);
    }
    return Response.json([row]);
  }, async () => {
    const saved = await saveSupplierSaleReviewDraft(row.id, input, 0, { operatorName: "Test" });
    assert.equal(saved.revision, 1); assert.equal(saved.approval.confirmed, false); assert.equal(saved.approval.operatorNote.length, 4001);
    const loaded = await readSupplierSaleProductionReview(row.id);
    assert.deepEqual(loaded.draft, saved); assert.equal(loaded.handoff, null);
    assert.equal((await saveSupplierSaleReviewDraft(row.id, input, 0)).revision, 1); assert.equal(writes, 1, "retry of lost response is idempotent");
    await assert.rejects(saveSupplierSaleReviewDraft(row.id, { ...input, assignmentNote: "New" }, 0), error => error instanceof ProductionReviewError && error.code === "draft_conflict");
    assert.equal(writes, 1);
  });
});

test("legacy completed approvals replay after JSONB key reordering without another provider action", async () => {
  const { row, item, review, input } = reviewDraftFixture();
  const original = { ...input.approval, confirmed: true };
  row.metadata.production_handoff = { reviewId: review.id, attemptKey: "legacy-attempt", status: "synced",
    approvalHash: createHash("sha256").update(JSON.stringify(original)).digest("hex") };
  const reordered = jsonbRoundTrip(original);
  let attemptReads = 0;
  await withMockedAssignmentFetch((url, init) => {
    assert.equal(init?.method || "GET", "GET", "replay never writes or calls a provider");
    if (url.pathname.endsWith("/supplier_sales")) return Response.json([row]);
    if (url.pathname.endsWith("/supplier_sale_items")) return Response.json([item]);
    if (url.pathname.endsWith("/supplier_assignment_attempts")) {
      attemptReads++; return Response.json([{ sale_id: row.id, metadata: { approval: reordered } }]);
    }
    if (url.pathname.endsWith("/supplier_sale_events")) return Response.json([]);
    throw new Error("Unexpected provider access: " + url.pathname);
  }, async () => {
    const assigned = await assignSupplierSale({ saleId: row.id, supplier: "quentin", requestedDeliveryDate: input.requestedDeliveryDate, productionApproval: reordered });
    assert.equal(assigned.id, row.id); assert.equal(attemptReads, 1);
    await assert.rejects(assignSupplierSale({ saleId: row.id, supplier: "quentin", requestedDeliveryDate: input.requestedDeliveryDate,
      productionApproval: { ...reordered, operatorNote: "Different decision" } }), /bereits freigegeben/);
  });
});

test("draft save retries harmless metadata CAS conflict but preserves a second employee's revision", async () => {
  const { row, input } = reviewDraftFixture(); let writes = 0, competing = false;
  await withMockedAssignmentFetch((url, init) => {
    assert.ok(url.pathname.endsWith("/supplier_sales"));
    if (init?.method === "PATCH") {
      writes++;
      if (writes === 1 || competing) {
        row.updated_at += "-sync"; row.metadata.background_sync = "preserved";
        if (competing) row.metadata.production_review_draft = { ...(row.metadata.production_review_draft as ReviewDraft), revision: 2, assignmentNote: "Other employee" };
        return Response.json([]);
      }
      Object.assign(row, JSON.parse(String(init.body)));
    }
    return Response.json([row]);
  }, async () => {
    assert.equal((await saveSupplierSaleReviewDraft(row.id, input, 0)).revision, 1);
    assert.equal(row.metadata.background_sync, "preserved"); assert.equal(writes, 2);
    competing = true;
    await assert.rejects(saveSupplierSaleReviewDraft(row.id, { ...input, assignmentNote: "My choice" }, 1), error => error instanceof ProductionReviewError && error.code === "draft_conflict");
    assert.equal((row.metadata.production_review_draft as ReviewDraft).assignmentNote, "Other employee"); assert.equal(writes, 3);
  });
});

test("renewed review, frozen handoff and stale saved approval stop writes with an actionable code", async () => {
  const { row, item, review, input } = reviewDraftFixture(); let writes = 0;
  await withMockedAssignmentFetch((url, init) => {
    if (init?.method && init.method !== "GET") writes++;
    if (url.pathname.endsWith("/supplier_sales")) return Response.json([row]);
    if (url.pathname.endsWith("/supplier_sale_items")) return Response.json([item]);
    if (url.pathname.endsWith("/supplier_sale_events")) return Response.json([]);
    throw new Error("Unexpected provider access");
  }, async () => {
    await assert.rejects(saveSupplierSaleReviewDraft(row.id, { ...input, approval: { ...input.approval, reviewId: "old" } }, 0), error => error instanceof ProductionReviewError && error.code === "review_changed");
    row.metadata.production_handoff = { status: "pending", reviewId: review.id };
    await assert.rejects(saveSupplierSaleReviewDraft(row.id, input, 0), error => error instanceof ProductionReviewError && error.code === "handoff_locked");
    delete row.metadata.production_handoff;
    row.metadata.production_review_draft = { ...input, version: 1, revision: 2, savedAt: "now", savedBy: null, previousChoices: [] };
    await assert.rejects(assignSupplierSale({ saleId: row.id, supplier: "quentin", requestedDeliveryDate: input.requestedDeliveryDate, productionApproval: { ...input.approval, confirmed: true }, productionDraftRevision: 1 }), error => error instanceof ProductionReviewError && error.code === "draft_conflict");
    assert.equal(writes, 0);
  });
});

test("reviewed claim refreshes a metadata-only update after slow mail reads without losing it", async () => {
  const { row, item, review, input } = reviewDraftFixture();
  row.metadata.production_review_draft = jsonbRoundTrip({ ...input, version: 1, revision: 2, savedAt: "now", savedBy: null, previousChoices: [] });
  const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
  const card = { id: review.cardId, idBoard: QUENTIN_REVIEW_BOARD, idList: "waiting", name: "Original", desc: "Original", idAttachmentCover: null, closed: false, attachments: [], pos: 1 };
  review.mailHash = digest([]); review.cardHash = digest({ id: card.id, board: card.idBoard, list: card.idList, name: card.name, desc: card.desc, cover: null, closed: false, attachments: [] });
  let claimSeen = false; const providerWrites: string[] = [];
  await withMockedAssignmentFetch((url, init) => {
    const method = init?.method || "GET";
    if (url.host === "login.microsoftonline.com") return Response.json({ access_token: "fixture" });
    if (url.host === "graph.microsoft.com") { row.updated_at = "fresh-after-mail"; row.metadata.background = "keep"; return Response.json({ value: [] }); }
    if (url.pathname.endsWith("/supplier_sales")) {
      if (method === "PATCH") {
        assert.equal(url.searchParams.get("updated_at"), "eq.fresh-after-mail");
        const patch = JSON.parse(String(init?.body));
        if (patch.metadata.production_handoff?.status === "pending") { claimSeen = true; assert.equal(patch.metadata.background, "keep"); }
        Object.assign(row, patch);
      }
      return Response.json([row]);
    }
    if (url.pathname.endsWith("/supplier_sale_items")) return Response.json([item]);
    if (url.pathname.endsWith("/customer_email_messages")) return Response.json([]);
    if (url.pathname.endsWith("/cards/" + card.id)) { if (method !== "GET") providerWrites.push(method); return Response.json(card); }
    if (url.pathname.endsWith("/supplier_assignment_attempts")) throw new Error("TEST_STOP_BEFORE_PROVIDER");
    if (url.pathname.endsWith("/supplier_sale_events")) return Response.json([]);
    throw new Error("Unexpected request: " + url.pathname);
  }, async () => {
    process.env.MICROSOFT_GRAPH_MAILBOX = "support@neontrip.de";
    process.env.MICROSOFT_GRAPH_TENANT_ID = "fixture"; process.env.MICROSOFT_GRAPH_CLIENT_ID = "fixture"; process.env.MICROSOFT_GRAPH_CLIENT_SECRET = "fixture";
    delete process.env.MICROSOFT_GRAPH_CLIENT_ID_NEXT; delete process.env.MICROSOFT_GRAPH_CLIENT_SECRET_NEXT;
    await assert.rejects(assignSupplierSale({ saleId: row.id, supplier: "quentin", requestedDeliveryDate: input.requestedDeliveryDate, productionDraftRevision: 2, productionApproval: { ...input.approval, confirmed: true } }), error => error instanceof QuoteValidationError && error.issues.includes("TEST_STOP_BEFORE_PROVIDER"));
    assert.equal(claimSeen, true); assert.equal(row.metadata.background, "keep"); assert.deepEqual(providerWrites, []);
  });
});
