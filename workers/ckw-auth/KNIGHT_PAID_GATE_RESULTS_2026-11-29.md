# Knight paid-gate results (updated 2026-11-30, about 12:32 AM CT)

Test mode only. No live charges. Production `ckw-auth` left at `600a898e-ffef-4ebe-9fc7-a107786d428a` (100%). Production D1 `ckw-members` was not migrated. `PAID_LOGIN_GATE` stays off. No coupons.

Run surface for this pass: local wrangler preview at `http://127.0.0.1:8788` with preview D1 and `.dev.vars`. A separate remote worker `ckw-auth-preview` exists at `https://ckw-auth-preview.cloverkingdom.workers.dev` with its own D1 `ckw-members-preview` (`0bfb92b3-9564-498f-8ebe-a61c62f2e6f2`), but Stripe/webhook secrets could not be written onto that remote worker (MCP would not accept a secrets file). So webhook fulfillment and the payment loop were run locally, not on the public preview URL.

## Counts

- Pass: 53. Fail: 0. Not run: 30. Recorded ids in this file's companion run: 83 (the original 75 Knight cases plus E2E/helper ids).
- Local unit tests: 21/21 pass (includes the new Stripe 2026 invoice-shape case).
- Earlier HTTP run had 3 fails (`E2E-member-flag`, `E2E-portal`, `SL17`). Those failed because Stripe API `2026-11-18.endive` moved the subscription id to `invoice.parent.subscription_details.subscription`, so `invoice.paid` returned 503 and membership was never granted. That is fixed and was re-run successfully.
- `SP10` also moved from not_run to pass.

## Test catalog (livemode false)

- Product: `prod_VipZs91UdSfMRa` “Clover Kingdom Membership”
- Price: `price_1UhNuKFk3QjSH3ekdRvpJk2S` ($33 USD / month)
- Test webhook: `we_1UhNxvFk3QjSH3ek7WdaZXFt` → `https://ckw-auth-preview.cloverkingdom.workers.dev/auth/billing/webhook`
- Events on that endpoint: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_succeeded`, `invoice.payment_failed`, `charge.refunded`, `charge.dispute.created`

Do not use the live price `price_1UgzW4Fk3QjSH3ekTmwqlaEs` with a test key.

## Payment loop (test mode)

Hosted Checkout was issued (`POST /auth/billing/checkout` returned a `checkout.stripe.com` URL for a signed-in unpaid member; anonymous checkout stayed 401). Playwright could not finish the hosted 4242 form (no email field in 20s). Payment was completed with Stripe's test card token `tok_visa` attached as a payment method, then a $33 test subscription with `metadata.member_key` (livemode false). That is a real test-mode charge path, not a hosted 4242 UI success.

After the invoice-shape fix, events `customer.subscription.created`, `invoice.paid`, and `invoice.payment_succeeded` were delivered to the local webhook:

- Grant: `/api/me` reported `membershipPaid: true`, `libraryTier: members` (buyer3 `sub_1UhO4xFk3QjSH3ek6RiCUOi3`, customer `cus_VipkjI1OVkJVDw`).
- Portal: `POST /auth/billing/portal` returned a `https://billing.stripe.com/` URL.
- Cancel: the test subscription was canceled via the Stripe API; `customer.subscription.deleted` was delivered; `/api/me` then reported `membershipPaid: false`, `libraryTier: public`.

An earlier canceled sub (`sub_1UhO2rFk3QjSH3ekD3emxJBo`) was a false “access removed” pass from before the fix and was not reused.

## The eight fixes Knight asked for before any test run

All eight remain in place on branch `stripe-membership-move1-2026-11-29`.

| Case | Result | Note |
|---|---|---|
| WH11 | pass | Event id is recorded only after success. A 503 lookup leaves the event unrecorded and a retry grants. |
| WH7, WH13 | pass | `invoice.paid` with no subscription, or a failed lookup, returns 5xx, grants nothing, and is not recorded. Also reads the 2026 `parent.subscription_details` subscription id. |
| BR7, WH9 | pass | Wrong price is skipped. A live event against a test key is rejected (`livemode_mismatch`). `client_reference_id` alone does not grant. Live grants require `price_1UgzW4Fk3QjSH3ekTmwqlaEs`. |
| WH6 | pass | `customer.subscription.updated` re-fetches; a stale "active" payload cannot reactivate a subscription Stripe says is canceled. `customer.subscription.created` is also handled (first payment may not fire `updated`). |
| SP11, SP12 | pass | `sagePassHolder` denies `banned` and `logged_out`. `/api/sage-pass/verify` uses it. |
| PF1 | pass | `index.js` is the live 600a898e worker plus additive billing. Rollback: `600a898e-ffef-4ebe-9fc7-a107786d428a`. |
| WH12 | pass | `charge.refunded` and `charge.dispute.created` set status to `canceled`. `dispute.created` is also handled. |
| SL8, SL9 | pass | When the gate is on, member-tier routes re-check paid status each request. Login is still issued so unpaid people can check out. `PAID_LOGIN_GATE` stays **off**. |
| SL12, SL16 | left as is | Owner exemption from the Sage lease, and no special owner bypass in this Worker's rate limiter, are a design choice for Jacob. Not changed. |

## Also passed on the local preview (HTTP)

PF2, PF3, K-noleak, WH1–WH5, WH8, WH10, WH14, WH9, BR1–BR4, BR6, BR7, BR9, BR11, SP1–SP6, SP10, SP11–SP13, SL1, SL2, SL5, SL8, SL9, SL12–SL14, SL16, SL17, plus the E2E grant / portal / cancel / access-removed cases above.

`SP10`: an unexpired sage-pass still verifies after membership is canceled; verify re-checks and returns `libraryTier: public`.

## Not run (do not run against live)

WH15, WH16, BR5, BR8, BR10, BR12, BR13, BR14, SP7, SP8, SP9, SP14, SP15, SL3, SL4, SL6, SL7, SL10, SL11, SL15, SG1–SG10.

These still need a Sage Worker preview, a public site preview host, two browsers, a clock/wait window, or Stripe dashboard delivery logs. They were not executed against live.

## Code fix in this pass

`invoiceSubscriptionId()` plus handlers for `customer.subscription.created` and `invoice.payment_succeeded` in `workers/ckw-auth/billing.js`, with a unit test in `test/billing.test.js`. Feature branch only; `main` was not moved.

## Next (go-live bundle — not done)

1. Put Stripe secrets on the worker that will serve checkout (secure form / wrangler secret, never in git). Remote `ckw-auth-preview` still needs `STRIPE_SECRET_KEY_TEST`, `STRIPE_WEBHOOK_SECRET` (or `_TEST`), and `SAGE_PASS_KEY` if that public preview should fulfill webhooks.
2. Jacob's own test-mode purchase, cancel, failed payment and refund walk-through on hosted Checkout is still outstanding (4242 UI was not completed here).
3. Live only after Jacob types yes, with: live restricted key `STRIPE_SECRET_KEY_LIVE`, live webhook secret on `https://auth.cloverkingdom.net/auth/billing/webhook` (include `customer.subscription.created` and `invoice.payment_succeeded`), D1 migration `0006_member_billing.sql` on production `ckw-members`, Customer Portal enabled, a tax decision, Jacob pays $33 and gets refunded, then `STRIPE_LIVE_CHARGES=1`. `PAID_LOGIN_GATE` stays off unless he separately says to turn it on.
