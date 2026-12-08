# Clover Kingdom $33/month membership — go-live checklist

> **DEPLOY ORDER: apply 0008 BEFORE deploy.** Apply D1 migrations `0007_member_revocations.sql`, then `0008_revocation_targets_and_cancel_retry.sql`, then `0009_stripe_duplicate_subs.sql` before this worker code is deployed. If the code ran without 0008 it now falls back to the 0007 columns and logs `[revoke][migration]`; any other database error on the revocation log fails closed (members read as revoked) and logs `[revoke][db-error]`. None of these migrations is applied anywhere yet.

> **0009 (BR14).** `0009_stripe_duplicate_subs.sql` adds `stripe_duplicate_subs`, the record of second subscriptions that were canceled. Without it the worker still works: the duplicate is canceled at once, and if that cancel fails the webhook answers 503 so Stripe delivers the event again. Not applied anywhere yet.
>
> **Duplicate subscriptions (BR14).** When a member who is already active gets a second paid `$33` subscription (a different subscription id), the original stays tracked in `member_billing`, the newer one is canceled on Stripe through the same cancel-with-pending-retry path as a revoke (inert until `STRIPE_LIVE_CHARGES=1`, retried at the start of every webhook), and `[billing][duplicate-sub]` is logged with the member hash and both subscription ids. **No refund is issued**: the owner decides. Check after go-live: `SELECT stripe_subscription_id, member_key, kept_subscription_id, stripe_cancel_pending FROM stripe_duplicate_subs;` and refund the extra charges by hand if any were taken.
>
> **Other Knight fixes in this pass.** SL6: a ban (`members.blocked`) on any linked account (the door key, the canonical member, or any other alias) denies a login through every door, and an alias read error is a 503 instead of falling back to the door key. BR13: at most 3 Checkout Sessions per member per hour (429 `too_many_checkouts`, counted from `billing_checkout` audit rows; the per-IP limit stays). WH8: a Stripe event with a connected-account `account` is refused with 400 (`[billing][connect]` logged; we have no Connect), and a malformed event (bad JSON, no event id or type, no `data.object` on a handled event type) is a 400, never a 500. Stripe still retries any non-2xx for up to 3 days.
>
> **Knight fix round H1. No new migration (still 0006 to 0009, same deploy order).**
> - **H1, no owner rights through an alias.** Before: a non-owner email alias linked to an owner key logged in through the email door, `canonicalFor` moved the session onto the owner key, and `/api/me` returned `isOwner: true`. Now: if the canonical target of a door key is an owner key and the door key itself is not in the owner list, the session is **not** moved. **Choice: keep the session on the door key, with no owner rights** (rather than refusing the login). It is simpler, needs no new error path, and the person can still sign in to their own non-owner account. Owner rights (`isOwner`, owner-only routes, member tier via owner, sage-pass owner) come only from a door key that is itself in the owner list, because every one of those checks reads the session's own key with `isOwnerKey`. G2's owner exemption from inherited group bans still keys off the session's own key, so it applies only to real owner keys. Both login paths (Discord callback, GitHub/email `issueSession`) go through `canonicalFor`, and nothing else moves a session onto another key. Sessions issued before this fix that already sit on an owner key are not changed; they expire on their own (24h). If one must end sooner, it is a manual D1 step for Jacob to decide (sessions for the owner key). Today only a manual D1 edit writes `member_aliases`.
> - **Rule: never link a non-owner key to an owner key.** Any future link route, script or manual D1 step that writes `member_aliases` must call `checkLinkAllowed(aliasKey, memberKey)` first. It refuses (409 `owner_link_refused`) when exactly one of the two keys is an owner key, and 400 when a key is missing or both are the same. Two owner keys, or two non-owner keys, are allowed. Like `checkBanAllowed`, nothing calls it yet because there is no link route.
>
> **Knight fix round G1–G2. No new migration (still 0006 to 0009, same deploy order).**
> - **G1, money: one person cannot pay two $33 subscriptions through a linked alias.** Checkout's "already active" check and the grant-time BR14 duplicate check both read billing across the whole linked group (`billingAcrossGroup`, the same group F4 uses). A paid subscription under any linked key (main member or alias) makes a new checkout answer 409 `already_active`, and a second paid subscription that still arrives by webhook (for example from a checkout opened earlier) is canceled, never refunded, and logged in `stripe_duplicate_subs` with the kept subscription id. If the linked group cannot be read, both answer a retryable 503 (`Retry-After: 30`): nothing is opened, granted or overwritten, and Stripe delivers the event again. The pending duplicate-cancel retry also looks across the linked group before canceling, and keeps the cancel pending if that read fails, so it never cancels a subscription that is tracked under a linked key. Knight's repro `gap-alias-dup.mjs`: alias checkout 409, alias subscription canceled on Stripe, 1 duplicate row (before: 200, active, 0).
> - **G2, a blocked alias linked to the owner no longer locks the owner out.** (a) There is still no ban route in this Worker. A new guard, `checkBanAllowed(env, key)`, refuses to ban an owner key (409 `owner_key_cannot_be_banned`) or any key linked to an owner key (409 `linked_to_owner_cannot_be_banned`), and refuses with 503 if the alias list cannot be read. Any code, script or manual D1 step that sets `members.blocked = 1` must check this first. (b) In `sessionMember`, sage-pass verify and the login door resolution (`canonicalFor`), an **owner key** skips bans that come from other keys in its linked group. A ban on the owner key itself still applies (the session query and the login door check `m.blocked = 0` on the key itself). Non-owner keys, including an alias linked to the owner, still follow every linked ban, and an alias linked to the owner does not get owner rights. If an owner door is an alias of a blocked canonical member, the session stays on the owner door key instead of moving to the blocked canonical member.
>
> **Knight fix round E1–E3 + WH8 (b)/(c). No new migration (still 0006 to 0009, same deploy order).**
> - **E1, ban follows the link on every request.** `sessionMember` (and the sage-pass verify check) now looks at the whole linked group (the session's own key, its canonical member, every other alias). If any of them is blocked, the session is refused (`/api/me` 401, sage-pass not signed in), the same way login does. If the alias or members read fails, the answer is a retryable 503 (`Retry-After: 30`) and the session is kept; it never reads as "not banned". A missing `member_aliases` table just means no links.
> - **E2, the BR13 checkout cap fails closed.** If the `audit_log` rows cannot be read, `POST /auth/billing/checkout` answers 503 `checkout_cap_unavailable` with `Retry-After: 30` and opens no Checkout Session (logged `[billing][checkout-cap] ... failed closed`).
> - **E3, a revoked member's new subscription is canceled.** If a member the owner revoked completes a checkout opened earlier, they still get no access, and now the new Stripe subscription is canceled too (cancel, **not refund**) through the BR14 cancel-with-pending-retry path. It is recorded in `stripe_duplicate_subs` (0009) with `kept_subscription_id = 'revoked_member'` and logged as `[billing][revoked-member-sub]` for owner review. Owner review query: `SELECT stripe_subscription_id, member_key, at, stripe_cancel_pending FROM stripe_duplicate_subs WHERE kept_subscription_id = 'revoked_member';` The customer paid once for that first $33; whether to refund it is Jacob's call. Without 0009 the cancel still happens, and a failed cancel is a retryable 503.
> - **WH8 (b)/(c), permanent rejects are 400.** A subscription event that names a member that does not exist (`unknown_member`), or a Stripe customer already mapped to a different member (`customer_conflict`), is answered 400 (the event id is recorded so a redelivery is a duplicate) instead of a 500 from a database constraint. A genuine transient failure (members lookup error, Stripe lookup error, revocation log unreadable) stays a retryable 5xx.
>
> **Knight fix round F1–F4. No new migration (still 0006 to 0009, same deploy order).**
> - **F1, a pending revoked-member cancel is skipped once the owner unrevokes.** Before retrying a pending `revoked_member` row in `stripe_duplicate_subs`, the retry reads the revocation log across the linked group. Still revoked: cancel as before. Undone: skip the cancel and resolve the row (`stripe_cancel_pending = 0`, `stripe_cancel_error = 'skipped: revocation undone'`; the row stays, nothing is deleted). Log unreadable: keep it pending, cancel nothing. The owner unrevoke call now runs the pending-cancel retry **after** it writes the unrevoke row, so the unrevoke itself can no longer trigger the cancel.
> - **F2, an unknown member is retried for up to 72h, then sent to owner review.** A subscription event whose metadata names a member with no `members` row: while the event (`event.created`) is younger than 72 hours (inside Stripe's 3-day retry window) the webhook answers a retryable 503 and does not record the event, so Stripe redelivers it and the member is granted once the row exists. After 72 hours it answers 400, records the event, and writes an append-only owner-review row in `audit_log` (`action = 'billing_unknown_member_review'`, detail has the member key, subscription id, customer id and event time). An event with no usable `created` time is treated as old (400 + review), so Stripe never retries forever. Owner review query: `SELECT at, detail FROM audit_log WHERE action = 'billing_unknown_member_review' ORDER BY at;`
> - **F3, a read error on library-access is a retryable 503.** If the session lookup or the billing read cannot be read, `GET /api/library-access` (and `/api/me` and sage-pass verify through the same session lookup) answers 503 `revocation_check_unavailable` with `Retry-After: 30` instead of 401 "signed out" or 200 "public". A missing `member_billing` table still means public. No cookie or an invalid, expired or revoked session is still 401. The owner keys keep member tier even if the billing read fails.
> - **F4, billing follows member links for access.** Access reads (`library-access`, `/api/me` membership status, sage-pass verify) look at the whole linked group (own key, canonical member, other aliases), the same group E1 uses. Billing stored under a linked key counts for the main member and the reverse. If any key in the group is blocked, member tier is not granted through that group's billing (the owner keys are not affected). If the alias list cannot be read the answer is the retryable 503. Checkout's own "already active" check is not link-aware yet; the grant-time BR14 duplicate check is the backstop. (Fixed in G1 below.)


> **Missing revocation table (B4/C3).** Before go-live, a missing `member_revocations` table reads as "nobody revoked". It is treated as a failed check instead (503 "try again shortly", no access granted, sessions kept, webhook not recorded, loud `[revoke][migration]` log) when **any** of these is set: `STRIPE_LIVE_CHARGES=1`, `PAID_LOGIN_GATE=on`, or `REVOKE_TABLE_REQUIRED=1`. Set `REVOKE_TABLE_REQUIRED=1` at go-live if the site goes live while the other two are still off, so a missing table can never read as "nobody revoked" on a live site.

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

- **Apply 0008 BEFORE deploy.** Apply D1 migrations `0006_member_billing.sql`, `0007_member_revocations.sql` and `0008_revocation_targets_and_cancel_retry.sql`, in that order, to production `ckw-members` (`df229f4d-f758-4e97-8c54-d2a5205878d0`). Preview or local D1 first. None applied to production in this pass. 0008 uses `ALTER TABLE ... ADD COLUMN`, so it must run exactly once. 0008 also adds a no-update trigger scoped to the immutable columns of `member_revocations` (the Stripe cancel retry marker stays writable).
- Test catalog already created (livemode false): product `prod_VipZs91UdSfMRa`, price `price_1UhNuKFk3QjSH3ekdRvpJk2S`. A test webhook `we_1UhNxvFk3QjSH3ek7WdaZXFt` currently points at the isolated preview URL, not production.
- Register the **live** webhook endpoint `https://auth.cloverkingdom.net/auth/billing/webhook` for: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_succeeded`, `invoice.payment_failed`, `charge.refunded`, `charge.dispute.created`. (`dispute.created` is not a valid Stripe event name; `charge.dispute.created` is the one to register. The worker still accepts `dispute.created` if it arrives.)
  - **Refund and dispute events are required, not optional.** The live endpoint must subscribe to `charge.refunded` and `charge.dispute.created` (Knight 2026-12-08 note A). Without them, a refund or chargeback would leave the member active.
  - `charge.refunded` revokes only on a **full** refund (`refunded: true` or `amount_refunded >= amount`). A partial refund changes nothing.
  - `charge.dispute.created` carries only a charge id. The worker retrieves the charge (`GET /v1/charges/{id}`, a read) to find the customer, then maps it to the member through `member_billing`. A failed lookup returns 503 so Stripe retries; it is never silently skipped.
  - Both go through the same revoke path as the owner's conduct revoke: a `member_revocations` row (`by_member_key = system:stripe`), sessions ended, the Stripe subscription canceled (`DELETE /v1/subscriptions/{id}`), billing set to `canceled`. A later `customer.subscription.updated`, `invoice.paid` or checkout cannot grant again while the revocation is active.
  - The owner is never revoked by a refund, so Jacob's own $33 test payment and refund will not lock him out.
  - Not subscribed on purpose: `charge.dispute.closed` (a won dispute does not restore access by itself; the owner unrevokes the specific revocation) and `refund.created` (`charge.refunded` already covers it).
  - Stripe cancel is a Stripe API write. It runs in test mode; with a live key it stays inert until `STRIPE_LIVE_CHARGES=1`. A cancel that fails or is inert is recorded as pending on the revocation row (`stripe_cancel_pending`) and retried at the start of each webhook and each owner revoke/unrevoke call. Membership stays revoked locally either way. After go-live, check for rows still pending: `SELECT id, member_key, stripe_cancel_error FROM member_revocations WHERE stripe_cancel_pending = 1;`
  - Owner unrevoke undoes one revocation: pass `revocationId` (returned by revoke) or it undoes the most recent active one. Other active revocations stay in force. Revoke no longer sets or clears `members.blocked`, so an unrevoke can never lift an earlier ban.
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

