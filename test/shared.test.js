'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { validateOrder, deliveryFor, remainingStock } = require('../api/_lib/shared');

const NOW = new Date('2026-12-01T00:00:00Z');
const addr = (over = {}) => ({
  recipientName: 'Jane', recipientPhone: '0412 345 678', address: '1 George St', suburb: 'Sydney', postcode: '2000',
  preferredDate: '2026-12-18', preferredTime: 'Morning (9am–12pm)', items: { 'festive-joy': 1 }, ...over
});
const base = (over = {}) => ({
  customerType: 'individual', contactName: 'Eric', contactEmail: 'e@example.com', contactPhone: '0412345678',
  detailsConsent: true, deliveryAcknowledgement: true, addresses: [addr()], ...over
});

test('delivery tiers: <=10km free, <=30km A$15, beyond or unknown not deliverable', () => {
  assert.deepStrictEqual(deliveryFor('2000'), { ok: true, km: 0.3, fee: 0 });
  assert.strictEqual(deliveryFor('2150').fee, 15);   // Parramatta ~19.7km
  assert.strictEqual(deliveryFor('2250').ok, false); // Gosford
  assert.strictEqual(deliveryFor('9999').ok, false);
});

test('single address, free delivery', () => {
  const { errors, order } = validateOrder(base(), NOW);
  assert.deepStrictEqual(errors, []);
  assert.strictEqual(order.total, 99);
});

test('mixed hampers, quantities and two addresses; fee once per address', () => {
  const body = base({ addresses: [
    addr({ items: { 'festive-joy': 2, 'scent-and-sweet': 1 }, postcode: '2150' }),
    addr({ items: { 'grand-celebration': 3 }, postcode: '2000' })
  ], ageConfirmed: true });
  const { errors, order } = validateOrder(body, NOW);
  assert.deepStrictEqual(errors, []);
  assert.strictEqual(order.product_total, 2 * 99 + 199 + 3 * 299);
  assert.strictEqual(order.delivery_total, 15);        // only the Parramatta address
  assert.strictEqual(order.total, 2 * 99 + 199 + 3 * 299 + 15);
});

test('rejects out of area, bad date, no items, wine without age confirmation', () => {
  assert.ok(validateOrder(base({ addresses: [addr({ postcode: '2250' })] }), NOW).errors.some(e => /30 km/.test(e)));
  assert.ok(validateOrder(base({ addresses: [addr({ preferredDate: '2026-12-25' })] }), NOW).errors.some(e => /date/.test(e)));
  assert.ok(validateOrder(base({ addresses: [addr({ items: {} })] }), NOW).errors.some(e => /at least one/.test(e)));
  assert.ok(validateOrder(base({ addresses: [addr({ items: { 'grand-celebration': 1 } })] }), NOW).errors.some(e => /18 or over/.test(e)));
});

test('stock caps: 50 each, 150 total across addresses', () => {
  const over = base({ addresses: [addr({ items: { 'festive-joy': 30 } }), addr({ items: { 'festive-joy': 25 } })] });
  assert.ok(validateOrder(over, NOW).errors.some(e => /exceeds/.test(e)));
});

test('ignores client-sent prices and unknown hampers; company needs a name', () => {
  const { order } = validateOrder(base({ addresses: [addr({ items: { 'festive-joy': 1, 'free-gift': 5 }, price: 1 })] }), NOW);
  assert.strictEqual(order.total, 99);
  assert.ok(validateOrder(base({ customerType: 'company' }), NOW).errors.some(e => /Company name/.test(e)));
});

test('orders close after 15 Dec 2026 Sydney time', () => {
  assert.deepStrictEqual(validateOrder(base(), new Date('2026-12-15T12:00:00Z')).errors, []);          // 15 Dec 23:00 Sydney: open
  assert.ok(validateOrder(base(), new Date('2026-12-15T13:30:00Z')).errors.some(e => /closed/.test(e))); // 16 Dec 00:30 Sydney: closed
});

test('remaining stock: per hamper, never negative, limited by the 150 total', () => {
  assert.deepStrictEqual(remainingStock([]), { hampers: { 'festive-joy': 50, 'scent-and-sweet': 50, 'grand-celebration': 50 }, total: 150 });
  assert.deepStrictEqual(remainingStock([{ hamper: 'festive-joy', qty: '53' }, { hamper: 'scent-and-sweet', qty: 47 }]),
    { hampers: { 'festive-joy': 0, 'scent-and-sweet': 3, 'grand-celebration': 50 }, total: 50 });
  assert.strictEqual(remainingStock([{ hamper: 'festive-joy', qty: 150 }]).hampers['grand-celebration'], 0);
});
