# The Vault door

The Vault is DRAGON's room (`/dragon/`). It holds the ESS bank. It has the highest security.

## The rules

1. Each person who enters gets their own private session.
2. Nobody can invite or bring in other members.
3. Anything else that tries to enter is refused and flagged.
4. While a member has a flag that the owner has not cleared, their Vault stays shut.
5. If any check fails or the database cannot be read, the door stays shut.

## How it works

The `/dragon/` page is a static page. Its data comes from the login service. Before the page shows the room, it asks the login service to enter the Vault:

- `POST /api/vault/enter`: opens this login session's own Vault session. The room opens only when the answer is ok.
- `POST /api/vault/leave`: closes this login session's Vault session. The page sends this when it closes.
- `GET /api/vault/state`: says if this login session is inside the Vault.

The page also marks its data reads (`/api/ess/me`, `/api/cards/me`, `/api/calendar/posts`, `/api/offers`) with the header `X-CKW-Room: vault`. A marked read is answered only when this login session holds the active Vault session. The same routes used from other pages work as before.

A Vault session is tied to one signed-in login session. It stops being active when the member leaves, when it is closed by a refusal, or when it is not used for 30 minutes.

## What gets refused and flagged

Each of these gets a 403 answer, closes the member's active Vault session, and adds one row to the flag log:

- a second login session of the same member tries to enter while the first is inside (`second_session`)
- a request asks for another member's Vault records (`cross_member`)
- the seat key or login session is revoked (`seat_revoked`), expired (`seat_expired`) or missing (`seat_missing`)
- any invite, share or visit try (`invite_attempt`)

## The flag log

The flag log is the table `vault_flags`. It is append-only: rows are never changed or removed. Each row holds only the time, the member id, a reason code and the request path. It holds no money amounts, no emails and no IP addresses.

Each row is chained to the one before it: its hash is SHA-256 of the previous row's hash plus its own content. If a row is edited, removed or moved, the chain check fails, and every Vault stays shut.

A clear is a new row that points to the flag it clears. So clearing never changes an old row.

Owner-only routes (the same owner check the login service already uses):

- `GET /api/vault/flags`: the flag log and the chain check.
- `POST /api/vault/flags/:id/clear`: clears one flag.

## Invites

The setting `VAULT_INVITES_ENABLED` in `wrangler.toml` is `"false"`. Invites are not built. While it is false, every invite, share or visit try is refused and flagged.

## Money and seats

Nothing in the Vault routes moves money or grants seats. They only read the login session and write the Vault session table and the flag log.

## Setup

Apply migration `0041_vault_door.sql` before the new Worker code goes live. Until the tables exist, the Vault door refuses every entry. The migration number may need to change at merge, because other branches already use 0038, 0039 and 0040.
