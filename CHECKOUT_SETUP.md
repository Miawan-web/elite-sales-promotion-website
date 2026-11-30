# Checkout setup: Vercel + Supabase + Stripe

The static site (GitHub Pages) calls a Vercel function that saves the order in Supabase and creates a Stripe Checkout Session. Prices, delivery fees, stock and dates are all decided on the server (`api/_lib/shared.js`).

## Rules implemented
- Any mix of hampers per address; up to 10 addresses per order; one payment for the whole order.
- Delivery from Sydney CBD, estimated from the postcode (`christmas-hampers/postcode-distance.json`, straight-line distance to the postcode centre): up to 10 km free, up to 30 km A$15 per address (charged once per address), beyond 30 km or unknown postcode: not delivered.
- Stock: 50 per hamper, 150 total. Unpaid checkouts hold stock for 35 minutes. The order page reads `GET /api/stock`, shows what is left and disables sold-out hampers.
- Existing databases: run `supabase/schema.sql` again (safe to repeat) to add `create_order_reserved`.
- Orders close 15 Dec 2026 (Sydney time). Preferred date 18–22 Dec 2026.

## One-time setup
1. **Supabase**: create a project, open SQL Editor, run `supabase/schema.sql`.
2. **Stripe**: no products needed (prices are sent per order). Create the webhook endpoint `https://<your-vercel-domain>/api/stripe-webhook` for events `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`. Copy its signing secret. If you set `STRIPE_CONNECTED_ACCOUNT_ID`, create the endpoint as a **Connect** webhook ("Listen to events on Connected accounts") so events from that account are delivered; the secret is that endpoint's.
3. **Vercel**: import this GitHub repo as a project and add these Environment Variables (never commit them):

| Name | Value |
|---|---|
| `STRIPE_SECRET_KEY` | Stripe secret key (`sk_live_…`, use `sk_test_…` first) |
| `STRIPE_WEBHOOK_SECRET` | `whsec_…` from step 2 |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service-role key (server only) |
| `SITE_URL` | `https://www.elitesalespromotion.com` |
| `ALLOWED_ORIGINS` | `https://www.elitesalespromotion.com` (comma separated; add the Vercel preview URL if you test the order page from it) |
| `STRIPE_CONNECTED_ACCOUNT_ID` | only if payments go to a Stripe Connect account: its id (`acct_…`). Checkout is then created as a direct charge on that account. Leave blank to charge the account that owns the secret key |
| `RESEND_API_KEY` | optional, for confirmation emails (verify the sending domain in Resend) |
| `FROM_EMAIL` | optional, e.g. `ESP Hampers <orders@elitesalespromotion.com>` |
| `ADMIN_EMAIL` | optional, defaults to Admin@elitesalespromotion.com |

4. Put the Vercel URL in `christmas-hampers/config.js` (`window.ESP_API_BASE = "https://<project>.vercel.app"`). If the whole site is served from Vercel, leave it blank.
5. **Test in Stripe test mode first** (test keys, test webhook, card 4242 4242 4242 4242): one address, several addresses, a >10 km address, an outside-area postcode, wine hamper, declined card, abandoned checkout, and check the order shows `paid` in Supabase and both emails arrive. Then switch to live keys.

## Known limits
- Distance is straight-line from the postcode centre, so addresses near 10 km / 30 km can fall either side. Adjust `FREE_KM` / `MID_KM` in `api/_lib/shared.js` and the same constants in `order-form.js`.
- If the customer cancels at Stripe they return to an empty form (details are deliberately not stored in the browser).
- Stock check and order insert are not one database transaction; a very rare simultaneous checkout could oversell by a few. Review paid orders against the 50/150 caps.
- No rate limiting on `/api/create-checkout`; enable Vercel Firewall rate limiting if abuse appears.
- This repo's older `payment-links.js` / `payments.js` are no longer used by the order page.
