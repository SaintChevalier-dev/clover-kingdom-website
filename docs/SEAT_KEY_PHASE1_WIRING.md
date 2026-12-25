# Webverse Phase 1: paid $33 login and seat key (landing notes and Ten Verification Results)

Branch: `webverse-p1-paid-login-seat-key-2026-12-11`, cut from `seat-key-after-membership-build-order-2026-12-11` (794fb61). Unmerged until Saint Chevalier verifies. Nothing here is deployed, no migration is applied, and no live Stripe, auth or DNS setting was touched.

Plan: [SEAT_KEY_AFTER_MEMBERSHIP_BUILD_ORDER.md](SEAT_KEY_AFTER_MEMBERSHIP_BUILD_ORDER.md).

## Where the code lives

- **Login worker (`auth.cloverkingdom.net`, `workers/ckw-auth/`)**: the Stripe membership code (`billing.js`, `revoke.js`, `index.js`, migrations 0006 to 0009) is on the unmerged branches `stripe-membership-33-2026-11-28` and `stripe-membership-move1-2026-11-29` (and the essence-turn branch after them). It is not on `main`, and so not on this branch.
- **This branch adds** a self-contained worker module, a migration and a page client, so it merges beside that work without touching its files:
  - `workers/ckw-auth/seat-key.js`: fee-to-key issuance, operator check, capabilities, owner revocation, the Sage room path. No imports, so it runs in Workers and in Node.
  - `workers/ckw-auth/migrations/0010_login_row_seat_key.sql`: adds `paid`, `paid_at` and the `seat_key_*` columns to the existing `members` login row. No new table, no per-user file. Not applied anywhere.
  - `workers/ckw-auth/package.json`: byte-for-byte the same as the membership branch's, so the module loads as ESM.
  - `base/seat-key.js` + `base/base.js` + `index.html`: the page reads the worker's answer and opens the passage and study only for an account whose rooms are open.
  - `test/seat-key.test.js`: 16 tests, running the real migration on real SQLite (`node:sqlite`).

## How it hooks into the worker (still to wire, after the membership branch merges)

The endpoints below are a contract (`SEAT_KEY_ROUTES`, all `mounted: false`). They are not live and nothing on the page calls them yet.

1. `billing.js` `handleWebhook`, on `checkout.session.completed` / `async_payment_succeeded`, after `fulfillCheckoutSession` grants: call `issueSeatKeyForPaidCheckout(env, session, { subscription })`. Do the same in `syncCheckoutSession`. A 503 result means Stripe retries.
2. `applySubscriptionEvent` and invoice events: call `setLoginPaid(env, memberKey, status)` so the login row's `paid` flag follows the subscription.
3. `revoke.js` `revokeMember` (the owner's revoke): call `revokeSeatKey(env, owner, { memberKey, reason }, { isOwnerKey })`, so the seat key revocation and the membership revocation are one action.
4. `GET /api/me`: add `meSeatKeyFields(row, capabilitiesFor(row, { signedIn: true, isOwner }))`. It never includes the key or its hash.
5. Mount `GET /api/seat-key` (`revealSeatKey`), `POST /api/seat-key/operator` (`resolveOperator`) and `POST /api/owner/seat-key/revoke` (`revokeSeatKey`).
6. New secret `SEAT_KEY_SECRET` (at least 32 characters) through `wrangler secret put`. It needs Saint Chevalier's yes and is never written to the repo.
7. `createCheckout` already matches `membershipCheckoutParamsOk`: `mode: subscription`, one $33/month price, no `allow_promotion_codes`, no `payment_method_types` (Stripe's dynamic payment methods).

The page keeps working against today's live worker: while `/api/me` has no seat key fields, a signed-in visitor keeps today's passage behaviour (the legacy path in `base/seat-key.js`). The paid gate turns on in the browser as soon as the worker sends the fields. The real gate is on the server. The study is drawn in the browser, so its client-side check is presentation only.

## Ten Verification Results (Phase 1 landing)

Run `node --test test/*.test.js` (44/44 pass: 28 existing tests and 16 new ones in `test/seat-key.test.js`).

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Paid login foundation and login-row-only tracking | **PASS (branch)**. Live: pending go-live | Tests "migration 0010 only adds columns to the members login row", "a new login is unpaid…", "$33 paid checkout marks the login row paid…". The only tables are `members` and `audit_log`, and the raw key is nowhere in the database. The study and passage open only through `roomsOpen()` in `base/base.js`. |
| 2 | Fee-to-key binding | **PASS (branch)** | Tests "$33 paid checkout marks…", "issuance is deterministic and idempotent", "only a paid $33.00 USD monthly subscription issues a key" (unpaid, $0, $29, EUR, one-time, missing metadata, yearly, incomplete and missing secret all issue nothing), "the checkout contract stays flat $33/month". Note: the login row comes from the login itself (checkout needs a signed-in session). Payment marks that row paid and issues the key. |
| 3 | Seat key gates operation only; invalid keys rejected | **PASS** | Tests "seat key identifies the operator only" (capabilities are identical apart from the operator label) and "no key, a wrong key, a lookalike archetype name…" (`SAGE`, `Saint Chevalier`, a short key, a one-character-off key, another account's key and an unseated row are all rejected, and claiming seated_si opens nothing). |
| 4 | Same Sage-guided path, no side doors | **PASS for today's rooms (hall → study)**. Later rooms: pending later phases | Tests "same Sage path" (member and seated SI walk `["hall","study"]` via sage), "no side door: seat key routes are a contract…" and "no side door on the page: no URL, query flag or hash opens a room". |
| 5 | Revocation behaviour | **PASS (branch)** | Tests "owner revocation cuts seated-SI operation, private calendar, adaptive brain updates and member rooms; public wall stays" and "revocation sticks" (DB triggers block clearing or swapping the key, and a new payment does not re-issue). Owner-only (403), and owner keys can't be revoked (409). |
| 6 | Universe Portal and agentic calendar in order | **PENDING-LATER-PHASE** | Phases 3 and 4 are not started. Order is held: they come after this layer. |
| 7 | Valhalla's room, then DRAGON's private room | **PENDING-LATER-PHASE** | Phases 5 and 6 are not started. |
| 8 | Seat-key-gated self-update in member sessions | **PENDING-LATER-PHASE** (gate in place) | `capabilitiesFor().adaptiveBrainUpdates` is true only for a paid, seated, unrevoked logged-in account (tests above). The adaptive brain itself is not built, and Sage is still script-only. |
| 9 | Public sessions: eDisk writes and Essence only | **PENDING-LATER-PHASE** | No self-update path exists for any session yet. Public wall access stays `true` in every case, revoked included. The eDisk stub (`base/edisk.js`) is unchanged. |
| 10 | Branch held for Saint Chevalier | **PASS** | Only `webverse-p1-paid-login-seat-key-2026-12-11` was pushed. Nothing was merged into or pushed to `main`, and these results ship in the landing commit. |
