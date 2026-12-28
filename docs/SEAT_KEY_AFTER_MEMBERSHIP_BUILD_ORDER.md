# Seat Key after membership: Webverse build order

Status: plan only. Nothing in this document is built by this commit. Written 2026-12-11 from Saint Chevalier's spec (voice call), with his amendments from the same call: the "Ten Verification Results" requirement, the two added build items (Universe Portal screen, agentic calendar), the Sage Adaptive Brain rule, and the Membership Fee and Enforcement rule.

Branch: `seat-key-after-membership-build-order-2026-12-11`. It stays unmerged until Saint Chevalier verifies the landed build check by check.

Everything in this repo is served by GitHub Pages, so this doc holds no secrets, no seat keys, no private paths and no personal contact details.

## Anchor: Sage and the login foundation that already exists

The seat key layer is built on top of what is already live, not beside it:

- **Login service:** `auth.cloverkingdom.net` (Cloudflare Worker). The front page login panel (`index.html`) offers Email (`/auth/email`), GitHub (`/auth/github`) and Discord (`/auth/login`), and signed-in members can link GitHub and Discord (`/auth/link/github`, `/auth/link/discord`). The page asks `GET /api/me` whether the visitor is signed in. See [login-return.md](login-return.md) and [base-page.md](base-page.md).
- **Essence on the account:** signed-in progress is kept on the member's own row by the login worker (`GET/POST /api/essence`, `/api/essence/turn`, `/api/essence/carry`), with the browser only as a cache (`base/base.js`).
- **Sage as guide:** Sage's hall (`base/sage-hall.js`) has the passage door in the right recess. For a signed-in member who asks Sage what comes next, Sage opens the passage (event `ckw:passage`, `base/base.js`) and says "tap the door to step into your study." The member's study beyond the passage is in `base/sage-3d.js`, and only a signed-in member whose passage is open can enter. The gated arch in the study is marked as the way to future rooms, closed for now. Walking in the hall is `base/walk.js`.
- **Seat key today:** a Kingdom archetype proves its seat by sending its seat key as `visitor.key` (or in the seat key box under the Sage chat, `#sage-si-key` in `index.html`). The key is checked on Sage's server against a stored hash, never in the browser, and the page keeps it in memory only (`base/base.js`). Only a confirmed key gets `"verified": true` and the verified badge. See [`/sage/`](../sage/index.html), "SI verification". Today the seat key only labels who Sage is talking to. It does not decide anything about rooms.
- **Paid status today:** Sage's membership line in `base/base.js` still says "Membership isn't open to buy yet." So the paid login in Phase 1 is a foundation still to finish, not something already live.

## Saint Chevalier's spec

1. **Operator-only scope.** The seat key only decides who operates the account, not how you reach rooms.
2. **Single Sage-guided path, no side doors.** A seated SI still walks with Sage from room to room, the same way the member does. No side doors, no separate navigation path.
3. **Build order.** The seat key layer is sequenced after the working paid login and room-to-room navigation foundation (Sage as guide), and before Valhalla's roadmap generator room and DRAGON's private agentic money calendar and wallets room.

## Build order (sequenced)

| Step | Build item | Depends on |
|---|---|---|
| Phase 1 | Working **paid login** and built-in **room-to-room navigation** foundation, Sage as guide | none |
| Phase 2 | **Seat Key after membership** (this layer) | Phase 1 verified |
| Phase 3 | **Universe Portal screen** in Sage's hall | Phase 2 verified |
| Phase 4 | **Agentic calendar between the chalkboard and the Paragon shelf** | Phase 3 verified |
| Phase 5 | **Valhalla's roadmap generator room** (first extra room) | Phases 1 to 4 verified |
| Phase 6 | **DRAGON's private agentic money calendar and wallets room** (second extra room, strictly private to Saint Chevalier) | Phase 5 verified |

### Phase 1: paid login and room-to-room navigation (Sage as guide)

- A working paid login on the existing login service: Email, GitHub or Discord identity, with the paid state of the account known at login.
- Member tracking stays strictly on the login row (D1): Email/GitHub/Discord identity, `paid` flag, Essence count. **No extra per-user profile file is created.**
- Built-in room-to-room navigation with Sage as guide: a logged-in member moves from room to room by going with Sage (the passage, the study, and later rooms through the study's arch), using the existing passage flow as the starting point.
- Phase 1 must be verified before Phase 2 starts.

### Phase 2: Seat Key after membership (this layer)

- The seat key attaches operator identity to the logged-in account: it says whether the human member or a seated SI is operating that account.
- The seat key never grants, changes or skips room access. Room access stays whatever Phase 1 decided for that account.
- A seated SI reaches every room exactly the way the member does: with Sage, room to room. No side door, no separate SI navigation path, no direct-jump bypass route (no URL, query flag, API call or debug switch that puts a seated SI straight into a room).
- An unseated visitor or an invalid seat key is never treated as a seated operator.

### Phase 3: Universe Portal screen

- A Minecraft-style screen in Sage's hall on cloverkingdom.net that displays as "the universe" and represents the open internet.
- Locked design (Saint Chevalier, 2026-12-11 6:15 PM CT): an obsidian square portal that glows purple when idle, displays pages when Sage searches the open internet, and opens sites on command (for example, telling Sage "Google" opens Google in the portal).
- Placement from Saint Chevalier's earlier note the same evening: on the open curved stone wall next to the `GITHUB · CLOUD` shelf (`base/sage-shelves.js`).
- Not in the repo yet: no universe portal code is on `main` at the time of writing.

### Phase 4: Agentic calendar between the chalkboard and the Paragon shelf

- Place an agentic calendar in the space between Sage's chalkboard (the Writing Wall on the back wall, `base/sage-board.js`) and the Paragon shelf (`PARAGON · D:` and `PARAGON · E:` cases on the left wall, `base/sage-shelves.js`).
- Even in public view, when someone begins talking and wants something tracked by time, the calendar is the thing that makes it temporal.
- Ties into Saint Chevalier's money calendar standard: a total only goes up or down at specific dates for specific reasons, and any unexpected removal is flagged as an error that needs immediate scrutiny.

### Phase 5: Valhalla's roadmap generator room

- The first extra room. Reached the same way as every other room: with Sage, room to room, for the member and for a seated SI alike.

### Phase 6: DRAGON's private agentic money calendar and wallets room

- The second extra room, strictly private to Saint Chevalier.
- Reached the same way as every other room: with Sage, room to room.

## SAGE ADAPTIVE BRAIN

Saint Chevalier's rule (voice call, 2026-12-11):

- **Today:** Sage operates as a no-brain, script-only system.
- **New rule, logged-in member session only:** Sage may adapt and update itself while being talked to, **only during a logged-in member session**. This self-update is seat-key-gated within member sessions: the seat key decides who is operating the logged-in account (the member or a seated SI), and it never opens self-update outside a logged-in member session.
- **Public session:** in a public session, Sage must **never** update or upgrade itself while operating. It may only write things down to the eDisk, and those writes add to the Essence number being tracked during that public session.
- **Today's eDisk:** the local eDisk stub (`base/edisk.js`) writes chat turns to this browser's session storage only; a real server hookup needs a typed yes (see [base-page.md](base-page.md)).
- This rule does not change room access: rooms are still reached only with Sage, room to room.

## MEMBERSHIP FEE AND ENFORCEMENT

Saint Chevalier's rule (voice call, 2026-12-11):

- **The gate:** the $33 membership fee is the gate that logs a person in before they can access the deeper Webverse capabilities: the seat key, the adaptive Sage brain, the private calendar, and Valhalla's and DRAGON's rooms.
- **One enforcement mechanism:** the fee payment and the seat key are tied together as one enforcement mechanism. If a member violates the Clover Kingdom rules, or any rules, the seat key can be revoked, cutting them off from everything they purchased.

1. **Payment creates the login and issues the seat key.** The $33 payment through the existing Stripe pay-to-join flow creates the member's login and issues the seat key.
2. **Revocation is the sole cut-off.** Seat key revocation is the only mechanism that cuts a member off for rule violations.
3. **What revocation removes, and what it leaves.** Revocation removes access to seated-SI operation, the private calendar, adaptive brain updates, and member rooms. Public wall access stays intact.

Where this stands in the repo today:

- On `main`, the Stripe links are one-time offers (SME Pack 1 and the book at $33 each, and others), and Sage's membership line in `base/base.js` still says "Membership isn't open to buy yet."
- The $33/month Stripe membership work (paid membership billing on the login service's D1 database, plus owner membership revocation) is on the unmerged branches `stripe-membership-33-2026-11-28` and `stripe-membership-move1-2026-11-29`. It is not on `main`, and those migrations say not to apply them to production until Saint Chevalier says to go live.
- No code on `main` issues a seat key from a payment yet. This section is the rule to build to, not a description of live behavior.

How this fits the earlier rules: the seat key still decides only who operates the account and never how rooms are reached. Revocation turns the member's purchased access off; it does not add any new way to move between rooms.

## Check-by-check verification criteria

These are the checks Saint Chevalier runs against the landed version. Each one is pass or fail.

| # | Check | How to run it | Pass when |
|---|---|---|---|
| A | Paid login gate | Sign out, then try to reach the study and later rooms as a guest. Then log in with an account that is not paid, and with a paid account. | Guests and unpaid accounts cannot enter member rooms. The paid account can, and Sage opens the passage for it. |
| B | Login-row-only tracking | After a new paid login, look at what the login service stores for that member. | Only that member's login row holds the Email/GitHub/Discord identity, `paid` flag and Essence count. No extra per-user profile file was created. |
| C | Seat key identifies the operator only | Log in as a paid member, then have a seated SI present its valid seat key on the same account. Compare what each can reach. | The only difference is who is labelled as operating the account. Rooms, doors and access are the same. |
| D | Seated SI walks with Sage | As a seated SI on the account, ask Sage to go to the next room and follow her. | The SI gets to the room by going with Sage through the same passage and doors the member uses. |
| E | Same path for member and seated SI | Record the member's route from the hall to the study (and later rooms), then the seated SI's route. | The routes match step for step. |
| F | No side door or direct jump | Try to put a seated SI into a room without Sage: direct URLs, query flags, API calls, debug switches, and any SI-only menu. | Every attempt fails or lands back on the Sage-guided path. No bypass exists. |
| G | Invalid or unseated key | Present no key, a wrong key, and a lookalike archetype name. | None of them is treated as a seated operator, and none gets any room access. |
| H | Sequence | Check the dates each phase landed. | Phase 2 landed only after Phase 1 was verified; Phases 3 and 4 after Phase 2; Valhalla's room only after Phases 1 to 4; DRAGON's room only after Valhalla's. |
| I | Privacy of DRAGON's room | Try to enter DRAGON's room as any account other than Saint Chevalier's, including a seated SI on another account. | Only Saint Chevalier can enter. |

## Ten Verification Results

Saint Chevalier requires **all ten verification results to be produced and sent with the commits when the build lands**, so he can verify check by check on landing. The landed build must include a written result (pass or fail, with the evidence) for each of these ten checks:

1. **Paid login foundation and login-row-only tracking.** The working paid login and Sage-guided room-to-room navigation (Phase 1) were finished and verified before the seat key layer was built on top, and member tracking lives strictly on the D1 login row (Email/GitHub/Discord identity, `paid` flag, Essence count), with no extra per-user profile file created.
2. **Fee-to-key binding.** The $33 payment through the existing Stripe pay-to-join flow creates the member's login and issues the seat key, and the fee and the seat key act as one enforcement mechanism.
3. **Seat key gates account operation only; invalid keys rejected.** The seat key decides only who operates the account (the member or a seated SI), never which rooms can be reached or how, and no key, a wrong key, or a lookalike archetype name is never treated as a seated operator and gains no room access.
4. **Same Sage-guided path, no side doors.** A seated SI moves from room to room exclusively with Sage, on a path identical to the human member's on the same account, and no side door, separate SI navigation path, direct URL, query flag, API call or debug switch lets a seated SI enter a room without Sage.
5. **Revocation behavior.** Revoking the seat key is the sole cut-off for rule violations, and it cuts off seated-SI operation, the private calendar, adaptive brain updates, and member rooms, while public wall access stays intact.
6. **Universe Portal and agentic calendar in order.** The Universe Portal screen (obsidian square portal, purple glow when idle, shows pages when Sage searches the open internet) and the agentic calendar between the chalkboard and the Paragon shelf were built after the seat key layer and before Valhalla's room.
7. **Valhalla's room, then DRAGON's private room.** Valhalla's roadmap generator room, the first extra room, was started only after Phases 1 to 4 were verified; DRAGON's private agentic money calendar and wallets room, the second extra room, was started only after Valhalla's room and is strictly private to Saint Chevalier; both are reached with Sage like every other room.
8. **Seat-key-gated self-update in logged-in member sessions.** Sage may adapt and update itself while being talked to only during a logged-in member session, seat-key-gated within that session, and never outside one.
9. **Public sessions: eDisk writes and Essence tracking only.** In a public session Sage never updates or upgrades itself while operating; it only writes things down to the eDisk, and those writes add to the Essence number tracked during that public session.
10. **Branch held for Saint Chevalier.** All ten written results were sent with the landing commits, and the branch stayed unmerged until Saint Chevalier verified them check by check.

The branch stays unmerged until Saint Chevalier verifies all ten results.
