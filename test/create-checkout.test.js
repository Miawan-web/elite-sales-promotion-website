'use strict';
const test = require('node:test');
const assert = require('node:assert');

// Fake the database and Stripe so the handler can be tested without installing or calling either.
const calls = [];
let short = null;
const db = {
  rpc: async (name, args) => { calls.push([name, args]); return { data: short, error: null }; },
  from: () => ({ update: () => ({ eq: async () => ({ error: null }) }), delete: () => ({ eq: () => Promise.resolve({}) }) })
};
const stripe = { checkout: { sessions: { create: async s => { calls.push(['stripe', s]); return { id: 'cs_test_1', url: 'https://checkout.stripe.com/x' }; } } } };
const clients = require.resolve('../api/_lib/clients');
require.cache[clients] = { id: clients, filename: clients, loaded: true, exports: { getSupabase: () => db, getStripe: () => stripe } };
const handler = require('../api/create-checkout');

const body = {
  customerType: 'individual', contactName: 'T', contactEmail: 't@example.com', contactPhone: '0400000000',
  detailsConsent: true, deliveryAcknowledgement: true,
  addresses: ['2000', '2150'].map(postcode => ({ recipientName: 'R', recipientPhone: '0400000000', address: '1 St', suburb: 'S', postcode,
    preferredDate: '2026-12-18', preferredTime: 'Any time (9am–5pm)', items: { 'festive-joy': 2 } }))
};
async function run() {
  calls.length = 0;
  const res = { setHeader() {}, end(b) { this.body = JSON.parse(b); } };
  await handler({ method: 'POST', headers: {}, body }, res);
  return res;
}
test.beforeEach(t => t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-01T00:00:00Z') }));

test('reserves stock in one call, then charges both addresses', async () => {
  short = null;
  const res = await run();
  assert.strictEqual(res.statusCode, 200);
  const [name, args] = calls[0];
  assert.strictEqual(name, 'create_order_reserved');
  assert.strictEqual(args.p_addresses.length, 2);
  assert.strictEqual(args.p_caps['festive-joy'], 50);
  assert.strictEqual(args.p_total_cap, 150);
  const lines = calls[1][1].line_items;
  assert.strictEqual(lines.reduce((s, l) => s + l.quantity * l.price_data.unit_amount, 0), (4 * 99 + 15) * 100);
});

test('short stock returns 409 and never reaches Stripe', async () => {
  for (const [value, message] of [['festive-joy', /Festive Joy does not have enough/], ['total', /not enough stock left/]]) {
    short = value;
    const res = await run();
    assert.strictEqual(res.statusCode, 409);
    assert.match(res.body.error, message);
    assert.strictEqual(calls.length, 1);
  }
});
