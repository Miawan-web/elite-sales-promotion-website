'use strict';
const crypto = require('crypto');
const { HAMPERS, TOTAL_CAP, validateOrder, cors } = require('./_lib/shared');
const { getStripe, getSupabase } = require('./_lib/clients');

const fail = (res, code, message, errors) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ error: message, errors })); };

module.exports = async (req, res) => {
  if (cors(req, res)) return;
  if (req.method !== 'POST') return fail(res, 405, 'Method not allowed');

  const { errors, order } = validateOrder(req.body);
  if (errors.length) return fail(res, 400, errors[0], errors);

  const db = getSupabase();
  const orderId = crypto.randomUUID();
  try {
    // Stock check (paid orders + unpaid orders with a still-open checkout).
    const { data: reserved, error: rErr } = await db.rpc('reserved_stock');
    if (rErr) throw rErr;
    const held = Object.fromEntries((reserved || []).map(r => [r.hamper, Number(r.qty)]));
    let heldTotal = 0;
    for (const q of Object.values(held)) heldTotal += q;
    const newTotal = Object.values(order.totals).reduce((s, q) => s + q, 0);
    if (heldTotal + newTotal > TOTAL_CAP) return fail(res, 409, 'Sorry, there is not enough stock left for this order.');
    for (const [id, q] of Object.entries(order.totals)) {
      if ((held[id] || 0) + q > HAMPERS[id].cap) return fail(res, 409, 'Sorry, ' + HAMPERS[id].name + ' does not have enough stock left for this order.');
    }

    // Persist the order first, under an opaque id.
    const { error: oErr } = await db.from('orders').insert({
      id: orderId, status: 'pending_payment', customer_type: order.customer_type, company_name: order.company_name,
      contact_name: order.contact_name, contact_email: order.contact_email, contact_phone: order.contact_phone,
      age_confirmed: order.age_confirmed, product_total: order.product_total, delivery_total: order.delivery_total, total: order.total
    });
    if (oErr) throw oErr;

    const lineItems = [];
    for (let i = 0; i < order.addresses.length; i++) {
      const a = order.addresses[i];
      const { items, ...addr } = a;
      const { data: row, error: aErr } = await db.from('order_addresses').insert({ order_id: orderId, position: i + 1, ...addr }).select('id').single();
      if (aErr) throw aErr;
      const { error: iErr } = await db.from('order_items').insert(items.map(it => ({ order_id: orderId, order_address_id: row.id, hamper: it.hamper, quantity: it.quantity, unit_price: it.unit_price })));
      if (iErr) throw iErr;
      const to = ' — deliver to ' + a.recipient_name + ', ' + a.suburb + ' ' + a.postcode;
      for (const it of items) {
        lineItems.push({ quantity: it.quantity, price_data: { currency: 'aud', unit_amount: it.unit_price * 100, product_data: { name: HAMPERS[it.hamper].name + ' hamper' + to } } });
      }
      if (a.delivery_fee > 0) {
        lineItems.push({ quantity: 1, price_data: { currency: 'aud', unit_amount: a.delivery_fee * 100, product_data: { name: 'Delivery' + to } } });
      }
    }

    const site = (process.env.SITE_URL || '').replace(/\/$/, '');
    // If sales go to a Stripe Connect account, create the session as a direct charge on that account.
    const acct = process.env.STRIPE_CONNECTED_ACCOUNT_ID;
    if (acct && !/^acct_[A-Za-z0-9]+$/.test(acct)) throw new Error('STRIPE_CONNECTED_ACCOUNT_ID is not a valid account id');
    const session = await getStripe().checkout.sessions.create({
      mode: 'payment',
      line_items: lineItems,
      customer_email: order.contact_email,
      client_reference_id: orderId,
      metadata: { order_id: orderId },
      payment_intent_data: { metadata: { order_id: orderId } },
      expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
      success_url: site + '/christmas-hampers/thanks.html',
      cancel_url: site + '/christmas-hampers/order.html?cancelled=1'
    }, acct ? { stripeAccount: acct } : undefined);
    const { error: uErr } = await db.from('orders').update({ stripe_session_id: session.id }).eq('id', orderId);
    if (uErr) throw uErr;

    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ url: session.url }));
  } catch (e) {
    console.error('create-checkout failed', e);
    await db.from('orders').delete().eq('id', orderId).then(() => {}, () => {}); // don't leave a half-built order holding stock
    fail(res, 500, 'We could not start payment. Please try again or contact Admin@elitesalespromotion.com.');
  }
};
