# Solana USDC payment module

The Kingdom's own payment rail. A person pays USDC on Solana straight from their own wallet to the recipient's wallet. No company sits in the middle. Card checkout stays as the fallback.

## How it works

1. `POST /api/pay/solana/start` (signed in) creates a checkout with a fresh random one-time reference and returns a Solana Pay transfer request:
   `solana:<recipient>?amount=33&spl-token=<USDC mint>&reference=<reference>&label=...&message=...`
2. The person opens that link in their own wallet and approves the payment there.
3. `POST /api/pay/solana/confirm` (signed in, same member) looks the reference up on-chain with `getSignaturesForAddress`, then reads each transaction with `getTransaction` at `finalized` commitment.
4. The Member seat is granted only if the transaction is finalized, succeeded, carries the reference, and moved at least the price of the exact USDC mint into a token account owned by the configured recipient, and that transaction signature was never used before.
5. Confirming again returns the same result and never grants twice. Any RPC or database error refuses (fail closed). An expired request (30 minutes) refuses.

Each confirmed sale writes one row to `solana_sales_log` (date, amount, member ID) so sales tax can be filed. Records are keyed by member ID, never by email.

## Settings (Worker vars only)

| Var | Meaning |
|---|---|
| `KINGDOM_WALLET_ADDRESS` | Recipient wallet **public** address. Ships as a placeholder; while it is the placeholder the routes answer 503 and nothing can be paid. |
| `SOLANA_CLUSTER` | `devnet` (default) or `mainnet-beta`. |
| `SOLANA_RPC_URL` | Solana JSON-RPC endpoint. Defaults to the public devnet endpoint. |
| `USDC_MINT` | Devnet USDC `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU` by default. Mainnet USDC is `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`. |
| `MEMBER_PRICE_USDC` | Price in USDC, default `33`. |

No private key or seed is ever needed or stored. The Worker only reads the public address and reads the chain.

Database: apply `workers/ckw-auth/migrations/0038_solana_usdc_checkouts.sql` to the Worker's D1 database before deploying.

## Use it with your own wallet

A member can run the same module for their own sales, pointed at their own wallet:

1. Copy `workers/ckw-auth/solana-pay.js` and the migration into your own Worker.
2. Set `KINGDOM_WALLET_ADDRESS` to **your own** wallet's public address.
3. Set `MEMBER_PRICE_USDC` to your price, and the cluster, RPC and mint for the network you use.
4. Add the front-end helper below to your page.

Payments go straight from the buyer to your wallet. The Kingdom never holds anyone else's funds, and never needs your keys.

## Front-end helper

`base/solana-pay-client.js` exports `mountSolanaPay(container, options)`. It draws a "Pay with USDC (Solana)" button, the payment link, and an "I've paid" button inside the container you pass in. It assumes nothing else about the page.

```js
import { mountSolanaPay } from "/base/solana-pay-client.js";
mountSolanaPay(document.getElementById("my-pay-slot"), { onPaid: () => refreshMyView() });
```

## Room use

A room's guide, such as the guide in the Vault (DRAGON's room), only explains the payment and shows the request. The person signs in their own wallet. The guide never holds keys, never signs, and never marks a payment paid. Only the Worker's on-chain confirm grants a seat.

## Limits

- One payment buys one month. The seat is recorded with a period end 31 days out, but nothing turns it off automatically yet; renewal and expiry are a later step.
- QR codes are not drawn; the link and its text are shown.
