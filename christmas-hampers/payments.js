document.querySelectorAll('[data-payment]').forEach(function(button) {
  var raw = (window.ESP_PAYMENT_LINKS || {})[button.dataset.payment];
  if (!raw) return;
  try {
    var url = new URL(raw);
    if (url.protocol !== 'https:' || !['buy.stripe.com','checkout.stripe.com'].includes(url.hostname)) return;
    button.href = url.href;
    button.removeAttribute('aria-disabled');
    button.removeAttribute('tabindex');
    button.nextElementSibling.textContent = 'Please confirm availability and delivery with us before paying. Secure payment via Stripe.';
  } catch (error) { /* Keep payment unavailable for an invalid link. */ }
});
