# Billing Worker (Stripe)

Separate Cloudflare Worker `the-practice-app-billing`. It is the only thing that talks to Stripe with a
secret key, and the only thing that writes `subscriptions/*` and `referrals/*` in Firestore.

## One-time setup (test mode first)
1. Cloudflare > Workers & Pages > Create > Import a repository > `mendie34/The-Practice-App`.
   Worker name `the-practice-app-billing`, **root directory `stripe-worker`**, build command empty,
   deploy command `npx wrangler deploy`.
2. Worker > Settings > Variables and Secrets > add these as **Secrets** (type "Secret"):
   - `STRIPE_SECRET_KEY`: Stripe **restricted** key (test mode first). Permissions: Customers write,
     Checkout Sessions write, Customer portal write, Subscriptions read, Invoices read, Charges read, Prices read.
   - `STRIPE_WEBHOOK_SECRET`: `whsec_...` from the Stripe webhook endpoint (step 3).
   - `FIREBASE_SERVICE_ACCOUNT`: the whole JSON file from Firebase console > Project settings > Service accounts > Generate new private key.
   - `ADMIN_KEY` (optional): any long random string; turns on the referral payout list.
3. Stripe > Developers > Webhooks > Add endpoint: `https://the-practice-app-billing.<your-subdomain>.workers.dev/webhook`
   Events: checkout.session.completed, customer.subscription.created, customer.subscription.updated,
   customer.subscription.deleted, invoice.paid, invoice.payment_failed, charge.refunded, charge.dispute.created.
4. Same again in live mode when you launch (live restricted key + live webhook secret).

## Paying coaches
Open `https://<worker>/admin/payable?key=ADMIN_KEY` monthly: it lists each coach, their bank-transfer total and
the players. After you have paid them, POST `/admin/mark-paid` with `{key, playerIds}` (or edit the
`referrals/<playerId>` document in Firestore: status "paid").

## Test
`node test/sim.mjs` runs an offline simulation (fake Stripe + Firestore) of checkout, trial, referral rules,
refund/cancel voiding and the daily payable job.
