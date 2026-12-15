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

test("uses both formulas only for measured plain Quentin loose letters", () => {
  const request = quotePriceSchema.parse({
    family: "3d", execution: "frontlit", width_cm: 150, height_cm: 25,
    mounting: "loose_letters", layout: "text_only", letter_longest_side_sum_cm: 190,
  });
  const rows = [{mount_evidence: "loose letters", production_price: "300", shipping_price: "205"}];
  const estimate = (change: Partial<typeof request>) => {
    const input = {...request, ...change};
    return estimateQuotePrices(rows, quoteSearchParameters(input).mounting, input);
  };
  assert.equal(estimate({}).production.amount, 263.01);
  assert.equal(estimate({}).production_check?.amount, 263.01);
  assert.equal(estimate({}).production_check?.difference_from_reference, -36.99);
  assert.equal(estimateQuotePrices([], "loose_letters", request).production.amount, 263.01);
  assert.equal(estimateQuotePrices([], "loose_letters", request).production_check?.difference_from_reference, null);
  assert.equal(estimate({}).shipping.amount, 208.72);
  assert.equal(estimate({}).total, 471.73);
  assert.equal(estimate({execution: "backlit"}).production_check?.amount, 270.31);
  assert.equal(estimateQuotePrices([], "loose_letters", request).total, 471.73);
  assert.equal(estimate({width_cm: 25, height_cm: 150}).total, 471.73);
  assert.equal(estimate({execution: "backlit"}).total, 479.03);
  assert.equal(estimate({}).reference_check?.shipping.outside_range, true);
  assert.equal(estimate({width_cm: 250}).reference_check?.check_large_parts, true);
  assert.equal(estimateQuotePrices([], "loose_letters", request).reference_check?.shipping.mean, null);
  const check = estimateQuotePrices([...rows, {...rows[0], shipping_price: "260"}, {...rows[0], shipping_price: null}],
    "loose_letters", request);
  assert.deepEqual(check.reference_check?.shipping, {
    references: 2, min: 205, max: 260, mean: 232.5, difference_from_mean: -23.78, outside_range: false,
  });
  assert.equal(check.total, 471.73);
  assert.equal(check.references.length, 3);
  for (const shipping_context of ["shared", "sea", "mixed"] as const) {
    assert.equal(estimate({shipping_context}).shipping.amount, null);
    assert.equal(estimate({shipping_context}).total, null);
    assert.equal(estimate({shipping_context, layout: "logo_only"}).total, null);
  }
  for (const change of [
    {family: "led_neon"},
    {supplier: "other"}, {layout: "logo_only"}, {uv_print: true}, {execution: "full_glow"},
    {mounting: undefined, execution: "backlit"}, {letter_longest_side_sum_cm: undefined},
    {letter_longest_side_sum_cm: 1800}, {width_cm: 2000},
  ]) {
    assert.equal(estimate(change).production_check, undefined);
    assert.equal(estimate(change).total, 510);
  }
  for (const mounting of ["raceway", "freestanding", "backboard"] as const) {
    assert.equal(estimate({mounting}).production_check, undefined);
  }
  assert.equal(quotePriceSchema.safeParse({...request, letter_longest_side_sum_cm: -1}).success, false);
});
