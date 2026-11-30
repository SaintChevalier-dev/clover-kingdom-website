# Knight paid-gate results (Painter, 2026-11-29, about 11:13 PM CT)

Run only as local unit tests on the merged worker in `workers/ckw-auth`. No bursts at `auth.cloverkingdom.net` or the live Sage Worker. No preview Worker or preview D1 was deployed in this pass. Stripe test-mode 4242 checkout still waits on secrets.

## Counts

- Run: 16 cases (unit). Pass: 16. Fail: 0.
- Not run: 59 cases (need a preview Worker, preview D1, Sage Worker, or a browser session). Not failed; not claimed.
- Total on the list: 75.

## The eight fixes Knight asked for before any test run

All eight were applied on branch `stripe-membership-move1-2026-11-29`, then the matching unit cases were run and passed.

| Case | Result | Note |
|---|---|---|
| WH11 | pass | Event id is recorded only after success. A 503 lookup leaves the event unrecorded and a retry grants. |
| WH7, WH13 | pass | `invoice.paid` with no subscription, or a failed lookup, returns 5xx, grants nothing, and is not recorded. |
| BR7, WH9 | pass | Wrong price is skipped. A live event against a test key is rejected (`livemode_mismatch`). `client_reference_id` alone does not grant. Live grants require `price_1UgzW4Fk3QjSH3ekTmwqlaEs`. |
| WH6 | pass | `customer.subscription.updated` re-fetches; a stale "active" payload cannot reactivate a subscription Stripe says is canceled. |
| SP11, SP12 | pass | `sagePassHolder` denies `banned` and `logged_out`. `/api/sage-pass/verify` uses it. |
| PF1 | pass | `index.js` is the live 600a898e worker plus additive billing. All live routes and owner keys remain, plus billing routes. Rollback: `600a898e-ffef-4ebe-9fc7-a107786d428a`. |
| WH12 | pass | `charge.refunded` and `charge.dispute.created` set status to `canceled`. `dispute.created` is also handled. |
| SL8, SL9 | pass | When the gate is on, member-tier routes re-check paid status each request (402 `membership_required`). Login is still issued so unpaid people can check out. Checkout uses `writeGuard` (logged-in session required). `PAID_LOGIN_GATE` stays **off**. |
| SL12, SL16 | left as is | Owner exemption from the Sage lease, and no special owner bypass in this Worker's rate limiter, are recorded as a design choice for Jacob. Not changed. |

## Also passed in the same unit run (supporting)

Webhook signatures reject a bad or stale `v1` (WH1–WH3 area), unpaid checkout does not grant, duplicates are ignored (WH5), live keys cannot create a Checkout Session without `STRIPE_LIVE_CHARGES=1`, and `sync` rejects a session that belongs to another member.

## Not run (do not run against live)

PF2, PF3, SP1–SP10, SP13–SP15, BR1–BR6, BR8–BR14, WH4, WH8, WH10, WH14–WH16, SG1–SG10, SL1–SL7, SL10, SL11, SL13–SL17.

These need a preview copy of `ckw-auth` and/or `ck-sage-live` with preview D1 and preview secrets, plus test accounts. They were not executed in this pass.

## Next

1. Put `STRIPE_SECRET_KEY_TEST`, a test `STRIPE_WEBHOOK_SECRET` (or `STRIPE_WEBHOOK_SECRET_TEST`), and `STRIPE_PRICE_ID_TEST` in preview/worker secrets.
2. Deploy a **preview** Worker only, apply 0006 to a **preview** D1, register a **test** webhook, and run the remaining 59 cases there — never in bursts at live.
3. Jacob's own test-mode purchase, cancel, failed payment and refund walk-through still has to happen before any live switch.
