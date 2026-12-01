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
2. **Stripe**: no products and no webhook needed. `/api/reconcile` runs every minute (Vercel Cron, needs a Pro plan) and asks Stripe whether each unpaid order has been paid. Use a restricted key with Checkout Sessions: Write (including on connected accounts if `STRIPE_CONNECTED_ACCOUNT_ID` is set).
3. **Vercel**: import this GitHub repo as a project and add these Environment Variables (never commit them):

| Name | Value |
|---|---|
| `STRIPE_SECRET_KEY` | restricted key (`rk_live_…`) with Checkout Sessions: Write; `rk_test_…` or `sk_test_…` for testing |
| `CRON_SECRET` | a long random string (e.g. `openssl rand -hex 32`); Vercel sends it with each cron call |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service-role key (server only) |
| `SITE_URL` | `https://www.elitesalespromotion.com` |
| `ALLOWED_ORIGINS` | `https://www.elitesalespromotion.com` (comma separated; add the Vercel preview URL if you test the order page from it) |
| `STRIPE_CONNECTED_ACCOUNT_ID` | only if payments go to a Stripe Connect account: its id (`acct_…`). Checkout is then created as a direct charge on that account. Leave blank to charge the account that owns the secret key |
| `RESEND_API_KEY` | optional, for confirmation emails (verify the sending domain in Resend) |
| `FROM_EMAIL` | optional, e.g. `ESP Hampers <orders@elitesalespromotion.com>` |
| `ADMIN_EMAIL` | optional, defaults to Admin@elitesalespromotion.com |

4. Put the Vercel URL in `christmas-hampers/config.js` (`window.ESP_API_BASE = "https://<project>.vercel.app"`). If the whole site is served from Vercel, leave it blank.
5. **Test before publishing**: one address, several addresses, a >10 km address, an outside-area postcode, wine hamper, declined card, abandoned checkout, and check the order shows `paid` in Supabase within a few minutes and both emails arrive. Delete test orders before opening to customers.

## Known limits
- Distance is straight-line from the postcode centre, so addresses near 10 km / 30 km can fall either side. Adjust `FREE_KM` / `MID_KM` in `api/_lib/shared.js` and the same constants in `order-form.js`.
- If the customer cancels at Stripe they return to an empty form (details are deliberately not stored in the browser).
- A paid order only keeps its stock once `/api/reconcile` marks it `paid`. If the cron stops (check Vercel logs), stock is released after 35 minutes.
- No rate limiting on `/api/create-checkout`; enable Vercel Firewall rate limiting if abuse appears.
- This repo's older `payment-links.js` / `payments.js` are no longer used by the order page.
