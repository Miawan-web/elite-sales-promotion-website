'use strict';
const { HAMPERS, esc } = require('./_lib/shared');
const { getStripe, getSupabase, sendEmail } = require('./_lib/clients');

const ADMIN = process.env.ADMIN_EMAIL || 'Admin@elitesalespromotion.com';

function rawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function orderSummary(db, orderId) {
  const { data: o } = await db.from('orders').select('*, order_addresses(*, order_items(*))').eq('id', orderId).single();
  return o;
}

function detailsHtml(o) {
  const addrs = (o.order_addresses || []).sort((a, b) => a.position - b.position).map(a => {
    const items = (a.order_items || []).map(i => esc(i.quantity) + ' × ' + esc((HAMPERS[i.hamper] || {}).name || i.hamper)).join(', ');
    return '<h3>Delivery ' + esc(a.position) + '</h3><p>' +
      '<b>Recipient:</b> ' + esc(a.recipient_name) + ' (' + esc(a.recipient_phone) + ')<br>' +
      (a.delivery_company ? '<b>Venue:</b> ' + esc(a.delivery_company) + '<br>' : '') +
      '<b>Address:</b> ' + esc(a.address) + ', ' + esc(a.suburb) + ' NSW ' + esc(a.postcode) + '<br>' +
      '<b>Preferred:</b> ' + esc(a.preferred_date) + ', ' + esc(a.preferred_time) + '<br>' +
      '<b>Hampers:</b> ' + items + '<br><b>Delivery fee:</b> A$' + esc(a.delivery_fee) + '<br>' +
      (a.delivery_notes ? '<b>Delivery notes:</b> ' + esc(a.delivery_notes) + '<br>' : '') +
      (a.gift_message ? '<b>Gift message:</b> ' + esc(a.gift_message) + '<br>' : '') +
      (a.allergies ? '<b>Allergies / questions:</b> ' + esc(a.allergies) + '<br>' : '') + '</p>';
  }).join('');
  return '<p><b>Order ref:</b> ' + esc(o.id) + '<br><b>Total paid:</b> A$' + esc(o.total) + ' (products A$' + esc(o.product_total) + ', delivery A$' + esc(o.delivery_total) + ')</p>' + addrs;
}

async function handlePaid(db, session) {
  const orderId = (session.metadata && session.metadata.order_id) || session.client_reference_id;
  if (!orderId) return;
  const o = await orderSummary(db, orderId);
  if (!o) return console.error('Paid session for unknown order', orderId);
  if (session.currency !== 'aud' || session.amount_total !== o.total * 100) {
    console.error('Amount mismatch', orderId, session.amount_total, o.total);
    await sendEmail({ to: ADMIN, subject: 'CHECK ORDER: payment amount mismatch ' + orderId, html: '<p>Stripe session ' + esc(session.id) + ' paid ' + esc(session.amount_total) + ' ' + esc(session.currency) + ' but the order total is A$' + esc(o.total) + '. Order left unconfirmed.</p>' });
    return;
  }
  // Idempotent: only the first event that flips the status sends emails.
  const { data: updated, error } = await db.from('orders')
    .update({ status: 'paid', paid_at: new Date().toISOString(), stripe_payment_intent: typeof session.payment_intent === 'string' ? session.payment_intent : null })
    .eq('id', orderId).neq('status', 'paid').select('id');
  if (error) throw error;
  if (!updated || !updated.length) return;
  o.status = 'paid';
  const who = (o.company_name ? esc(o.company_name) + ' / ' : '') + esc(o.contact_name);
  await sendEmail({ to: ADMIN, subject: 'New paid hamper order — ' + o.contact_name + ' — A$' + o.total, html: '<p><b>Customer:</b> ' + who + '<br>' + esc(o.contact_email) + ' · ' + esc(o.contact_phone) + '</p>' + detailsHtml(o) });
  await sendEmail({ to: o.contact_email, subject: 'Your ESP Christmas hamper order is confirmed', html: '<p>Thank you, ' + esc(o.contact_name) + '. We have received your payment.</p><p>Dispatch is 18–22 December 2026. Preferred delivery dates and times are requests and will be confirmed separately; dispatch is not a guaranteed arrival date.</p>' + detailsHtml(o) + '<p>Questions: Admin@elitesalespromotion.com</p>' });
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') { res.statusCode = 405; return res.end(); }
  let event;
  try {
    event = getStripe().webhooks.constructEvent(await rawBody(req), req.headers['stripe-signature'], process.env.STRIPE_WEBHOOK_SECRET);
  } catch (e) { res.statusCode = 400; return res.end('Invalid signature'); }

  // With a Connect account, only act on events from that account (use a Connect webhook endpoint).
  const acct = process.env.STRIPE_CONNECTED_ACCOUNT_ID;
  if (acct && event.account !== acct) { res.statusCode = 200; return res.end('ignored'); }

  const db = getSupabase();
  try {
    const s = event.data.object;
    if (event.type === 'checkout.session.completed' && s.payment_status === 'paid') await handlePaid(db, s);
    else if (event.type === 'checkout.session.async_payment_succeeded') await handlePaid(db, s);
    else if (event.type === 'checkout.session.expired' || event.type === 'checkout.session.async_payment_failed') {
      const id = (s.metadata && s.metadata.order_id) || s.client_reference_id;
      if (id) await db.from('orders').update({ status: 'expired' }).eq('id', id).eq('status', 'pending_payment');
    }
    res.statusCode = 200; res.end('ok');
  } catch (e) {
    console.error('webhook failed', event.type, e);
    res.statusCode = 500; res.end('error'); // Stripe will retry
  }
};
module.exports.config = { api: { bodyParser: false } };
