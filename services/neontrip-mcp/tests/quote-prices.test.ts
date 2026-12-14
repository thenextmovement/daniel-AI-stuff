import assert from "node:assert/strict";
import test from "node:test";
import { estimateQuotePrices, quotePriceSchema, quoteSearchParameters } from "../src/quote-prices.js";

test("3D Backlit defaults to Loose Letters, explicit mounting wins", () => {
  const request = quotePriceSchema.parse({family: "3d", execution: "backlit", width_cm: 330, height_cm: 30});
  assert.equal(quoteSearchParameters(request).mounting, "loose_letters");
  assert.equal(quoteSearchParameters({...request, mounting: "backboard"}).mounting, "backboard");
  assert.equal(quoteSearchParameters({...request, execution: "frontlit"}).mounting, null);
  assert.equal(quoteSearchParameters({...request, family: "led_neon", execution: undefined}).execution, "neon_flex");
});

test("330 × 30 uses separate means for the three checked sign quotes", () => {
  const references = [
    {mount_evidence: "loose_letters", production_price: "389", shipping_price: "421"},
    {mount_evidence: "no", production_price: "365", shipping_price: "351"},
    {mount_evidence: "loose letters", production_price: "582", shipping_price: "368"},
  ];
  const quote = estimateQuotePrices(references, "loose_letters");
  assert.deepEqual(quote.production, {amount: 450, references: 3});
  assert.deepEqual(quote.shipping, {amount: 380, references: 3});
  assert.equal(quote.total, 830);
});

test("unknown mounting and a missing standalone freight price do not fabricate freight", () => {
  const quote = estimateQuotePrices([
    {mount_evidence: "loose letters", production_price: "435", shipping_price: null},
    {mount_evidence: "", production_price: "970", shipping_price: "919"},
  ], "loose_letters");
  assert.deepEqual(quote.production, {amount: 440, references: 1});
  assert.deepEqual(quote.shipping, {amount: null, references: 0});
  assert.equal(quote.total, null);
  assert.equal(quote.assessment, "limited_comparables");
});

test("rejects raw SQL-like category and unsupported client input", () => {
  assert.equal(quotePriceSchema.safeParse({family: "x' union", width_cm: 330, height_cm: 30}).success, false);
  assert.equal(quotePriceSchema.safeParse({family: "3d", width_cm: 330, height_cm: 30, query: "select 1"}).success, false);
});

test("regular lightboxes compare the Poland list with Quentin while Ultra Thin stays on Trello", () => {
  const request = quotePriceSchema.parse({
    family: "lightbox", execution: "double_sided_lightbox", width_cm: 50, height_cm: 50,
  });
  const comparable = quoteSearchParameters(request);
  assert.equal(comparable.comparePoland, true);
  assert.equal(comparable.lightboxShape, "square");
  assert.equal(comparable.values[0], "Quentin");
  assert.equal(comparable.execution, "double_sided");
  assert.equal(quoteSearchParameters({...request, lightbox_shape: "round"}).lightboxShape, "round");
  assert.equal(quoteSearchParameters({...request, execution: "single_sided"}).comparePoland, true);
  assert.equal(quoteSearchParameters({...request, execution: "ultra_thin_acrylic"}).comparePoland, false);
});
