'use strict';
const test = require('node:test');
const assert = require('node:assert');

// In-memory stand-ins for the database, Stripe and email.
let orders, sessions, emails, asked;
function query() {
  const filters = []; let patch = null, single = false;
  const q = {
    select: () => q, order: () => q, limit: () => q, gte: () => q,
    update: p => { patch = p; return q; },
    eq: (k, v) => { filters.push(o => o[k] === v); return q; },
    neq: (k, v) => { filters.push(o => o[k] !== v); return q; },
    is: k => { filters.push(o => o[k] == null); return q; },
    not: k => { filters.push(o => o[k] != null); return q; },
    single: () => { single = true; return q; },
    then: (ok, bad) => {
      const rows = orders.filter(o => filters.every(f => f(o)));
      if (patch) rows.forEach(o => Object.assign(o, patch));
      const copy = rows.map(o => ({ ...o }));
      return Promise.resolve({ data: single ? copy[0] : copy, error: null }).then(ok, bad);
    }
  };
  return q;
}
const clients = require.resolve('../api/_lib/clients');
require.cache[clients] = { id: clients, filename: clients, loaded: true, exports: {
  getSupabase: () => ({ from: query }),
  getStripe: () => ({ checkout: { sessions: { retrieve: async (id, params, opts) => { asked.push([id, opts]); if (!sessions[id]) throw new Error('No such checkout.session'); return sessions[id]; } } } }),
  sendEmail: async m => { emails.push(m); return true; }
} };
const handler = require('../api/reconcile');

const order = (id, over = {}) => ({ id, status: 'pending_payment', paid_at: null, stripe_session_id: 'cs_' + id, total: 99, contact_name: 'T', contact_email: id + '@example.com', order_addresses: [], ...over });
const session = (id, over = {}) => ({ id: 'cs_' + id, metadata: { order_id: id }, status: 'complete', payment_status: 'paid', currency: 'aud', amount_total: 9900, ...over });
async function run(auth = 'Bearer s3cret') {
  const res = { setHeader() {}, end(b) { this.body = JSON.parse(b); } };
  await handler({ headers: { authorization: auth } }, res);
  return res;
}
test.beforeEach(() => { process.env.CRON_SECRET = 's3cret'; process.env.STRIPE_CONNECTED_ACCOUNT_ID = 'acct_shop'; orders = []; sessions = {}; emails = []; asked = []; });

test('refuses calls without the cron secret, including when none is configured', async () => {
  orders = [order('a')];
  assert.strictEqual((await run('Bearer wrong')).statusCode, 401);
  delete process.env.CRON_SECRET;
  assert.strictEqual((await run('Bearer undefined')).statusCode, 401);
  assert.strictEqual(asked.length, 0);
});

test('marks paid and expired orders, leaves open ones, emails once', async () => {
  orders = [order('paid'), order('gone'), order('open')];
  sessions = { cs_paid: session('paid'), cs_gone: session('gone', { status: 'expired', payment_status: 'unpaid' }), cs_open: session('open', { status: 'open', payment_status: 'unpaid' }) };
  const res = await run();
  assert.deepStrictEqual(res.body, { checked: 3, paid: 1, expired: 1, failed: 0 });
  assert.deepStrictEqual(orders.map(o => o.status), ['paid', 'expired', 'pending_payment']);
  assert.deepStrictEqual(emails.map(e => e.to), ['Admin@elitesalespromotion.com', 'paid@example.com']);
  assert.deepStrictEqual(asked[0][1], { stripeAccount: 'acct_shop' });
  await run();
  assert.strictEqual(emails.length, 2);
});

test('one failing lookup does not stop the others', async () => {
  orders = [order('missing'), order('paid')];
  sessions = { cs_paid: session('paid') };
  const res = await run();
  assert.strictEqual(res.statusCode, 500);
  assert.strictEqual(orders[1].status, 'paid');
});

test('amount mismatch is reported once and never confirmed', async () => {
  orders = [order('odd')];
  sessions = { cs_odd: session('odd', { amount_total: 100 }) };
  await run(); await run();
  assert.strictEqual(emails.length, 1);
  assert.match(emails[0].subject, /mismatch/);
  assert.strictEqual(orders[0].status, 'pending_payment');
});
