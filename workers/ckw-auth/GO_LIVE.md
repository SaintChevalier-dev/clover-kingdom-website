# Clover Kingdom Membership — go-live checklist

Nothing here is live-chargeable until Jacob types yes for this change.

## Already done (catalog only, no charges)

- Stripe account: Scroll (`acct_1RueHIFk3QjSH3ek`), live mode only on the connected connector (test mode was not available).
- Product: `prod_ViQMHABm2EUc1b` — Clover Kingdom Membership
- Price: `price_1UgzW4Fk3QjSH3ekTmwqlaEs` — $33 USD / month, recurring
- Tax: not enabled. Ask Jacob whether sales tax / VAT / GST should be collected before charging anyone.

## Rollback

Live ckw-auth before this work: version `56c47b09-2703-4950-b5a7-e884cbcd60ac` (deployment `57afad18-617e-495e-b3ec-f0b2cdb1b0f1`). See ROLLBACK.txt. Re-read the live worker before any deploy so an owner-lock change is not overwritten.

## Secrets to set (secure form, never chat)

For a test-mode preview (required before any 4242 card test):

1. Connect Stripe **test mode** on the Scroll account, or provide:
   - `STRIPE_SECRET_KEY` — a `sk_test_...` or restricted `rk_test_...` key
   - `STRIPE_WEBHOOK_SECRET` — the `whsec_...` for the test webhook endpoint
   - `STRIPE_PRICE_ID` — a **test-mode** $33/month price (create after test mode is connected)
2. Do **not** put a live secret key on a reachable worker until go-live.

For live go-live, only after Jacob's typed yes:

1. `STRIPE_SECRET_KEY` — live restricted key preferred (`rk_live_...`)
2. `STRIPE_WEBHOOK_SECRET` — live endpoint secret
3. `STRIPE_PRICE_ID` = `price_1UgzW4Fk3QjSH3ekTmwqlaEs`
4. `STRIPE_LIVE_CHARGES` = `1` (the worker refuses live Checkout Sessions without this)
5. Apply `migrations/0006_member_billing.sql` to production D1 `ckw-members`
6. Register webhook `https://auth.cloverkingdom.net/auth/billing/webhook` for:
   `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
   `customer.subscription.updated`, `customer.subscription.deleted`,
   `invoice.paid`, `invoice.payment_failed`
7. Push the site branch only when Jacob types yes for that change
8. Customer Portal must be enabled in the Stripe Dashboard (test, then live)
9. Re-read the live ckw-auth worker immediately before deploy; merge any owner-lock changes first
10. Record the then-current version id as the rollback target

## What stays true

- Sage stays public and free, no login required
- Website editing stays locked to Jacob
- Sessions stay 24 hours
- No real charges during build/test
