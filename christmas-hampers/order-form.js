/* Order form: any mix of hampers, multiple delivery addresses, postcode-based delivery fee.
   Fees here are for display only; the server recalculates everything before payment. */
(function () {
  const HAMPERS = {
    'festive-joy': { name: 'Festive Joy', price: 99 },
    'scent-and-sweet': { name: 'Scent & Sweet', price: 199 },
    'grand-celebration': { name: 'Grand Celebration', price: 299, alcohol: true }
  };
  const MAX_ADDRESSES = 10, FREE_KM = 10, MID_KM = 30, MID_FEE = 15;
  const form = document.getElementById('order-form');
  const list = document.getElementById('addresses');
  const tpl = document.getElementById('addr-template');
  const $ = id => document.getElementById(id);
  let distances = null; // postcode -> km from Sydney CBD (null until loaded)
  let stock = null;     // { hampers: { id: left }, total } (null if unknown; the server always checks again)

  fetch('postcode-distance.json').then(r => r.json()).then(d => { distances = d; refresh(); }).catch(() => { refresh(); });
  if (new URLSearchParams(location.search).get('cancelled')) $('cancelled').hidden = false;

  function loadStock() {
    return fetch((window.ESP_API_BASE || '') + '/api/stock', { cache: 'no-store' })
      .then(r => r.ok ? r.json() : Promise.reject(new Error('stock')))
      .then(s => { if (s && s.hampers) { stock = s; refresh(); } })
      .catch(() => {});
  }
  window.addEventListener('pageshow', e => { if (e.persisted) loadStock(); });

  // Disable sold-out hampers, show what is left, and block quantities above it (summed over all addresses).
  function applyStock() {
    const wanted = {};
    Object.keys(HAMPERS).forEach(id => {
      const soldOut = !!stock && stock.hampers[id] === 0;
      blocks().forEach(b => {
        const input = b.querySelector('[data-item="' + id + '"]');
        if (soldOut) input.value = 0;
        input.disabled = soldOut;
      });
      wanted[id] = blocks().reduce((s, b) => s + qty(b, id), 0);
    });
    const overTotal = !!stock && Object.values(wanted).reduce((s, q) => s + q, 0) > stock.total;
    blocks().forEach(b => Object.keys(HAMPERS).forEach(id => {
      const input = b.querySelector('[data-item="' + id + '"]'), label = b.querySelector('[data-stock="' + id + '"]');
      const left = stock ? stock.hampers[id] : null;
      let problem = '';
      if (left !== null && wanted[id] > left) problem = 'Only ' + left + ' left across all addresses.';
      else if (overTotal && qty(b, id)) problem = 'Only ' + stock.total + ' hampers left in total.';
      input.setCustomValidity(problem);
      label.textContent = left === null ? '' : left === 0 ? 'Sold out' : problem || left + ' left';
      label.classList.toggle('short', left === 0 || !!problem);
    }));
    const allGone = !!stock && Object.keys(HAMPERS).every(id => stock.hampers[id] === 0);
    $('sold-out').hidden = !allGone;
    $('review-button').disabled = allGone;
  }

  const blocks = () => Array.from(list.querySelectorAll('.addr'));
  const field = (b, f) => b.querySelector('[data-f="' + f + '"]');
  const qty = (b, id) => { const n = Number(b.querySelector('[data-item="' + id + '"]').value); return Number.isInteger(n) && n > 0 ? n : 0; };

  function feeFor(pc) {
    if (!/^[0-9]{4}$/.test(pc)) return { state: 'incomplete' };
    if (!distances) return { state: 'unknown' };
    const km = distances[pc];
    if (km === undefined || km > MID_KM) return { state: 'out' };
    return { state: 'ok', fee: km <= FREE_KM ? 0 : MID_FEE };
  }

  function addAddress() {
    if (blocks().length >= MAX_ADDRESSES) return;
    list.appendChild(tpl.content.cloneNode(true));
    refresh();
  }

  function refresh() {
    const company = form.elements.customerType.value === 'company';
    $('company-field').hidden = !company; $('companyName').disabled = !company; $('companyName').required = company;
    applyStock();
    let product = 0, delivery = 0, unknown = false, wine = false;
    blocks().forEach((b, i) => {
      b.querySelector('.addr-title').textContent = 'Delivery address ' + (i + 1);
      b.querySelector('[data-remove]').hidden = blocks().length === 1;
      if (field(b, 'same').checked) { field(b, 'recipientName').value = $('contactName').value; field(b, 'recipientPhone').value = $('contactPhone').value; }
      let sub = 0, count = 0;
      Object.keys(HAMPERS).forEach(id => { const q = qty(b, id); sub += q * HAMPERS[id].price; count += q; if (q && HAMPERS[id].alcohol) wine = true; });
      const f = feeFor(field(b, 'postcode').value.trim());
      const pc = field(b, 'postcode');
      pc.setCustomValidity(f.state === 'out' ? 'Sorry, we only deliver within 30 km of Sydney CBD.' : '');
      let note = '';
      if (f.state === 'ok') { delivery += f.fee; note = f.fee ? 'Delivery A$' + f.fee : 'Free delivery'; }
      else if (f.state === 'out') note = 'Outside our delivery area (30 km from Sydney CBD)';
      else if (f.state === 'unknown') { unknown = true; note = 'Delivery fee calculated at payment'; }
      else { unknown = true; note = 'Enter postcode for delivery fee'; }
      product += sub;
      b.querySelector('.addr-total').textContent = 'Hampers A$' + sub + ' · ' + note;
      const first = b.querySelector('[data-item]:not(:disabled)');
      if (!count && first && !first.validationMessage) first.setCustomValidity('Choose at least one hamper for this address.');
    });
    $('age-field').hidden = !wine; $('ageConfirmed').required = wine;
    const s = $('summary'); s.replaceChildren();
    const p1 = document.createElement('p'); p1.textContent = 'Hampers: A$' + product; s.append(p1);
    const p2 = document.createElement('p'); p2.textContent = 'Delivery: ' + (unknown ? 'calculated at payment' : 'A$' + delivery); s.append(p2);
    const p3 = document.createElement('p'); p3.className = 'total'; p3.textContent = 'Total: ' + (unknown ? 'A$' + product + ' + delivery' : 'A$' + (product + delivery)); s.append(p3);
  }

  function gather() {
    const g = n => form.elements[n];
    return {
      customerType: g('customerType').value, companyName: g('companyName').value,
      contactName: g('contactName').value, contactEmail: g('contactEmail').value, contactPhone: g('contactPhone').value,
      detailsConsent: g('detailsConsent').checked, deliveryAcknowledgement: g('deliveryAcknowledgement').checked,
      ageConfirmed: g('ageConfirmed').checked,
      addresses: blocks().map(b => {
        const items = {}; Object.keys(HAMPERS).forEach(id => { const q = qty(b, id); if (q) items[id] = q; });
        const a = { items };
        ['recipientName', 'recipientPhone', 'deliveryCompany', 'address', 'suburb', 'postcode', 'preferredDate', 'preferredTime', 'deliveryNotes', 'giftMessage', 'allergies'].forEach(k => { a[k] = field(b, k).value.trim(); });
        return a;
      })
    };
  }

  function row(dl, label, value) {
    if (!value) return;
    const dt = document.createElement('dt'), dd = document.createElement('dd');
    dt.textContent = label; dd.textContent = value; dl.append(dt, dd);
  }

  function showReview(data) {
    const dl = $('review-details'); dl.replaceChildren();
    row(dl, 'Ordering as', data.customerType === 'company' ? 'Company: ' + data.companyName : 'Individual');
    row(dl, 'Contact', data.contactName + ' · ' + data.contactEmail + ' · ' + data.contactPhone);
    data.addresses.forEach((a, i) => {
      const f = feeFor(a.postcode);
      row(dl, 'Delivery ' + (i + 1) + ' — hampers', Object.entries(a.items).map(([id, q]) => q + ' × ' + HAMPERS[id].name).join(', '));
      row(dl, 'Delivery ' + (i + 1) + ' — recipient', a.recipientName + ' · ' + a.recipientPhone);
      row(dl, 'Delivery ' + (i + 1) + ' — venue', a.deliveryCompany);
      row(dl, 'Delivery ' + (i + 1) + ' — address', a.address + ', ' + a.suburb + ' NSW ' + a.postcode);
      row(dl, 'Delivery ' + (i + 1) + ' — preferred', a.preferredDate + ', ' + a.preferredTime);
      if (f.state === 'ok') row(dl, 'Delivery ' + (i + 1) + ' — delivery fee', f.fee ? 'A$' + f.fee : 'Free');
      row(dl, 'Delivery ' + (i + 1) + ' — delivery notes', a.deliveryNotes);
      row(dl, 'Delivery ' + (i + 1) + ' — gift message', a.giftMessage);
      row(dl, 'Delivery ' + (i + 1) + ' — allergies / questions', a.allergies);
    });
    row(dl, 'Order total', $('summary').querySelector('.total').textContent.replace('Total: ', ''));
    form.hidden = true; $('review').hidden = false; $('error').textContent = ''; $('review').focus();
  }

  form.addEventListener('input', refresh); form.addEventListener('change', refresh);
  $('add-address').addEventListener('click', addAddress);
  list.addEventListener('click', e => { if (e.target.matches('[data-remove]') && blocks().length > 1) { e.target.closest('.addr').remove(); refresh(); } });
  $('edit').addEventListener('click', () => { $('review').hidden = true; form.hidden = false; });
  form.addEventListener('submit', e => { e.preventDefault(); refresh(); if (!form.reportValidity()) return; showReview(gather()); });

  $('continue').addEventListener('click', async () => {
    const btn = $('continue'), err = $('error');
    err.textContent = ''; btn.disabled = true; btn.textContent = 'Starting payment…';
    try {
      // The firewall's rate-limit reply has no CORS headers, so from another domain it looks like a network failure.
      const r = await fetch((window.ESP_API_BASE || '') + '/api/create-checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(gather()) })
        .catch(() => { throw new Error('We could not reach the payment service. Please check your connection. If you have tried several times, wait 10 minutes and try again.'); });
      if (r.status === 429) throw new Error('Too many attempts. Please wait 10 minutes and try again.');
      const j = await r.json().catch(() => ({}));
      if (r.status === 409) loadStock();
      if (!r.ok || !j.url) throw new Error(typeof j.error === 'string' ? j.error : 'We could not start payment. Please try again.');
      const u = new URL(j.url);
      if (u.protocol !== 'https:' || u.hostname !== 'checkout.stripe.com') throw new Error('Unexpected payment address.');
      location.href = u.href;
    } catch (e) {
      err.textContent = e.message || 'We could not start payment. Please try again.';
      btn.disabled = false; btn.textContent = 'Continue to payment';
    }
  });

  addAddress();
  loadStock();
  const pre = new URLSearchParams(location.search).get('hamper');
  if (HAMPERS[pre]) list.querySelector('[data-item="' + pre + '"]').value = 1;
  refresh();
})();
