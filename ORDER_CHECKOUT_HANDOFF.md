# Required order details and Stripe handoff for Eric

Superseded by CHECKOUT_SETUP.md: the order page now saves orders and starts Stripe Checkout through the Vercel API. The notes below are the original requirements.

Implemented: each Pay button opens order.html with the selected hamper. Company/Individual is required; Company requires a company name. Contact name/email/phone, recipient name/phone, address/suburb/postcode, desired receiving date/time, order quantity, and acknowledgements are required. Recipient can copy contact details. Gift message, delivery notes, receiving venue and allergies are optional. Order review safely displays entered text.

## Current state — NOT accepting payment
The form is a front-end preview. It does not send or persist personal data, create an order, email confirmations or start Stripe checkout. Continue to payment is deliberately disabled. Do not enable payment by merely wiring a Payment Link: it would lose the order details. Do not store customer data in this public repo, URL parameters, browser localStorage, or Stripe client_reference_id. No API keys belong in browser files.

## Required integration
1. POST validated form data to a secure server endpoint. Server must enforce required fields, company rules, valid product/quantity, dispatch and order cutoff, delivery serviceability, and inventory caps (50 each, 150 total). Enforce again server-side; client validation is not sufficient.
2. Persist the order under a generated opaque order_id, with status awaiting_confirmation. Calculate prices from server data (AUD 99/199/299), not browser totals. Confirm stock, delivery fees and final total before allowing checkout. Handle multiple addresses separately.
3. Recommended: create a Stripe Checkout Session server-side for the approved order. Include only the opaque order_id in metadata/client_reference_id. Use Stripe-hosted payment entry; never collect card details on this form. If using Payment Links, save the order first, associate an opaque reference, and prevent unconfirmed quantity/price/delivery changes and duplicate payments. A bare Payment Link does not enforce this mandatory form.
4. Verify Stripe webhook signatures server-side and process completed/paid events idempotently. Mark paid from verified payment state, not the browser success page. Manage stock reservations/expiry so unpaid abandoned sessions do not oversell or permanently consume inventory.
5. Email the customer a confirmation and Admin@elitesalespromotion.com an order notification with all delivery details and payment/order reference. Record pending/paid/packed/dispatched status securely. Confirm the operational rules for the wine hamper before enabling it.
6. Replace the preview notice only when persistence, email and Stripe work end-to-end. Show confirmed delivery charge and payable total before redirect. Handle cancellation, retries and failed submissions without losing or duplicating the order.

Schedule: orders close 15 December 2026 (Sydney time); dispatch 18–22 December 2026. Preferred receiving date/time is a request, subject to confirmation; not guaranteed delivery. Collect consent for processing this order only, not marketing. Publish appropriate privacy information before collecting real submissions.

Check Company and Individual flows, malformed input, quantities, unavailable items, out-of-area deliveries, missing fields, duplicate webhook events, payment failure, and confirmation email delivery in Stripe test mode before live use.

GitHub custom-domain site and ChatGPT-hosted site are separate deployments. Apply the completed integration to both or choose one canonical checkout.
