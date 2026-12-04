import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { POST as internalQuoteReadySizeLadderPOST } from "../../src/app/api/internal/quote-ready-size-ladder/route";
import { POST as pricePredictionsPOST } from "../../src/app/api/ops/customer-records/price-predictions/route";
import {
  applyOfferSizeLadderToOffer,
  applyOfferSizeLadderOptionOverrides,
  assertTrelloCustomFieldTextFits,
  buildOfferSizeLadderOfferPatch,
  buildQuoteReadySizeLadderPreflightFromTrelloCard,
  bindSourceDimensionsToAnchors,
  classifyManualReleaseSizeLadderPreflight,
  ensureManualReleaseSizeLadder,
  extractOfferSizeLadderAnchorsFromTrelloFields,
  formatQuoteReadySizeLadderPreflightComment,
  generateOfferSizeLadder,
  generateOfferSizeLadderFromTrello,
  listOfferSizeLadderDrafts,
  OFFER_SIZE_LADDER_CUSTOMER_FACTOR,
  OFFER_SIZE_LADDER_SAME_SIZE_VARIANT_ISSUE,
  TRELLO_CUSTOM_FIELD_TEXT_MAX_CHARS,
  ULTRA_THIN_ACRYLIC_LIGHTBOX_MAX_ASPECT_RATIO,
  ULTRA_THIN_ACRYLIC_LIGHTBOX_MAX_LONG_SIDE_CM,
  ULTRA_THIN_ACRYLIC_LIGHTBOX_PRICE_TIERS,
  ULTRA_THIN_ACRYLIC_LIGHTBOX_STANDARD_PROFILE,
  resolveQuoteReadyOfferStructure,
  validateOfferItemsJsonProjection,
} from "../../src/lib/ops/offer-size-ladder";
import { OpsOfferApiError } from "../../src/lib/ops/offers";
import { DEFAULT_PRICE_FACTOR } from "../../src/lib/quotes/pricing";
import { hasNoSizeLadderLabel, NO_SIZE_LADDER_TRELLO_LABEL } from "../../src/lib/quotes/trello";
import type { TrelloCardData, TrelloAttachment } from "../../src/lib/quotes/types";

test("update size ladder excludes source revisions older than 24 hours before counting designs", async () => {
  for (const [name, product, currentNames] of [
    ["UPDATE NEON 210cm", "LED Flex", ["mockup5433.jpg"]],
    ["UPDATE 60cm 3D Frontlit", "3D Frontlit", ["mockup_0915_1156.jpg", "mockup_0915_1157.jpg"]],
  ] as const) {
    const card: TrelloCardData = {
      id: "cardRevisionUpdate", idBoard: "board", name,
      customFields: { Size_1: "210x126cm", Price_1: "835", Product_1: product },
      attachments: [
        // Copied Trello IDs are newer than the preserved attachment date.
        { id: "6aa8c1f5e60dec767822829d", name: "mockup_0912_1001.jpg", date: "2026-09-12T02:05:00Z" },
        { id: "6aa8c1f5e60dec76782282a6", name: "mockup_0912_1002.jpg", date: "2026-09-12T02:05:00Z" },
        ...currentNames.map(name => ({ id: name, name, date: "2026-09-15T03:55:00Z" })),
        { id: "late-generated", name: "mockup_0912_1001_ai_1.jpg", date: "2026-09-16T08:00:00Z" },
      ],
    };
    const before = structuredClone(card);
    const options = { persist: false, projectToTrello: false, commentToTrello: false };
    const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard(card, options);
    assert.equal(result.expectedDesignCount, 1);
    assert.equal(result.sourceMockupCount, currentNames.length);
    assert.deepEqual(result.designs[0]?.sourceMockupNames, currentNames);
    assert.equal(result.issues.includes("anchor_count_below_design_count"), false);
    assert.equal(result.issues.includes("anchor_count_not_evenly_divisible_by_design_count"), false);
    const currentOnly = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
      ...card, attachments: card.attachments?.filter(a => currentNames.some(name => name === a.name)),
    }, options);
    assert.deepEqual(result, currentOnly);
    assert.deepEqual(card, before);
  }
});

test("size ladder source freshness preserves recent independent designs and missing date evidence", async () => {
  const attachments: TrelloAttachment[] = [
    { id: "oldest", name: "Mockup101.jpg", date: "2025-01-01T12:00:00Z" },
    { id: "newest", name: "Mockup102.jpg", date: "2025-01-02T12:00:00Z" },
    { id: "unknown", name: "Mockup103.jpg" },
  ];
  const card: TrelloCardData = {
    id: "boundary", idBoard: "board", name: "LED Flex",
    customFields: { Size_1: "100x60cm", Price_1: "300" }, attachments,
  };
  const options = { persist: false, projectToTrello: false, commentToTrello: false };
  const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard(card, options);
  assert.equal(result.sourceMockupCount, 3);
  assert.ok(result.issues.includes("anchor_count_below_design_count"));
  const later = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
    ...card, attachments: attachments.map(a => a.id === "newest" ? { ...a, date: "2025-01-02T12:00:00.001Z" } : a),
  }, options);
  assert.equal(later.sourceMockupCount, 2);
  const onlyOld = await buildQuoteReadySizeLadderPreflightFromTrelloCard({ ...card, attachments: [attachments[0]!] }, options);
  assert.equal(onlyOld.sourceMockupCount, 1);
});

test("recognizes the no-size-ladder Trello control label", () => {
  assert.equal(hasNoSizeLadderLabel([{ id: "label-1", name: NO_SIZE_LADDER_TRELLO_LABEL }]), true);
  assert.equal(hasNoSizeLadderLabel([{ id: "label-2", name: "KEINE GROESSENLEITER" }]), true);
  assert.equal(hasNoSizeLadderLabel([{ id: "label-3", name: "Kein KI-Video" }]), false);
});

test("no-size-ladder label skips preparation, persistence and Trello projection", async () => {
  const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
    id: "cardNoSizeLadder",
    idBoard: "board-1",
    name: "LED Flex ohne Größenleiter",
    labels: [{ id: "label-1", name: NO_SIZE_LADDER_TRELLO_LABEL }],
    customFields: {
      Size_1: "50x50cm",
      Price_1: "145",
      Product_1: "LED Flex",
    },
    attachments: [{ id: "att-1", name: "Mockup01.jpg" }],
  }, {
    trelloCard: "https://trello.com/c/cardNoSizeLadder",
    persist: true,
    projectToTrello: true,
    commentToTrello: true,
  });

  assert.equal(result.status, "ready");
  assert.equal(result.skipReason, "trello_label_no_size_ladder");
  assert.equal(result.designs.length, 0);
  assert.equal(result.offerItemsJson, null);
  assert.deepEqual(result.trelloProjection, null);
  assert.deepEqual(result.commentProjection, { written: false, skipped: true });
  assert.equal(classifyManualReleaseSizeLadderPreflight(result).decision, "skipped");
});

test("offer_items_json projection validator accepts an omitted or open max quantity", () => {
  const baseItem = {
    section: "LED-Leuchtschild",
    title: "Leuchtschild Design",
    quantity: 1,
    customerUnitPriceNet: 355,
    minQuantity: 1,
  };

  assert.equal(validateOfferItemsJsonProjection(JSON.stringify([baseItem])).length, 1);
  assert.equal(validateOfferItemsJsonProjection(JSON.stringify([{ ...baseItem, maxQuantity: null }])).length, 1);
  assert.equal(validateOfferItemsJsonProjection(JSON.stringify([{
    title: "Leuchtschild Design",
    customerUnitPriceNet: 355,
    selectedByDefault: true,
    quantityEditable: true,
  }])).length, 1);
});

test("Trello offer_items_json size guard still rejects genuinely oversized projections", () => {
  assert.doesNotThrow(() => assertTrelloCustomFieldTextFits("x".repeat(TRELLO_CUSTOM_FIELD_TEXT_MAX_CHARS)));
  assert.throws(
    () => assertTrelloCustomFieldTextFits("x".repeat(TRELLO_CUSTOM_FIELD_TEXT_MAX_CHARS + 1)),
    /maximal 16384 Zeichen/,
  );
});

test("offer_items_json projection validator rejects invalid quantity limits with the item path", () => {
  assert.throws(
    () => validateOfferItemsJsonProjection(JSON.stringify([{
      section: "LED-Leuchtschild",
      title: "Leuchtschild Design",
      quantity: 1,
      customerUnitPriceNet: 355,
      minQuantity: 1,
      maxQuantity: 0,
    }])),
    /Angebotsposition 1: maxQuantity/,
  );
});

test("offer size ladder extracts three anchors from Trello Size Production Shipping fields", () => {
  const extraction = extractOfferSizeLadderAnchorsFromTrelloFields({
    Size_1: "75x45cm",
    Production_1: "100",
    Shipping_1: "120",
    Size_2: "120x72cm",
    Production_2: "190",
    Shipping_2: "210",
    Size_3: "250x150cm",
    Production_3: "520",
    Shipping_3: "610",
  });

  assert.equal(extraction.anchors.length, 3);
  assert.equal(extraction.anchors[0]?.role, "minimum");
  assert.equal(extraction.anchors[0]?.widthCm, 75);
  assert.equal(extraction.anchors[1]?.role, "requested");
  assert.equal(extraction.anchors[1]?.productionPrice, 190);
  assert.equal(extraction.anchors[2]?.role, "max_250");
  assert.equal(extraction.anchors[2]?.shippingPrice, 610);
  assert.deepEqual(extraction.warnings, []);
});

test("offer size ladder extracts anchors from combined Trello custom fields", () => {
  const extraction = extractOfferSizeLadderAnchorsFromTrelloFields({
    Minimum: "80x40cm Production price: $110 Shipping cost: $95",
    Kundenwunsch: "140x70cm Production 220 Shipping 180",
    "250cm": "250x125cm prod 520 ship 590",
  });

  assert.equal(extraction.anchors.length, 3);
  assert.equal(extraction.anchors[0]?.heightCm, 40);
  assert.equal(extraction.anchors[1]?.productionPrice, 220);
  assert.equal(extraction.anchors[2]?.shippingPrice, 590);
});

test("offer size ladder extracts flexible indexed supplier anchors from Trello fields", () => {
  const extraction = extractOfferSizeLadderAnchorsFromTrelloFields({
    Size_1: "90x45cm",
    Price_1: "220",
    Color_1: "Color as Logo",
    Backboard_1: "Cut to Shape",
    Product_1: "LED Flex",
    Size_2: "120x60cm",
    Production_2: "120",
    Shipping_2: "170",
    Size_3: "150x75cm",
    Production_3: "170",
    Shipping_3: "230",
    Size_4: "180x90cm",
    Production_4: "230",
    Shipping_4: "320",
  });

  assert.equal(extraction.anchors.length, 4);
  assert.equal(extraction.anchors[0]?.role, "minimum");
  assert.equal(extraction.anchors[0]?.widthCm, 90);
  assert.equal(extraction.anchors[0]?.productionPrice, 99);
  assert.equal(extraction.anchors[0]?.shippingPrice, 121);
  assert.equal(extraction.anchors[1]?.role, "requested");
  assert.equal(extraction.anchors[2]?.role, "anchor_3");
  assert.equal(extraction.anchors[3]?.role, "anchor_4");
  assert.equal(extraction.anchors[3]?.widthCm, 180);
});

test("offer size ladder schema allows flexible intermediate anchor roles", () => {
  const migration = readFileSync("supabase/migrations/20260710082115_widen_offer_size_anchor_roles.sql", "utf8");
  assert.match(migration, /drop constraint if exists offer_size_quote_anchors_role_check/i);
  assert.match(migration, /add constraint offer_size_quote_anchors_role_check/i);
  assert.match(migration, /role in \('minimum', 'requested', 'max_250'\)/i);
  assert.match(migration, /\^anchor_\(\[3-9\]\|1\[0-9\]\|20\)\$/);
});

test("offer size ladder can extrapolate from flexible anchors without a 250cm quote", async () => {
  const result = await generateOfferSizeLadder({
    trelloCardId: "cardFlexibleAnchors1",
    productModel: "neonflex",
    anchors: [
      { role: "minimum", widthCm: 90, heightCm: 45, productionPrice: 99, shippingPrice: 121 },
      { role: "requested", widthCm: 120, heightCm: 60, productionPrice: 120, shippingPrice: 170 },
      { role: "anchor_3", widthCm: 150, heightCm: 75, productionPrice: 170, shippingPrice: 230 },
      { role: "anchor_4", widthCm: 180, heightCm: 90, productionPrice: 230, shippingPrice: 320 },
    ],
    stepCm: 10,
    maxLongSideCm: 250,
  });

  assert.equal(result.status, "needs_review");
  assert.equal(result.anchorList.length, 4);
  assert.equal(result.anchorList[3]?.role, "anchor_4");
  assert.ok(result.warnings.includes("largest_supplier_anchor_below_250cm_extrapolated"));
  assert.equal(result.options[0]?.longSideCm, 90);
  assert.equal(result.options.find((option) => option.longSideCm === 90)?.isDefault, true);
  assert.equal(result.options.find((option) => option.longSideCm === 180)?.supplierTotalEstimated, 550);
  const option250 = result.options.find((option) => option.longSideCm === 250);
  assert.ok(option250);
  assert.equal(option250!.reviewStatus, "needs_review");
  assert.ok(option250!.issues.includes("extrapolated_beyond_largest_supplier_anchor"));
  assert.ok(option250!.customerUnitPriceNet > 550 * OFFER_SIZE_LADDER_CUSTOMER_FACTOR);
});

test("offer size ladder treats non-250 third supplier field as a flexible anchor", async () => {
  const extraction = extractOfferSizeLadderAnchorsFromTrelloFields({
    Size_1: "100x60cm",
    Production_1: "150",
    Shipping_1: "180",
    Size_2: "120x72cm",
    Production_2: "180",
    Shipping_2: "210",
    Size_3: "150x90cm",
    Production_3: "260",
    Shipping_3: "310",
    Size_4: "170x102cm",
    Production_4: "230",
    Shipping_4: "300",
    Product_1: "LED Flex UV Print Inside",
  });

  assert.equal(extraction.anchors[2]?.role, "anchor_3");
  assert.equal(extraction.anchors[3]?.role, "anchor_4");
  assert.equal(extraction.anchors[3]?.widthCm, 170);

  const result = await generateOfferSizeLadder({
    trelloCardId: "OHAgdEkn",
    productModel: "uv_print",
    anchors: extraction.anchors,
    stepCm: 10,
    maxLongSideCm: 250,
  });

  assert.equal(result.status, "needs_review");
  assert.equal(result.anchorList[3]?.role, "anchor_4");
  assert.ok(result.warnings.includes("anchor_4_larger_but_cheaper_than_anchor_3"));
  assert.ok(result.warnings.includes("largest_supplier_anchor_below_250cm_extrapolated"));
  assert.ok(!result.issues.includes("max_250_larger_but_cheaper_than_anchor_3"));
  assert.ok(result.options.some((option) => option.longSideCm === 250));
});

test("offer size ladder detects LED Flex product custom fields as neonflex", async () => {
  const extraction = extractOfferSizeLadderAnchorsFromTrelloFields({
    Size_1: "80x32cm",
    Production_1: "100",
    Shipping_1: "120",
    Size_2: "120x48cm",
    Production_2: "160",
    Shipping_2: "180",
    Size_3: "250x100cm",
    Production_3: "500",
    Shipping_3: "620",
    Product_1: "LED Flex",
  });

  const result = await generateOfferSizeLadder({
    trelloCardId: "cardLedFlexModel1",
    sourceText: extraction.sourceText,
    anchors: extraction.anchors,
    stepCm: 10,
    maxLongSideCm: 250,
  });

  assert.equal(result.productModel, "neonflex");
  assert.equal(result.status, "draft");
});

test("offer size ladder can build a review ladder from only the minimum supplier anchor", async () => {
  const extraction = extractOfferSizeLadderAnchorsFromTrelloFields({
    Size_1: "100x40cm",
    Price_1: "300",
    Product_1: "LED Flex",
    Color_1: "Color as Logo",
    Backboard_1: "Cut to Shape",
  });

  assert.equal(extraction.anchors.length, 1);
  assert.equal(extraction.anchors[0]?.role, "minimum");
  assert.equal(extraction.anchors[0]?.widthCm, 100);
  assert.equal(extraction.anchors[0]?.productionPrice, 135);
  assert.equal(extraction.anchors[0]?.shippingPrice, 165);

  const result = await generateOfferSizeLadder({
    trelloCardId: "cardSingleAnchor1",
    productModel: "neonflex",
    anchors: extraction.anchors,
    stepCm: 10,
    maxLongSideCm: 250,
  });

  assert.equal(result.status, "needs_review");
  assert.equal(result.anchorList.length, 1);
  assert.ok(result.warnings.includes("single_supplier_anchor_pricing_curve_low_confidence"));
  assert.equal(result.options[0]?.longSideCm, 100);
  assert.equal(result.options.find((option) => option.longSideCm < 100), undefined);
  const option100 = result.options.find((option) => option.longSideCm === 100);
  assert.ok(option100);
  assert.equal(option100!.isDefault, true);
  assert.equal(option100!.supplierTotalEstimated, 300);
  const option120 = result.options.find((option) => option.longSideCm === 120);
  assert.ok(option120);
  assert.equal(option120!.reviewStatus, "needs_review");
  assert.ok(option120!.issues.includes("single_anchor_estimated_size"));
  assert.ok(option120!.supplierTotalEstimated > 300);
});

test("offer size ladder deduplicates an identical repeated supplier anchor", async () => {
  const result = await generateOfferSizeLadder({
    trelloCardId: "cardDuplicateIdenticalAnchor",
    productModel: "neonflex",
    anchors: [
      { role: "minimum", widthCm: 70, heightCm: 30, productionPrice: 111, shippingPrice: 58 },
      { role: "requested", widthCm: 70, heightCm: 30, productionPrice: 111, shippingPrice: 58 },
    ],
    maxLongSideCm: 100,
  });

  assert.equal(result.anchorList.length, 1);
  assert.equal(result.status, "needs_review");
  assert.ok(result.options.find((option) => option.longSideCm === 80)!.supplierTotalEstimated > 169);
});

test("quote ready preflight blocks same-size supplier variants with different prices", async () => {
  const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
    id: "cardSameSizeSupplierVariants",
    idBoard: "board-1",
    name: "LED Flex FilmFest Hamburg Color as Logo",
    desc: "Neon Flex",
    customFields: {
      Size_1: "70x30cm",
      Price_1: "169",
      Product_1: "LED Flex",
      Color_1: "Color as Logo",
      Size_2: "70x30cm",
      Price_2: "216",
      Product_2: "LED Flex",
      Color_2: "RGB",
    },
    attachments: [{ id: "att-1", name: "Mockup01.jpg" }],
  }, {
    trelloCard: "cardSameSizeSupplierVariants",
    maxLongSideCm: 100,
    projectToTrello: false,
    persist: false,
  });

  assert.equal(result.status, "blocked");
  assert.equal(result.offerItemsJson, null);
  assert.ok(result.issues.includes(`design_1:${OFFER_SIZE_LADDER_SAME_SIZE_VARIANT_ISSUE}`));
  assert.ok(result.designs[0]?.sizeLadder.options.every((option) => option.reviewStatus === "blocked"));
  const release = classifyManualReleaseSizeLadderPreflight(result);
  assert.equal(release.decision, "blocked");
});

test("quote ready preflight groups two Neonflex source mockups with one anchor per design", async () => {
  const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
    id: "cardQuoteReadyTwoDesigns",
    idBoard: "board-1",
    name: "LED Flex Lisa 75/100cm Color as Logo",
    desc: "Neon Flex",
    customFields: {
      Size_1: "75x45cm",
      Price_1: "220",
      Product_1: "LED Flex",
      Color_1: "Color as Logo",
      Backboard_1: "Cut to Shape",
      Size_2: "100x60cm",
      Price_2: "300",
      Product_2: "LED Flex",
      Color_2: "Warmweiss",
      Backboard_2: "Cut to Shape",
    },
    attachments: [
      { id: "att-1", name: "Mockup01.jpg" },
      { id: "att-2", name: "Mockup02.jpg" },
      { id: "att-3", name: "Mockup02_ai_1.jpg" },
    ],
  }, {
    trelloCard: "https://trello.com/c/cardQuoteReadyTwoDesigns/test",
    stepCm: 10,
    maxLongSideCm: 120,
    projectToTrello: false,
    persist: false,
  });

  assert.equal(result.expectedDesignCount, 2);
  assert.equal(result.sourceMockupCount, 2);
  assert.equal(result.anchorCount, 2);
  assert.equal(result.designs.length, 2);
  assert.equal(result.designs[0]?.anchorFieldIndexes.join(","), "1");
  assert.equal(result.designs[1]?.anchorFieldIndexes.join(","), "2");
  assert.equal(result.designs[0]?.sizeLadder.options[0]?.longSideCm, 75);
  assert.equal(result.designs[1]?.sizeLadder.options[0]?.longSideCm, 100);
  assert.equal(result.status, "needs_review");
  assert.ok(result.warnings.includes("design_1:single_supplier_anchor_pricing_curve_low_confidence"));
  assert.ok(result.offerItemsJson);
  const items = JSON.parse(result.offerItemsJson || "[]") as Array<Record<string, unknown>>;
  assert.equal(items.some((item) => item.title === "Leuchtschild Design 1"), true);
  assert.equal(items.some((item) => item.title === "Leuchtschild Design 2"), true);
  assert.equal(items.every((item) => item.quantityEditable === true), true);
  assert.equal(items.every((item) => item.maxQuantity === undefined), true);
});

test("quote ready two-design ladder fits into the Trello text custom field", async () => {
  const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
    id: "6a560ca840b187f4b219d0da",
    idBoard: "board-1",
    name: "LED Flex Jan smallest size plus 60cm Orange",
    desc: "Neon Flex",
    customFields: {
      Size_1: "45x37cm",
      Price_1: "120",
      Product_1: "LED Flex",
      Color_1: "Orange",
      Backboard_1: "Formzuschnitt",
      Usage_1: "Innen",
      Size_2: "60x60cm",
      Price_2: "157",
      Product_2: "LED Flex",
      Color_2: "Orange",
      Backboard_2: "Formzuschnitt",
      Usage_2: "Innen",
    },
    attachments: [
      { id: "att-4694", name: "Mockup4694.jpg" },
      { id: "att-4695", name: "Mockup4695.jpg" },
    ],
  }, {
    trelloCard: "6a560ca840b187f4b219d0da",
    stepCm: 10,
    maxLongSideCm: 250,
    projectToTrello: false,
    persist: false,
  });

  assert.equal(result.expectedDesignCount, 2);
  assert.ok(result.offerItemsJson);
  const items = JSON.parse(result.offerItemsJson || "[]") as Array<Record<string, unknown>>;
  assert.equal(items.length, 42);
  assert.ok((result.offerItemsJson || "").length <= TRELLO_CUSTOM_FIELD_TEXT_MAX_CHARS);
  assert.equal(items.every((item) => item.sizeLadder === undefined), true);
  assert.equal(items.every((item) => item.section === undefined), true);
  assert.equal(items.every((item) => item.quantity === undefined), true);
  assert.equal(items.every((item) => item.selectable === undefined), true);
  assert.equal(items.every((item) => item.minQuantity === undefined), true);
});

test("quote ready four-design ladder stays within Trello text custom field limits", async () => {
  const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
    id: "6a95335180cc50fd98c35e12",
    idBoard: "board-1",
    name: "3 Designs Check Info LED Neon Flex | Oliver Leismann | Smallest Size",
    desc: "LED Neon Flex",
    customFields: {
      Size_1: "80x14cm",
      Price_1: "117",
      Product_1: "LED Flex",
      Color_1: "Rot",
      Backboard_1: "Formzuschnitt",
      Size_2: "60x18cm",
      Price_2: "97",
      Product_2: "LED Flex",
      Color_2: "Kaltweiß",
      Backboard_2: "Formzuschnitt",
      Size_3: "90x13cm",
      Price_3: "126",
      Product_3: "LED Flex",
      Color_3: "Rot + Kaltweiß",
      Backboard_3: "Formzuschnitt",
      Size_4: "90x12cm",
      Price_4: "148",
      Product_4: "LED Flex",
      Color_4: "Kaltweiß",
      Backboard_4: "Formzuschnitt",
      Usage: "Innen",
    },
    attachments: [
      { id: "att-5254", name: "Mockup5254.jpg" },
      { id: "att-5255", name: "Mockup5255.jpg" },
      { id: "att-5256", name: "Mockup5256.jpg" },
      { id: "att-5257", name: "Mockup5257.jpg" },
    ],
  }, {
    trelloCard: "6a95335180cc50fd98c35e12",
    stepCm: 10,
    maxLongSideCm: 250,
    projectToTrello: false,
    persist: false,
  });

  assert.equal(result.expectedDesignCount, 4);
  assert.equal(result.designs.length, 4);
  assert.ok(result.offerItemsJson);
  const items = JSON.parse(result.offerItemsJson || "[]") as Array<Record<string, unknown>>;
  assert.equal(items.length, 72);
  assert.ok((result.offerItemsJson || "").length <= TRELLO_CUSTOM_FIELD_TEXT_MAX_CHARS);
  assert.equal(items.filter((item) => item.selectedByDefault === true).length, 4);
  assert.equal(items.every((item) => item.quantityEditable === true), true);
  assert.equal(items.every((item) => typeof item.customerUnitPriceNet === "number"), true);
  assert.equal(items.every((item) => typeof item.title === "string" && typeof item.description === "string"), true);
  assert.equal(items.every((item) => item.section === undefined), true);
  assert.equal(items.every((item) => item.quantity === undefined), true);
  assert.equal(items.every((item) => item.selectable === undefined), true);
  assert.equal(items.every((item) => item.minQuantity === undefined), true);
  assert.equal(validateOfferItemsJsonProjection(result.offerItemsJson || "[]").length, 72);
});

test("quote ready five-design ladder reads product 5 from the description and fits Trello", async () => {
  const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
    id: "cardQuoteReadyFiveDesigns",
    idBoard: "board-1",
    name: "LED Neon Flex | Five designs | smallest size possible | cool white | cut to shape",
    desc: "Price\\_5: 69 | Size\\_5: 40 x 23 cm | Color\\_5: Kaltweiß | Backboard\\_5: Formzuschnitt",
    customFields: {
      Size_1: "40x34cm",
      Price_1: "84",
      Color_1: "Kaltweiß",
      Backboard_1: "Formzuschnitt",
      Size_2: "37x40cm",
      Price_2: "91",
      Color_2: "Kaltweiß",
      Backboard_2: "Formzuschnitt",
      Size_3: "40x27cm",
      Price_3: "78",
      Color_3: "Kaltweiß",
      Backboard_3: "Formzuschnitt",
      Size_4: "31x40cm",
      Price_4: "91",
      Color_4: "Kaltweiß",
      Backboard_4: "Formzuschnitt",
      Usage: "Innen",
    },
    attachments: [1, 2, 3, 4, 5].map((index) => ({
      id: `att-${index}`,
      name: `Mockup${5280 + index}.jpg`,
    })),
  }, {
    trelloCard: "cardQuoteReadyFiveDesigns",
    stepCm: 10,
    maxLongSideCm: 250,
    projectToTrello: false,
    persist: false,
  });

  assert.equal(result.expectedDesignCount, 5);
  assert.equal(result.anchorCount, 5);
  assert.equal(result.designs.length, 5);
  assert.equal(result.designs[4]?.anchorFieldIndexes.join(","), "5");
  assert.equal(result.designs[4]?.sizeLadder.options.find((option) => option.isDefault)?.sizeLabel, "40 x 23cm");
  assert.equal(result.designs[4]?.sizeLadder.options.find((option) => option.isDefault)?.customerUnitPriceNet, 155);
  assert.ok(result.offerItemsJson);
  assert.ok((result.offerItemsJson || "").length <= TRELLO_CUSTOM_FIELD_TEXT_MAX_CHARS);
  const items = validateOfferItemsJsonProjection(result.offerItemsJson || "[]");
  assert.equal(items.length, 110);
  assert.equal(items.filter((item) => item.selectedByDefault === true).length, 5);
  assert.equal(items.filter((item) => item.selectedByDefault === undefined).length, 105);
  assert.equal(items.some((item) => item.title === "Design 5" && item.description === "Größe: 40 x 23cm · Kaltweiß · Formzuschnitt"), true);
  assert.equal(classifyManualReleaseSizeLadderPreflight(result).decision, "ready");
});

test("manual release fills all Neon size tables on a numbered mixed offer", async () => {
  const shape = "Leuchtfarbe: Warmweiß\nRückplatte: Formzuschnitt";
  const variant = (design: number, size: string, technique: string, unitPriceNet: number) => ({
    title: `Design ${design} · Motiv`,
    description: `Größe: ${size}\n${shape}\n${technique}`,
    unitPriceNet,
    discountPercent: 20,
    quantityEditable: true,
  });
  const originalItems = [
    variant(1, "75 x 20 cm", "LED Neon Flex", 123),
    variant(1, "250 x 65 cm", "LED Neon Flex", 533),
    variant(2, "200 x 48 cm", "3D Backlit", 803),
    variant(2, "350 x 84 cm", "3D Backlit", 1742),
    variant(3, "80 x 21 cm", "LED Neon Flex mit UV-Druck", 152),
    variant(3, "150 x 40 cm", "LED Neon Flex mit UV-Druck", 327),
    variant(4, "Ø 120 cm", "Neon Halo mit Deckenabhängung", 399),
    variant(4, "Ø 150 cm", "Neon Halo mit Deckenabhängung", 623),
    variant(5, "31,4 x 50 cm", "LED Neon Flex mit UV-Druck", 99),
  ];
  const card = {
    id: "cardMixedNeonFive",
    idBoard: "board-1",
    name: "Gemischtes Angebot",
    desc: originalItems.slice(4).map((item, index) => {
      const priceIndex = index + 5;
      const size = item.description.split("\n")[0]?.slice("Größe: ".length);
      return `Price_${priceIndex}: ${item.unitPriceNet}\nSize_${priceIndex}: ${size}`;
    }).join("\n"),
    customFields: {
      offer_items_json: JSON.stringify(originalItems),
      Product_2: "3D Backlit",
      Size_1: "75 x 20 cm",
      Price_1: "123",
      Size_2: "250 x 65 cm",
      Price_2: "533",
      Size_3: "200 x 48 cm",
      Price_3: "803",
      Size_4: "350 x 84 cm",
      Price_4: "1742",
      "NT-Number": "2.5",
    },
    attachments: [1, 2, 3, 4, 5].map((index) => ({ id: `att-${index}`, name: `Mockup${index}.jpg` })),
  };
  const input = { projectToTrello: false, persist: false };
  const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard(card, input);

  assert.equal(classifyManualReleaseSizeLadderPreflight(result).decision, "ready");
  assert.deepEqual(result.designs.map((design) => [design.designIndex, design.anchorFieldIndexes]), [
    [1, [1, 2]], [3, [5, 6]], [5, [9]],
  ]);
  assert.equal(result.designs.every((design) => design.sizeLadder.options.at(-1)?.longSideCm === 250), true);
  assert.ok(result.offerItemsJson);
  const items = validateOfferItemsJsonProjection(result.offerItemsJson);
  assert.equal(items.length, 62);
  assert.deepEqual(items.filter((item) => item.unitPriceNet !== undefined), originalItems);
  assert.deepEqual(items.filter((item) => /Design [24] ·/.test(String(item.title))), originalItems.filter(
    (item) => /Design [24] ·/.test(item.title),
  ));
  const newItem = items.find((item) => item.title === "Design 3 · Motiv" && String(item.description).startsWith("Größe: 160 x"));
  assert.match(String(newItem?.description), /\nLeuchtfarbe: Warmweiß\nRückplatte: Formzuschnitt/);
  assert.equal(newItem?.discountPercent, 20);
  assert.equal(newItem?.selectedByDefault, false);
  assert.ok(Number(newItem?.customerUnitPriceNet) > 327 * 2.5);

  const repeated = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
    ...card, customFields: { ...card.customFields, offer_items_json: result.offerItemsJson },
  }, input);
  assert.equal(repeated.offerItemsJson, result.offerItemsJson);

  const verboseItems = originalItems.map((item) => ({
    ...item, description: `${item.description}\n${"Technische Ausführung gemäß Motiv. ".repeat(5)}`,
  }));
  const withVerboseItems = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
    ...card, customFields: { ...card.customFields, offer_items_json: JSON.stringify(verboseItems) },
  }, input);
  assert.equal(classifyManualReleaseSizeLadderPreflight(withVerboseItems).decision, "ready");
  const compact = validateOfferItemsJsonProjection(withVerboseItems.offerItemsJson || "");
  assert.equal(compact.length, 62);
  assert.ok(compact.some((item) => item.inheritDesignDescription === true));
  assert.deepEqual(compact.filter((item) => item.unitPriceNet !== undefined), verboseItems);

  const conflicting = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
    ...card, customFields: { ...card.customFields, Price_1: "999" },
  }, input);
  assert.equal(classifyManualReleaseSizeLadderPreflight(conflicting).decision, "blocked");
  assert.equal(conflicting.offerItemsJson, null);
});

test("quote ready description continuation rejects a missing product index", async () => {
  await assert.rejects(
    () => buildQuoteReadySizeLadderPreflightFromTrelloCard({
      id: "cardQuoteReadyMissingFive",
      idBoard: "board-1",
      name: "LED Neon Flex | Six designs",
      desc: "Price_6: 75 | Size_6: 50 x 30 cm",
      customFields: {
        Size_1: "40x30cm", Price_1: "80",
        Size_2: "40x30cm", Price_2: "80",
        Size_3: "40x30cm", Price_3: "80",
        Size_4: "40x30cm", Price_4: "80",
      },
      attachments: [1, 2, 3, 4, 5, 6].map((index) => ({ id: `att-${index}`, name: `Mockup${index}.jpg` })),
    }, {
      trelloCard: "cardQuoteReadyMissingFive",
      projectToTrello: false,
      persist: false,
    }),
    /Price_5 und Size_5/,
  );
});

test("quote ready structure uses one source mockup per Neon design and two for every paired sign type", () => {
  const cases = [
    { name: "LED Neon Flex", expectedType: "neon", expectedDivisor: 1 },
    { name: "3D Frontlit Letters", expectedType: "three_d", expectedDivisor: 2 },
    { name: "3D Backlit Letters", expectedType: "three_d", expectedDivisor: 2 },
    { name: "3D Non-Lit Letters", expectedType: "three_d", expectedDivisor: 2 },
    { name: "Full Glow Letters", expectedType: "three_d", expectedDivisor: 2 },
    { name: "Ultra Thin Acrylic Lightbox", expectedType: "ultra_thin", expectedDivisor: 2 },
    { name: "Ultra Thin Acrylic Box", expectedType: "ultra_thin", expectedDivisor: 2 },
    { name: "Ultra Thin Lightbox", expectedType: "ultra_thin", expectedDivisor: 2 },
    { name: "LED Leuchtkasten Slim", expectedType: "ultra_thin", expectedDivisor: 2 },
    { name: "Ultra Thin LED Neon Flex", expectedType: "neon", expectedDivisor: 1 },
    { name: "Double-sided Ultra-Thin Acrylic Lightbox", expectedType: "lightbox_double_sided", expectedDivisor: 2 },
    { name: "Lightbox Double Sided", expectedType: "lightbox_double_sided", expectedDivisor: 2 },
    { name: "Acrylic Lightbox", expectedType: "acrylic_lightbox", expectedDivisor: 2 },
    { name: "Lightbox New Design Volkan", expectedType: "lightbox", expectedDivisor: 2 },
    { name: "Marque Letters selfstanding", expectedType: "marquee", expectedDivisor: 2 },
    { name: "Marquee Letters wall mounted", expectedType: "marquee", expectedDivisor: 2 },
    { name: "Marquees Letter Set", expectedType: "marquee", expectedDivisor: 2 },
    { name: "3D Marqueee Bulb Letters", expectedType: "marquee", expectedDivisor: 2 },
  ] as const;

  for (const entry of cases) {
    const structure = resolveQuoteReadyOfferStructure({
      id: `card-${entry.expectedType}`,
      name: entry.name,
      customFields: {},
      attachments: [],
    });
    assert.equal(structure.productType, entry.expectedType, entry.name);
    assert.equal(structure.sourceMockupsPerDesign, entry.expectedDivisor, entry.name);
  }
});

test("standard Ultra Thin uses the configured supplier totals and existing customer factor", async () => {
  const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
    id: "cardUltraThinExact50",
    idBoard: "board-1",
    name: "Ultra Thin Acrylic Lightbox | 50cm | Blue",
    customFields: {
      Size_1: "50x40cm",
      Price_1: "999",
      Product_1: "Ultra Thin Acrylic",
    },
    attachments: [
      { id: "att-1", name: "Mockup01.jpg" },
      { id: "att-2", name: "Mockup02.jpg" },
    ],
  }, {
    trelloCard: "cardUltraThinExact50",
    projectToTrello: false,
    persist: false,
  });

  assert.equal(DEFAULT_PRICE_FACTOR, 2.3);
  assert.equal(OFFER_SIZE_LADDER_CUSTOMER_FACTOR, DEFAULT_PRICE_FACTOR);
  assert.deepEqual(
    ULTRA_THIN_ACRYLIC_LIGHTBOX_PRICE_TIERS.map((tier) => [
      tier.longSideCm,
      tier.totalSupplierCostUsd,
      tier.corridorMinUsd,
      tier.corridorMaxUsd,
    ]),
    [
      [30, 75, 70, 80],
      [40, 100, 95, 145],
      [50, 125, 110, 165],
      [60, 155, 150, 180],
      [70, 190, 185, 190],
      [80, 235, 190, 305],
      [90, 270, 225, 355],
      [100, 320, 280, 380],
      [110, 395, 300, 470],
      [120, 480, 440, 520],
      [130, 500, 380, 595],
      [140, 555, 420, 660],
      [150, 610, 465, 730],
    ],
  );
  assert.equal(result.status, "ready");
  assert.equal(result.structureProductType, "ultra_thin");
  assert.equal(result.designs.length, 1);
  assert.equal(result.designs[0]?.productModel, "acryl_light_box");
  assert.deepEqual(result.warnings, []);
  assert.equal(result.designs[0]?.sizeLadder.options.length, 11);

  const minimum = result.designs[0]?.sizeLadder.options.find((option) => option.isDefault);
  assert.equal(minimum?.longSideCm, 50);
  assert.equal(minimum?.supplierTotalEstimated, 125);
  assert.equal(
    Number(((minimum?.productionPriceEstimated || 0) + (minimum?.shippingPriceEstimated || 0)).toFixed(2)),
    minimum?.supplierTotalEstimated,
  );
  assert.equal(minimum?.customerUnitPriceNet, 285);
  assert.equal(minimum?.metadata.pricing_profile, ULTRA_THIN_ACRYLIC_LIGHTBOX_STANDARD_PROFILE);
  assert.equal(minimum?.metadata.supplier_total_includes_supplier_shipping, true);

  const maximum = result.designs[0]?.sizeLadder.options.at(-1);
  assert.equal(maximum?.longSideCm, ULTRA_THIN_ACRYLIC_LIGHTBOX_MAX_LONG_SIDE_CM);
  assert.equal(maximum?.supplierTotalEstimated, 610);
  assert.equal(maximum?.customerUnitPriceNet, 1400);
  const offerItems = JSON.parse(result.offerItemsJson || "[]") as Array<Record<string, unknown>>;
  assert.equal(offerItems.length, 11);
  assert.match(String(offerItems[0]?.title), /LED Leuchtkasten Slim/);
  assert.equal(offerItems[0]?.pricingProfile, ULTRA_THIN_ACRYLIC_LIGHTBOX_STANDARD_PROFILE);
  assert.equal(offerItems[0]?.customerUnitPriceNet, 285);
  assert.equal(classifyManualReleaseSizeLadderPreflight(result).decision, "ready");
});

test("Ultra Thin intake labels allow Indoor while actual Outdoor evidence stays excluded", async () => {
  const card = {
    id: "ultraThinIntakeRegression",
    name: "Ultra-thin acrylic light box | Smallest Size | Color as logo | cut to shape",
    desc: "Additional Information:\nIndoor/Outdoor: Indoor\nBackboard: CUT TO SHAPE\nAngefragte Groesse: 150 cm",
    customFields: { Usage: "Innen", Size_1: "30x26cm", Price_1: "78", Color_1: "Farbe wie im Logo" },
    attachments: [{ id: "a", name: "mockup_0911_1522.jpg" }, { id: "b", name: "mockup_0911_1523.jpg" }],
  };
  const readOnly = { persist: false, projectToTrello: false, commentToTrello: false };
  const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard(card, readOnly);
  assert.equal(classifyManualReleaseSizeLadderPreflight(result).decision, "ready");
  const options = result.designs[0]!.sizeLadder.options;
  assert.equal(options.length, 13);
  assert.equal(options[0]!.sizeLabel, "30 x 26cm");
  assert.equal(options[0]!.supplierTotalEstimated, 75);
  assert.equal(options[0]!.customerUnitPriceNet, 170);
  assert.equal(options.at(-1)!.longSideCm, 150);
  assert.equal(options.at(-1)!.supplierTotalEstimated, 610);
  assert.equal(options.filter(option => option.isDefault).length, 1);

  for (const input of [
    { ...card, desc: card.desc.replace("Indoor/Outdoor: Indoor", "Indoor / Outdoor: Outdoor") },
    { ...card, customFields: { ...card.customFields, Usage: "Outdoor" } },
    { ...card, desc: card.desc + "\nIP67" },
    { ...card, desc: card.desc + "\nRGBW" },
  ]) {
    const blocked = await buildQuoteReadySizeLadderPreflightFromTrelloCard(input, readOnly);
    assert.equal(blocked.skipReason, "ultra_thin_non_standard_requires_manual_review");
    assert.equal(blocked.offerItemsJson, null);
  }
  const supplierOutdoor = await buildQuoteReadySizeLadderPreflightFromTrelloCard(card, {
    ...readOnly, sourceText: "Supplier PDF extra info: outdoor",
  });
  assert.equal(supplierOutdoor.skipReason, "ultra_thin_non_standard_requires_manual_review");
});

test("standard Ultra Thin keeps the longest-side intermediate size and reuses Neon interpolation", async () => {
  const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
    id: "cardUltraThinIntermediate",
    idBoard: "board-1",
    name: "Ultra Thin Acrylic Lightbox | 37x51cm",
    customFields: {
      Size_1: "37x51cm",
      Product_1: "Ultra Thin Acrylic",
    },
    attachments: [
      { id: "att-1", name: "Mockup01.jpg" },
      { id: "att-2", name: "Mockup02.jpg" },
    ],
  }, {
    trelloCard: "cardUltraThinIntermediate",
    projectToTrello: false,
    persist: false,
  });

  const minimum = result.designs[0]?.sizeLadder.options.find((option) => option.isDefault);
  assert.equal(minimum?.longSideCm, 51);
  assert.equal(minimum?.widthCm, 37);
  assert.equal(minimum?.heightCm, 51);
  const neon = await generateOfferSizeLadder({
    trelloCardId: "neonInterpolationReference",
    productModel: "neonflex",
    anchors: [
      { role: "minimum", widthCm: 36.3, heightCm: 50, productionPrice: 56.25, shippingPrice: 68.75 },
      { role: "requested", widthCm: 43.5, heightCm: 60, productionPrice: 69.75, shippingPrice: 85.25 },
    ],
    stepCm: 1,
    maxLongSideCm: 60,
    persist: false,
  });
  const neon51 = neon.options.find(option => option.longSideCm === 51)!;
  assert.equal(minimum?.supplierTotalEstimated, neon51.supplierTotalEstimated);
  assert.equal(minimum?.customerUnitPriceNet, neon51.customerUnitPriceNet);
  assert.ok(minimum!.supplierTotalEstimated > 125 && minimum!.supplierTotalEstimated < 155);
  assert.deepEqual(result.designs[0]?.sizeLadder.options.slice(0, 3).map(option => option.longSideCm), [51, 60, 70]);
});

test("Ultra Thin preserves every configured total, shape parity and NT-Number precedence", async () => {
  for (const size of ["30x30cm", "30x20cm"]) {
    const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
      id: "ultraThinAllTiers",
      name: "Ultra Thin Acrylic Lightbox",
      customFields: { Size_1: size, "NT-Number": "3", Price_1: "999", Shipping_1: "999" },
      attachments: [{ id: "a", name: "Mockup01.jpg" }, { id: "b", name: "Mockup02.jpg" }],
    }, { persist: false, projectToTrello: false, customerFactor: 7 });
    const options = result.designs[0]!.sizeLadder.options;
    assert.equal(options.length, 13);
    for (const [index, tier] of ULTRA_THIN_ACRYLIC_LIGHTBOX_PRICE_TIERS.entries()) {
      const option = options[index]!;
      assert.equal(option.longSideCm, tier.longSideCm);
      assert.equal(option.supplierTotalEstimated, tier.totalSupplierCostUsd);
      assert.equal(Number((option.productionPriceEstimated + option.shippingPriceEstimated).toFixed(2)), tier.totalSupplierCostUsd);
      assert.equal(option.customerFactor, 3);
      assert.equal(option.customerUnitPriceNet, tier.totalSupplierCostUsd * 3);
      assert.equal(option.metadata.configured_guidance_only, tier.longSideCm > 100);
    }
    assert.equal(classifyManualReleaseSizeLadderPreflight(result).decision, "ready");
  }
});

test("Ultra Thin near-boundary dimensions keep 150 cm at exactly 610 USD with only one default", async () => {
  const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
    id: "ultraThinNearBoundary",
    name: "Ultra Thin Acrylic Lightbox",
    customFields: { Size_1: "149.9x100cm" },
    attachments: [{ id: "a", name: "Mockup01.jpg" }, { id: "b", name: "Mockup02.jpg" }],
  }, { persist: false, projectToTrello: false });
  const options = result.designs[0]!.sizeLadder.options;
  assert.deepEqual(options.map(option => option.longSideCm), [149.9, 150]);
  assert.equal(options.at(-1)?.supplierTotalEstimated, 610);
  assert.equal(options.filter(option => option.isDefault).length, 1);
  assert.equal(options[0]?.widthCm, 149.9);
});

test("standard Ultra Thin accepts 150cm exactly and keeps larger sizes manual", async () => {
  const exactBoundary = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
    id: "cardUltraThin150",
    idBoard: "board-1",
    name: "Ultra Thin Acrylic Lightbox | 150cm",
    customFields: { Size_1: "150x60cm", Product_1: "Ultra Thin Acrylic" },
    attachments: [
      { id: "att-1", name: "Mockup01.jpg" },
      { id: "att-2", name: "Mockup02.jpg" },
    ],
  }, {
    trelloCard: "cardUltraThin150",
    projectToTrello: false,
    persist: false,
  });
  assert.equal(exactBoundary.status, "ready");
  assert.equal(exactBoundary.designs[0]?.sizeLadder.options.length, 1);
  assert.equal(exactBoundary.designs[0]?.sizeLadder.options[0]?.supplierTotalEstimated, 610);
  assert.equal(exactBoundary.designs[0]?.sizeLadder.options[0]?.customerUnitPriceNet, 1400);
  assert.equal(classifyManualReleaseSizeLadderPreflight(exactBoundary).decision, "ready");
  assert.equal(ULTRA_THIN_ACRYLIC_LIGHTBOX_MAX_ASPECT_RATIO, 4);

  const historicalSlimFormat = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
    id: "cardUltraThin150x39",
    idBoard: "board-1",
    name: "Ultra Thin Acrylic Lightbox | 150x39cm",
    customFields: { Size_1: "150x39cm", Product_1: "Ultra Thin Acrylic" },
    attachments: [
      { id: "att-1", name: "Mockup01.jpg" },
      { id: "att-2", name: "Mockup02.jpg" },
    ],
  }, {
    trelloCard: "cardUltraThin150x39",
    projectToTrello: false,
    persist: false,
  });
  assert.equal(historicalSlimFormat.skipReason, null);
  assert.equal(classifyManualReleaseSizeLadderPreflight(historicalSlimFormat).decision, "ready");

  const aboveBoundary = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
    id: "cardUltraThin151",
    idBoard: "board-1",
    name: "Ultra Thin Acrylic Lightbox | 151cm",
    customFields: { Size_1: "151x60cm", Product_1: "Ultra Thin Acrylic" },
    attachments: [
      { id: "att-1", name: "Mockup01.jpg" },
      { id: "att-2", name: "Mockup02.jpg" },
    ],
  }, {
    trelloCard: "cardUltraThin151",
    projectToTrello: false,
    persist: false,
  });
  assert.equal(aboveBoundary.skipReason, "ultra_thin_size_over_150cm_requires_manual_review");
  assert.equal(aboveBoundary.designs.length, 0);
  assert.equal(aboveBoundary.offerItemsJson, null);
  assert.equal(classifyManualReleaseSizeLadderPreflight(aboveBoundary).decision, "skipped");

  const unusualFormat = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
    id: "cardUltraThin150x1",
    idBoard: "board-1",
    name: "Ultra Thin Acrylic Lightbox | 150x1cm",
    customFields: { Size_1: "150x1cm", Product_1: "Ultra Thin Acrylic" },
    attachments: [
      { id: "att-1", name: "Mockup01.jpg" },
      { id: "att-2", name: "Mockup02.jpg" },
    ],
  }, {
    trelloCard: "cardUltraThin150x1",
    projectToTrello: false,
    persist: false,
  });
  assert.equal(unusualFormat.skipReason, "ultra_thin_unusual_format_requires_manual_review");
  assert.equal(classifyManualReleaseSizeLadderPreflight(unusualFormat).decision, "skipped");
});

test("Ultra Thin special variants and neighboring lightbox products stay outside the standard ladder", async () => {
  for (const entry of [
    { id: "cardUltraThinRgb", name: "Ultra Thin Acrylic Lightbox RGB Outdoor | 80cm" },
    { id: "cardUltraThinRgbw", name: "Ultra Thin Acrylic Lightbox RGBW | 80cm" },
    { id: "cardUltraThinIp68", name: "Ultra Thin Acrylic Lightbox IP68 | 80cm" },
    { id: "cardUltraThinSpecialBuild", name: "Ultra Thin Acrylic Lightbox Sonderbau | 80cm" },
    { id: "cardUltraThinBacklitUpdate", name: "Ultra Thin Acrylic Backlit (Update-Reihe) | 80cm" },
  ]) {
    const special = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
      id: entry.id,
      idBoard: "board-1",
      name: entry.name,
      customFields: { Size_1: "80x50cm", Product_1: "Ultra Thin Acrylic" },
      attachments: [
        { id: "att-1", name: "Mockup01.jpg" },
        { id: "att-2", name: "Mockup02.jpg" },
      ],
    }, {
      trelloCard: entry.id,
      projectToTrello: false,
      persist: false,
    });
    assert.equal(special.skipReason, "ultra_thin_non_standard_requires_manual_review", entry.name);
    assert.equal(classifyManualReleaseSizeLadderPreflight(special).decision, "skipped", entry.name);
  }

  for (const entry of [
    { id: "cardAcrylicNeighbor", name: "Acrylic Lightbox | 80cm", expectedType: "acrylic_lightbox" },
    { id: "cardDoubleSidedNeighbor", name: "Double-sided Lightbox | 80cm", expectedType: "lightbox_double_sided" },
  ] as const) {
    const neighbor = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
      id: entry.id,
      idBoard: "board-1",
      name: entry.name,
      customFields: { Size_1: "80x50cm", Price_1: "235", Product_1: "Lightbox" },
      attachments: [
        { id: "att-1", name: "Mockup01.jpg" },
        { id: "att-2", name: "Mockup02.jpg" },
      ],
    }, {
      trelloCard: entry.id,
      projectToTrello: false,
      persist: false,
    });
    assert.equal(neighbor.structureProductType, entry.expectedType);
    assert.equal(classifyManualReleaseSizeLadderPreflight(neighbor).decision, "skipped");
  }
});

test("Ultra Thin outside the configured minimum, unreadable sizes and the no-ladder label stay manual", async () => {
  for (const [size, reason] of [
    ["29x20cm", "ultra_thin_size_below_30cm_requires_manual_review"],
    ["150.1x60cm", "ultra_thin_size_over_150cm_requires_manual_review"],
    ["unbekannt", "ultra_thin_size_unreadable_requires_manual_review"],
  ]) {
    const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
      id: "ultraThinManual", name: "Ultra Thin Acrylic Lightbox", customFields: { Size_1: size },
      attachments: [{ id: "a", name: "Mockup01.jpg" }, { id: "b", name: "Mockup02.jpg" }],
    }, { projectToTrello: false, persist: false });
    assert.equal(result.skipReason, reason);
    assert.equal(result.offerItemsJson, null);
    assert.equal(classifyManualReleaseSizeLadderPreflight(result).decision, "skipped");
  }
  const noLadder = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
    id: "ultraThinDisabled", name: "Ultra Thin Acrylic Lightbox", customFields: { Size_1: "50x40cm" },
    labels: [{ id: "no-ladder", name: NO_SIZE_LADDER_TRELLO_LABEL }],
    attachments: [],
  }, { projectToTrello: false, persist: false });
  assert.equal(noLadder.skipReason, "trello_label_no_size_ladder");
  assert.equal(noLadder.offerItemsJson, null);
});

test("Ultra Thin preserves additional entered intermediate sizes like Neon anchors", async () => {
  const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
    id: "ultraThinRequestedSizes", name: "Ultra Thin Acrylic Lightbox",
    customFields: { Size_1: "50x40cm", Size_2: "75x60cm", Size_3: "95x76cm" },
    attachments: [{ id: "a", name: "Mockup01.jpg" }, { id: "b", name: "Mockup02.jpg" }],
  }, { projectToTrello: false, persist: false });
  const options = result.designs[0]!.sizeLadder.options;
  assert.equal(result.status, "ready");
  assert.deepEqual(options.slice(0, 8).map(option => option.longSideCm), [50, 60, 70, 75, 80, 90, 95, 100]);
  assert.equal(options.filter(option => option.isDefault).length, 1);
  assert.equal(options.at(-1)?.supplierTotalEstimated, 610);
});

test("an owned Ultra Thin projection is cleared when the card becomes a manual special case", async () => {
  const originalFetch = globalThis.fetch;
  const originalTrelloKey = process.env.TRELLO_API_KEY;
  const originalTrelloToken = process.env.TRELLO_TOKEN;
  const originalSupabaseUrl = process.env.SUPABASE_URL;
  const originalSupabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.TRELLO_API_KEY = "trello-key";
  process.env.TRELLO_TOKEN = "trello-token";
  process.env.SUPABASE_URL = "https://supabase.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
  let updateBody: string | null = null;
  let supersededStatus = "";
  globalThis.fetch = (async (input, init) => {
    const url = String(input);
    const method = String(init?.method || "GET").toUpperCase();
    if (url.startsWith("https://api.trello.com/") && method === "PUT") {
      updateBody = String(init?.body || "");
      return new Response(null, { status: 200 });
    }
    if (url.includes("/rest/v1/offer_size_quote_anchor_sets") && method === "GET") {
      const parsedUrl = new URL(url);
      assert.equal(parsedUrl.searchParams.get("trello_card_id"), "eq.cardUltraThinBecameRgb");
      assert.equal(parsedUrl.searchParams.get("status"), "neq.superseded");
      return new Response(JSON.stringify([{
        id: "owned-ultra-special",
        metadata: { pricing_profile: ULTRA_THIN_ACRYLIC_LIGHTBOX_STANDARD_PROFILE },
      }]), { status: 200 });
    }
    if (url.includes("/rest/v1/offer_size_quote_anchor_sets") && method === "PATCH") {
      supersededStatus = String(JSON.parse(String(init?.body || "{}")).status || "");
      return new Response(null, { status: 204 });
    }
    return new Response(`unexpected ${method} ${url}`, { status: 500 });
  }) as typeof fetch;

  try {
    const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
      id: "cardUltraThinBecameRgb",
      idBoard: "board-1",
      name: "Ultra Thin Acrylic Lightbox RGB | 80cm",
      customFields: {
        Size_1: "80x50cm",
        Product_1: "Ultra Thin Acrylic",
      },
      editableFields: [{
        id: "offer-items-field",
        name: "offer_items_json",
        type: "text",
        value: JSON.stringify([{
          pricingProfile: ULTRA_THIN_ACRYLIC_LIGHTBOX_STANDARD_PROFILE,
          title: "LED Leuchtkasten Slim Design",
        }]),
        displayValue: null,
        options: [],
      }],
      attachments: [
        { id: "att-1", name: "Mockup01.jpg" },
        { id: "att-2", name: "Mockup02.jpg" },
      ],
    }, {
      trelloCard: "cardUltraThinBecameRgb",
      projectToTrello: true,
      persist: true,
    });

    assert.equal(result.skipReason, "ultra_thin_non_standard_requires_manual_review");
    assert.equal(result.trelloProjection?.written, true);
    assert.equal(result.trelloProjection?.optionCount, 0);
    assert.deepEqual(JSON.parse(updateBody || "{}"), { value: { text: "[]" } });
    assert.equal(supersededStatus, "superseded");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalTrelloKey === undefined) delete process.env.TRELLO_API_KEY;
    else process.env.TRELLO_API_KEY = originalTrelloKey;
    if (originalTrelloToken === undefined) delete process.env.TRELLO_TOKEN;
    else process.env.TRELLO_TOKEN = originalTrelloToken;
    if (originalSupabaseUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = originalSupabaseUrl;
    if (originalSupabaseKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = originalSupabaseKey;
  }
});

test("an owned Ultra Thin projection and draft are retired when the card becomes double-sided", async () => {
  const originalFetch = globalThis.fetch;
  const originalTrelloKey = process.env.TRELLO_API_KEY;
  const originalTrelloToken = process.env.TRELLO_TOKEN;
  const originalSupabaseUrl = process.env.SUPABASE_URL;
  const originalSupabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.TRELLO_API_KEY = "trello-key";
  process.env.TRELLO_TOKEN = "trello-token";
  process.env.SUPABASE_URL = "https://supabase.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";

  let trelloValue: unknown = null;
  let supersededStatus = "";
  globalThis.fetch = (async (input, init) => {
    const url = String(input);
    const method = String(init?.method || "GET").toUpperCase();
    if (url.startsWith("https://api.trello.com/") && method === "PUT") {
      trelloValue = JSON.parse(String(init?.body || "{}")).value?.text;
      return new Response(null, { status: 200 });
    }
    if (url.includes("/rest/v1/offer_size_quote_anchor_sets") && method === "GET") {
      const parsedUrl = new URL(url);
      assert.equal(parsedUrl.searchParams.get("trello_card_id"), "eq.cardUltraThinBecameDoubleSided");
      assert.equal(parsedUrl.searchParams.get("status"), "neq.superseded");
      return new Response(JSON.stringify([
        {
          id: "owned-ultra-double-sided",
          metadata: { pricing_profile: ULTRA_THIN_ACRYLIC_LIGHTBOX_STANDARD_PROFILE },
        },
        {
          id: "neighbor-draft",
          metadata: { pricing_profile: "another_profile" },
        },
      ]), { status: 200 });
    }
    if (url.includes("/rest/v1/offer_size_quote_anchor_sets") && method === "PATCH") {
      const parsedUrl = new URL(url);
      assert.equal(parsedUrl.searchParams.get("id"), "in.(owned-ultra-double-sided)");
      supersededStatus = String(JSON.parse(String(init?.body || "{}")).status || "");
      return new Response(null, { status: 204 });
    }
    return new Response(`unexpected ${method} ${url}`, { status: 500 });
  }) as typeof fetch;

  try {
    const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
      id: "cardUltraThinBecameDoubleSided",
      idBoard: "board-1",
      name: "Double-sided Ultra-Thin Acrylic Lightbox | 80cm",
      customFields: { Size_1: "80x50cm", Product_1: "Double-sided Lightbox" },
      editableFields: [{
        id: "offer-items-field",
        name: "offer_items_json",
        type: "text",
        value: JSON.stringify([{
          pricingProfile: ULTRA_THIN_ACRYLIC_LIGHTBOX_STANDARD_PROFILE,
          title: "LED Leuchtkasten Slim Design",
        }]),
        displayValue: null,
        options: [],
      }],
      attachments: [
        { id: "att-1", name: "Mockup01.jpg" },
        { id: "att-2", name: "Mockup02.jpg" },
      ],
    }, {
      trelloCard: "cardUltraThinBecameDoubleSided",
      projectToTrello: true,
      persist: true,
    });

    assert.equal(result.structureProductType, "lightbox_double_sided");
    assert.equal(trelloValue, "[]");
    assert.equal(supersededStatus, "superseded");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalTrelloKey === undefined) delete process.env.TRELLO_API_KEY;
    else process.env.TRELLO_API_KEY = originalTrelloKey;
    if (originalTrelloToken === undefined) delete process.env.TRELLO_TOKEN;
    else process.env.TRELLO_TOKEN = originalTrelloToken;
    if (originalSupabaseUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = originalSupabaseUrl;
    if (originalSupabaseKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = originalSupabaseKey;
  }
});

test("manual release skips the plain Lightbox card instead of applying the Neon size ladder", async () => {
  const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
    id: "6a7980ad0e57d85671cf6201",
    idBoard: "board-1",
    name: "FEHLER - ⚠️ MOCKUP PRÜFEN · Lightbox New Design Volkan | 300cm | Gold Yellow | Outdoor · Design: De Frietenjong",
    customFields: {
      Size_1: "240x72cm",
      Price_1: "1920",
      Product_1: "Lightbox",
    },
    attachments: [
      { id: "att-1", name: "mockup_0809_0106.jpg" },
      { id: "att-2", name: "mockup_0809_0107.jpg" },
      { id: "att-ai-1", name: "Mockup_0809_0106_ai_3.jpg" },
      { id: "att-ai-2", name: "Mockup_0809_0107_ai_3.jpg" },
    ],
  }, {
    trelloCard: "6a7980ad0e57d85671cf6201",
    projectToTrello: false,
    persist: false,
  });

  assert.equal(result.structureProductType, "lightbox");
  assert.equal(result.sourceMockupsPerDesign, 2);
  assert.equal(result.sourceMockupCount, 2);
  assert.equal(result.expectedDesignCount, 1);
  assert.ok(!result.issues.includes("anchor_count_below_design_count"));
  assert.ok(!result.warnings.includes("anchor_count_not_evenly_divisible_by_design_count"));

  const release = classifyManualReleaseSizeLadderPreflight(result);
  assert.equal(release.decision, "skipped");
  assert.equal(release.reason, "special_product_uses_existing_offer_flow");
  assert.deepEqual(release.technicalIssues, []);
});

test("manual release skips Marquee letters instead of applying the Neon size ladder", async () => {
  const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
    id: "cardMarqueeLetters",
    idBoard: "board-1",
    name: "Marquees Letters selfstanding | 120cm | Warm White",
    customFields: {
      Size_1: "120x60cm",
      Price_1: "980",
      Product_1: "Marquee Letters",
    },
    attachments: [
      { id: "att-1", name: "mockup_0810_0101.jpg" },
      { id: "att-2", name: "mockup_0810_0102.jpg" },
      { id: "att-ai-1", name: "Mockup_0810_0101_ai_1.jpg" },
      { id: "att-ai-2", name: "Mockup_0810_0102_ai_1.jpg" },
    ],
  }, {
    trelloCard: "cardMarqueeLetters",
    projectToTrello: false,
    persist: false,
  });

  assert.equal(result.structureProductType, "marquee");
  assert.equal(result.sourceMockupsPerDesign, 2);
  assert.equal(result.sourceMockupCount, 2);
  assert.equal(result.expectedDesignCount, 1);
  assert.ok(!result.issues.includes("anchor_count_below_design_count"));
  assert.ok(!result.warnings.includes("anchor_count_not_evenly_divisible_by_design_count"));

  const release = classifyManualReleaseSizeLadderPreflight(result);
  assert.equal(release.decision, "skipped");
  assert.equal(release.reason, "special_product_uses_existing_offer_flow");
  assert.deepEqual(release.technicalIssues, []);
});

test("quote ready preflight groups two 3D source mockups into one design", async () => {
  const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
    id: "cardQuoteReadyThreeDPair",
    idBoard: "board-1",
    name: "3D Backlit Letters 80/120cm",
    customFields: {
      Size_1: "80x40cm",
      Price_1: "220",
      Product_1: "3D Backlit",
      Size_2: "120x60cm",
      Price_2: "320",
      Product_2: "3D Backlit",
    },
    attachments: [
      { id: "att-1", name: "Mockup01.jpg" },
      { id: "att-2", name: "Mockup02.jpg" },
      { id: "att-ai", name: "Mockup01_ai_1.jpg" },
    ],
  }, {
    trelloCard: "cardQuoteReadyThreeDPair",
    projectToTrello: false,
    persist: false,
  });

  assert.equal(result.structureProductType, "three_d");
  assert.equal(result.sourceMockupsPerDesign, 2);
  assert.equal(result.sourceMockupCount, 2);
  assert.equal(result.expectedDesignCount, 1);
  assert.equal(result.designs.length, 1);
  assert.deepEqual(result.designs[0]?.sourceMockupNames, ["Mockup01.jpg", "Mockup02.jpg"]);
  assert.deepEqual(result.designs[0]?.anchorFieldIndexes, [1, 2]);
  assert.equal(result.status, "blocked");
  assert.ok(result.issues.includes("design_1:three_d_not_supported_for_neonflex_ladder"));
  assert.equal(result.offerItemsJson, null);
});

function mixedProductCard(reverse = false) {
  return {
    id: "cardMixedProductSources",
    idBoard: "board-mixed",
    name: "LED Neon Flex | Mixed product inquiry",
    desc: "Quote LED Neon Flex and 3D Mini Fullglow letters.",
    customFields: {
      "Product 1": reverse ? "LED Neon" : "Full Glow",
      "Product 2": reverse ? "Full Glow" : "LED Neon",
      Size_1: "91x75cm", Price_1: reverse ? "298" : "612",
      Size_2: "91x75cm", Price_2: reverse ? "612" : "298",
      Backboard_1: reverse ? "Formzuschnitt mit UV Druck" : "Formzuschnitt",
      Backboard_2: reverse ? "Formzuschnitt" : "Formzuschnitt mit UV Druck",
      Usage: "Innen",
    },
    attachments: (reverse
      ? ["Mockup_1_1.jpg", "Mockup_2_1.jpg", "Mockup_2_2.jpg"]
      : ["Mockup_1_1.jpg", "Mockup_1_2.jpg", "Mockup_2_1.jpg"]
    ).map((name, index) => ({ id: `source-${index}`, name })),
  };
}

test("mixed Full Glow and Neon retain their own source views and original supplier prices", async () => {
  for (const reverse of [false, true]) {
    const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard(mixedProductCard(reverse), { productModel: "neonflex" });
    assert.deepEqual(result.sourceMockupCountsByDesign, reverse ? [1, 2] : [2, 1]);
    assert.equal(result.expectedDesignCount, 2);
    assert.deepEqual(result.designs.map((design) => design.anchorFieldIndexes), [[1], [2]]);
    assert.deepEqual(result.designs.map((design) => design.productModel), reverse ? ["uv_print", "full_glow"] : ["full_glow", "uv_print"]);
    assert.deepEqual(result.designs.map((design) => design.sizeLadder.anchorList[0]?.supplierTotal), reverse ? [298, 612] : [612, 298]);
    assert.deepEqual(result.designs.flatMap((design) => design.sourceMockupNames), mixedProductCard(reverse).attachments.map((attachment) => attachment.name));
    assert.ok(!result.issues.includes("anchor_count_below_design_count"));
    assert.ok(!result.warnings.includes("anchor_count_not_evenly_divisible_by_design_count"));
    assert.equal(classifyManualReleaseSizeLadderPreflight(result).decision, "ready");
    const rows = validateOfferItemsJsonProjection(result.offerItemsJson || "");
    assert.equal(rows.filter((item) => item.title === (reverse ? "Design 2" : "Design 1")).length, 1);
    assert.deepEqual(rows.flatMap((item) => typeof item.unitPriceNet === "number" ? [item.unitPriceNet] : []),
      reverse ? [298, 612] : [612, 298]);
    assert.ok(rows.some((item) => String(item.description).startsWith("Größe: 250 x")));

    assert.match(result.trelloComment, /Regel je Produkt:/);
  }
});

test("mixed products still block missing source views, missing prices and ambiguous anchor assignments", async () => {
  const incompleteSources = mixedProductCard();
  incompleteSources.attachments.pop();
  const extraSources = mixedProductCard();
  extraSources.attachments.push({ id: "extra", name: "Mockup_3_1.jpg" });
  const missingPrice = mixedProductCard();
  missingPrice.customFields.Price_2 = "";
  const extraAnchor = { ...mixedProductCard(), customFields: {
    ...mixedProductCard().customFields, Size_3: "100x82cm", Price_3: "350",
  } };
  const wrongProductViews = mixedProductCard();
  wrongProductViews.attachments[1]!.name = "Mockup_2_2.jpg";
  const duplicateView = mixedProductCard();
  duplicateView.attachments[1]!.name = "Mockup_1_1.jpg";
  for (const card of [incompleteSources, extraSources, missingPrice, extraAnchor, wrongProductViews, duplicateView]) {
    const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard(card);
    const release = classifyManualReleaseSizeLadderPreflight(result);
    assert.equal(release.decision, "blocked");
    assert.ok(release.technicalIssues.some((issue) => [
      "source_mockup_pair_incomplete", "mixed_product_anchor_assignment_ambiguous", "mixed_product_source_assignment_ambiguous",
    ].includes(issue)));
    assert.equal(result.offerItemsJson, null);
  }
});

test("mixed product prices follow their field indexes even when dimensions sort in reverse", async () => {
  const card = mixedProductCard();
  card.customFields.Size_2 = "60x50cm";
  const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard(card);
  assert.equal(classifyManualReleaseSizeLadderPreflight(result).decision, "ready");
  assert.deepEqual(result.designs.map((design) => design.anchorFieldIndexes), [[1], [2]]);
  assert.deepEqual(result.designs.map((design) => design.sizeLadder.anchorList[0]?.supplierTotal), [612, 298]);
  assert.deepEqual(result.designs.map((design) => design.sizeLadder.anchorList[0]?.widthCm), [91, 60]);
});

test("mixed products retain the existing ordered legacy source-name contract", async () => {
  const card = mixedProductCard();
  card.attachments.forEach((source, index) => { source.name = `Mockup0${index + 1}.jpg`; });
  const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard(card);
  assert.equal(classifyManualReleaseSizeLadderPreflight(result).decision, "ready");
  assert.deepEqual(result.designs.map((design) => design.sourceMockupNames), [["Mockup01.jpg", "Mockup02.jpg"], ["Mockup03.jpg"]]);
});

test("two Neon source designs with only one supplier price remain blocked", async () => {
  const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
    id: "cardTwoNeonMissingPrice", name: "LED Neon Flex two designs",
    customFields: { "Product 1": "LED Neon", "Product 2": "LED Neon", Size_1: "100x50cm", Price_1: "298" },
    attachments: [{ id: "source-1", name: "Mockup_1_1.jpg" }, { id: "source-2", name: "Mockup_2_1.jpg" }],
  });
  assert.equal(result.expectedDesignCount, 2);
  assert.equal(result.sourceMockupCountsByDesign, undefined);
  assert.ok(classifyManualReleaseSizeLadderPreflight(result).technicalIssues.includes("anchor_count_below_design_count"));
  assert.equal(result.offerItemsJson, null);
});

test("mixed-product manual release writes only the enriched offer projection to Trello", async () => {
  const base = mixedProductCard();
  const card = { ...base, customFields: { ...base.customFields, offer_items_json: "" } };
  let projected = "";
  const originalFetch = globalThis.fetch;
  const previousKey = process.env.TRELLO_API_KEY;
  const previousToken = process.env.TRELLO_TOKEN;
  process.env.TRELLO_API_KEY = "trello-key";
  process.env.TRELLO_TOKEN = "trello-token";
  const calls: string[] = [];
  globalThis.fetch = (async (input, init) => {
    const url = String(input);
    const method = init?.method || "GET";
    calls.push(method);
    if (method === "PUT") {
      assert.ok(url.startsWith(`https://api.trello.com/1/cards/${card.id}/customField/offer_items_json/item`));
      projected = JSON.parse(String(init?.body)).value.text;
      return new Response("{}", { status: 200 });
    }
    assert.equal(method, "GET");
    if (url.startsWith(`https://api.trello.com/1/cards/${card.id}`)) {
      return new Response(JSON.stringify({ ...card, customFieldItems: Object.entries(card.customFields).map(([key, text]) => ({ idCustomField: key, value: { text } })), actions: [] }));
    }
    assert.ok(url.startsWith(`https://api.trello.com/1/boards/${card.idBoard}/customFields`));
    return new Response(JSON.stringify(Object.keys(card.customFields).map((key) => ({ id: key, name: key, type: "text" }))));
  }) as typeof fetch;
  try {
    const result = await ensureManualReleaseSizeLadder({ trelloCard: card.id, persist: false, projectToTrello: true });
    assert.equal(result.decision, "ready");
    assert.equal(result.offerItemsProjected, true);
    assert.equal(result.optionCount, 18);
    assert.equal(validateOfferItemsJsonProjection(projected).length, 18);
    assert.deepEqual(calls, ["GET", "GET", "PUT"]);
    const repeated = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
      ...card, customFields: { ...card.customFields, offer_items_json: projected },
    }, { projectToTrello: false, persist: false });
    assert.equal(classifyManualReleaseSizeLadderPreflight(repeated).decision, "ready");
    assert.equal(repeated.offerItemsJson, projected);
  } finally {
    globalThis.fetch = originalFetch;
    if (previousKey === undefined) delete process.env.TRELLO_API_KEY; else process.env.TRELLO_API_KEY = previousKey;
    if (previousToken === undefined) delete process.env.TRELLO_TOKEN; else process.env.TRELLO_TOKEN = previousToken;
  }
});

test("quote ready preflight blocks an incomplete 3D source-mockup pair", async () => {
  const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
    id: "cardQuoteReadyThreeDOdd",
    idBoard: "board-1",
    name: "3D Non-Lit Letters",
    customFields: {
      Size_1: "80x40cm",
      Price_1: "220",
      Product_1: "3D Non-Lit",
      Size_2: "120x60cm",
      Price_2: "320",
      Product_2: "3D Non-Lit",
    },
    attachments: [
      { id: "att-1", name: "Mockup01.jpg" },
      { id: "att-2", name: "Mockup02.jpg" },
      { id: "att-3", name: "Mockup03.jpg" },
    ],
  }, {
    trelloCard: "cardQuoteReadyThreeDOdd",
    projectToTrello: false,
    persist: false,
  });

  assert.equal(result.expectedDesignCount, 2);
  assert.equal(result.status, "blocked");
  assert.ok(result.issues.includes("source_mockup_pair_incomplete"));
  assert.equal(result.offerItemsJson, null);
});

test("current Neon title wins over stale 3D description during size-ladder projection", async () => {
  const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
    id: "cardQuoteReadyStaleDescription",
    idBoard: "board-1",
    name: "LED Flex two designs",
    desc: "Alte Notiz: Produktart 3D Backlit Buchstaben",
    customFields: {
      Size_1: "80x40cm",
      Price_1: "220",
      Product_1: "LED Flex",
      Size_2: "120x60cm",
      Price_2: "320",
      Product_2: "LED Flex",
    },
    attachments: [
      { id: "att-1", name: "Mockup01.jpg" },
      { id: "att-2", name: "Mockup02.jpg" },
    ],
  }, {
    trelloCard: "cardQuoteReadyStaleDescription",
    projectToTrello: false,
    persist: false,
  });

  assert.equal(result.structureProductType, "neon");
  assert.equal(result.sourceMockupsPerDesign, 1);
  assert.equal(result.expectedDesignCount, 2);
  assert.equal(result.designs.length, 2);
  assert.ok(result.designs.every((design) => design.productModel === "neonflex"));
  assert.ok(result.issues.every((issue) => !issue.includes("three_d_not_supported")));
  assert.ok(result.offerItemsJson);
});

test("quote ready preflight groups four supplier anchors into two design ladders", async () => {
  const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
    id: "cardQuoteReadyFourAnchors",
    idBoard: "board-1",
    name: "LED Flex multiple designs",
    desc: "Neon Flex",
    customFields: {
      Size_1: "80x40cm",
      Production_1: "80",
      Shipping_1: "100",
      Product_1: "LED Flex",
      Size_2: "120x60cm",
      Production_2: "120",
      Shipping_2: "150",
      Product_2: "LED Flex",
      Size_3: "90x45cm",
      Production_3: "90",
      Shipping_3: "110",
      Product_3: "LED Flex",
      Size_4: "130x65cm",
      Production_4: "140",
      Shipping_4: "170",
      Product_4: "LED Flex",
    },
    attachments: [
      { id: "att-1", name: "Mockup01.jpg" },
      { id: "att-2", name: "Mockup02.jpg" },
    ],
  }, {
    trelloCard: "cardQuoteReadyFourAnchors",
    stepCm: 10,
    maxLongSideCm: 130,
    projectToTrello: false,
    persist: false,
  });

  assert.equal(result.status, "ready");
  assert.equal(result.designs.length, 2);
  assert.deepEqual(result.designs.map((design) => design.anchorFieldIndexes), [[1, 2], [3, 4]]);
  assert.equal(result.designs[0]?.sizeLadder.anchorList.length, 2);
  assert.equal(result.designs[1]?.sizeLadder.anchorList.length, 2);
  assert.equal(result.anchorsPerDesign, 2);
  assert.ok(!result.warnings.includes("anchor_count_not_evenly_divisible_by_design_count"));
});

test("quote ready preflight marks uneven anchor grouping for review", async () => {
  const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
    id: "cardQuoteReadyUnevenAnchors",
    idBoard: "board-1",
    name: "LED Flex multiple designs",
    customFields: {
      Size_1: "80x40cm",
      Price_1: "180",
      Product_1: "LED Flex",
      Size_2: "120x60cm",
      Price_2: "270",
      Product_2: "LED Flex",
      Size_3: "90x45cm",
      Price_3: "210",
      Product_3: "LED Flex",
    },
    attachments: [
      { id: "att-1", name: "Mockup01.jpg" },
      { id: "att-2", name: "Mockup02.jpg" },
    ],
  }, {
    trelloCard: "cardQuoteReadyUnevenAnchors",
    maxLongSideCm: 130,
    projectToTrello: false,
    persist: false,
  });

  assert.equal(result.status, "needs_review");
  assert.ok(result.warnings.includes("anchor_count_not_evenly_divisible_by_design_count"));
  assert.deepEqual(result.designs.map((design) => design.anchorFieldIndexes), [[1, 2], [3]]);

  const release = classifyManualReleaseSizeLadderPreflight(result);
  assert.equal(release.decision, "blocked");
  assert.equal(release.reason, "technical_size_ladder_validation_failed");
  assert.ok(release.technicalIssues.includes("anchor_count_not_evenly_divisible_by_design_count"));
});

test("quote ready preflight blocks unsupported full glow and missing source mockups", async () => {
  const fullGlow = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
    id: "cardQuoteReadyFullGlow",
    idBoard: "board-1",
    name: "Full Glow LED Flex",
    customFields: {
      Size_1: "100x50cm",
      Price_1: "300",
      Product_1: "Full Glow",
    },
    attachments: [
      { id: "att-1", name: "Mockup01.jpg" },
      { id: "att-2", name: "Mockup02.jpg" },
    ],
  }, {
    trelloCard: "cardQuoteReadyFullGlow",
    maxLongSideCm: 120,
    projectToTrello: false,
    persist: false,
  });
  assert.equal(fullGlow.status, "blocked");
  assert.ok(fullGlow.issues.includes("design_1:full_glow_not_supported_for_neonflex_ladder"));
  assert.equal(classifyManualReleaseSizeLadderPreflight(fullGlow).decision, "skipped");

  const missingMockups = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
    id: "cardQuoteReadyMissingMockups",
    idBoard: "board-1",
    name: "LED Flex",
    customFields: {
      Size_1: "100x50cm",
      Price_1: "300",
      Product_1: "LED Flex",
    },
    attachments: [{ id: "att-quote", name: "Image.PNG" }],
  }, {
    trelloCard: "cardQuoteReadyMissingMockups",
    projectToTrello: false,
    persist: false,
  });
  assert.equal(missingMockups.status, "blocked");
  assert.ok(missingMockups.issues.includes("source_mockups_missing"));
  assert.equal(missingMockups.offerItemsJson, null);
  assert.equal(classifyManualReleaseSizeLadderPreflight(missingMockups).decision, "blocked");
});

test("manual release skips an unsupported overflowing ladder before any Supabase write", async () => {
  const originalFetch = globalThis.fetch;
  const originalTrelloKey = process.env.TRELLO_API_KEY;
  const originalTrelloToken = process.env.TRELLO_TOKEN;
  const originalSupabaseUrl = process.env.SUPABASE_URL;
  const originalSupabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.TRELLO_API_KEY = "trello-key";
  process.env.TRELLO_TOKEN = "trello-token";
  process.env.SUPABASE_URL = "https://test-project.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role";
  let supabaseReads = 0;
  let supabaseWrites = 0;

  globalThis.fetch = (async (input, init) => {
    const url = String(input);
    if (url.startsWith("https://api.trello.com/1/cards/cardManualOverflow")) {
      return new Response(JSON.stringify({
        id: "cardManualOverflow",
        idBoard: "board-overflow",
        name: "2 Designs double line and full glow | smallest size+120cm height+150cm height",
        desc: "Please quote double line and full glow.",
        customFieldItems: [
          { idCustomField: "size-1", value: { text: "142x102cm" } },
          { idCustomField: "price-1", value: { text: "344" } },
          { idCustomField: "size-2", value: { text: "144x120cm" } },
          { idCustomField: "price-2", value: { text: "897" } },
          { idCustomField: "size-3", value: { text: "165x140cm" } },
          { idCustomField: "price-3", value: { text: "1216" } },
          { idCustomField: "size-4", value: { text: "177x127cm" } },
          { idCustomField: "price-4", value: { text: "408" } },
          { idCustomField: "product-1", value: { text: "Full Glow" } },
          { idCustomField: "factor", value: { text: "2.7" } },
        ],
        attachments: [
          { id: "att-1", name: "Mockup01.jpg" },
          { id: "att-2", name: "Mockup02.jpg" },
        ],
        actions: [],
      }), { status: 200 });
    }
    if (url.startsWith("https://api.trello.com/1/boards/board-overflow/customFields")) {
      return new Response(JSON.stringify([
        { id: "size-1", name: "Size_1", type: "text" },
        { id: "price-1", name: "Price_1", type: "text" },
        { id: "size-2", name: "Size_2", type: "text" },
        { id: "price-2", name: "Price_2", type: "text" },
        { id: "size-3", name: "Size_3", type: "text" },
        { id: "price-3", name: "Price_3", type: "text" },
        { id: "size-4", name: "Size_4", type: "text" },
        { id: "price-4", name: "Price_4", type: "text" },
        { id: "product-1", name: "Product_1", type: "text" },
        { id: "factor", name: "NT-Number", type: "text" },
      ]), { status: 200 });
    }
    if (url.includes("supabase.co")) {
      const method = String(init?.method || "GET").toUpperCase();
      if (method === "GET") {
        supabaseReads += 1;
        return new Response(JSON.stringify([]), { status: 200 });
      }
      supabaseWrites += 1;
      return new Response("unexpected Supabase write", { status: 500 });
    }
    return new Response(`unexpected ${url}`, { status: 500 });
  }) as typeof fetch;

  try {
    const release = await ensureManualReleaseSizeLadder({
      trelloCard: "cardManualOverflow",
      maxLongSideCm: 250,
      persist: true,
      projectToTrello: true,
    });

    assert.equal(release.decision, "skipped");
    assert.equal(release.reason, "special_product_uses_existing_offer_flow");
    assert.equal(release.offerItemsProjected, false);
    assert.equal(supabaseReads, 0);
    assert.equal(supabaseWrites, 0);
    assert.ok(release.quoteReadySizeLadder.issues.includes("design_1:generated_price_out_of_supported_range"));
    assert.ok(release.quoteReadySizeLadder.designs[0]?.sizeLadder.options.every((option) => option.reviewStatus === "blocked"));
  } finally {
    globalThis.fetch = originalFetch;
    if (originalTrelloKey === undefined) delete process.env.TRELLO_API_KEY;
    else process.env.TRELLO_API_KEY = originalTrelloKey;
    if (originalTrelloToken === undefined) delete process.env.TRELLO_TOKEN;
    else process.env.TRELLO_TOKEN = originalTrelloToken;
    if (originalSupabaseUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = originalSupabaseUrl;
    if (originalSupabaseKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = originalSupabaseKey;
  }
});

test("manual release still persists a valid Neon ladder after classification", async () => {
  const originalFetch = globalThis.fetch;
  const originalTrelloKey = process.env.TRELLO_API_KEY;
  const originalTrelloToken = process.env.TRELLO_TOKEN;
  const originalSupabaseUrl = process.env.SUPABASE_URL;
  const originalSupabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.TRELLO_API_KEY = "trello-key";
  process.env.TRELLO_TOKEN = "trello-token";
  process.env.SUPABASE_URL = "https://test-project.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role";
  let supabaseCalls = 0;
  let cleanupCardFilter = "";
  let supersededSetFilter = "";
  let persistedTrelloCardId = "";

  globalThis.fetch = (async (input, init) => {
    const url = String(input);
    if (url.startsWith("https://api.trello.com/1/cards/abcD1234")) {
      return new Response(JSON.stringify({
        id: "6a7980ad0e57d85671cf6399",
        idBoard: "board-valid",
        name: "LED Flex valid ladder",
        customFieldItems: [
          { idCustomField: "size-1", value: { text: "100x50cm" } },
          { idCustomField: "price-1", value: { text: "300" } },
          { idCustomField: "product-1", value: { text: "LED Flex" } },
        ],
        attachments: [{ id: "att-1", name: "Mockup01.jpg" }],
        actions: [],
      }), { status: 200 });
    }
    if (url.startsWith("https://api.trello.com/1/boards/board-valid/customFields")) {
      return new Response(JSON.stringify([
        { id: "size-1", name: "Size_1", type: "text" },
        { id: "price-1", name: "Price_1", type: "text" },
        { id: "product-1", name: "Product_1", type: "text" },
      ]), { status: 200 });
    }
    if (url.startsWith("https://test-project.supabase.co/rest/v1/")) {
      supabaseCalls += 1;
      const method = String(init?.method || "GET").toUpperCase();
      if (url.includes("/offer_size_quote_anchor_sets") && method === "GET") {
        const parsedUrl = new URL(url);
        if (parsedUrl.searchParams.has("trello_card_id")) {
          cleanupCardFilter = parsedUrl.searchParams.get("trello_card_id") || "";
          return new Response(JSON.stringify([
            {
              id: "owned-canonical",
              metadata: { pricing_profile: ULTRA_THIN_ACRYLIC_LIGHTBOX_STANDARD_PROFILE },
            },
            {
              id: "owned-shortlink",
              metadata: { pricing_profile: ULTRA_THIN_ACRYLIC_LIGHTBOX_STANDARD_PROFILE },
            },
          ]), { status: 200 });
        }
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.includes("/offer_size_quote_anchor_sets") && method === "PATCH") {
        supersededSetFilter = new URL(url).searchParams.get("id") || "";
        return new Response(null, { status: 204 });
      }
      if (url.includes("/offer_size_quote_anchor_sets") && method === "POST") {
        persistedTrelloCardId = String(JSON.parse(String(init?.body || "{}")).trello_card_id || "");
        return new Response(JSON.stringify([{ id: "set-valid" }]), { status: 201 });
      }
      return new Response(JSON.stringify([]), { status: method === "POST" ? 201 : 200 });
    }
    return new Response(`unexpected ${url}`, { status: 500 });
  }) as typeof fetch;

  try {
    const release = await ensureManualReleaseSizeLadder({
      trelloCard: "https://trello.com/c/abcD1234/valid-neon-card",
      maxLongSideCm: 120,
      persist: true,
      projectToTrello: false,
    });

    assert.equal(release.decision, "ready");
    assert.ok(supabaseCalls > 0);
    assert.equal(cleanupCardFilter, "");
    assert.equal(supersededSetFilter, "");
    assert.equal(persistedTrelloCardId, "6a7980ad0e57d85671cf6399");
    assert.equal(release.trelloCardId, "6a7980ad0e57d85671cf6399");
    assert.equal(release.quoteReadySizeLadder.designs[0]?.sizeLadder.persisted?.anchorSetId, "set-valid");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalTrelloKey === undefined) delete process.env.TRELLO_API_KEY;
    else process.env.TRELLO_API_KEY = originalTrelloKey;
    if (originalTrelloToken === undefined) delete process.env.TRELLO_TOKEN;
    else process.env.TRELLO_TOKEN = originalTrelloToken;
    if (originalSupabaseUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = originalSupabaseUrl;
    if (originalSupabaseKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = originalSupabaseKey;
  }
});

test("manual Trello move approves Neonflex review warnings without consulting QC labels", async () => {
  const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
    id: "cardManualReleaseWarning",
    idBoard: "board-1",
    name: "LED Flex manual release",
    customFields: {
      Size_1: "100x50cm",
      Price_1: "300",
      Product_1: "LED Flex",
    },
    attachments: [{ id: "att-1", name: "Mockup01.jpg" }],
  }, {
    trelloCard: "cardManualReleaseWarning",
    maxLongSideCm: 120,
    projectToTrello: false,
    persist: false,
  });

  assert.equal(result.status, "needs_review");
  const release = classifyManualReleaseSizeLadderPreflight(result);
  assert.equal(release.decision, "ready");
  assert.equal(release.reason, "manual_move_approved_review_warnings");
  assert.ok(release.ignoredReviewWarnings.some((warning) => warning.includes("single_supplier_anchor")));
});

test("manual Trello move accepts UV-print Neon when supplier anchors are monotonic", async () => {
  const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
    id: "cardManualReleaseUvPrint",
    idBoard: "board-1",
    name: "LED Flex UV Print Inside",
    customFields: {
      Size_1: "100x50cm",
      Price_1: "300",
      Product_1: "LED Flex UV Print",
    },
    attachments: [{ id: "att-1", name: "Mockup01.jpg" }],
  }, {
    trelloCard: "cardManualReleaseUvPrint",
    maxLongSideCm: 120,
    projectToTrello: false,
    persist: false,
  });

  assert.equal(result.designs[0]?.productModel, "uv_print");
  const release = classifyManualReleaseSizeLadderPreflight(result);
  assert.equal(release.decision, "ready");
  assert.equal(release.reason, "manual_move_approved_review_warnings");
});

test("manual Trello move blocks a larger supplier anchor with a lower total price", async () => {
  const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
    id: "cardManualReleaseFallingPrice",
    idBoard: "board-1",
    name: "LED Flex UV Print Inside",
    customFields: {
      Size_1: "100x50cm",
      Price_1: "266",
      Product_1: "LED Flex UV Print",
      Size_2: "150x75cm",
      Price_2: "385",
      Product_2: "LED Flex UV Print",
      Size_3: "170x85cm",
      Price_3: "349",
      Product_3: "LED Flex UV Print",
    },
    attachments: [{ id: "att-1", name: "Mockup01.jpg" }],
  }, {
    trelloCard: "cardManualReleaseFallingPrice",
    maxLongSideCm: 250,
    projectToTrello: false,
    persist: false,
  });

  assert.ok(result.warnings.some((warning) => warning.includes("larger_but_cheaper_than")));
  const release = classifyManualReleaseSizeLadderPreflight(result);
  assert.equal(release.decision, "blocked");
  assert.ok(release.technicalIssues.some((issue) => issue.includes("larger_but_cheaper_than")));
});

test("quote ready preflight comment exposes status and grouping", async () => {
  const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
    id: "cardQuoteReadyComment",
    idBoard: "board-1",
    name: "LED Flex",
    customFields: {
      Size_1: "100x50cm",
      Price_1: "300",
      Product_1: "LED Flex",
    },
    attachments: [{ id: "att-1", name: "Mockup01.jpg" }],
  }, {
    trelloCard: "cardQuoteReadyComment",
    maxLongSideCm: 120,
    projectToTrello: false,
    persist: false,
  });

  const comment = formatQuoteReadySizeLadderPreflightComment(result);
  assert.match(comment, /NEONTRIP_SIZE_LADDER_PREFLIGHT/);
  assert.match(comment, /Quote ready Groessenleiter/);
  assert.match(comment, /Design 1: 1 Anker \(1\)/);
});

test("quote ready size ladder routes accept scoped internal automation keys", async () => {
  const originalFetch = globalThis.fetch;
  const originalOpsKey = process.env.OPS_INTERNAL_API_KEY;
  const originalSupplierToken = process.env.SUPPLIER_PRICE_REVIEW_AGENT_API_TOKEN;
  const originalTrelloKey = process.env.TRELLO_API_KEY;
  const originalTrelloToken = process.env.TRELLO_TOKEN;
  process.env.OPS_INTERNAL_API_KEY = "ops-internal-route-key";
  delete process.env.SUPPLIER_PRICE_REVIEW_AGENT_API_TOKEN;
  process.env.TRELLO_API_KEY = "trello-key";
  process.env.TRELLO_TOKEN = "trello-token";

  globalThis.fetch = (async (input) => {
    const url = String(input);
    if (url.startsWith("https://api.trello.com/1/cards/cardRouteQuoteReady")) {
      return new Response(JSON.stringify({
        id: "cardRouteQuoteReady",
        idBoard: "board-1",
        name: "LED Flex Route Test",
        desc: "Neon Flex",
        customFieldItems: [
          { idCustomField: "size-1", value: { text: "100x50cm" } },
          { idCustomField: "price-1", value: { text: "300" } },
          { idCustomField: "product-1", value: { text: "LED Flex" } },
        ],
        attachments: [{ id: "att-1", name: "Mockup01.jpg" }],
        actions: [],
      }), { status: 200 });
    }
    if (url.startsWith("https://api.trello.com/1/boards/board-1/customFields")) {
      return new Response(JSON.stringify([
        { id: "size-1", name: "Size_1", type: "text" },
        { id: "price-1", name: "Price_1", type: "text" },
        { id: "product-1", name: "Product_1", type: "text" },
      ]), { status: 200 });
    }
    return new Response(`unexpected ${url}`, { status: 500 });
  }) as typeof fetch;

  try {
    const response = await internalQuoteReadySizeLadderPOST(new NextRequest("https://ops.neontrip.de/api/internal/quote-ready-size-ladder", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer ops-internal-route-key",
      },
      body: JSON.stringify({
        action: "prepare_quote_ready_size_ladder",
        quoteReadySizeLadder: {
          trelloCard: "cardRouteQuoteReady",
          maxLongSideCm: 120,
          persist: false,
          projectToTrello: false,
          commentToTrello: false,
        },
      }),
    }));
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.quoteReadySizeLadder.trelloCardId, "cardRouteQuoteReady");
    assert.equal(body.quoteReadySizeLadder.sourceMockupCount, 1);

    const releaseResponse = await pricePredictionsPOST(new NextRequest("https://ops.neontrip.de/api/ops/customer-records/price-predictions", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer ops-internal-route-key",
      },
      body: JSON.stringify({
        action: "ensure_manual_release_size_ladder",
        quoteReadySizeLadder: {
          trelloCard: "cardRouteQuoteReady",
          maxLongSideCm: 120,
          persist: false,
          projectToTrello: false,
        },
      }),
    }));
    const releaseBody = await releaseResponse.json();
    assert.equal(releaseResponse.status, 200);
    assert.equal(releaseBody.ok, true);
    assert.equal(releaseBody.manualReleaseSizeLadder.decision, "ready");
    assert.equal(releaseBody.manualReleaseSizeLadder.manuallyApproved, true);
    assert.equal(releaseBody.manualReleaseSizeLadder.offerItemsProjected, false);
    assert.ok(releaseBody.manualReleaseSizeLadder.optionCount > 0);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalOpsKey === undefined) delete process.env.OPS_INTERNAL_API_KEY;
    else process.env.OPS_INTERNAL_API_KEY = originalOpsKey;
    if (originalSupplierToken === undefined) delete process.env.SUPPLIER_PRICE_REVIEW_AGENT_API_TOKEN;
    else process.env.SUPPLIER_PRICE_REVIEW_AGENT_API_TOKEN = originalSupplierToken;
    if (originalTrelloKey === undefined) delete process.env.TRELLO_API_KEY;
    else process.env.TRELLO_API_KEY = originalTrelloKey;
    if (originalTrelloToken === undefined) delete process.env.TRELLO_TOKEN;
    else process.env.TRELLO_TOKEN = originalTrelloToken;
  }
});

test("offer size ladder uses the 2.3 customer factor", async () => {
  const result = await generateOfferSizeLadder({
    trelloCardId: "https://trello.com/c/cardFactor1/example",
    productModel: "neonflex",
    anchors: [
      { role: "minimum", widthCm: 100, heightCm: 50, productionPrice: 100, shippingPrice: 100 },
      { role: "requested", widthCm: 150, heightCm: 75, productionPrice: 150, shippingPrice: 150 },
      { role: "max_250", widthCm: 250, heightCm: 125, productionPrice: 280, shippingPrice: 320 },
    ],
  });

  assert.equal(result.trelloCardId, "cardFactor1");
  const minimum = result.options.find((option) => option.isDefault);
  assert.equal(OFFER_SIZE_LADDER_CUSTOMER_FACTOR, 2.3);
  assert.equal(minimum?.supplierTotalEstimated, 200);
  assert.equal(minimum?.customerUnitPriceNet, 460);
});

test("quote ready size ladder lets Trello NT-Number override the 2.3 default", async () => {
  const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard({
    id: "cardFactorOverride",
    idBoard: "board-1",
    name: "LED Flex factor override",
    desc: "Neon Flex",
    customFields: {
      "NT-Number": "2,6",
      Size_1: "100x50cm",
      Production_1: "100",
      Shipping_1: "100",
      Product_1: "LED Flex",
    },
    attachments: [{ id: "att-1", name: "Mockup01.jpg" }],
  }, {
    trelloCard: "cardFactorOverride",
    customerFactor: OFFER_SIZE_LADDER_CUSTOMER_FACTOR,
    maxLongSideCm: 120,
    projectToTrello: false,
    persist: false,
  });

  assert.equal(result.designs.length, 1);
  assert.equal(result.designs[0]?.sizeLadder.customerFactor, 2.6);
  assert.equal(result.designs[0]?.sizeLadder.options.find((option) => option.isDefault)?.customerUnitPriceNet, 520);
});

test("offer size ladder reflects design area, not only one dimension", async () => {
  const narrow = await generateOfferSizeLadder({
    trelloCardId: "cardNarrow1",
    productModel: "neonflex",
    anchors: [
      { role: "minimum", widthCm: 100, heightCm: 10, productionPrice: 60, shippingPrice: 70 },
      { role: "requested", widthCm: 150, heightCm: 15, productionPrice: 85, shippingPrice: 90 },
      { role: "max_250", widthCm: 250, heightCm: 25, productionPrice: 130, shippingPrice: 160 },
    ],
  });
  const square = await generateOfferSizeLadder({
    trelloCardId: "cardSquare1",
    productModel: "neonflex",
    anchors: [
      { role: "minimum", widthCm: 100, heightCm: 100, productionPrice: 220, shippingPrice: 180 },
      { role: "requested", widthCm: 150, heightCm: 150, productionPrice: 390, shippingPrice: 330 },
      { role: "max_250", widthCm: 250, heightCm: 250, productionPrice: 880, shippingPrice: 780 },
    ],
  });

  const narrow100 = narrow.options.find((option) => option.longSideCm === 100);
  const square100 = square.options.find((option) => option.longSideCm === 100);
  assert.ok(narrow100);
  assert.ok(square100);
  assert.ok(square100!.customerUnitPriceNet > narrow100!.customerUnitPriceNet * 2);
});

test("offer size ladder blocks implausibly cheap 250cm anchors", async () => {
  const result = await generateOfferSizeLadder({
    trelloCardId: "cardBad250",
    productModel: "neonflex",
    anchors: [
      { role: "minimum", widthCm: 80, heightCm: 40, productionPrice: 100, shippingPrice: 100 },
      { role: "requested", widthCm: 120, heightCm: 60, productionPrice: 140, shippingPrice: 130 },
      { role: "max_250", widthCm: 250, heightCm: 125, productionPrice: 150, shippingPrice: 140 },
    ],
  });

  assert.equal(result.status, "blocked");
  assert.ok(result.issues.some((issue) => issue.includes("area_increase_price_increase_too_low")));
  assert.equal(result.options.at(-1)?.reviewStatus, "blocked");
});

test("offer size ladder routes UV print to manual review", async () => {
  const result = await generateOfferSizeLadder({
    trelloCardId: "cardUv123",
    sourceText: "LED Neonflex with UV-Print logo details",
    anchors: [
      { role: "minimum", widthCm: 80, heightCm: 40, productionPrice: 120, shippingPrice: 110 },
      { role: "requested", widthCm: 120, heightCm: 60, productionPrice: 190, shippingPrice: 170 },
      { role: "max_250", widthCm: 250, heightCm: 125, productionPrice: 540, shippingPrice: 520 },
    ],
  });

  assert.equal(result.productModel, "uv_print");
  assert.equal(result.status, "needs_review");
  assert.equal(result.options[0]?.reviewStatus, "needs_review");
});

test("offer size ladder builds an offer patch with minimum size selected by default", async () => {
  const sizeLadder = await generateOfferSizeLadder({
    trelloCardId: "cardOfferApply1",
    productModel: "neonflex",
    anchors: [
      { role: "minimum", widthCm: 80, heightCm: 40, productionPrice: 100, shippingPrice: 100 },
      { role: "requested", widthCm: 120, heightCm: 60, productionPrice: 160, shippingPrice: 150 },
      { role: "max_250", widthCm: 250, heightCm: 125, productionPrice: 500, shippingPrice: 520 },
    ],
  });
  const offer = {
    offerId: "offer_1",
    offerNumber: "A/N 1",
    documentReference: "A/N 1",
    trelloCardId: "cardOfferApply1",
    publicUrl: "https://angebote.neontrip.de/offer/token",
    status: "DRAFT",
    updatedAt: "2026-07-09T08:00:00.000Z",
    viewedAt: null,
    acceptedAt: null,
    acceptance: null,
    lock: { editable: true, lockLevel: "none" as const, lockReason: null, requiresRevisionReason: false },
    offer: {
      customerCompany: null,
      customerFirstName: null,
      customerLastName: null,
      customerEmail: null,
      customerPhone: null,
      validUntil: null,
      productionTime: null,
      notes: null,
      discountText: null,
      projectTitle: null,
      currency: "EUR",
      vatRate: 19,
    },
    items: [{
      id: "item_1",
      section: "LED-Leuchtschild",
      title: "LED Logo Wandschild",
      description: "Größe: 80x40cm\nLeuchtfarbe: Wie Logo",
      quantity: 1,
      unitPriceNet: 520,
      listPriceNet: null,
      discountLabel: null,
      selectable: true,
      selectedByDefault: true,
      selectedFinal: null,
      quantityEditable: false,
      minQuantity: 1,
      maxQuantity: null,
      sortOrder: 0,
    }],
    images: [],
    totals: {},
  };

  const { patch, defaultOption, appliedOptions } = buildOfferSizeLadderOfferPatch({
    offer,
    sizeLadder,
    offerItemId: "item_1",
    operatorName: "Test",
  });

  assert.equal(patch.items?.length, sizeLadder.options.length);
  assert.equal(patch.items?.[0]?.id, "item_1");
  assert.equal(patch.items?.[0]?.selectedByDefault, true);
  assert.match(patch.items?.[0]?.description || "", /Größe: 80 x 40cm/);
  assert.equal(patch.items?.[0]?.unitPriceNet, defaultOption.customerUnitPriceNet);
  assert.equal(appliedOptions[0]?.isDefault, true);
  assert.ok(patch.items?.slice(1).every((item) => item.id.startsWith("new-item-size-ladder-")));
  assert.ok(patch.items?.slice(1).every((item) => item.selectedByDefault === false));
});

test("offer size ladder removes internal Trello workflow lines from offer item descriptions", async () => {
  const sizeLadder = await generateOfferSizeLadder({
    trelloCardId: "cardUnsafeDescription1",
    productModel: "neonflex",
    anchors: [
      { role: "minimum", widthCm: 80, heightCm: 40, productionPrice: 100, shippingPrice: 100 },
      { role: "requested", widthCm: 120, heightCm: 60, productionPrice: 160, shippingPrice: 150 },
      { role: "max_250", widthCm: 250, heightCm: 125, productionPrice: 500, shippingPrice: 520 },
    ],
  });
  const offer = {
    offerId: "offer_unsafe_description",
    offerNumber: "A/N Unsafe",
    documentReference: "A/N Unsafe",
    trelloCardId: "cardUnsafeDescription1",
    publicUrl: "https://angebote.neontrip.de/offer/unsafe",
    status: "DRAFT",
    updatedAt: "2026-07-09T08:00:00.000Z",
    viewedAt: null,
    acceptedAt: null,
    acceptance: null,
    lock: { editable: true, lockLevel: "none" as const, lockReason: null, requiresRevisionReason: false },
    offer: {
      customerCompany: null,
      customerFirstName: null,
      customerLastName: null,
      customerEmail: null,
      customerPhone: null,
      validUntil: null,
      productionTime: null,
      notes: null,
      discountText: null,
      projectTitle: null,
      currency: "EUR",
      vatRate: 19,
    },
    items: [{
      id: "item_unsafe",
      section: "LED-Leuchtschild",
      title: "LED Logo Wandschild 80cm",
      description: [
        "Größe: 80x40cm",
        "Leuchtfarbe: Wie Logo",
        "Trello: interne Kartenbeschreibung",
        "Request-ID: 00000000-0000-4000-8000-000000000001",
        "Workflow n8n Prüfung",
        "Einsatzort: Innenbereich",
      ].join("\n"),
      quantity: 1,
      unitPriceNet: 520,
      listPriceNet: null,
      discountLabel: null,
      selectable: true,
      selectedByDefault: true,
      selectedFinal: null,
      quantityEditable: false,
      minQuantity: 1,
      maxQuantity: null,
      sortOrder: 0,
    }],
    images: [],
    totals: {},
  };

  const { patch } = buildOfferSizeLadderOfferPatch({
    offer,
    sizeLadder,
    offerItemId: "item_unsafe",
    operatorName: "Daniel",
  });

  const descriptions = patch.items?.map((item) => item.description || "") || [];
  assert.ok(descriptions.every((description) => /Größe:/.test(description)));
  assert.ok(descriptions.every((description) => /Leuchtfarbe: Wie Logo/.test(description)));
  assert.ok(descriptions.every((description) => /Einsatzort: Innenbereich/.test(description)));
  assert.ok(descriptions.every((description) => !/trello|request-id|workflow|n8n/i.test(description)));
});

test("offer size ladder uses the selected default item when multiple sign items exist", async () => {
  const sizeLadder = await generateOfferSizeLadder({
    trelloCardId: "cardMultiDefault1",
    productModel: "neonflex",
    anchors: [
      { role: "minimum", widthCm: 75, heightCm: 45, productionPrice: 100, shippingPrice: 100 },
      { role: "requested", widthCm: 150, heightCm: 90, productionPrice: 190, shippingPrice: 210 },
      { role: "max_250", widthCm: 250, heightCm: 150, productionPrice: 480, shippingPrice: 520 },
    ],
  });
  const offer = {
    offerId: "offer_multi_default",
    offerNumber: "A/N Multi",
    documentReference: "A/N Multi",
    trelloCardId: "cardMultiDefault1",
    publicUrl: "https://angebote.neontrip.de/offer/multi",
    status: "DRAFT",
    updatedAt: "2026-07-09T08:00:00.000Z",
    viewedAt: null,
    acceptedAt: null,
    acceptance: null,
    lock: { editable: true, lockLevel: "none" as const, lockReason: null, requiresRevisionReason: false },
    offer: {
      customerCompany: null,
      customerFirstName: null,
      customerLastName: null,
      customerEmail: null,
      customerPhone: null,
      validUntil: null,
      productionTime: null,
      notes: null,
      discountText: null,
      projectTitle: null,
      currency: "EUR",
      vatRate: 19,
    },
    items: [
      {
        id: "item_75",
        section: "LED-Leuchtschild",
        title: "Leuchtschild Design",
        description: "Größe: 75x45cm",
        quantity: 1,
        unitPriceNet: 460,
        listPriceNet: null,
        discountLabel: null,
        selectable: true,
        selectedByDefault: true,
        selectedFinal: null,
        quantityEditable: false,
        minQuantity: 1,
        maxQuantity: null,
        sortOrder: 0,
      },
      {
        id: "item_150",
        section: "LED-Leuchtschild",
        title: "Leuchtschild Design",
        description: "Größe: 150x90cm",
        quantity: 1,
        unitPriceNet: 920,
        listPriceNet: null,
        discountLabel: null,
        selectable: true,
        selectedByDefault: false,
        selectedFinal: null,
        quantityEditable: false,
        minQuantity: 1,
        maxQuantity: null,
        sortOrder: 1,
      },
      {
        id: "item_table",
        section: "Zubehör",
        title: "Acryl LED Tischgerät",
        description: null,
        quantity: 1,
        unitPriceNet: 99,
        listPriceNet: null,
        discountLabel: null,
        selectable: true,
        selectedByDefault: false,
        selectedFinal: null,
        quantityEditable: false,
        minQuantity: 1,
        maxQuantity: null,
        sortOrder: 2,
      },
    ],
    images: [],
    totals: {},
  };

  const { targetItem, patch } = buildOfferSizeLadderOfferPatch({
    offer,
    sizeLadder,
    operatorName: "Daniel",
  });

  assert.equal(targetItem.id, "item_75");
  assert.ok(patch.items?.some((item) => item.id === "item_table"));
  assert.equal(patch.items?.find((item) => item.id === "item_table")?.title, "Acryl LED Tischgerät");
});

test("offer size ladder replaces existing adjacent same-title variants before enforcing the item limit", async () => {
  const sizeLadder = await generateOfferSizeLadder({
    trelloCardId: "cardManyVariants1",
    productModel: "neonflex",
    anchors: [
      { role: "minimum", widthCm: 80, heightCm: 40, productionPrice: 100, shippingPrice: 100 },
      { role: "requested", widthCm: 120, heightCm: 60, productionPrice: 160, shippingPrice: 150 },
      { role: "max_250", widthCm: 250, heightCm: 125, productionPrice: 500, shippingPrice: 520 },
    ],
  });
  const oldVariantItems = Array.from({ length: 35 }, (_, index) => {
    const longSide = 80 + index * 5;
    return {
      id: `old_variant_${index}`,
      section: "LED-Leuchtschild",
      title: "Leuchtschild Design",
      description: index === 0
        ? "Größe: 80x40cm\nLeuchtfarbe: Wie Logo"
        : `Größe: ${longSide}x${Math.round(longSide / 2)}cm`,
      quantity: 1,
      unitPriceNet: 520 + index,
      listPriceNet: null,
      discountLabel: null,
      selectable: true,
      selectedByDefault: index === 0,
      selectedFinal: null,
      quantityEditable: false,
      minQuantity: 1,
      maxQuantity: null,
      sortOrder: index,
    };
  });
  const accessoryItems = Array.from({ length: 20 }, (_, index) => ({
    id: `accessory_${index}`,
    section: "Zubehör",
    title: `Montage Zubehör ${index + 1}`,
    description: null,
    quantity: 1,
    unitPriceNet: 10 + index,
    listPriceNet: null,
    discountLabel: null,
    selectable: true,
    selectedByDefault: false,
    selectedFinal: null,
    quantityEditable: false,
    minQuantity: 1,
    maxQuantity: null,
    sortOrder: oldVariantItems.length + index,
  }));
  const offer = {
    offerId: "offer_many_variants",
    offerNumber: "A/N Many Variants",
    documentReference: "A/N Many Variants",
    trelloCardId: "cardManyVariants1",
    publicUrl: "https://angebote.neontrip.de/offer/many-variants",
    status: "DRAFT",
    updatedAt: "2026-07-09T08:00:00.000Z",
    viewedAt: null,
    acceptedAt: null,
    acceptance: null,
    lock: { editable: true, lockLevel: "none" as const, lockReason: null, requiresRevisionReason: false },
    offer: {
      customerCompany: null,
      customerFirstName: null,
      customerLastName: null,
      customerEmail: null,
      customerPhone: null,
      validUntil: null,
      productionTime: null,
      notes: null,
      discountText: null,
      projectTitle: null,
      currency: "EUR",
      vatRate: 19,
    },
    items: [...oldVariantItems, ...accessoryItems],
    images: [],
    totals: {},
  };

  const { patch } = buildOfferSizeLadderOfferPatch({
    offer,
    sizeLadder,
    operatorName: "Daniel",
  });

  assert.equal(patch.items?.length, sizeLadder.options.length + accessoryItems.length);
  assert.equal(patch.items?.filter((item) => item.title === "Leuchtschild Design").length, sizeLadder.options.length);
  assert.equal(patch.items?.filter((item) => item.section === "Zubehör").length, accessoryItems.length);
  assert.ok((patch.items?.length || 0) <= 50);
});

test("offer size ladder replaces adjacent variants when the size is only in the item title", async () => {
  const sizeLadder = await generateOfferSizeLadder({
    trelloCardId: "cardTitleVariants1",
    productModel: "neonflex",
    anchors: [
      { role: "minimum", widthCm: 80, heightCm: 40, productionPrice: 100, shippingPrice: 100 },
      { role: "requested", widthCm: 120, heightCm: 60, productionPrice: 160, shippingPrice: 150 },
      { role: "max_250", widthCm: 250, heightCm: 125, productionPrice: 500, shippingPrice: 520 },
    ],
  });
  const oldVariantItems = Array.from({ length: 34 }, (_, index) => {
    const longSide = 80 + index * 5;
    return {
      id: `title_variant_${index}`,
      section: "LED-Leuchtschild",
      title: `Leuchtschild Design ${longSide}cm`,
      description: null,
      quantity: 1,
      unitPriceNet: 520 + index,
      listPriceNet: null,
      discountLabel: null,
      selectable: true,
      selectedByDefault: index === 0,
      selectedFinal: null,
      quantityEditable: false,
      minQuantity: 1,
      maxQuantity: null,
      sortOrder: index,
    };
  });
  const accessoryItems = Array.from({ length: 20 }, (_, index) => ({
    id: `title_accessory_${index}`,
    section: "Zubehör",
    title: `Zubehör ${index + 1}`,
    description: null,
    quantity: 1,
    unitPriceNet: 10 + index,
    listPriceNet: null,
    discountLabel: null,
    selectable: true,
    selectedByDefault: false,
    selectedFinal: null,
    quantityEditable: false,
    minQuantity: 1,
    maxQuantity: null,
    sortOrder: oldVariantItems.length + index,
  }));
  const offer = {
    offerId: "offer_title_variants",
    offerNumber: "A/N Title Variants",
    documentReference: "A/N Title Variants",
    trelloCardId: "cardTitleVariants1",
    publicUrl: "https://angebote.neontrip.de/offer/title-variants",
    status: "DRAFT",
    updatedAt: "2026-07-09T08:00:00.000Z",
    viewedAt: null,
    acceptedAt: null,
    acceptance: null,
    lock: { editable: true, lockLevel: "none" as const, lockReason: null, requiresRevisionReason: false },
    offer: {
      customerCompany: null,
      customerFirstName: null,
      customerLastName: null,
      customerEmail: null,
      customerPhone: null,
      validUntil: null,
      productionTime: null,
      notes: null,
      discountText: null,
      projectTitle: null,
      currency: "EUR",
      vatRate: 19,
    },
    items: [...oldVariantItems, ...accessoryItems],
    images: [],
    totals: {},
  };

  const { patch } = buildOfferSizeLadderOfferPatch({
    offer,
    sizeLadder,
    operatorName: "Daniel",
  });

  assert.equal(patch.items?.length, sizeLadder.options.length + accessoryItems.length);
  assert.equal(patch.items?.filter((item) => item.title === "Leuchtschild Design 80cm").length, 0);
  assert.equal(patch.items?.filter((item) => item.title === "Leuchtschild Design").length, sizeLadder.options.length);
  assert.equal(patch.items?.filter((item) => item.section === "Zubehör").length, accessoryItems.length);
  assert.ok((patch.items?.length || 0) <= 50);
});

test("offer size ladder allows more than fifty offer items for large option ladders", async () => {
  const sizeLadder = await generateOfferSizeLadder({
    trelloCardId: "cardFiftyFourItems1",
    productModel: "neonflex",
    anchors: [
      { role: "minimum", widthCm: 30, heightCm: 15, productionPrice: 60, shippingPrice: 60 },
      { role: "requested", widthCm: 120, heightCm: 60, productionPrice: 160, shippingPrice: 150 },
      { role: "max_250", widthCm: 250, heightCm: 125, productionPrice: 500, shippingPrice: 520 },
    ],
  });
  const existingVariants = [30, 120, 250].map((longSide, index) => ({
    id: `existing_variant_${index}`,
    section: "LED-Leuchtschild",
    title: `Leuchtschild Design ${longSide}cm`,
    description: null,
    quantity: 1,
    unitPriceNet: 300 + index,
    listPriceNet: null,
    discountLabel: null,
    selectable: true,
    selectedByDefault: index === 0,
    selectedFinal: null,
    quantityEditable: false,
    minQuantity: 1,
    maxQuantity: null,
    sortOrder: index,
  }));
  const otherItems = Array.from({ length: 31 }, (_, index) => ({
    id: `other_item_${index}`,
    section: "Zusatzoptionen",
    title: `Zusatzoption ${index + 1}`,
    description: null,
    quantity: 1,
    unitPriceNet: 10 + index,
    listPriceNet: null,
    discountLabel: null,
    selectable: true,
    selectedByDefault: false,
    selectedFinal: null,
    quantityEditable: false,
    minQuantity: 1,
    maxQuantity: null,
    sortOrder: existingVariants.length + index,
  }));
  const offer = {
    offerId: "offer_fifty_four_items",
    offerNumber: "A/N 54",
    documentReference: "A/N 54",
    trelloCardId: "cardFiftyFourItems1",
    publicUrl: "https://angebote.neontrip.de/offer/fifty-four",
    status: "DRAFT",
    updatedAt: "2026-07-09T08:00:00.000Z",
    viewedAt: null,
    acceptedAt: null,
    acceptance: null,
    lock: { editable: true, lockLevel: "none" as const, lockReason: null, requiresRevisionReason: false },
    offer: {
      customerCompany: null,
      customerFirstName: null,
      customerLastName: null,
      customerEmail: null,
      customerPhone: null,
      validUntil: null,
      productionTime: null,
      notes: null,
      discountText: null,
      projectTitle: null,
      currency: "EUR",
      vatRate: 19,
    },
    items: [...existingVariants, ...otherItems],
    images: [],
    totals: {},
  };

  const { patch, appliedOptions } = buildOfferSizeLadderOfferPatch({
    offer,
    sizeLadder,
    operatorName: "Daniel",
  });

  assert.equal(appliedOptions.length, 23);
  assert.equal(patch.items?.length, 54);
  assert.equal(patch.items?.filter((item) => item.title === "Leuchtschild Design").length, 23);
  assert.equal(patch.items?.filter((item) => item.section === "Zusatzoptionen").length, 31);
});

test("offer size ladder blocks offer apply without a reviewer name", async () => {
  const sizeLadder = await generateOfferSizeLadder({
    trelloCardId: "cardMissingReviewer1",
    productModel: "neonflex",
    anchors: [
      { role: "minimum", widthCm: 80, heightCm: 40, productionPrice: 100, shippingPrice: 100 },
      { role: "requested", widthCm: 120, heightCm: 60, productionPrice: 160, shippingPrice: 150 },
      { role: "max_250", widthCm: 250, heightCm: 125, productionPrice: 500, shippingPrice: 520 },
    ],
    stepCm: 10,
    maxLongSideCm: 250,
    customerFactor: OFFER_SIZE_LADDER_CUSTOMER_FACTOR,
  });
  const offer = {
    offerId: "offer_missing_reviewer",
    offerNumber: "A/N Missing",
    documentReference: "A/N Missing",
    trelloCardId: "cardMissingReviewer1",
    publicUrl: "https://angebote.neontrip.de/offer/missing-reviewer",
    status: "DRAFT",
    updatedAt: "2026-07-09T08:00:00.000Z",
    viewedAt: null,
    acceptedAt: null,
    acceptance: null,
    lock: { editable: true, lockLevel: "none" as const, lockReason: null, requiresRevisionReason: false },
    offer: {
      customerCompany: null,
      customerFirstName: null,
      customerLastName: null,
      customerEmail: null,
      customerPhone: null,
      validUntil: null,
      productionTime: null,
      notes: null,
      discountText: null,
      projectTitle: null,
      currency: "EUR",
      vatRate: 19,
    },
    items: [{
      id: "item_1",
      section: "LED-Leuchtschild",
      title: "LED Logo Wandschild",
      description: "Größe: 80x40cm",
      quantity: 1,
      unitPriceNet: 520,
      listPriceNet: null,
      discountLabel: null,
      selectable: true,
      selectedByDefault: true,
      selectedFinal: null,
      quantityEditable: false,
      minQuantity: 1,
      maxQuantity: null,
      sortOrder: 0,
    }],
    images: [],
    totals: {},
  };

  assert.throws(
    () => buildOfferSizeLadderOfferPatch({ offer, sizeLadder, offerItemId: "item_1" }),
    /Reviewer-Name fehlt/,
  );
  assert.throws(
    () => buildOfferSizeLadderOfferPatch({ offer, sizeLadder, offerItemId: "item_1", operatorName: "ops_session" }),
    /Reviewer-Name fehlt/,
  );
});

test("offer size ladder offer patch uses manual option price overrides", async () => {
  const sizeLadder = await generateOfferSizeLadder({
    trelloCardId: "cardManualOverride1",
    productModel: "neonflex",
    anchors: [
      { role: "minimum", widthCm: 80, heightCm: 40, productionPrice: 100, shippingPrice: 100 },
      { role: "requested", widthCm: 120, heightCm: 60, productionPrice: 160, shippingPrice: 150 },
      { role: "max_250", widthCm: 250, heightCm: 125, productionPrice: 500, shippingPrice: 520 },
    ],
  });
  const optionToOverride = sizeLadder.options.find((option) => option.longSideCm === 120);
  assert.ok(optionToOverride);
  const optionKey = `${optionToOverride!.longSideCm}:${optionToOverride!.widthCm}:${optionToOverride!.heightCm}:${optionToOverride!.sizeLabel}`;
  const overridden = applyOfferSizeLadderOptionOverrides(sizeLadder, [{
    optionKey,
    customerUnitPriceNet: 999,
  }]);

  const offer = {
    offerId: "offer_override_1",
    offerNumber: "A/N Override",
    documentReference: "A/N Override",
    trelloCardId: "cardManualOverride1",
    publicUrl: "https://angebote.neontrip.de/offer/token",
    status: "DRAFT",
    updatedAt: "2026-07-09T08:00:00.000Z",
    viewedAt: null,
    acceptedAt: null,
    acceptance: null,
    lock: { editable: true, lockLevel: "none" as const, lockReason: null, requiresRevisionReason: false },
    offer: {
      customerCompany: null,
      customerFirstName: null,
      customerLastName: null,
      customerEmail: null,
      customerPhone: null,
      validUntil: null,
      productionTime: null,
      notes: null,
      discountText: null,
      projectTitle: null,
      currency: "EUR",
      vatRate: 19,
    },
    items: [{
      id: "item_1",
      section: "LED-Leuchtschild",
      title: "LED Logo Wandschild",
      description: "Größe: 80x40cm\nLeuchtfarbe: Wie Logo",
      quantity: 1,
      unitPriceNet: 520,
      listPriceNet: null,
      discountLabel: null,
      selectable: true,
      selectedByDefault: true,
      selectedFinal: null,
      quantityEditable: false,
      minQuantity: 1,
      maxQuantity: null,
      sortOrder: 0,
    }],
    images: [],
    totals: {},
  };

  const { patch } = buildOfferSizeLadderOfferPatch({
    offer,
    sizeLadder: overridden,
    offerItemId: "item_1",
    operatorName: "Test",
  });

  const overriddenItem = patch.items?.find((item) => item.description?.includes(optionToOverride!.sizeLabel));
  assert.equal(overriddenItem?.unitPriceNet, 999);
  assert.ok(overridden.warnings.includes("manual_offer_price_overrides"));
});

test("offer size ladder ignores unchanged option price overrides", async () => {
  const sizeLadder = await generateOfferSizeLadder({
    trelloCardId: "cardUnchangedOverride1",
    productModel: "neonflex",
    anchors: [
      { role: "minimum", widthCm: 80, heightCm: 40, productionPrice: 100, shippingPrice: 100 },
      { role: "requested", widthCm: 120, heightCm: 60, productionPrice: 160, shippingPrice: 150 },
      { role: "max_250", widthCm: 250, heightCm: 125, productionPrice: 500, shippingPrice: 520 },
    ],
  });
  const overrides = sizeLadder.options.map((option) => ({
    optionKey: `${option.longSideCm}:${option.widthCm}:${option.heightCm}:${option.sizeLabel}`,
    customerUnitPriceNet: option.customerUnitPriceNet,
  }));

  const unchanged = applyOfferSizeLadderOptionOverrides(sizeLadder, overrides);

  assert.equal(unchanged, sizeLadder);
  assert.equal(unchanged.warnings.includes("manual_offer_price_overrides"), false);
});

test("offer size ladder from Trello uses the canonical card id for offer lookup", async () => {
  const originalFetch = globalThis.fetch;
  const originalTrelloKey = process.env.TRELLO_API_KEY;
  const originalTrelloToken = process.env.TRELLO_TOKEN;
  process.env.TRELLO_API_KEY = "trello-key";
  process.env.TRELLO_TOKEN = "trello-token";

  globalThis.fetch = (async (input, init) => {
    const url = String(input);
    const method = String(init?.method || "GET").toUpperCase();

    if (url.startsWith("https://api.trello.com/1/cards/shortLisa1")) {
      assert.equal(method, "GET");
      return new Response(JSON.stringify({
        id: "65f000000000000000000123",
        idBoard: "board-1",
        name: "LED Flex Lisa 75/100/120/150cm",
        desc: "Neon Flex",
        customFieldItems: [
          { idCustomField: "size-1", value: { text: "75x45cm" } },
          { idCustomField: "prod-1", value: { text: "100" } },
          { idCustomField: "ship-1", value: { text: "100" } },
          { idCustomField: "size-2", value: { text: "150x90cm" } },
          { idCustomField: "prod-2", value: { text: "190" } },
          { idCustomField: "ship-2", value: { text: "210" } },
          { idCustomField: "size-3", value: { text: "250x150cm" } },
          { idCustomField: "prod-3", value: { text: "480" } },
          { idCustomField: "ship-3", value: { text: "520" } },
          { idCustomField: "factor", value: { text: "2.6" } },
        ],
        attachments: [],
        actions: [],
      }), { status: 200 });
    }

    if (url.startsWith("https://api.trello.com/1/boards/board-1/customFields")) {
      return new Response(JSON.stringify([
        { id: "size-1", name: "Size_1", type: "text" },
        { id: "prod-1", name: "Production_1", type: "text" },
        { id: "ship-1", name: "Shipping_1", type: "text" },
        { id: "size-2", name: "Size_2", type: "text" },
        { id: "prod-2", name: "Production_2", type: "text" },
        { id: "ship-2", name: "Shipping_2", type: "text" },
        { id: "size-3", name: "Size_3", type: "text" },
        { id: "prod-3", name: "Production_3", type: "text" },
        { id: "ship-3", name: "Shipping_3", type: "text" },
        { id: "factor", name: "NT-Number", type: "text" },
      ]), { status: 200 });
    }

    return new Response(`unexpected ${method} ${url}`, { status: 500 });
  }) as typeof fetch;

  try {
    const result = await generateOfferSizeLadderFromTrello({
      trelloCard: "https://trello.com/c/shortLisa1/32831-led-flex-lisa",
      persist: false,
      stepCm: 10,
      maxLongSideCm: 250,
      customerFactor: OFFER_SIZE_LADDER_CUSTOMER_FACTOR,
    });

    assert.equal(result.trelloCardId, "65f000000000000000000123");
    assert.equal(result.trelloCardUrl, "https://trello.com/c/shortLisa1/32831-led-flex-lisa");
    assert.equal(result.customerFactor, 2.6);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalTrelloKey === undefined) delete process.env.TRELLO_API_KEY;
    else process.env.TRELLO_API_KEY = originalTrelloKey;
    if (originalTrelloToken === undefined) delete process.env.TRELLO_TOKEN;
    else process.env.TRELLO_TOKEN = originalTrelloToken;
  }
});

test("offer size ladder offer apply retries short Trello links with canonical card id", async () => {
  const originalFetch = globalThis.fetch;
  const originalOffersBaseUrl = process.env.NEONTRIP_OFFERS_BASE_URL;
  const originalOffersKey = process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY;
  const originalTrelloKey = process.env.TRELLO_API_KEY;
  const originalTrelloToken = process.env.TRELLO_TOKEN;
  process.env.NEONTRIP_OFFERS_BASE_URL = "https://offers.test";
  process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY = "offers-key";
  process.env.TRELLO_API_KEY = "trello-key";
  process.env.TRELLO_TOKEN = "trello-token";

  const offer = {
    offerId: "offer_canonical_1",
    offerNumber: "A/N Canonical",
    documentReference: "A/N Canonical",
    trelloCardId: "65f000000000000000000abc",
    publicUrl: "https://angebote.neontrip.de/offer/canonical",
    status: "DRAFT",
    updatedAt: "2026-07-09T10:00:00.000Z",
    viewedAt: null,
    acceptedAt: null,
    acceptance: null,
    lock: { editable: true, lockLevel: "none" as const, lockReason: null, requiresRevisionReason: false },
    offer: {
      customerCompany: null,
      customerFirstName: null,
      customerLastName: null,
      customerEmail: null,
      customerPhone: null,
      validUntil: null,
      productionTime: null,
      notes: null,
      discountText: null,
      projectTitle: null,
      currency: "EUR",
      vatRate: 19,
    },
    items: [{
      id: "item_1",
      section: "LED-Leuchtschild",
      title: "LED Logo Wandschild",
      description: "Größe: 75x45cm",
      quantity: 1,
      unitPriceNet: 460,
      listPriceNet: null,
      discountLabel: null,
      selectable: true,
      selectedByDefault: true,
      selectedFinal: null,
      quantityEditable: false,
      minQuantity: 1,
      maxQuantity: null,
      sortOrder: 0,
    }],
    images: [],
    totals: {},
  };

  const calledUrls: string[] = [];
  globalThis.fetch = (async (input, init) => {
    const url = String(input);
    const method = String(init?.method || "GET").toUpperCase();
    calledUrls.push(`${method} ${url}`);

    if (url === "https://offers.test/api/internal/offers/by-trello/shortApply1" && method === "GET") {
      return new Response(JSON.stringify({ ok: false, error: "Offer not found.", code: "NOT_FOUND" }), { status: 404 });
    }
    if (url.startsWith("https://api.trello.com/1/cards/shortApply1")) {
      return new Response(JSON.stringify({
        id: "65f000000000000000000abc",
        idBoard: "board-1",
        name: "LED Flex Canonical",
        desc: "",
        customFieldItems: [],
        attachments: [],
        actions: [],
      }), { status: 200 });
    }
    if (url.startsWith("https://api.trello.com/1/boards/board-1/customFields")) {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (url === "https://offers.test/api/internal/offers/by-trello/65f000000000000000000abc" && method === "GET") {
      return new Response(JSON.stringify({ ok: true, offer }), { status: 200 });
    }
    if (url === "https://offers.test/api/internal/offers/by-trello/65f000000000000000000abc?dryRun=true" && method === "PATCH") {
      const body = JSON.parse(String(init?.body || "{}"));
      return new Response(JSON.stringify({
        ok: true,
        dryRun: true,
        offer: { ...offer, items: body.items },
        diff: { changedKeys: ["items"] },
      }), { status: 200 });
    }

    return new Response(`unexpected ${method} ${url}`, { status: 500 });
  }) as typeof fetch;

  try {
    const result = await applyOfferSizeLadderToOffer({
      trelloCard: "https://trello.com/c/shortApply1/example",
      dryRun: true,
      createdBy: "Daniel",
      productModel: "neonflex",
      stepCm: 10,
      maxLongSideCm: 250,
      customerFactor: OFFER_SIZE_LADDER_CUSTOMER_FACTOR,
      anchors: [
        { role: "minimum", widthCm: 75, heightCm: 45, productionPrice: 100, shippingPrice: 100 },
        { role: "requested", widthCm: 150, heightCm: 90, productionPrice: 190, shippingPrice: 210 },
        { role: "max_250", widthCm: 250, heightCm: 150, productionPrice: 480, shippingPrice: 520 },
      ],
    });

    assert.equal(result.dryRun, true);
    assert.equal(result.sizeLadder.trelloCardId, "65f000000000000000000abc");
    assert.ok(calledUrls.includes("GET https://offers.test/api/internal/offers/by-trello/shortApply1"));
    assert.ok(calledUrls.includes("GET https://offers.test/api/internal/offers/by-trello/65f000000000000000000abc"));
    assert.ok(calledUrls.includes("PATCH https://offers.test/api/internal/offers/by-trello/65f000000000000000000abc?dryRun=true"));
  } finally {
    globalThis.fetch = originalFetch;
    if (originalOffersBaseUrl === undefined) delete process.env.NEONTRIP_OFFERS_BASE_URL;
    else process.env.NEONTRIP_OFFERS_BASE_URL = originalOffersBaseUrl;
    if (originalOffersKey === undefined) delete process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY;
    else process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY = originalOffersKey;
    if (originalTrelloKey === undefined) delete process.env.TRELLO_API_KEY;
    else process.env.TRELLO_API_KEY = originalTrelloKey;
    if (originalTrelloToken === undefined) delete process.env.TRELLO_TOKEN;
    else process.env.TRELLO_TOKEN = originalTrelloToken;
  }
});

test("offer size ladder offer apply retries the original short link after canonical lookup misses", async () => {
  const originalFetch = globalThis.fetch;
  const originalOffersBaseUrl = process.env.NEONTRIP_OFFERS_BASE_URL;
  const originalOffersKey = process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY;
  process.env.NEONTRIP_OFFERS_BASE_URL = "https://offers.test";
  process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY = "offers-key";

  const offer = {
    offerId: "offer_short_link_1",
    offerNumber: "A/N Short",
    documentReference: "A/N Short",
    trelloCardId: "shortStored1",
    publicUrl: "https://angebote.neontrip.de/offer/short",
    status: "DRAFT",
    updatedAt: "2026-07-09T10:00:00.000Z",
    viewedAt: null,
    acceptedAt: null,
    acceptance: null,
    lock: { editable: true, lockLevel: "none" as const, lockReason: null, requiresRevisionReason: false },
    offer: {
      customerCompany: null,
      customerFirstName: null,
      customerLastName: null,
      customerEmail: null,
      customerPhone: null,
      validUntil: null,
      productionTime: null,
      notes: null,
      discountText: null,
      projectTitle: null,
      currency: "EUR",
      vatRate: 19,
    },
    items: [{
      id: "item_1",
      section: "LED-Leuchtschild",
      title: "LED Logo Wandschild",
      description: "Größe: 80x40cm",
      quantity: 1,
      unitPriceNet: 520,
      listPriceNet: null,
      discountLabel: null,
      selectable: true,
      selectedByDefault: true,
      selectedFinal: null,
      quantityEditable: false,
      minQuantity: 1,
      maxQuantity: null,
      sortOrder: 0,
    }],
    images: [],
    totals: {},
  };

  const calledUrls: string[] = [];
  globalThis.fetch = (async (input, init) => {
    const url = String(input);
    const method = String(init?.method || "GET").toUpperCase();
    calledUrls.push(`${method} ${url}`);

    if (url === "https://offers.test/api/internal/offers/by-trello/65f000000000000000000def" && method === "GET") {
      return new Response(JSON.stringify({ ok: false, error: "Offer not found.", code: "NOT_FOUND" }), { status: 404 });
    }
    if (url === "https://offers.test/api/internal/offers/by-trello/shortStored1" && method === "GET") {
      return new Response(JSON.stringify({ ok: true, offer }), { status: 200 });
    }
    if (url === "https://offers.test/api/internal/offers/by-trello/shortStored1?dryRun=true" && method === "PATCH") {
      const body = JSON.parse(String(init?.body || "{}"));
      return new Response(JSON.stringify({
        ok: true,
        dryRun: true,
        offer: { ...offer, items: body.items },
        diff: { changedKeys: ["items"] },
      }), { status: 200 });
    }

    return new Response(`unexpected ${method} ${url}`, { status: 500 });
  }) as typeof fetch;

  try {
    const result = await applyOfferSizeLadderToOffer({
      trelloCard: "https://trello.com/c/shortStored1/example",
      trelloCardId: "65f000000000000000000def",
      dryRun: true,
      createdBy: "Daniel",
      productModel: "neonflex",
      stepCm: 10,
      maxLongSideCm: 250,
      customerFactor: OFFER_SIZE_LADDER_CUSTOMER_FACTOR,
      anchors: [
        { role: "minimum", widthCm: 80, heightCm: 40, productionPrice: 100, shippingPrice: 100 },
        { role: "requested", widthCm: 150, heightCm: 75, productionPrice: 190, shippingPrice: 210 },
        { role: "max_250", widthCm: 250, heightCm: 125, productionPrice: 480, shippingPrice: 520 },
      ],
    });

    assert.equal(result.dryRun, true);
    assert.equal(result.sizeLadder.trelloCardId, "shortStored1");
    assert.ok(calledUrls.includes("GET https://offers.test/api/internal/offers/by-trello/65f000000000000000000def"));
    assert.ok(calledUrls.includes("GET https://offers.test/api/internal/offers/by-trello/shortStored1"));
    assert.ok(calledUrls.includes("PATCH https://offers.test/api/internal/offers/by-trello/shortStored1?dryRun=true"));
  } finally {
    globalThis.fetch = originalFetch;
    if (originalOffersBaseUrl === undefined) delete process.env.NEONTRIP_OFFERS_BASE_URL;
    else process.env.NEONTRIP_OFFERS_BASE_URL = originalOffersBaseUrl;
    if (originalOffersKey === undefined) delete process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY;
    else process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY = originalOffersKey;
  }
});

test("offer size ladder offer apply can use visible UI anchors without reloading Trello", async () => {
  const originalFetch = globalThis.fetch;
  const originalOffersBaseUrl = process.env.NEONTRIP_OFFERS_BASE_URL;
  const originalOffersKey = process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY;
  process.env.NEONTRIP_OFFERS_BASE_URL = "https://offers.test";
  process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY = "offers-key";

  let patchedItems: Array<Record<string, unknown>> | null = null;
  const offer = {
    offerId: "offer_direct_1",
    offerNumber: "A/N Direct",
    documentReference: "A/N Direct",
    trelloCardId: "cardDirectApply1",
    publicUrl: "https://angebote.neontrip.de/offer/direct",
    status: "DRAFT",
    updatedAt: "2026-07-09T10:00:00.000Z",
    viewedAt: null,
    acceptedAt: null,
    acceptance: null,
    lock: { editable: true, lockLevel: "none" as const, lockReason: null, requiresRevisionReason: false },
    offer: {
      customerCompany: null,
      customerFirstName: null,
      customerLastName: null,
      customerEmail: null,
      customerPhone: null,
      validUntil: null,
      productionTime: null,
      notes: null,
      discountText: null,
      projectTitle: null,
      currency: "EUR",
      vatRate: 19,
    },
    items: [{
      id: "item_1",
      section: "LED-Leuchtschild",
      title: "LED Logo Wandschild",
      description: "Größe: 80x40cm\nLeuchtfarbe: Wie Logo",
      quantity: 1,
      unitPriceNet: 520,
      listPriceNet: null,
      discountLabel: null,
      selectable: true,
      selectedByDefault: true,
      selectedFinal: null,
      quantityEditable: false,
      minQuantity: 1,
      maxQuantity: null,
      sortOrder: 0,
    }],
    images: [],
    totals: {},
  };

  globalThis.fetch = (async (input, init) => {
    const url = String(input);
    const method = String(init?.method || "GET").toUpperCase();
    assert.equal(url.startsWith("https://api.trello.com"), false);

    if (url === "https://offers.test/api/internal/offers/by-trello/cardDirectApply1" && method === "GET") {
      return new Response(JSON.stringify({ ok: true, offer }), { status: 200 });
    }
    if (url === "https://offers.test/api/internal/offers/by-trello/cardDirectApply1?dryRun=true" && method === "PATCH") {
      const body = JSON.parse(String(init?.body || "{}"));
      patchedItems = body.items;
      return new Response(JSON.stringify({
        ok: true,
        dryRun: true,
        offer: { ...offer, items: body.items, updatedAt: "2026-07-09T10:00:00.000Z" },
        diff: { changedKeys: ["items"] },
      }), { status: 200 });
    }

    return new Response(`unexpected ${method} ${url}`, { status: 500 });
  }) as typeof fetch;

  try {
    const result = await applyOfferSizeLadderToOffer({
      trelloCard: "cardDirectApply1",
      dryRun: true,
      createdBy: "Daniel",
      productModel: "neonflex",
      stepCm: 10,
      maxLongSideCm: 250,
      customerFactor: OFFER_SIZE_LADDER_CUSTOMER_FACTOR,
      anchors: [
        { role: "minimum", widthCm: 80, heightCm: 40, productionPrice: 100, shippingPrice: 100 },
        { role: "requested", widthCm: 120, heightCm: 60, productionPrice: 160, shippingPrice: 150 },
        { role: "max_250", widthCm: 250, heightCm: 125, productionPrice: 500, shippingPrice: 520 },
      ],
      optionOverrides: [{
        optionKey: "120:120:60:120 x 60cm",
        customerUnitPriceNet: 999,
      }],
    });

    assert.equal(result.dryRun, true);
    assert.equal(result.applied.optionCount, 18);
    assert.ok(patchedItems);
    const items = patchedItems as Array<Record<string, unknown>>;
    const item120 = items.find((item) => String(item.description || "").includes("120 x 60cm"));
    assert.equal(item120?.unitPriceNet, 999);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalOffersBaseUrl === undefined) delete process.env.NEONTRIP_OFFERS_BASE_URL;
    else process.env.NEONTRIP_OFFERS_BASE_URL = originalOffersBaseUrl;
    if (originalOffersKey === undefined) delete process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY;
    else process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY = originalOffersKey;
  }
});

test("offer size ladder dry-run sends only public descriptions for existing and new offer items", async () => {
  const originalFetch = globalThis.fetch;
  const originalOffersBaseUrl = process.env.NEONTRIP_OFFERS_BASE_URL;
  const originalOffersKey = process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY;
  process.env.NEONTRIP_OFFERS_BASE_URL = "https://offers.test";
  process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY = "offers-key";

  let patchedItems: Array<Record<string, unknown>> | null = null;
  const makeItem = (id: string, size: string, price: number, sortOrder: number) => ({
    id,
    section: "LED-Leuchtschild",
    title: "Leuchtschild Design",
    description: [
      `Größe: ${size}`,
      "Leuchtfarbe: Wie Logo",
      "Trello: interne Kartenbeschreibung",
      "Request-ID: 00000000-0000-4000-8000-000000000001",
      "Workflow n8n Prüfung",
      "Einsatzort: Innenbereich",
    ].join("\n"),
    quantity: 1,
    unitPriceNet: price,
    listPriceNet: null,
    discountLabel: null,
    selectable: true,
    selectedByDefault: sortOrder === 0,
    selectedFinal: null,
    quantityEditable: false,
    minQuantity: 1,
    maxQuantity: null,
    sortOrder,
  });
  const offer = {
    offerId: "offer_public_description_guard",
    offerNumber: "A/N Public Guard",
    documentReference: "A/N Public Guard",
    trelloCardId: "6a4f3ae8fa1d99955edebf3f",
    publicUrl: "https://angebote.neontrip.de/offer/public-guard",
    status: "DRAFT",
    updatedAt: "2026-07-09T10:00:00.000Z",
    viewedAt: null,
    acceptedAt: null,
    acceptance: null,
    lock: { editable: true, lockLevel: "none" as const, lockReason: null, requiresRevisionReason: false },
    offer: {
      customerCompany: null,
      customerFirstName: null,
      customerLastName: null,
      customerEmail: null,
      customerPhone: null,
      validUntil: null,
      productionTime: null,
      notes: null,
      discountText: null,
      projectTitle: null,
      currency: "EUR",
      vatRate: 19,
    },
    items: [
      makeItem("cmrdfc45q003rqt39kbmb8guh", "75 x 45cm", 460, 0),
      makeItem("cmrdfc45q003sqt39o4wmfxzu", "100 x 60cm", 590, 1),
      makeItem("cmrdfc45q003tqt39b3f0dxwc", "120 x 72cm", 690, 2),
    ],
    images: [],
    totals: {},
  };

  globalThis.fetch = (async (input, init) => {
    const url = String(input);
    const method = String(init?.method || "GET").toUpperCase();

    if (url === "https://offers.test/api/internal/offers/by-trello/6a4f3ae8fa1d99955edebf3f" && method === "GET") {
      return new Response(JSON.stringify({ ok: true, offer }), { status: 200 });
    }
    if (url === "https://offers.test/api/internal/offers/by-trello/6a4f3ae8fa1d99955edebf3f?dryRun=true" && method === "PATCH") {
      const body = JSON.parse(String(init?.body || "{}"));
      const items = Array.isArray(body.items) ? body.items : [];
      const unsafe = items.find((item: Record<string, unknown>) => /trello|request-id|workflow|n8n/i.test(String(item.description || "")));
      assert.equal(unsafe, undefined);
      patchedItems = items;
      return new Response(JSON.stringify({
        ok: true,
        dryRun: true,
        offer: { ...offer, items },
        diff: { changedKeys: items.map((item: Record<string, unknown>) => `items.${item.id}`) },
      }), { status: 200 });
    }

    return new Response(`unexpected ${method} ${url}`, { status: 500 });
  }) as typeof fetch;

  try {
    const result = await applyOfferSizeLadderToOffer({
      trelloCard: "6a4f3ae8fa1d99955edebf3f",
      dryRun: true,
      createdBy: "Daniel",
      productModel: "neonflex",
      stepCm: 10,
      maxLongSideCm: 250,
      customerFactor: OFFER_SIZE_LADDER_CUSTOMER_FACTOR,
      anchors: [
        { role: "minimum", widthCm: 75, heightCm: 45, productionPrice: 100, shippingPrice: 100 },
        { role: "requested", widthCm: 150, heightCm: 90, productionPrice: 190, shippingPrice: 210 },
        { role: "max_250", widthCm: 250, heightCm: 150, productionPrice: 480, shippingPrice: 520 },
      ],
    });

    assert.equal(result.dryRun, true);
    assert.ok(patchedItems);
    const items = patchedItems as Array<Record<string, unknown>>;
    assert.ok(items.length > 3);
    assert.ok(items.every((item) => /Größe:/.test(String(item.description || ""))));
    assert.ok(items.every((item) => /Leuchtfarbe: Wie Logo/.test(String(item.description || ""))));
    assert.ok(items.every((item) => /Einsatzort: Innenbereich/.test(String(item.description || ""))));
  } finally {
    globalThis.fetch = originalFetch;
    if (originalOffersBaseUrl === undefined) delete process.env.NEONTRIP_OFFERS_BASE_URL;
    else process.env.NEONTRIP_OFFERS_BASE_URL = originalOffersBaseUrl;
    if (originalOffersKey === undefined) delete process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY;
    else process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY = originalOffersKey;
  }
});

test("offer size ladder normalizes nested Offers API errors during dry-run", async () => {
  const originalFetch = globalThis.fetch;
  const originalOffersBaseUrl = process.env.NEONTRIP_OFFERS_BASE_URL;
  const originalOffersKey = process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY;
  process.env.NEONTRIP_OFFERS_BASE_URL = "https://offers.test";
  process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY = "offers-key";

  const offer = {
    offerId: "offer_direct_error",
    offerNumber: "A/N Error",
    documentReference: "A/N Error",
    trelloCardId: "cardDirectError",
    publicUrl: "https://angebote.neontrip.de/offer/error",
    status: "DRAFT",
    updatedAt: "2026-07-09T10:00:00.000Z",
    viewedAt: null,
    acceptedAt: null,
    acceptance: null,
    lock: { editable: true, lockLevel: "none" as const, lockReason: null, requiresRevisionReason: false },
    offer: {
      customerCompany: null,
      customerFirstName: null,
      customerLastName: null,
      customerEmail: null,
      customerPhone: null,
      validUntil: null,
      productionTime: null,
      notes: null,
      discountText: null,
      projectTitle: null,
      currency: "EUR",
      vatRate: 19,
    },
    items: [{
      id: "item_1",
      section: "LED-Leuchtschild",
      title: "LED Logo Wandschild",
      description: "Größe: 80x40cm",
      quantity: 1,
      unitPriceNet: 520,
      listPriceNet: null,
      discountLabel: null,
      selectable: true,
      selectedByDefault: true,
      selectedFinal: null,
      quantityEditable: false,
      minQuantity: 1,
      maxQuantity: null,
      sortOrder: 0,
    }],
    images: [],
    totals: {},
  };

  globalThis.fetch = (async (input, init) => {
    const url = String(input);
    const method = String(init?.method || "GET").toUpperCase();

    if (url === "https://offers.test/api/internal/offers/by-trello/cardDirectError" && method === "GET") {
      return new Response(JSON.stringify({ ok: true, offer }), { status: 200 });
    }
    if (url === "https://offers.test/api/internal/offers/by-trello/cardDirectError?dryRun=true" && method === "PATCH") {
      return new Response(JSON.stringify({
        error: {
          code: "VALIDATION_FAILED",
          message: "Dieses Angebot kann nicht automatisch aktualisiert werden.",
        },
      }), { status: 422 });
    }

    return new Response(`unexpected ${method} ${url}`, { status: 500 });
  }) as typeof fetch;

  try {
    await assert.rejects(
      () => applyOfferSizeLadderToOffer({
        trelloCard: "cardDirectError",
        dryRun: true,
        createdBy: "Daniel",
        productModel: "neonflex",
        stepCm: 10,
        maxLongSideCm: 250,
        customerFactor: OFFER_SIZE_LADDER_CUSTOMER_FACTOR,
        anchors: [
          { role: "minimum", widthCm: 80, heightCm: 40, productionPrice: 100, shippingPrice: 100 },
          { role: "requested", widthCm: 120, heightCm: 60, productionPrice: 160, shippingPrice: 150 },
          { role: "max_250", widthCm: 250, heightCm: 125, productionPrice: 500, shippingPrice: 520 },
        ],
      }),
      (error: unknown) => {
        assert.ok(error instanceof OpsOfferApiError);
        assert.equal(error.message, "Dieses Angebot kann nicht automatisch aktualisiert werden.");
        assert.equal(error.code, "VALIDATION_FAILED");
        assert.equal(error.status, 422);
        return true;
      },
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (originalOffersBaseUrl === undefined) delete process.env.NEONTRIP_OFFERS_BASE_URL;
    else process.env.NEONTRIP_OFFERS_BASE_URL = originalOffersBaseUrl;
    if (originalOffersKey === undefined) delete process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY;
    else process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY = originalOffersKey;
  }
});

test("offer size ladder loads internal offer drafts without touching offers api", async () => {
  const originalFetch = globalThis.fetch;
  const originalUrl = process.env.SUPABASE_URL;
  const originalKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const calledUrls: string[] = [];

  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test";
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    calledUrls.push(url);
    if (url.includes("/rest/v1/offer_size_quote_anchor_sets")) {
      return new Response(JSON.stringify([{
        id: "set-1",
        set_key: "offer-size-ladder:cardDraft1:abc",
        trello_card_id: "cardDraft1",
        trello_card_url: "https://trello.com/c/cardDraft1/test",
        offer_id: "offer_123",
        offer_item_id: "item_1",
        design_id: null,
        product_model: "neonflex",
        pricing_basis: "new_supplier_direct_2_6",
        customer_factor: "2.6",
        status: "draft",
        confidence: "0.88",
        issues: [],
        warnings: [{ code: "trello_projection_failed", message: "Trello-Projektion fehlgeschlagen" }],
        metadata: {},
        created_by: "ops",
        created_at: "2026-07-08T08:00:00.000Z",
        updated_at: "2026-07-08T08:01:00.000Z",
      }]), { status: 200 });
    }
    if (url.includes("/rest/v1/offer_size_options")) {
      return new Response(JSON.stringify([{
        id: "option-1",
        anchor_set_id: "set-1",
        offer_id: "offer_123",
        offer_item_id: "item_1",
        size_label: "100 x 50cm",
        width_cm: "100",
        height_cm: "50",
        long_side_cm: "100",
        area_cm2: "5000",
        production_price_estimated: "100",
        shipping_price_estimated: "120",
        supplier_total_estimated: "220",
        customer_factor: "2.6",
        customer_unit_price_net: "570",
        currency: "USD",
        customer_currency: "EUR",
        model_key: "anchored_offer_size_ladder",
        model_version: "anchored_offer_size_ladder_v1",
        confidence: "0.88",
        review_status: "auto_ok",
        review_reason: null,
        issues: [],
        is_default: true,
        sort_order: 0,
        metadata: {},
      }]), { status: 200 });
    }
    return new Response("unexpected url", { status: 500 });
  }) as typeof fetch;

  try {
    const drafts = await listOfferSizeLadderDrafts({ offerId: "offer_123", trelloCardId: "https://trello.com/c/cardDraft1/test" });
    assert.equal(drafts.length, 1);
    assert.equal(drafts[0]?.offerId, "offer_123");
    assert.equal(drafts[0]?.trelloCardId, "cardDraft1");
    assert.equal(drafts[0]?.options[0]?.customerUnitPriceNet, 570);
    assert.deepEqual(drafts[0]?.warnings, ["Trello-Projektion fehlgeschlagen"]);
    assert.ok(calledUrls.every((url) => url.includes("/rest/v1/offer_size_")));
  } finally {
    globalThis.fetch = originalFetch;
    if (originalUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = originalKey;
  }
});

test("offer size ladder projects persisted Trello drafts into offer_items_json", async () => {
  const originalFetch = globalThis.fetch;
  const originalUrl = process.env.SUPABASE_URL;
  const originalKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const originalTrelloKey = process.env.TRELLO_API_KEY;
  const originalTrelloToken = process.env.TRELLO_TOKEN;
  process.env.SUPABASE_URL = "https://supabase.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
  process.env.TRELLO_API_KEY = "trello-key";
  process.env.TRELLO_TOKEN = "trello-token";

  let projectedItems: Array<Record<string, unknown>> | null = null;
  globalThis.fetch = (async (input, init) => {
    const url = String(input);
    const method = String(init?.method || "GET").toUpperCase();

    if (url.startsWith("https://api.trello.com/1/cards/cardTrelloProjection")) {
      if (method === "PUT") {
        const body = JSON.parse(String(init?.body || "{}"));
        projectedItems = JSON.parse(body.value.text);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response(JSON.stringify({
        id: "cardTrelloProjection",
        idBoard: "board-1",
        name: "LED Flex Lisa 75/100/150cm Color as Logo",
        desc: "Neon Flex",
        customFieldItems: [
          { idCustomField: "size-1", value: { text: "75x45cm" } },
          { idCustomField: "prod-1", value: { text: "100" } },
          { idCustomField: "ship-1", value: { text: "100" } },
          { idCustomField: "size-2", value: { text: "150x90cm" } },
          { idCustomField: "prod-2", value: { text: "190" } },
          { idCustomField: "ship-2", value: { text: "210" } },
          { idCustomField: "size-3", value: { text: "250x150cm" } },
          { idCustomField: "prod-3", value: { text: "480" } },
          { idCustomField: "ship-3", value: { text: "520" } },
          { idCustomField: "color-1", value: { text: "Wie im Logo" } },
          { idCustomField: "backboard-1", value: { text: "Formzuschnitt" } },
          { idCustomField: "items", value: { text: "[]" } },
        ],
        attachments: [],
        actions: [],
      }), { status: 200 });
    }

    if (url.startsWith("https://api.trello.com/1/boards/board-1/customFields")) {
      return new Response(JSON.stringify([
        { id: "size-1", name: "Size_1", type: "text" },
        { id: "prod-1", name: "Production_1", type: "text" },
        { id: "ship-1", name: "Shipping_1", type: "text" },
        { id: "size-2", name: "Size_2", type: "text" },
        { id: "prod-2", name: "Production_2", type: "text" },
        { id: "ship-2", name: "Shipping_2", type: "text" },
        { id: "size-3", name: "Size_3", type: "text" },
        { id: "prod-3", name: "Production_3", type: "text" },
        { id: "ship-3", name: "Shipping_3", type: "text" },
        { id: "color-1", name: "Color_1", type: "text" },
        { id: "backboard-1", name: "Backboard_1", type: "text" },
        { id: "items", name: "offer_items_json", type: "text" },
      ]), { status: 200 });
    }

    if (url.includes("/rest/v1/offer_size_quote_anchor_sets") && method === "GET") {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (url.includes("/rest/v1/offer_size_quote_anchor_sets") && method === "POST") {
      return new Response(JSON.stringify([{ id: "set-projection-1" }]), { status: 201 });
    }
    if (url.includes("/rest/v1/offer_size_") && ["POST", "DELETE", "PATCH"].includes(method)) {
      return new Response(JSON.stringify([]), { status: 200 });
    }

    return new Response(`unexpected ${method} ${url}`, { status: 500 });
  }) as typeof fetch;

  try {
    const result = await generateOfferSizeLadderFromTrello({
      trelloCard: "cardTrelloProjection",
      persist: true,
      stepCm: 10,
      maxLongSideCm: 250,
    });

    assert.equal(result.persisted?.trelloProjection?.written, true);
    assert.ok(projectedItems);
    const items = projectedItems as Array<Record<string, unknown>>;
    assert.ok(items.length > 3);
    assert.equal(items[0]?.customerUnitPriceNet, result.options[0]?.customerUnitPriceNet);
    assert.equal(items[0]?.selectedByDefault, true);
    assert.match(String(items[0]?.description), /Größe:/);
    assert.match(String(items[0]?.description), /Leuchtfarbe: Wie im Logo/);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = originalKey;
    if (originalTrelloKey === undefined) delete process.env.TRELLO_API_KEY;
    else process.env.TRELLO_API_KEY = originalTrelloKey;
    if (originalTrelloToken === undefined) delete process.env.TRELLO_TOKEN;
    else process.env.TRELLO_TOKEN = originalTrelloToken;
  }
});

test("offer size ladder creates missing Trello offer_items_json field before projection", async () => {
  const originalFetch = globalThis.fetch;
  const originalUrl = process.env.SUPABASE_URL;
  const originalKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const originalTrelloKey = process.env.TRELLO_API_KEY;
  const originalTrelloToken = process.env.TRELLO_TOKEN;
  process.env.SUPABASE_URL = "https://supabase.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
  process.env.TRELLO_API_KEY = "trello-key";
  process.env.TRELLO_TOKEN = "trello-token";

  let createdFieldBody: Record<string, unknown> | null = null;
  let projectedItems: Array<Record<string, unknown>> | null = null;
  globalThis.fetch = (async (input, init) => {
    const url = String(input);
    const method = String(init?.method || "GET").toUpperCase();

    if (url.startsWith("https://api.trello.com/1/cards/cardTrelloProjectionCreateField")) {
      if (method === "PUT") {
        const body = JSON.parse(String(init?.body || "{}"));
        projectedItems = JSON.parse(body.value.text);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response(JSON.stringify({
        id: "cardTrelloProjectionCreateField",
        idBoard: "board-1",
        name: "LED Flex Lisa 75/100/150cm Color as Logo",
        desc: "Neon Flex",
        customFieldItems: [
          { idCustomField: "size-1", value: { text: "75x45cm" } },
          { idCustomField: "prod-1", value: { text: "100" } },
          { idCustomField: "ship-1", value: { text: "100" } },
          { idCustomField: "size-2", value: { text: "150x90cm" } },
          { idCustomField: "prod-2", value: { text: "190" } },
          { idCustomField: "ship-2", value: { text: "210" } },
          { idCustomField: "size-3", value: { text: "250x150cm" } },
          { idCustomField: "prod-3", value: { text: "480" } },
          { idCustomField: "ship-3", value: { text: "520" } },
        ],
        attachments: [],
        actions: [],
      }), { status: 200 });
    }

    if (url.startsWith("https://api.trello.com/1/boards/board-1/customFields")) {
      return new Response(JSON.stringify([
        { id: "size-1", name: "Size_1", type: "text" },
        { id: "prod-1", name: "Production_1", type: "text" },
        { id: "ship-1", name: "Shipping_1", type: "text" },
        { id: "size-2", name: "Size_2", type: "text" },
        { id: "prod-2", name: "Production_2", type: "text" },
        { id: "ship-2", name: "Shipping_2", type: "text" },
        { id: "size-3", name: "Size_3", type: "text" },
        { id: "prod-3", name: "Production_3", type: "text" },
        { id: "ship-3", name: "Shipping_3", type: "text" },
      ]), { status: 200 });
    }

    if (url.startsWith("https://api.trello.com/1/customFields") && method === "POST") {
      createdFieldBody = JSON.parse(String(init?.body || "{}"));
      return new Response(JSON.stringify({
        id: "created-items",
        name: "offer_items_json",
        type: "text",
      }), { status: 200 });
    }

    if (url.includes("/rest/v1/offer_size_quote_anchor_sets") && method === "GET") {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (url.includes("/rest/v1/offer_size_quote_anchor_sets") && method === "POST") {
      return new Response(JSON.stringify([{ id: "set-projection-create-field-1" }]), { status: 201 });
    }
    if (url.includes("/rest/v1/offer_size_") && ["POST", "DELETE", "PATCH"].includes(method)) {
      return new Response(JSON.stringify([]), { status: 200 });
    }

    return new Response(`unexpected ${method} ${url}`, { status: 500 });
  }) as typeof fetch;

  try {
    const result = await generateOfferSizeLadderFromTrello({
      trelloCard: "cardTrelloProjectionCreateField",
      persist: true,
      stepCm: 10,
      maxLongSideCm: 250,
    });

    assert.equal(result.persisted?.trelloProjection?.written, true);
    assert.equal(result.persisted?.trelloProjection?.createdField, true);
    assert.deepEqual(createdFieldBody, {
      idModel: "board-1",
      modelType: "board",
      name: "offer_items_json",
      type: "text",
      pos: "bottom",
      display_cardFront: false,
    });
    assert.ok(projectedItems);
    const items = projectedItems as Array<Record<string, unknown>>;
    assert.ok(items.length > 3);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = originalKey;
    if (originalTrelloKey === undefined) delete process.env.TRELLO_API_KEY;
    else process.env.TRELLO_API_KEY = originalTrelloKey;
    if (originalTrelloToken === undefined) delete process.env.TRELLO_TOKEN;
    else process.env.TRELLO_TOKEN = originalTrelloToken;
  }
});

test("price review prepares a Trello draft when the size ladder offer does not exist yet", () => {
  const source = readFileSync("src/app/ops/customer-records/price-review/page-client.tsx", "utf8");

  assert.match(source, /function isMissingOfferSizeLadderError/);
  assert.match(source, /generateSizeLadderFromTrello\(true, \{ missingOfferFallback: true \}\)/);
  assert.match(source, /Noch kein Angebot gefunden\. Draft gespeichert/);
  assert.match(source, /Wenn das Angebot noch nicht existiert/);
});


test("PDF orientation and decimal dimensions feed the existing ladder before projection", async () => {
  const oldFetch=globalThis.fetch;
  const oldBase=process.env.NEONTRIP_OFFERS_BASE_URL,oldKey=process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY;
  process.env.NEONTRIP_OFFERS_BASE_URL="https://offers.test";
  process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY="test-only";
  const nativeWidth=40.225599881944454,nativeHeight=59.99640161111112;
  const sourceSHA256="a".repeat(64);
  const source={status:"checked",cardId:"cardPortrait",sourceAttachmentId:"pdf-new",sourceSHA256,
    sizeFields:{size_1:"60x40cm"},drawings:[{drawingWidthCm:nativeWidth,drawingHeightCm:nativeHeight,aspectRatio:nativeHeight/nativeWidth,sourceSHA256}]};
  let reads=0;
  globalThis.fetch=async (url,init)=>{
    assert.equal(String(url),"https://offers.test/api/internal/trello-offer/preflight");
    assert.deepEqual(JSON.parse(String(init?.body)),{cardIdOrUrl:"cardPortrait",purpose:"source_dimensions"});
    reads++;return Response.json({sourceDimensions:source});
  };
  try {
    const card:TrelloCardData={id:"cardPortrait",idBoard:"63d10c34105771f01ccf4296",name:"LED NEON FLEX Portrait",
      customFields:{Size_1:"60x40cm",Price_1:"200",Color_1:"Kaltweiß",Backboard_1:"Formzuschnitt"},
      attachments:[{id:"source",name:"Mockup5486.jpg"},{id:"ai",name:"Mockup5486_ai_1.jpg"},
        {id:"pdf-old",name:"KEY KUNDE.pdf",date:"2026-09-19T00:00:00Z"},
        {id:"pdf-new",name:"KEY KUNDE2.pdf",date:"2026-09-20T00:00:00Z"}]};
    const before=structuredClone(card);
    const result=await buildQuoteReadySizeLadderPreflightFromTrelloCard(card,{persist:false,projectToTrello:false,commentToTrello:false});
    assert.equal(reads,1);assert.deepEqual(card,before,"No custom fields or source data written by read-only preparation");
    const ladder=result.designs[0]!.sizeLadder;
    assert.equal(ladder.anchorList[0]!.supplierTotal,200,"Supplier anchor price unchanged");
    assert.equal(ladder.anchorList[0]!.widthCm,40.23);assert.equal(ladder.anchorList[0]!.heightCm,60);
    assert.equal(ladder.options.length,20);
    assert.deepEqual(ladder.sourcePdf,{attachmentId:"pdf-new",sha256:sourceSHA256});
    assert.ok(result.offerItemsJson?.includes("40.23 x 60cm"));
    for(const option of ladder.options) {
      const physicalHeight=option.widthCm*nativeHeight/nativeWidth;
      assert.ok(Math.abs(physicalHeight-option.heightCm)<0.1,"Every option agrees with the unmodified PDF geometry");
      assert.ok(Math.abs((option.heightCm/option.widthCm)/(nativeHeight/nativeWidth)-1)<.005,"Existing AR ratio check accepts every size");
      assert.ok(option.widthCm<option.heightCm);
    }
    source.sizeFields.size_1="61x40cm";
    await assert.rejects(buildQuoteReadySizeLadderPreflightFromTrelloCard(card,{persist:false,projectToTrello:false,commentToTrello:false}),/während der PDF-Prüfung geändert/);
    source.sizeFields.size_1="60x40cm";source.sourceAttachmentId="pdf-old";
    await assert.rejects(buildQuoteReadySizeLadderPreflightFromTrelloCard(card,{persist:false,projectToTrello:false,commentToTrello:false}),/Aktuelle PDF/);
  } finally {
    globalThis.fetch=oldFetch;
    if(oldBase===undefined)delete process.env.NEONTRIP_OFFERS_BASE_URL;else process.env.NEONTRIP_OFFERS_BASE_URL=oldBase;
    if(oldKey===undefined)delete process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY;else process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY=oldKey;
  }
});

test("PDF anchors match by dimensions, not drawing order; ambiguous design ownership is refused", () => {
  const sourceSHA256="b".repeat(64);
  const drawing=(w:number,h:number)=>({sourceSHA256,drawingWidthCm:w,drawingHeightCm:h,aspectRatio:h/w});
  const source={status:"checked" as const,cardId:"multi",sourceAttachmentId:"pdf",sourceSHA256,
    sizeFields:{size_1:"50x33cm",size_2:"190x9cm"},
    drawings:[drawing(190,9.25),drawing(150,99.24),drawing(50,33.77)]};
  const anchor=(fieldIndex:number,widthCm:number,heightCm:number)=>({role:"minimum" as const,fieldIndex,widthCm,heightCm,productionPrice:100,shippingPrice:20});
  const groups=[[anchor(1,50,33)],[anchor(2,190,9)]];
  const result=bindSourceDimensionsToAnchors(groups,source);
  assert.deepEqual(result.map(g=>[g[0]!.widthCm,g[0]!.heightCm]),[[50,33.77],[190,9.25]]);
  assert.deepEqual(groups[0]![0],anchor(1,50,33));
  assert.throws(()=>bindSourceDimensionsToAnchors(groups,{...source,drawings:[...source.drawings,drawing(50,33.5)]}),/nicht eindeutig/);
  assert.throws(()=>bindSourceDimensionsToAnchors([[anchor(1,50,33)],[anchor(2,50,33)]],{...source,sizeFields:{size_1:"50x33cm",size_2:"50x33cm"}}),/mehreren Designs/);
  assert.throws(()=>bindSourceDimensionsToAnchors(groups,{...source,drawings:[drawing(50,34.01),drawing(190,9.25)]}),/Keine PDF-Zeichnung/);
  assert.doesNotThrow(()=>bindSourceDimensionsToAnchors(groups,{...source,drawings:[drawing(50,34),drawing(190,9.25)]}));
});

test("PDF base precision prevents source rounding from growing into centimetres at 250 cm", async () => {
  const sourceSHA256="c".repeat(64),nativeHeight=20.947348;
  const source={status:"checked" as const,cardId:"rounding",sourceAttachmentId:"pdf",sourceSHA256,
    sizeFields:{size_1:"50x20cm"},drawings:[{sourceSHA256,drawingWidthCm:50,drawingHeightCm:nativeHeight,aspectRatio:nativeHeight/50}]};
  const [anchors]=bindSourceDimensionsToAnchors([[{role:"minimum",fieldIndex:1,widthCm:50,heightCm:20,productionPrice:100,shippingPrice:20}]],source);
  const ladder=await generateOfferSizeLadder({trelloCardId:"rounding",anchors:anchors!,productModel:"neonflex",persist:false,sourcePdf:{attachmentId:"pdf",sha256:sourceSHA256}});
  assert.equal(ladder.options.at(-1)?.widthCm,250);
  assert.equal(ladder.options.at(-1)?.heightCm,104.75);
  for(const option of ladder.options)assert.ok(Math.abs(option.heightCm-option.widthCm*nativeHeight/50)<0.02);
});


test("single-design PDF variants share dimensions without changing the offered variant or supplier price", async () => {
  const oldFetch = globalThis.fetch;
  const oldBase = process.env.NEONTRIP_OFFERS_BASE_URL;
  const oldKey = process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY;
  process.env.NEONTRIP_OFFERS_BASE_URL = "https://offers.test";
  process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY = "test-only";
  const sourceSHA256 = "d".repeat(64);
  // Native parser output from two 80 x 12.8 cm supplier variants; translated
  // PDF coordinates differ by less than 0.00001 cm, not by a real product size.
  const widths = [79.99754750254989, 79.99754833626304];
  const height = 12.779858305555546;
  const drawings = widths.map(width => ({
    sourceSHA256, drawingWidthCm: width, drawingHeightCm: height, aspectRatio: height / width,
  }));
  try {
    for (const size of ["80x12cm", "80x13cm"]) {
      const card: TrelloCardData = {
        id: "sameSizeVariants", idBoard: "63d10c34105771f01ccf4296", name: "LED NEON FLEX single design",
        customFields: { Size_1: size, Price_1: "130", Color_1: "Warmweiß", Backboard_1: "Formzuschnitt" },
        attachments: [
          { id: "source", name: "mockup1234.jpg" },
          { id: "technical", name: "Technicaldrawing1234.jpg" },
          { id: "pdf", name: "supplier.pdf", date: "2026-10-22T14:39:35Z" },
        ],
      };
      const before = structuredClone(card);
      let reads = 0;
      globalThis.fetch = async (url, init) => {
        assert.equal(String(url), "https://offers.test/api/internal/trello-offer/preflight");
        assert.deepEqual(JSON.parse(String(init?.body)), { cardIdOrUrl: card.id, purpose: "source_dimensions" });
        reads++;
        return Response.json({ sourceDimensions: {
          status: "checked", cardId: card.id, sourceAttachmentId: "pdf", sourceSHA256,
          sizeFields: { size_1: size }, drawings,
        } });
      };
      const result = await buildQuoteReadySizeLadderPreflightFromTrelloCard(card, {
        persist: false, projectToTrello: false, commentToTrello: false,
      });
      assert.deepEqual(result.issues, []);
      assert.equal(result.status, "needs_review", "Existing single-anchor pricing review is preserved");
      assert.equal(classifyManualReleaseSizeLadderPreflight(result).decision, "ready");
      assert.equal(result.designs.length, 1);
      assert.equal(result.designs[0]!.sourceMockupName, "mockup1234.jpg");
      assert.equal(reads, 1, "Only the read-only PDF inspection is called");
      assert.deepEqual(card, before, "Original variant, source attachments and fields are unchanged");
      const ladder = result.designs[0]!.sizeLadder;
      assert.equal(ladder.anchorList[0]!.supplierTotal, 130);
      assert.equal(ladder.anchorList[0]!.widthCm, 80);
      assert.equal(ladder.anchorList[0]!.heightCm, 12.78);
      assert.deepEqual(ladder.sourcePdf, { attachmentId: "pdf", sha256: sourceSHA256 });
      for (const option of ladder.options) {
        assert.ok(Math.abs(option.heightCm - option.widthCm * height / widths[0]!) < 0.02);
      }
    }
  } finally {
    globalThis.fetch = oldFetch;
    if (oldBase === undefined) delete process.env.NEONTRIP_OFFERS_BASE_URL;
    else process.env.NEONTRIP_OFFERS_BASE_URL = oldBase;
    if (oldKey === undefined) delete process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY;
    else process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY = oldKey;
  }
});

test("PDF duplicate-dimension handling still rejects real size, orientation and multiple-design ambiguity", () => {
  const sourceSHA256 = "e".repeat(64);
  const drawing = (w: number, h: number) => ({ sourceSHA256, drawingWidthCm: w, drawingHeightCm: h, aspectRatio: h / w });
  const anchor = { role: "minimum" as const, fieldIndex: 1, widthCm: 80, heightCm: 13, productionPrice: 100, shippingPrice: 30 };
  const source = {
    status: "checked" as const, cardId: "variants", sourceAttachmentId: "pdf", sourceSHA256,
    sizeFields: { size_1: "80x13cm", size_2: "80x13cm" }, drawings: [drawing(80, 12.8), drawing(80, 12.8)],
  };
  const bound = bindSourceDimensionsToAnchors([[anchor]], source);
  assert.deepEqual(bound, [[{ ...anchor, heightCm: 12.8 }]]);
  for (const conflicting of [drawing(80, 12.9), drawing(80.001, 12.8), drawing(12.8, 80)]) {
    assert.throws(() => bindSourceDimensionsToAnchors([[anchor]], {
      ...source, drawings: [source.drawings[0]!, conflicting],
    }), /Size_1.*2 PDF-Zeichnungen.*nicht eindeutig/);
  }
  assert.throws(() => bindSourceDimensionsToAnchors([[anchor]], {
    ...source, drawings: [drawing(80, 14.01)],
  }), /Size_1.*Keine PDF-Zeichnung.*1 cm/);
  assert.throws(() => bindSourceDimensionsToAnchors([[anchor], [{ ...anchor, fieldIndex: 2 }]], source), /nicht eindeutig/);
});
