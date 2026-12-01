'use strict';
const Stripe = require('stripe');
const { createClient } = require('@supabase/supabase-js');

let stripe, supabase;
function getStripe() {
  if (!stripe) stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
  return stripe;
}
function getSupabase() {
  if (!supabase) supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  return supabase;
}

// Optional email through Resend. Without RESEND_API_KEY it only logs, and orders remain visible in Supabase.
async function sendEmail({ to, subject, html }) {
  if (!process.env.RESEND_API_KEY) { console.warn('RESEND_API_KEY not set; email not sent:', subject); return false; }
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.FROM_EMAIL || 'ESP Hampers <orders@elitesalespromotion.com>', to: [to], subject, html })
    });
    if (!r.ok) console.error('Resend error', r.status, await r.text());
    return r.ok;
  } catch (e) { console.error('Email failed', e); return false; }
}

module.exports = { getStripe, getSupabase, sendEmail };
