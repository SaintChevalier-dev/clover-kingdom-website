# Offers and paid template gating

This note explains how the public offer list, Stripe checkout, and paid Grok Bot archetype templates work. It is written for people who will change the code later. Nothing here is a secret, a private path, or a delivery URL.

The public storefront is `/offers/`. The Worker routes live on `auth.cloverkingdom.net`. The frontend registry is `base/kingdom-offers.js`. The Worker registry is `workers/ckw-auth/offers.js`. Those two lists must stay the same.

Migration `0022` stays reserved for catalogue kits. Paid offer tables are in `workers/ckw-auth/migrations/0023_paid_offer_entitlements.sql`.

## What is for sale

Seven live Scroll doors stay exactly as they are today:

1. SME Pack 1: Human Psyche — $33 one-time — `https://buy.stripe.com/7sY14nddUfSE9Nw7Vkbsc06`
2. Book: My AI and I Against the World — $33 one-time — `https://buy.stripe.com/14A8wP5LsfSEgbU5Ncbsc0b`
3. Spark: First Job Bot — $27 one-time — `https://buy.stripe.com/14A14n0r835S3p86Rgbsc07`
4. Guided Job Bot Setup — $97 one-time — `https://buy.stripe.com/14AfZh8XE6i4bVEfnMbsc08`
5. Tek Tribe Done-for-you — $297 one-time — `https://buy.stripe.com/fZu8wP3Dk5e00cWejIbsc09`
6. Tek Tribe Roster — $897 one-time — `https://buy.stripe.com/7sY8wP2zgdKwf7Qa3sbsc0a`
7. Clover Kingdom Membership — $33/month to start, by application only (AIKin gate, 2026-12-31) — `https://cloverkingdom.net/gate/` (the old direct Payment Link must be deactivated in Stripe so nobody skips the Gate), and also `POST /auth/billing/checkout`

Four Grok Bot archetype templates are staged, not live:

- `grok_bot_template_sage`
- `grok_bot_template_knight`
- `grok_bot_template_painter`
- `grok_bot_template_roster`

Each template has `freeAccess: false`. The public list shows no invented price and no buy link. Checkout stays closed until the matching Worker env var is set:

- `OFFER_PRICE_GROK_BOT_TEMPLATE_SAGE_LIVE`
- `OFFER_PRICE_GROK_BOT_TEMPLATE_KNIGHT_LIVE`
- `OFFER_PRICE_GROK_BOT_TEMPLATE_PAINTER_LIVE`
- `OFFER_PRICE_GROK_BOT_TEMPLATE_ROSTER_LIVE`

Each of those values is a Stripe Price id. Until it is set, `POST /api/offers/:offerId/checkout` answers `503 offer_not_live`.

## Public read

`GET /api/offers` returns public metadata and live status for every offer. A signed-in member also gets `owned` on each offer. Guests see the same list without `owned`. Delivery URLs never appear on this route.

## Core equations

Sage shows an inline offer only when all three parts are true:

```
OfferShownInSage(offer, dismissedIds, ownedIds) =
  (offer.state == "live")
  AND (offer.id not in dismissedIds)
  AND (offer.id not in ownedIds)
```

`dismissedIds` come from the 24-hour "Not interested" store in `base/sage-offer-dismiss.js`. The button still says only "Not interested".

The Webverse page (`/`) lists the same 11 offers under a visible Offers plaque. The 3D hall is a fixed full-screen layer, so that plaque sits above the yard. Live Scroll doors keep their Stripe Payment Links. Templates stay Paid / Gated / Not open yet and link to `/offers/`. `#doors` opens the plaque.

```
OfferShownInWebverse(offer) =
  (offer.kind != "grok_bot_template" AND offer.state == "live" AND offer.buyUrl is the known Stripe door)
  OR (offer.kind == "grok_bot_template" AND offer.freeAccess == false AND offer.gated == true)
```

A staged template is never a Sage buy chip. Sage may still name it:

```
TemplateShownInSage(offer, dismissedIds, ownedIds) =
  (offer.kind == "grok_bot_template")
  AND (offer.id not in dismissedIds)
  AND (offer.id not in ownedIds)
```

Sage fills those chips from the live Sage `offers[]` list when it is present. If that list is empty and the visitor asked about offers, prices, or templates, Sage uses the unified catalog instead. A paid Member is not shown the membership buy chip again.

A person may open a paid template only when they are not revoked, and they either paid or are the owner:

```
TemplateAccess(user, item) =
  (NOT Revoked(user))
  AND (PaidOrder(user, item) OR OwnerOverride(user))
```

`PaidOrder` looks across the member alias group in `offer_entitlements` for a row with `status = paid`. A ban or revoke always beats a paid row. `OwnerOverride` is true only for an owner key.

Checkout for a staged template is allowed only when every gate is true:

```
CheckoutAllowed(user, offer) =
  SignedIn(user)
  AND NOT Revoked(user)
  AND (offer.billing == "checkout_session")
  AND PriceLive(offer)
  AND NOT TemplateAccess(user, offer)
  AND (OfferCheckoutCount(user, 1 hour) < 6)
```

`PriceLive(offer)` is true only when that offer's live price env var holds a Stripe Price id. The hourly cap is 5 sessions, which is fewer than 6. If the cap cannot be read, checkout fails closed.

A live price turns a staged template live:

```
offer.state = PriceLive(offer) ? "live" : "staged"    // templates only
```

The seven Scroll doors stay `live` because their Payment Links are already open.

## Checkout and webhook fulfillment

`POST /api/offers/:offerId/checkout` opens a one-time Stripe Checkout Session (`mode: "payment"`). The session metadata carries `member_key` and `offer_id`. Membership checkout is unchanged and still uses `POST /auth/billing/checkout` with `mode: "subscription"`.

When Stripe sends `checkout.session.completed` with `mode === "payment"`, `payment_status === "paid"`, and `metadata.offer_id`, the Worker writes one `paid` row. `stripe_session_id` is unique, so a replay does not grant twice.

A full `charge.refunded` or a `charge.dispute.created` / `dispute.created` looks up `stripe_payment_intent_id`. A match flips the row to `refunded` or `disputed` and access ends at once. A matched offer refund does not also cancel membership. A membership refund still follows the existing membership revoke path.

## Delivery vault

`offer_delivery_vault` holds the post-purchase delivery fields. Public git never stores those values. The owner writes them with `POST /api/owner/offers/delivery`.

`GET /api/offers/entitlements/:offerId/delivery` returns the vaulted delivery fields only when `TemplateAccess == true`. Anyone else gets `403`. A signed-out caller gets `401`.

## Tables

`offer_entitlements`: `id`, `member_key`, `offer_id`, `status` (`paid` | `refunded` | `disputed`), `stripe_session_id` (unique), `stripe_payment_intent_id`, `amount_cents`, `currency`, `created_at`, `updated_at`.

`offer_delivery_vault`: `offer_id` (primary key), `share_url`, `setup_notes`, `updated_by`, `updated_at`.

Both tables use `CREATE TABLE IF NOT EXISTS`, so the migration can be applied more than once.

## What this change does not do

It does not apply the migration or deploy the Worker. It does not invent template prices. It does not put delivery URLs in the public site. It does not change the seven live Stripe Payment Links.

The `/offers/` page allows Cloudflare Web Analytics by keeping the existing Insights hosts and adding `'self'` to `connect-src`, which is what `/cdn-cgi/rum` needs. The favicon is the same `/images/crest.svg` icon the Webverse and `/sage/` already use.
