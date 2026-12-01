'use strict';
const { getStripe, getSupabase } = require('./_lib/clients');
const { handlePaid } = require('./_lib/orders');

// Run every minute by Vercel Cron (vercel.json). Asks Stripe about each unpaid order of this shop only, so no
// webhook is needed and no other merchant's payment data ever reaches this server.
// The Vercel cron sends "Authorization: Bearer <CRON_SECRET>"; without that variable every call is refused.
const LOOKBACK_DAYS = 7;

module.exports = async (req, res) => {
  const send = (code, body) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(body)); };
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== 'Bearer ' + secret) return send(401, { error: 'Unauthorised' });

  const count = { checked: 0, paid: 0, expired: 0, failed: 0 };
  try {
    const db = getSupabase();
    const { data: orders, error } = await db.from('orders').select('id, stripe_session_id')
      .eq('status', 'pending_payment').is('paid_at', null).not('stripe_session_id', 'is', null)
      .gte('created_at', new Date(Date.now() - LOOKBACK_DAYS * 86400000).toISOString())
      .order('created_at').limit(100);
    if (error) throw error;

    const acct = process.env.STRIPE_CONNECTED_ACCOUNT_ID;
    for (const order of orders || []) {
      count.checked++;
      try {
        const session = await getStripe().checkout.sessions.retrieve(order.stripe_session_id, {}, acct ? { stripeAccount: acct } : undefined);
        if (session.payment_status === 'paid') {
          await handlePaid(db, session);
          count.paid++;
        } else if (session.status === 'expired') {
          const { error: uErr } = await db.from('orders').update({ status: 'expired' }).eq('id', order.id).eq('status', 'pending_payment');
          if (uErr) throw uErr;
          count.expired++;
        }
      } catch (e) { // one bad order must not stop the rest
        count.failed++;
        console.error('reconcile failed for order', order.id, e.message);
      }
    }
    console.log('reconcile', JSON.stringify(count));
    send(count.failed ? 500 : 200, count);
  } catch (e) {
    console.error('reconcile failed', e);
    send(500, { error: 'Reconcile failed' });
  }
};
