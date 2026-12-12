# Webverse Phase 1 ready on main (branch `webverse-p1-ready-on-main-2026-12-12`)

Date: 2026-12-12 (America/Chicago). One branch standing on `main` 35c70e3 that holds the `$33` Stripe paid membership login, seat-key issuance, the WASD pop-up removal + view-only Controls under Essence Tracks, and Knight's three Phase 1 fixes. **Not merged, not deployed, no migration applied, no secret set, Stripe link untouched.**

## What is on this branch

1. `main` 35c70e3 (Sage gauntlets v2, 1x-4x movement speed slider, Connections lights, walk.js, intel feed): kept as is.
2. Merge of `stripe-membership-move1-2026-11-29` (e5b9fa3; same workers/ tree Knight tested as d2b815a): `billing.js`, `revoke.js`, `revoke-state.js`, `owner-keys.js`, `index.js`, migrations 0006-0009, 175 worker tests, terms page, Become a member / Manage membership buttons and the membership screen.
   - Conflicts resolved: main's top-bar **Log in** and Essence Tracks menu stay; move1's Become a member / Manage membership buttons and membership screen are added; the Terms link moves into the Essence Tracks menu next to Privacy (main keeps its footer empty). base.css keeps main's speed slider and adds move1's door note, loading veil and membership screen styles.
3. Merge of `webverse-p1-paid-login-seat-key-2026-12-11` (db20159 + e0955db): `workers/ckw-auth/seat-key.js`, migration 0010, `base/seat-key.js`, the seat key build-order docs, WASD hint removed, Controls list under the speed slider.
4. Knight's fixes (this doc). Asset versions: base.css v35, base.js v49, walk.css v3, walk.js v5, essence-drop.js v26, seat-key.js v1.

## Knight's three fixes

1. **Ban label.** `seat-key.js` `resolveOperator` reads the login row first and answers `operator: "none", reason: "banned"` for a blocked row, with or without a key (it used to say `seated_si` with a valid key). `capabilitiesFor` returns `banned: true`, operator `none` and every member capability off (public wall stays). `meSeatKeyFields` carries `banned`; `revealSeatKey` answers 403 `banned`.
2. **Ban and seat-key revocation beat paid.** `index.js` `groupSeatKeyRevoked` (own row + every linked alias, same reach as the E1 ban check; owner keys exempt) is checked in `sessionMember`, `sagePassHolder`, `mayIssueSession` (every login door) and `libraryAccess`. A revoked seat key on a paid, billing-active member now turns `/api/me`, `/api/sage-pass`, `/api/library-access`, `/api/feed`, `/api/roundtable`, `/api/quests`, `/api/essence` and `/api/seat-key` from 200 to 401; a minted sage-pass stops verifying (`seat_key_revoked`); no new session is issued.
   - Seat key routes are mounted: `GET /api/seat-key` (paid member's own key, `Cache-Control: no-store`), `POST /api/seat-key/operator`, `POST /api/owner/seat-key/revoke` (owner only; refuses owner keys and keys linked to an owner key, 409).
   - One owner action: `POST /api/owner/membership/revoke` with `revokeSeatKey: true` also burns the seat key in the same call. A plain conduct revoke stays reversible (move1 rule); a burned seat key never comes back (migration 0010 trigger), so unrevoke restores nothing for that account. Refund/dispute revokes never touch the key. **Jacob's call:** whether every conduct revoke should burn the key by default.
   - The `$33` grant (`fulfillCheckoutSession`, used by the webhook and the success-page sync) issues the seat key on the login row; subscription/invoice events keep `members.paid` in step with the tracked billing row (a canceled BR14 duplicate never turns paid off). Billing stays the money truth: a missing `SEAT_KEY_SECRET` or unapplied migration 0010 is logged, never fails the grant; a transient login-row read failure makes Stripe retry.
   - `/api/me` adds `paid`, `banned`, `seatKey {issued, revoked}`, `operator`, `capabilities` only when `PAID_LOGIN_GATE=on` (gate 3), so the page keeps today's behaviour until then. Never the key or its hash.
   - Migration 0010 not applied = "no such column" = no seat key data (sessions keep working). Any other seat key read error is a retryable 503, never "not revoked".
3. **Every test counted.** Worker tests run from `workers/ckw-auth` (`npm test`): 175 move1 tests + 15 new in `test/knight-seat-key-wiring.test.js`. The fake D1 (`test/support/auth-db.js`) now applies the seat key writes. Root tests (`node --test test/*.test.js` from the repo root) cover the page and the seat-key module on real SQLite.

## Test results (local, 2026-12-12)

- Root: `node --test test/*.test.js` → 52 tests, 52 pass, 0 fail, 0 skipped.
- Worker: `cd workers/ckw-auth && npm test` → 190 tests, 190 pass, 0 fail, 0 skipped.
- Knight's 75-case harness (`/workspace/ksa6-move1/knight-tests/cases-db20159.mjs`, KT_W = this branch's `workers/ckw-auth`, strict, no overlay): 65 pass, 1 fail, 8 partial, 1 blocked = 75, 0 missing (db20159 alone was 0 of 75 runnable).
  - Fail **SG7**: the Sage worker's output filter (`ck-sage-live`, GCKI repo, not this repo) lets `sk_live_`/`whsec_` shapes through on the copy the harness loads. The fix (`SECRET_SHAPES` in LEAK_RE) already exists on GCKI `sage-d2-fix` f023a31 / `sage-security-p0-2026-12-11`; it lands with that Sage worker branch, not here.
  - Partial SP15, SG1-SG5, SG8, SG9: server half passes; the model-reply half needs Workers AI on a preview Sage Worker, SP15 needs a real browser on a preview site host.
  - Blocked **PF2**: needs the remote `ckw-auth-preview` Worker with Stripe test secrets and a wrangler login.

## Login doors → `$33` Stripe → seat key

All three doors write the same `members` login row (`discord_id` column: Discord id, `gh:<id>`, `em:<sha256 email>`), resolve linked aliases to one canonical member, and issue the same session cookie. Checkout needs a signed-in session (SL9), so the order is always: log in through any door → Become a member → Join for `$33/month` → Stripe Checkout → webhook / success sync grants billing and issues the seat key on that row.

| Door | Worker routes | Live today (read-only GET check 2026-12-12) | Needs before go-live |
|---|---|---|---|
| Email (magic link) | `POST /auth/email`, `GET/POST /auth/email/verify` | Route on live worker; not exercised (it would send mail) | `RESEND_API_KEY` listed as an existing secret; confirm one real link after deploy |
| GitHub OAuth | `GET /auth/github`, `/auth/github/callback` (PKCE) | **Live**: redirects to GitHub OAuth (client id set) | Nothing new |
| Discord OAuth | `GET /auth/login`, `/auth/callback` | **Live**: redirects to Discord OAuth (identify + guilds.members.read) | Nothing new. Note: this door only admits members of the Clover Kingdom Discord (`not_member` otherwise) |

Not wired anywhere (live answers 404, so not a regression): the Connections panel's `/auth/link/github`, `/auth/link/discord`, `/auth/link/email` and the `doors` field on `/api/me`.

Still needed for the `$33` → seat key path to work live: Stripe test secrets for the test loop (`STRIPE_SECRET_KEY_TEST`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID_TEST`), then live (`STRIPE_SECRET_KEY_LIVE`, live webhook secret, `STRIPE_LIVE_CHARGES=1`); new secret `SEAT_KEY_SECRET` (32+ chars); D1 migrations 0006, 0007, 0008, 0009, 0010 in order on production `ckw-members` (preview first). See `workers/ckw-auth/GO_LIVE.md`.

## Four gates (each needs Jacob's typed yes, in order)

1. **Merge** `webverse-p1-ready-on-main-2026-12-12` into `main` (site files go live on the next Pages build).
2. **Deploy the auth Worker** `ckw-auth` (after migrations 0006-0010 on preview then production, and `SEAT_KEY_SECRET` set). Rollback version in GO_LIVE.md.
3. **Flip the paid login flag**: `PAID_LOGIN_GATE=on` (member routes re-check paid per request; `/api/me` starts sending seat key fields).
4. **Reactivate the `$33` Stripe Payment Link / live checkout** (off since Dec 3): live secrets + `STRIPE_LIVE_CHARGES=1` after the test loop passes.
