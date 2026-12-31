# AIKin members-only gate — go-live checklist

Local build, 2026-12-31. Branch `aikin-gate-local` off GitHub main `b4ac5ff`. **Nothing here has been pushed, merged, deployed or applied.**
Every step marked **TYPED YES** needs Saint Chevalier's typed yes first. Run Wrangler only as
`env -u CF_API_TOKEN -u CLOUDFLARE_API_TOKEN npx wrangler …` from `workers/ckw-auth`.

## What it does

1. **Apply** at `/gate/` (`/apply/` and `/join/` redirect there). A person must be logged in (Email, GitHub or Discord; the Email door is the first-time email capture), gives a contact email, answers the five questions and ticks consent. That creates a **pending** application (one open application per login).
2. **Owner approves.** `/owner/aikin/` (owner session only, same pattern as `/owner/penalties/`) lists applications with Approve / Decline. New applications can email `saint@cloverkingdom.net`, but only when `CKW_EMAIL_PROVIDER = "resend"` **and** `AIKIN_OWNER_NOTIFY = "on"` (both off by default; nothing is sent).
3. **Pay.** With `AIKIN_GATE = "on"`, `POST /auth/billing/checkout` opens **only** for an approved applicant. Everyone else gets `403 aikin_gate_required`, and the site sends them to `/gate/`. The price is the current rising price: start + step × admitted (it only goes down when the owner sets it). Each change is one row in the append-only `aikin_price_ledger` (date-time, event, price before/after, admitted count, member number, with no names, emails or member keys).
4. **Added by hand.** After payment the person sees "You're in. You'll be added to AIKin by hand." The owner adds them to the X group by hand. There's no auto-join and no link.

The five questions are word for word from the site's own apply form (`app.js` `applyFormFieldsHtml`). They're the official ones, not a draft:
1. Discord handle or how to reach you
2. What are you building or working on right now?
3. What is your relationship with AI and archetypes? How do you use them?
4. What does intelligence mean to you?
5. How did you find the Clover Kingdom?

## Config (wrangler.toml [vars], all PLACEHOLDER until agreed)

| Var | Value in this build | Meaning |
|---|---|---|
| `AIKIN_GATE` | `on` | Gate on for checkout. Unset = old behaviour. |
| `AIKIN_PRICE_START_CENTS` | `3300` | **PLACEHOLDER** start $33/month (used once, on first read, to seed the price). |
| `AIKIN_PRICE_STEP_CENTS` | `100` | **PLACEHOLDER** +$1 per admitted member. |
| `AIKIN_PRICE_CEILING_CENTS` | `""` | **PLACEHOLDER** no ceiling. |
| `AIKIN_PRICE_CONFIRMED` | `""` | Set to `1` once the numbers are agreed (the owner screen stops saying PLACEHOLDER). |
| `AIKIN_REAPPLY_DAYS` | (unset = 30) | A declined person can apply again after this many days. |
| `CKW_EMAIL_PROVIDER` / `AIKIN_OWNER_NOTIFY` | `dev_log` / `off` | Owner email switch. Both must be `resend` / `on` (plus `RESEND_API_KEY`) to send. |
| `STRIPE_AIKIN_PRODUCT_ID` (optional) | unset | Stripe Product for the inline price. Unset = the Product of the current Membership price (`STRIPE_PRICE_ID` or `price_1UgzW4Fk3QjSH3ekTmwqlaEs`). |

Once the start price is seeded, changing `AIKIN_PRICE_START_CENTS` no longer moves the live price. Use **Set price** on `/owner/aikin/` instead, which writes an `owner_set` ledger row.

## Stripe mechanics

- A rising price can't be a fixed Payment Link. Each approved checkout makes a Checkout Session with inline `price_data` (USD, monthly, `unit_amount` = current price) on the Membership Product. Each member keeps the price they joined at.
- The quote is written by the Worker into the session and subscription metadata (`aikin_gate`, `aikin_app`, `aikin_price_cents`, `member_key`). The webhook grants only when the amount equals that quote and the named application belongs to that member and is approved or admitted. A quote expires after 31 minutes.
- Admission (member number, +1 step, ledger row) happens on the first paid grant and is idempotent, so webhook retries, the subscription event and the success-page sync never raise the price twice.
- **The old direct Payment Link `https://buy.stripe.com/9B64gzddUbCo7Fo2B0bsc0c` must be deactivated.** It lets anyone pay with no Gate. The site no longer links to it (offers now point to `/gate/`).
- The existing webhook endpoint (`https://auth.cloverkingdom.net/auth/billing/webhook`) and its events stay as they are.
- If the owner declines someone who already has an open quote and they pay within those 31 minutes, the grant is refused (`wrong_price`), so refund them in Stripe.

## Blockers before go-live

1. **`STRIPE_SECRET_KEY_LIVE` is expired.** Live checkout can't open until a new live secret key is made in the Stripe Dashboard (Developers → API keys) and set on the Worker. Until then checkout answers `missing_stripe_key`, and the Gate shows "Checkout isn't open yet."
2. **The price numbers are placeholders** (start $33, +$1, no ceiling). Agree them, or accept them.
3. **X login** (optional for the gate): see below.

## X login finding

`GET https://auth.cloverkingdom.net/auth/x` returns `/base/?login=x_unavailable` because the Worker has **no `X_CLIENT_ID`** (`xLogin` in `index.js` checks it first and audits `login_x_not_configured`). Nothing else is broken. This build hides the X button unless `GET /api/login-providers` reports `x: true`, and a stray `?login=x_unavailable` now shows "X login isn't available yet. Log in with Email, GitHub or Discord."
To turn X login on, the owner needs to provide, from the X Developer Portal (an app with **OAuth 2.0** user authentication, type **Web App / confidential client**):
- Callback URI: `https://auth.cloverkingdom.net/auth/x/callback`
- Website: `https://cloverkingdom.net`
- Scopes used: `users.read tweet.read`
- Then set the secrets: `X_CLIENT_ID` and `X_CLIENT_SECRET` (`env -u CF_API_TOKEN -u CLOUDFLARE_API_TOKEN npx wrangler secret put X_CLIENT_ID`, same for `X_CLIENT_SECRET`). Optional: `OWNER_X_IDS` = the owner's numeric X user id, so the owner's X login counts as owner.

## Deploy steps (in this order; each needs a TYPED YES)

Order matters: the Worker goes first, so the Join button is gated before the new static pages appear.

0. **TYPED YES** Record the current live version for rollback:
   `env -u CF_API_TOKEN -u CLOUDFLARE_API_TOKEN npx wrangler deployments list`
   (Previous recorded rollback id in GO_LIVE.md: `600a898e-ffef-4ebe-9fc7-a107786d428a`, which is old. Use the newest from the list.)
   This deploys everything in main's `workers/ckw-auth` plus this branch, so confirm the live Worker already runs main's code (the live `/auth/x` route says it does).
1. **TYPED YES** Roll the Stripe live key, then:
   `env -u CF_API_TOKEN -u CLOUDFLARE_API_TOKEN npx wrangler secret put STRIPE_SECRET_KEY_LIVE`
2. **TYPED YES** Apply **only** migration 0039 (never a plain apply-all: 0029–0031 and 0035–0036 are live but unrecorded):
   `env -u CF_API_TOKEN -u CLOUDFLARE_API_TOKEN npx wrangler d1 execute ckw-members --remote --file=migrations/0039_aikin_gate.sql`
   Check it:
   `env -u CF_API_TOKEN -u CLOUDFLARE_API_TOKEN npx wrangler d1 execute ckw-members --remote --command "SELECT name FROM sqlite_master WHERE name LIKE 'aikin_%'"`
   (You should see 3 tables, 4 indexes and 2 triggers. 0039 is additive and idempotent: `IF NOT EXISTS` everywhere.)
3. **TYPED YES** Deploy the Worker (dry run first, which is safe and needs no login):
   `env -u CF_API_TOKEN -u CLOUDFLARE_API_TOKEN npx wrangler deploy --dry-run --outdir /tmp/ckw-dry`
   `env -u CF_API_TOKEN -u CLOUDFLARE_API_TOKEN npx wrangler deploy`
4. **TYPED YES** Publish the static site (GitHub Pages serves main): push branch `aikin-gate-local` and merge it into main (PR or fast-forward). This ships `/gate/`, `/apply/`, `/join/`, `/owner/aikin/`, `llms.txt`, `base/base.js` (Join → Gate, AIKin success line, X button hidden), offers → Gate, sitemap.
   Note: branch `www-member-checkout-local` also adds migration `0038` and edits `wrangler.toml`, and merging both needs a hand merge of `wrangler.toml`.
5. **TYPED YES** In Stripe, deactivate the Payment Link `https://buy.stripe.com/9B64gzddUbCo7Fo2B0bsc0c`.
6. **TYPED YES** (optional) Owner email: set `CKW_EMAIL_PROVIDER = "resend"` and `AIKIN_OWNER_NOTIFY = "on"` in `wrangler.toml`, then redeploy (step 3). This sends real email to `saint@cloverkingdom.net`.

## Smoke test after deploy (read-only, or the owner's own account)

- `curl -s https://auth.cloverkingdom.net/api/aikin/gate` → `{"ok":true,"gateOn":true,"priceCents":3300,…}`
- `curl -s https://auth.cloverkingdom.net/api/login-providers` → `"x":false` (until X secrets are set)
- `https://cloverkingdom.net/gate/`, `/apply/` and `/join/` all land on the Gate. `https://cloverkingdom.net/llms.txt` shows the new "How to join".
- A logged-in non-approved account pressing Become a member → Join is sent to `/gate/`.
- The owner opens `/owner/aikin/`, sees the price $33/month, admitted 0 and gate ON, plus the ledger `init` row.

## Rollback

- Worker: `env -u CF_API_TOKEN -u CLOUDFLARE_API_TOKEN npx wrangler rollback <version-id from step 0>`. Or set `AIKIN_GATE = ""` and redeploy to switch the gate off without removing code.
- Static: revert the merge commit on main.
- 0039's tables can stay. They're unused when the gate is off. Never drop the ledger.

## Tests (local, 2026-12-31)

- `cd workers/ckw-auth && node --test test/*.test.js`: 564 pass, 0 fail (552 existing + 12 new in `test/aikin-gate-2026-12-31.test.js`)
- `node --test test/*.test.js test/*.test.mjs` (repo root): 416 pass, 0 fail. 3 offers tests were updated: the membership offer now points to `/gate/`, not the direct Payment Link.
- `wrangler deploy --dry-run`: the bundle builds (559.72 KiB).


## Pay with USDC on Base (second door, local build 2026-12-31, schema 0040)

Stripe stays the main register. Next to the Stripe button, an approved applicant sees **Pay with USDC on Base**: the Safe address as text with a Copy button and a QR code (drawn in the browser by the vendored `gate/vendor/qrcode-generator-2.0.4.js`, MIT, no outside calls), the exact USDC amount for that seat, the warning "Send USDC on the Base network only. Other networks or tokens can be lost.", and the official USDC on Base contract for checking: `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` (from Circle, https://developers.circle.com/stablecoins/usdc-contract-addresses, checked 2026-12-31).

After sending, the applicant pastes the transaction hash. It is saved against their application (`aikin_usdc_payments`) with a BaseScan link (`https://basescan.org/tx/<hash>`). The seat price is locked on the first report, like a Stripe quote. One hash can only be used once. `/owner/aikin/` shows each report with its BaseScan link and **Confirm USDC payment (mark paid)** / **Reject**. Confirm runs the same admission as a paid Stripe checkout (member number, price up one step, ledger row). Nothing is checked on-chain automatically in v1.

**Later step:** automatic on-chain verification (read the Base transaction receipt, check it is a USDC transfer from the official contract to the Safe for at least the seat amount, then admit). Until then every USDC payment is checked by hand.

| Var | Value in this build | Meaning |
|---|---|---|
| `AIKIN_SAFE_ADDRESS` | `0xSAFE_ADDRESS_PENDING` | **PLACEHOLDER.** The Safe that receives USDC. While it is not a real `0x` + 40 hex address, the USDC option shows "coming soon" and reports are refused. |

Routes: `POST /api/aikin/usdc-tx` (approved applicant, signed in), `POST /api/owner/aikin/usdc` (owner: `{ id, decision: "confirm" | "reject" }`). `GET /api/aikin/gate` adds `usdc` for an approved applicant only. If 0040 is not applied yet, the gate still works and reports answer 503.

### USDC steps (each needs a TYPED YES; nothing here has been done)

1. **Set the Safe address.** Put the real Safe address in `wrangler.toml`: `AIKIN_SAFE_ADDRESS = "0x…"`. Check it character by character against the Safe itself, and that the Safe is on **Base**. Do this before the Worker deploy (step 3 above), or redeploy after.
2. **TYPED YES** Apply **only** migration 0040, after 0039 (never a plain apply-all):
   `env -u CF_API_TOKEN -u CLOUDFLARE_API_TOKEN npx wrangler d1 execute ckw-members --remote --file=migrations/0040_aikin_usdc_payments.sql`
   Check it: `env -u CF_API_TOKEN -u CLOUDFLARE_API_TOKEN npx wrangler d1 execute ckw-members --remote --command "SELECT name FROM sqlite_master WHERE name LIKE 'aikin_usdc%'"` (1 table, 1 index).
3. Deploy the Worker and publish the static site as in the deploy steps above (the static site now also ships `gate/vendor/`).
4. **Test a $1 USDC payment.** Use a test application approved on `/owner/aikin/`. For the test, set the price to $1 with **Set price** on `/owner/aikin/` (or use a seat quoted at $1). On `/gate/`, open **Pay with USDC on Base**, scan the QR or copy the address, and send **1 USDC on Base** to the Safe. Paste the transaction hash. On `/owner/aikin/`, open the BaseScan link, check it is USDC (contract `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`) to the Safe for the right amount, then press **Confirm USDC payment (mark paid)**. The application shows admitted with a member number, and the ledger gets an `admitted` row. Set the price back afterwards if it was changed for the test.
5. Rollback for USDC only: set `AIKIN_SAFE_ADDRESS = "0xSAFE_ADDRESS_PENDING"` and redeploy. The option goes back to "coming soon". 0040's table can stay.
