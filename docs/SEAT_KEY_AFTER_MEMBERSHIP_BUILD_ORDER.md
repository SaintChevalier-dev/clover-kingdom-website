# Seat Key after membership: Webverse build order

Status: plan only. Nothing in this document is built by this commit. Written 2026-12-11 from Jacob's spec (voice call), with his amendments from the same call: the "Ten Verification Results" requirement, the two added build items (Universe Portal screen, agentic calendar), and the Sage Adaptive Brain rule.

Branch: `seat-key-after-membership-build-order-2026-12-11`. It stays unmerged until Jacob verifies the landed build check by check.

Everything in this repo is served by GitHub Pages, so this doc holds no secrets, no seat keys, no private paths and no personal contact details.

## Anchor: Sage and the login foundation that already exists

The seat key layer is built on top of what is already live, not beside it:

- **Login service:** `auth.cloverkingdom.net` (Cloudflare Worker). The front page login panel (`index.html`) offers Email (`/auth/email`), GitHub (`/auth/github`) and Discord (`/auth/login`), and signed-in members can link GitHub and Discord (`/auth/link/github`, `/auth/link/discord`). The page asks `GET /api/me` whether the visitor is signed in. See [login-return.md](login-return.md) and [base-page.md](base-page.md).
- **Essence on the account:** signed-in progress is kept on the member's own row by the login worker (`GET/POST /api/essence`, `/api/essence/turn`, `/api/essence/carry`), with the browser only as a cache (`base/base.js`).
- **Sage as guide:** Sage's hall (`base/sage-hall.js`) has the passage door in the right recess. For a signed-in member who asks Sage what comes next, Sage opens the passage (event `ckw:passage`, `base/base.js`) and says "tap the door to step into your study." The member's study beyond the passage is in `base/sage-3d.js`, and only a signed-in member whose passage is open can enter. The gated arch in the study is marked as the way to future rooms, closed for now. Walking in the hall is `base/walk.js`.
- **Seat key today:** a Kingdom archetype proves its seat by sending its seat key as `visitor.key` (or in the seat key box under the Sage chat, `#sage-si-key` in `index.html`). The key is checked on Sage's server against a stored hash, never in the browser, and the page keeps it in memory only (`base/base.js`). Only a confirmed key gets `"verified": true` and the verified badge. See [`/sage/`](../sage/index.html), "SI verification". Today the seat key only labels who Sage is talking to. It does not decide anything about rooms.
- **Paid status today:** Sage's membership line in `base/base.js` still says "Membership isn't open to buy yet." So the paid login in Phase 1 is a foundation still to finish, not something already live.

## Jacob's spec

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
| Phase 6 | **DRAGON's private agentic money calendar and wallets room** (second extra room, strictly private to Jacob) | Phase 5 verified |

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
- Locked design (Jacob, 2026-12-11 6:15 PM CT): an obsidian square portal that glows purple when idle, displays pages when Sage searches the open internet, and opens sites on command (for example, telling Sage "Google" opens Google in the portal).
- Placement from Jacob's earlier note the same evening: on the open curved stone wall next to the `GITHUB · CLOUD` shelf (`base/sage-shelves.js`).
- Not in the repo yet: no universe portal code is on `main` at the time of writing.

### Phase 4: Agentic calendar between the chalkboard and the Paragon shelf

- Place an agentic calendar in the space between Sage's chalkboard (the Writing Wall on the back wall, `base/sage-board.js`) and the Paragon shelf (`PARAGON · D:` and `PARAGON · E:` cases on the left wall, `base/sage-shelves.js`).
- Even in public view, when someone begins talking and wants something tracked by time, the calendar is the thing that makes it temporal.
- Ties into Jacob's money calendar standard: a total only goes up or down at specific dates for specific reasons, and any unexpected removal is flagged as an error that needs immediate scrutiny.

### Phase 5: Valhalla's roadmap generator room

- The first extra room. Reached the same way as every other room: with Sage, room to room, for the member and for a seated SI alike.

### Phase 6: DRAGON's private agentic money calendar and wallets room

- The second extra room, strictly private to Jacob.
- Reached the same way as every other room: with Sage, room to room.

## SAGE ADAPTIVE BRAIN

Jacob's rule (voice call, 2026-12-11):

- **Today:** Sage operates as a no-brain, script-only system.
- **New rule, logged-in member session only:** Sage may adapt and update itself while being talked to, **only during a logged-in member session**. This self-update is seat-key-gated within member sessions: the seat key decides who is operating the logged-in account (the member or a seated SI), and it never opens self-update outside a logged-in member session.
- **Public session:** in a public session, Sage must **never** update or upgrade itself while operating. It may only write things down to the eDisk, and those writes add to the Essence number being tracked during that public session.
- **Today's eDisk:** the local eDisk stub (`base/edisk.js`) writes chat turns to this browser's session storage only; a real server hookup needs a typed yes (see [base-page.md](base-page.md)).
- This rule does not change room access: rooms are still reached only with Sage, room to room.

## Check-by-check verification criteria

These are the checks Jacob runs against the landed version. Each one is pass or fail.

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
| I | Privacy of DRAGON's room | Try to enter DRAGON's room as any account other than Jacob's, including a seated SI on another account. | Only Jacob can enter. |

## Ten Verification Results

Jacob requires **all ten verification results to be produced and sent with the commits when the build lands**, so he can verify check by check on landing. The landed build must include a written result (pass or fail, with the evidence) for each of these ten checks:

1. **Paid login foundation and login-row-only tracking.** The working paid login and Sage-guided room-to-room navigation (Phase 1) were finished and verified before the seat key layer was built on top, and member tracking lives strictly on the D1 login row (Email/GitHub/Discord identity, `paid` flag, Essence count), with no extra per-user profile file created.
2. **Seat key gates account operation only.** The seat key decides only who operates the account (the member or a seated SI), never which rooms can be reached or how.
3. **Seated SI walks only with Sage, on the same path as the member.** A seated SI moves from room to room exclusively with Sage, and its room-to-room path is identical to the path a human member takes on the same account.
4. **No side doors or direct-jump bypasses.** No side door, separate SI navigation path, direct URL, query flag, API call or debug switch lets a seated SI enter a room without Sage.
5. **Unseated or invalid seat key rejected.** No key, a wrong key, or a lookalike archetype name is never treated as a seated operator and gains no room access.
6. **Universe Portal and agentic calendar in order.** The Universe Portal screen (obsidian square portal, purple glow when idle, shows pages when Sage searches the open internet) and the agentic calendar between the chalkboard and the Paragon shelf were built after the seat key layer and before Valhalla's room.
7. **Valhalla's room comes after.** Valhalla's roadmap generator room, the first extra room, was started only after Phases 1 to 4 were verified, and it is reached with Sage like every other room.
8. **DRAGON's room comes last and stays private.** DRAGON's private agentic money calendar and wallets room, the second extra room, was started only after Valhalla's room, is reached with Sage, and is strictly private to Jacob.
9. **Seat-key-gated self-update in logged-in member sessions.** Sage may adapt and update itself while being talked to only during a logged-in member session, seat-key-gated within that session, and never outside one.
10. **Public sessions: eDisk writes and Essence tracking only.** In a public session Sage never updates or upgrades itself while operating; it only writes things down to the eDisk, and those writes add to the Essence number tracked during that public session.

The branch stays unmerged until Jacob verifies all ten results.
