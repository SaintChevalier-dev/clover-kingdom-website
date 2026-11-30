# Clover Kingdom $33/month membership — go-live checklist

Product (already in the live Stripe catalog, no Payment Link): `prod_ViQMHABm2EUc1b` “Clover Kingdom Membership”.
Live price: `price_1UgzW4Fk3QjSH3ekTmwqlaEs` ($33 USD / month). Do not use this price with a test key.

Rollback for the auth worker, if a deploy happens: `600a898e-ffef-4ebe-9fc7-a107786d428a`.
`PAID_LOGIN_GATE` stays `off`. Guests keep free public Sage. Joining unlocks member tier only.
Membership is never free: no coupon codes. Stripe Tax is off (open decision for Jacob).

## Secrets still needed (exact names)

### For the test-mode loop (card 4242)

Put these in ckw-auth worker secrets (secure form). Checkout will 503 until they land, then the test loop can run.

1. `STRIPE_SECRET_KEY_TEST` — Scroll test-mode secret or restricted key (`sk_test_…` or `rk_test_…`). Test only.
2. `STRIPE_WEBHOOK_SECRET` — signing secret from a **test** webhook endpoint on `https://auth.cloverkingdom.net/auth/billing/webhook` (`whsec_…`). A test-only alias `STRIPE_WEBHOOK_SECRET_TEST` is also accepted.
3. `STRIPE_PRICE_ID_TEST` — a **test-mode** $33/month recurring price id. The live price must not be used in test. Create this in the Stripe Dashboard test mode (or once the test key is in secrets). This can be a Worker var, not a secret.

### For live checkout (only after test mode has passed)

Put these in worker secrets via the secure form. Do not flip live charges before the test loop passes.

4. `STRIPE_SECRET_KEY_LIVE` — live secret or (preferred) restricted key (`sk_live_…` or `rk_live_…`).
5. `STRIPE_WEBHOOK_SECRET` — replace or also set `STRIPE_WEBHOOK_SECRET_LIVE` with the **live** endpoint signing secret for the same webhook URL.
6. `STRIPE_PRICE_ID` — optional var; defaults to `price_1UgzW4Fk3QjSH3ekTmwqlaEs` when a live key is in use.
7. `STRIPE_LIVE_CHARGES` — set to `1` only after the test loop has passed and the live secrets above are in place. Without this flag, a live key cannot create a Checkout Session.

## Other live steps (not secrets)

- Apply D1 migration `migrations/0006_member_billing.sql` to production `ckw-members` (`df229f4d-f758-4e97-8c54-d2a5205878d0`). Not applied in this pass.
- Test catalog already created (livemode false): product `prod_VipZs91UdSfMRa`, price `price_1UhNuKFk3QjSH3ekdRvpJk2S`. A test webhook `we_1UhNxvFk3QjSH3ek7WdaZXFt` currently points at the isolated preview URL, not production.
- Register the **live** webhook endpoint `https://auth.cloverkingdom.net/auth/billing/webhook` for: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_succeeded`, `invoice.payment_failed`, `charge.refunded`, `charge.dispute.created`. (`dispute.created` is not a valid Stripe event name; `charge.dispute.created` is the one to register. The worker still accepts `dispute.created` if it arrives.)
- Stripe API `2026-11-18.endive` puts the subscription id on `invoice.parent.subscription_details.subscription`. The worker now reads that, and also handles `customer.subscription.created` and `invoice.payment_succeeded` (first payment may not fire `customer.subscription.updated`).
- Enable the Stripe Customer Portal in the Dashboard (cancel / update card), return URL `https://cloverkingdom.net/`.
- Tax: leave Stripe Tax off until Jacob decides.
- Suggested first live charge: Jacob pays $33 himself as member #1, then refunds it.
- Public wording on the membership screen and the `/terms` refund paragraph are marked DRAFT and need Jacob’s yes before they are treated as final.
- Do not turn `PAID_LOGIN_GATE` on unless Jacob separately says to. That switch is not part of hooking up checkout.

## What the worker does once keys are present

- Join (logged-in, unpaid) → `POST /auth/billing/checkout` → Stripe Checkout for the $33 price.
- Webhook grants `member_billing.status = active` (or `trialing`) in D1. `/api/library-access` and `/api/me` then report `membershipPaid` and `libraryTier: members`.
- Owner keys still get member tier without paying.
- Card details never touch Kingdom code (Stripe-hosted Checkout).


## Knight paid-gate fixes (2026-11-29, before test run)

Applied on this branch before any live or burst test:

1. WH11 — event id is recorded only after the work succeeds; errors return 5xx so Stripe retries.
2. WH7 / WH13 — `invoice.paid` never grants if the subscription is missing or the lookup fails (fail closed).
3. BR7 / WH9 — grants require the expected $33 price (`price_1UgzW4Fk3QjSH3ekTmwqlaEs` in live; the test price in test) and a livemode that matches the key. `client_reference_id` is never used to assign the tier.
4. WH6 — `customer.subscription.updated` re-fetches the subscription from Stripe.
5. SP11 / SP12 — `/api/sage-pass/verify` now checks `members.blocked` and an active (non-revoked, current-epoch) session, so a ban or logout takes effect immediately.
6. PF1 — billing is merged into the single live auth Worker (`index.live-base.js` = 600a898e) so existing routes are not dropped.
7. WH12 — `charge.refunded`, `charge.dispute.created`, and `dispute.created` revoke membership.
8. SL8 / SL9 — when `PAID_LOGIN_GATE` is on, member-tier routes re-check paid status on each request. Checkout still requires a logged-in session (`writeGuard`). Login is still issued to unpaid people so they can pay. The gate itself stays **off** until Jacob separately says to turn it on.
9. SL12 / SL16 — the owner exemption from the Sage lease, and the absence of a special owner bypass in this Worker's rate limiter, are left as they are. That is a design choice for Jacob, not changed in this pass.

## Membership revoke (built on this branch, not live)

Owner-only routes `POST /api/owner/membership/revoke` and `POST /api/owner/membership/unrevoke` end or restore a member's access. They take a hashed member id and a reason. Access and login drop immediately, Stripe cancel runs in test mode, and the live cancel path stays inert until `STRIPE_LIVE_CHARGES=1`. Migration `0007_member_revocations.sql` must be applied on preview or local D1 first, never on production before go-live. A revoked member cannot check out again until the owner unrevokes them. Refund policy when a membership is ended for a rules violation is marked `[JACOB DECIDES]` on the draft Terms page.

