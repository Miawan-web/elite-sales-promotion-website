// Always collect order details first; never bypass the order form with a direct Stripe link.
document.querySelectorAll('[data-payment]').forEach(function(button) {
 button.href='order.html?hamper='+encodeURIComponent(button.dataset.payment);
 button.removeAttribute('aria-disabled');button.removeAttribute('tabindex');
 button.nextElementSibling.textContent='Complete your order details first. Payment setup is in progress.';
});
