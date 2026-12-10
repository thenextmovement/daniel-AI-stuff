import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
const code = readFileSync(new URL('../tracking/shopify/measurement-consent.pixel.js', import.meta.url), 'utf8');
test('Shopify privacy pixel sends only revoke capability, never a purchase, PII or grant', async () => {
  const handlers = {}, calls = [];
  let privacyUpdate;
  vm.runInNewContext(code, {
    init: { customerPrivacy: { marketingAllowed: true, analyticsProcessingAllowed: true } },
    api: { customerPrivacy: { subscribe: (name, fn) => { assert.equal(name, 'visitorConsentCollected'); privacyUpdate = fn; } } },
    analytics: { subscribe: (name, fn) => { handlers[name] = fn; } },
    fetch: async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); return { ok: true, json: async () => ({ revoked: true }) }; },
  });
  const event = { data: { checkout: { email: 'never-send@example.invalid', totalPrice: 999,
    attributes: [{ key: 'NEONTRIP Entwurf', value: 'a'.repeat(64) }, { key: 'NEONTRIP Messwiderruf', value: 'b'.repeat(64) }] } } };
  handlers.checkout_started(event); assert.equal(calls.length, 0);
  privacyUpdate({ customerPrivacy: { marketingAllowed: false, analyticsProcessingAllowed: true } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://angebote.neontrip.de/api/public/configurator/measurement-consent');
  assert.deepEqual(calls[0].body, { checkoutId: 'a'.repeat(64), token: 'b'.repeat(64), revoke: true });
  handlers.checkout_completed(event);
  privacyUpdate({ customerPrivacy: { marketingAllowed: false } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 1);
});

const settle = () => new Promise(resolve => setImmediate(resolve));
const checkout = (id = 'a') => ({ data: { checkout: { attributes: [
  { key: 'NEONTRIP Entwurf', value: id.repeat(64) },
  { key: 'NEONTRIP Messwiderruf', value: 'b'.repeat(64) },
] } } });
function pixel(initialPrivacy, transport) {
  const handlers = {}, calls = [];
  let privacyUpdate;
  vm.runInNewContext(code, {
    init: { customerPrivacy: initialPrivacy },
    api: { customerPrivacy: { subscribe: (name, fn) => { privacyUpdate = fn; } } },
    analytics: { subscribe: (name, fn) => { handlers[name] = fn; } },
    fetch: async (url, options) => {
      calls.push({ url, body: JSON.parse(options.body) });
      return transport ? transport() : { ok: true, json: async () => ({ revoked: true }) };
    },
  });
  return { handlers, calls, consent: value => privacyUpdate({ customerPrivacy: value }) };
}

test('initial unknown or denied processing flags cannot permanently revoke checkout attribution', async () => {
  for (const initial of [undefined, {}, { marketingAllowed: false, analyticsProcessingAllowed: false }, { marketingAllowed: true, analyticsProcessingAllowed: false }]) {
    const p = pixel(initial);
    for (const handler of Object.values(p.handlers)) handler(checkout());
    await settle();
    assert.equal(p.calls.length, 0);
    p.consent({ marketingAllowed: true, analyticsProcessingAllowed: true });
    p.handlers.checkout_completed(checkout());
    await settle();
    assert.equal(p.calls.length, 0);
  }
});

test('explicit denial before checkout reference is retained until its natural checkout event', async () => {
  const p = pixel({ marketingAllowed: false, analyticsProcessingAllowed: false });
  p.consent({ marketingAllowed: false, analyticsProcessingAllowed: false });
  assert.equal(p.calls.length, 0);
  p.handlers.checkout_started(checkout());
  await settle();
  assert.equal(p.calls.length, 1);
  assert.equal(p.calls[0].body.revoke, true);
});

test('a later grant never restores a revoked checkout and permits a new consented checkout', async () => {
  const p = pixel({ marketingAllowed: true, analyticsProcessingAllowed: true });
  p.handlers.checkout_started(checkout());
  p.consent({ marketingAllowed: false, analyticsProcessingAllowed: true });
  await settle();
  assert.equal(p.calls.length, 1);
  p.consent({ marketingAllowed: true, analyticsProcessingAllowed: true });
  p.handlers.checkout_completed(checkout());
  p.handlers.checkout_started(checkout('c'));
  await settle();
  assert.equal(p.calls.length, 1);
});

test('failed revoke only retries on a later natural event', async () => {
  let attempts = 0;
  const p = pixel({}, async () => ({ ok: ++attempts > 1, json: async () => ({ revoked: true }) }));
  p.consent({ marketingAllowed: false });
  p.handlers.checkout_started(checkout());
  await settle();
  assert.equal(p.calls.length, 1);
  await settle();
  assert.equal(p.calls.length, 1);
  p.handlers.payment_info_submitted(checkout());
  await settle();
  p.handlers.checkout_completed(checkout());
  assert.equal(p.calls.length, 2);
});

test('invalid or ambiguous capability is never sent', async () => {
  const p = pixel({}); p.consent({ marketingAllowed: false });
  p.handlers.checkout_started({ data: { checkout: { attributes: [] } } });
  const bad = checkout(); bad.data.checkout.attributes.push(bad.data.checkout.attributes[0]);
  p.handlers.checkout_started(bad);
  const malformed = checkout(); malformed.data.checkout.attributes[1].value = 'bad';
  p.handlers.checkout_started(malformed);
  await settle(); assert.equal(p.calls.length, 0);
});

test('receipt from prior checkout cannot mark another checkout as revoked', async () => {
  let finish;
  const p = pixel({}, () => new Promise(resolve => { finish = resolve; }));
  p.consent({ marketingAllowed: false });
  p.handlers.checkout_started(checkout('a'));
  p.handlers.checkout_started(checkout('c'));
  assert.equal(p.calls.length, 1);
  finish({ ok: true, json: async () => ({ revoked: true }) });
  await settle();
  p.handlers.payment_info_submitted(checkout('c'));
  assert.equal(p.calls.length, 2);
  assert.equal(p.calls[1].body.checkoutId, 'c'.repeat(64));
  finish({ ok: true, json: async () => ({ revoked: true }) });
  await settle();
});
