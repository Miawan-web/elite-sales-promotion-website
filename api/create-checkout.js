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
    // Stock check and order insert happen in one database transaction (see supabase/schema.sql),
    // so two buyers cannot both take the last hamper. Stored under an opaque id.
    const { data: short, error: oErr } = await db.rpc('create_order_reserved', {
      p_order: {
        id: orderId, customer_type: order.customer_type, company_name: order.company_name,
        contact_name: order.contact_name, contact_email: order.contact_email, contact_phone: order.contact_phone,
        age_confirmed: order.age_confirmed, product_total: order.product_total, delivery_total: order.delivery_total, total: order.total
      },
      p_addresses: order.addresses,
      p_caps: Object.fromEntries(Object.entries(HAMPERS).map(([id, h]) => [id, h.cap])),
      p_total_cap: TOTAL_CAP
    });
    if (oErr) throw oErr;
    if (short === 'total') return fail(res, 409, 'Sorry, there is not enough stock left for this order.');
    if (short) return fail(res, 409, 'Sorry, ' + ((HAMPERS[short] || {}).name || 'that hamper') + ' does not have enough stock left for this order.');

    const lineItems = [];
    for (const a of order.addresses) {
      const to = ' — deliver to ' + a.recipient_name + ', ' + a.suburb + ' ' + a.postcode;
      for (const it of a.items) {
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
