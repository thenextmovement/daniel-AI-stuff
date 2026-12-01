import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const patch = JSON.parse(readFileSync(new URL("../../workflows/supplier-production-review-auto-preparation.patch.json", import.meta.url), "utf8"));
const gate = patch.addNodes.find((n: { name: string }) => n.name === "Review Preparation Gate");
const result = patch.addNodes.find((n: { name: string }) => n.name === "Review Preparation Result");
const run = (node: { parameters: { jsCode: string } }, json: unknown) => new Function("$input", node.parameters.jsCode)({ first: () => ({ json }) });

test("preparation workflow patch preserves the sync and watchdog and never retries a preparation", () => {
  assert.equal(patch.workflowId, "xFQTm4E7qw38C9cF");
  assert.equal(patch.expectedActiveVersionId, "bcdd0785-7beb-440c-b060-4d6f6f7b9304");
  assert.equal(patch.addNodes.some((n: { type: string }) => /trigger/i.test(n.type)), false);
  assert.deepEqual(patch.connections["Ops: Sync Completed Offers"].main[0].slice(0, 1), patch.expectedConnection.main[0]);
  const http = patch.addNodes.find((n: { type: string }) => n.type === "n8n-nodes-base.httpRequest");
  assert.equal(http.retryOnFail, false);
  assert.equal(http.parameters.options.timeout, 180_000);
  assert.equal(http.parameters.jsonBody, "={{ { action: 'prepare_next_production_review' } }}");
  assert.equal(http.parameters.headerParameters.parameters.find((h: { name: string }) => h.name === "Authorization").value,
    "={{ $('Config Preflight').first().json.authorizationHeader }}");
  const good = { ok: true, completedOffersSync: { status: "synced", failed: 0, sources: { activeShopifyRows: { truncated: false } } } };
  assert.equal(run(gate, good).length, 1);
  for (const bad of [null, {}, { ok: false }, { ...good, completedOffersSync: { ...good.completedOffersSync, status: "partial" } },
    { ...good, completedOffersSync: { ...good.completedOffersSync, failed: 1 } }, { ...good, completedOffersSync: { status: "synced", failed: 0 } }]) assert.deepEqual(run(gate, bad), []);
  for (const status of ["idle", "prepared", "skipped"]) assert.equal(run(result, { ok: true, preparation: { status, failed: 0, prepared: status === "prepared" ? 1 : 0 } }).length, 1);
  for (const bad of [{ ok: false }, { ok: true, preparation: { status: "failed", failed: 1 } }, { ok: true, preparation: { status: "prepared", failed: 1 } }])
    assert.throws(() => run(result, bad), /nicht abgeschlossen/);
});
