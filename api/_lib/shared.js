'use strict';
// Single source of truth for prices, limits, delivery rules and validation.
// Prices are calculated here on the server; the browser never decides what is charged.

const HAMPERS = {
  'festive-joy': { name: 'Festive Joy', price: 99, cap: 50 },
  'scent-and-sweet': { name: 'Scent & Sweet', price: 199, cap: 50 },
  'grand-celebration': { name: 'Grand Celebration', price: 299, cap: 50, alcohol: true }
};
const TOTAL_CAP = 150;
const MAX_ADDRESSES = 10;
const ORDER_CLOSES = '2026-12-15';            // last order day, Sydney time (inclusive)
const DELIVERY_FROM = '2026-12-18';           // dispatch window (inclusive)
const DELIVERY_TO = '2026-12-22';
const TIMES = ['Morning (9am–12pm)', 'Afternoon (12pm–5pm)', 'Any time (9am–5pm)'];
const FREE_KM = 10, MID_KM = 30, MID_FEE = 15; // <=10km free, <=30km A$15, beyond: no delivery

const distances = require('../../christmas-hampers/postcode-distance.json');

function deliveryFor(postcode) {
  const km = distances[postcode];
  if (km === undefined || km > MID_KM) return { ok: false, km: km === undefined ? null : km, fee: 0 };
  return { ok: true, km, fee: km <= FREE_KM ? 0 : MID_FEE };
}

function sydneyToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Sydney' }).format(now); // YYYY-MM-DD
}

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE = /^[0-9+()\-\s]{8,20}$/;

// Returns { errors: [..], order } where order contains only trusted, normalised values.
function validateOrder(body, now = new Date()) {
  const errors = [];
  const b = body && typeof body === 'object' ? body : {};
  if (sydneyToday(now) > ORDER_CLOSES) errors.push('Orders closed on 15 December 2026.');

  const customerType = b.customerType === 'company' || b.customerType === 'individual' ? b.customerType : '';
  if (!customerType) errors.push('Choose Company or Individual.');
  const companyName = str(b.companyName, 150);
  if (customerType === 'company' && !companyName) errors.push('Company name is required.');
  const contactName = str(b.contactName, 100), contactEmail = str(b.contactEmail, 200), contactPhone = str(b.contactPhone, 30);
  if (!contactName) errors.push('Contact name is required.');
  if (!EMAIL.test(contactEmail)) errors.push('A valid contact email is required.');
  if (!PHONE.test(contactPhone)) errors.push('A valid contact phone is required.');
  if (b.detailsConsent !== true || b.deliveryAcknowledgement !== true) errors.push('Please tick the required confirmations.');

  const addrIn = Array.isArray(b.addresses) ? b.addresses : [];
  if (addrIn.length < 1 || addrIn.length > MAX_ADDRESSES) errors.push('Add between 1 and ' + MAX_ADDRESSES + ' delivery addresses.');

  const addresses = [];
  const totals = {};
  let hasAlcohol = false;
  addrIn.slice(0, MAX_ADDRESSES).forEach((a, i) => {
    const n = 'Address ' + (i + 1) + ': ';
    a = a && typeof a === 'object' ? a : {};
    const items = [];
    for (const [id, h] of Object.entries(HAMPERS)) {
      const q = Number(a.items && a.items[id]);
      if (!q) continue;
      if (!Number.isInteger(q) || q < 0 || q > h.cap) { errors.push(n + 'invalid quantity for ' + h.name + '.'); continue; }
      items.push({ hamper: id, quantity: q, unit_price: h.price });
      totals[id] = (totals[id] || 0) + q;
      if (h.alcohol) hasAlcohol = true;
    }
    if (!items.length) errors.push(n + 'choose at least one hamper.');
    const r = {
      recipient_name: str(a.recipientName, 100), recipient_phone: str(a.recipientPhone, 30),
      delivery_company: str(a.deliveryCompany, 150), address: str(a.address, 250),
      suburb: str(a.suburb, 100), postcode: str(a.postcode, 4),
      preferred_date: str(a.preferredDate, 10), preferred_time: str(a.preferredTime, 40),
      delivery_notes: str(a.deliveryNotes, 500), gift_message: str(a.giftMessage, 300),
      allergies: str(a.allergies, 300), items
    };
    if (!r.recipient_name) errors.push(n + 'recipient name is required.');
    if (!PHONE.test(r.recipient_phone)) errors.push(n + 'a valid recipient phone is required.');
    if (!r.address) errors.push(n + 'street address is required.');
    if (!r.suburb) errors.push(n + 'suburb is required.');
    if (!/^[0-9]{4}$/.test(r.postcode)) errors.push(n + 'postcode must be 4 digits.');
    const d = /^[0-9]{4}$/.test(r.postcode) ? deliveryFor(r.postcode) : { ok: false, fee: 0 };
    if (/^[0-9]{4}$/.test(r.postcode) && !d.ok) errors.push(n + 'we only deliver within 30 km of Sydney CBD. Postcode ' + r.postcode + ' is outside our delivery area.');
    r.delivery_km = d.km; r.delivery_fee = d.fee;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.preferred_date) || r.preferred_date < DELIVERY_FROM || r.preferred_date > DELIVERY_TO) errors.push(n + 'preferred date must be between 18 and 22 December 2026.');
    if (!TIMES.includes(r.preferred_time)) errors.push(n + 'choose a preferred time.');
    addresses.push(r);
  });

  const grand = Object.values(totals).reduce((s, q) => s + q, 0);
  if (grand > TOTAL_CAP) errors.push('Quantity exceeds available stock.');
  for (const [id, q] of Object.entries(totals)) if (q > HAMPERS[id].cap) errors.push(HAMPERS[id].name + ' quantity exceeds available stock.');
  if (hasAlcohol && b.ageConfirmed !== true) errors.push('Please confirm the purchaser and recipient are aged 18 or over for the wine hamper.');

  const productTotal = addresses.reduce((s, a) => s + a.items.reduce((t, it) => t + it.quantity * it.unit_price, 0), 0);
  const deliveryTotal = addresses.reduce((s, a) => s + a.delivery_fee, 0);
  return {
    errors,
    order: {
      customer_type: customerType, company_name: customerType === 'company' ? companyName : '',
      contact_name: contactName, contact_email: contactEmail, contact_phone: contactPhone,
      age_confirmed: !!b.ageConfirmed, addresses, totals,
      product_total: productTotal, delivery_total: deliveryTotal, total: productTotal + deliveryTotal
    }
  };
}

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// What can still be sold, given the rows returned by the reserved_stock() database function.
function remainingStock(reserved) {
  const held = Object.fromEntries((reserved || []).map(r => [r.hamper, Number(r.qty)]));
  const total = Math.max(0, TOTAL_CAP - Object.values(held).reduce((s, q) => s + q, 0));
  const hampers = {};
  for (const [id, h] of Object.entries(HAMPERS)) hampers[id] = Math.max(0, Math.min(h.cap - (held[id] || 0), total));
  return { hampers, total };
}

function cors(req, res) {
  const allowed = (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  const origin = req.headers.origin;
  if (origin && allowed.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
  if (req.method === 'OPTIONS') { res.statusCode = 204; res.end(); return true; }
  return false;
}

module.exports = { HAMPERS, TOTAL_CAP, MAX_ADDRESSES, TIMES, deliveryFor, validateOrder, sydneyToday, remainingStock, esc, cors };
