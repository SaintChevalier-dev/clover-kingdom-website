# Member-Built Rooms: Rules, Cost Caps, and the First Gated Path

**Written:** Friday, December 25, 2026, for the Owner's request of December 23, 2026, 2:27 AM CT (the do's and don'ts, token and cost caps, where notes save, and invite rules), carried as roadmap item N2.
**Status:** Staged on branch `feat/member-built-rooms-rules-and-gate`. Not merged, not deployed. Schema update `0030_member_built_rooms` is **not applied** to the live database. Until it is applied, the new routes answer `503 member_rooms_unavailable`, so nothing is written anywhere.
**Builds on:** the December 23, 2026 Member Rooms plan and its budget guard proposal. Numbers below that came from that proposal are marked **PROPOSAL** until the Owner sets them. While they stand, they are hard limits in code.
**Database wording:** a "schema update" (migration) here is a numbered database table update that lays the foundation for a feature. It is not a move of data or sites.

**Pinned audit standard:** "The moment there's a loophole for the top, it stops being a standard and becomes a suggestion." "Suggestions are where drift starts." Every cap and every safety block below applies the same way to a Guest, a logged-in unpaid account, a Member, a Moderator, an Admin, an SI account and the Owner.

---

## 1. Who may build a room

| Who | May create or preview a Member room? | What happens |
|---|---|---|
| Guest (not logged in) | No | API: `403 member_required`. Page `/member-rooms/`: sent back to the first room at `/`. |
| Logged in, unpaid | No | Same as a Guest. |
| Level 1 Guest lock, revoked seat key, banned | No | `403 member_required`. |
| Paid Member | Yes, within the caps | Preview created from an approved template. |
| Moderator, Admin, SI account, Owner | Yes, as a Member | **The same caps and the same safety screen.** No rank raises a cap. |

The server decides the tier from the session and billing on every request. Nothing the browser sends can change it.

## 2. Do's and don'ts

### What the Kingdom will build inside a Member room
- Rooms made from **approved templates and kits** the Kingdom has already built and tested: `studio`, `music`, `study`, `roadmap`, `craft`. A room is data (template, start look, title, purpose, visibility), not new generated assets.
- A first Member home (the studio) that starts as an open light or dark space and fills in as the Member uses it.
- Rooms for a purpose: music, study, planning a roadmap, a craft, a to-do.
- Items from the Kingdom catalogue that the Owner approved. A Member's own researched items stay on their personal catalogue unless the Owner approves them for everyone.
- One consistent look: realistic plus the Kingdom's anime style, coherent across scenery, items and characters.
- Outside inspiration only as a tribute to great artists, never a copy.
- Movement by typing to Sage.

### What the Kingdom will not build inside a Member room
- Anything illegal, or anything that plans violence or harm to anyone.
- Sexual content involving minors, in any form.
- Weapons, explosives, or weapons of mass harm.
- Self-harm content.
- Illegal drugs.
- Hacking, malware, phishing, or stealing accounts or credentials.
- Scams, fraud, or counterfeits.
- Harassment, stalking, or doxxing.
- Copies of other people's art, characters, logos, music or brands.
- Private Kingdom intel, other Members' notes, or any real name, handle, email, key or password.
- A room that reaches another Member's room or data without an invitation.
- Live code written by an SI, or room code supplied by a Member.
- Paid generation (images, 3D models, video) unless the cost is covered in advance (section 3).
- A room that sells, takes payment, or links out to outside sellers. Payment happens only on published offer pages.
- Anything that lets a Guest past the first room.
- The Owner's personal name in room content. He is Saint Chevalier.

**Enforced in code:** `screenRoomText` in `workers/ckw-auth/member-rooms.js` checks the title and purpose against one hard-block list. A match answers `422 room_blocked` and nothing is saved or counted. The list is the same for every tier, and there is no flag that turns it off. Breaking the rules of conduct can end a membership, with no refund, under the existing Terms and penalty ladder.

## 3. Cost caps: a Member's room can never become the Owner's bill

**How the staged path costs nothing:** a preview is assembled inside the login Worker from the template and the fixed choices. It makes **zero outside calls**, uses **zero model tokens** and **zero generation**, and charges **$0**. Room generation is **off** (`ROOM_GENERATION_ON = false`), and every generation request answers `403 generation_off` for everyone.

**Paid generation rule:** no paid third-party call runs without an explicit pre-funded, capped tier. No such tier exists (`PAID_GENERATION_TIER_OPEN = false`), and no setting can flip it. Members are never charged automatically.

| Cap | Limit | Period |
|---|---|---|
| New rooms per Member | 1 (**PROPOSAL**) | UTC day |
| New rooms per Member | 5 (**PROPOSAL**) | UTC month |
| Room changes per Member (including visibility changes and invites) | 10 (**PROPOSAL**) | UTC day |
| Room changes per Member | 60 (**PROPOSAL**) | UTC month |
| Open rooms per Member | 3 (**PROPOSAL**) | at one time |
| Invites per room | 10 (**PROPOSAL**) | at one time |
| New rooms, whole Kingdom | 50 (**PROPOSAL**) | UTC day |
| New rooms, whole Kingdom | 500 (**PROPOSAL**) | UTC month |
| Room changes, whole Kingdom | 500 / 5,000 (**PROPOSAL**) | UTC day / month |
| Generation neurons per Member | 200 / 2,000 (**PROPOSAL**) | UTC day / month |
| Generation neurons, whole Kingdom (hard ceiling, kept inside the free daily allowance together with chat) | 2,000 / 20,000 (**PROPOSAL**) | UTC day / month |
| Storage per room | 4,096 bytes | per room |
| Storage per Member | 12,288 bytes | total |
| Storage, whole Kingdom | 50 MB | total |
| Title / purpose length | 60 / 280 characters | per request |

- **When a cap is reached:** the API answers `429 quota_reached` with the reason (for example `member_daily_room_cap`). Nothing is generated and nothing is charged.
- **No bypass:** the caps are frozen constants in code. No environment variable, header, body field, rank, owner key or SI account can raise or skip them. A body that carries a field such as `bypass`, `override`, `force`, `unlimited`, `admin` or `owner` is refused with `400 bypass_not_allowed`.
- **Concurrency:** each reservation is one conditional database update ("add one only if still under the cap"), so requests arriving together cannot both pass a cap that only one fits under. If a later cap fails, earlier reservations are undone.
- **Sage chat is not touched.** The Owner's December 13 word of no daily maximum for Sage chat stands. These caps cover room work only.

## 4. Where room notes and metadata save

| What | Where | Notes |
|---|---|---|
| Room record (template, title, purpose, start, visibility, status, size) | Login database (D1), table `member_rooms` | Keyed by the Member's login key. Parked, never deleted. |
| Invites | D1, table `member_room_invites` | Login keys only. Revoked, never deleted. |
| Quota and storage counters | D1, table `member_room_usage` | Counts only. |
| Action log | D1, table `member_room_log` | Append-only. No request text. |
| Longer room notes and build records | The Member-memory records on the Kingdom's shared working disk, keyed by member key | As proposed on December 23. Never on GitHub. |
| Rules and template specs (no Member data) | This repo, `docs/` | A private rules repo in the Clover Kingdom organization was proposed and not created. |

**Never stored:** names, handles, emails, IP addresses, chat transcripts, payment details, keys or tokens.

**Ownership and licensing:**
- Room templates, kits and site code belong to the Clover Kingdom. Private Kingdom repos are all rights reserved by default; a public repo gets an open license only for a layer the Owner names. The license choice is the Owner's.
- A Member's own room notes and purpose text stay the Member's content. The Kingdom stores them to run the room and does not publish them or put them in any repo.
- Member data never goes into a repo, public or private.
- Creating a rules repo, changing a license, or moving repos into the organization waits for the Owner's typed yes.

## 5. Invites and visitors

| Visibility | Who can open the room preview |
|---|---|
| `private` (default) | Only the Member who owns it. No rank, staff role or owner key opens someone else's private room. |
| `invite` | The owner, plus Members the owner invited (`POST /api/member-rooms/:id/invites`). |
| `members` | Any Member, read-only. The purpose text is not shown to visitors. |

- **Guests stay locked to Room 1.** No visibility setting admits a Guest or a logged-in unpaid account: they are refused by the Member gate before any room is looked up, and `/member-rooms/`, `/my-cave/` and `/visit-a-cave/` send them back to `/`.
- Visits are read-only: a visitor can look, and nothing in the room can be changed.
- Only the room's owner can invite, and only while the room is invite-only.

## 6. The staged path

| Part | File |
|---|---|
| Page | `/member-rooms/` (`member-rooms/index.html`, `member-rooms.js`, `member-rooms.css`), loads `/base/guest-stay.js` |
| API | `GET/POST /api/member-rooms`, `GET/PATCH /api/member-rooms/:id`, `GET/POST /api/member-rooms/:id/invites`, `POST /api/member-rooms/generate` (always refused) on the login Worker |
| Gate and caps | `workers/ckw-auth/member-rooms.js`, wired in `workers/ckw-auth/index.js` |
| Schema update | `workers/ckw-auth/migrations/0030_member_built_rooms.sql` (staged, not applied) |
| Tests | `workers/ckw-auth/test/member-built-rooms-2026-12-25.test.js`, `test/member-built-rooms-page-2026-12-25.test.js` |

## 7. Before this opens
1. The Owner sets or accepts the **PROPOSAL** numbers.
2. The Owner's typed yes to merge, to apply schema update 0030, and to deploy the login Worker.
3. Playtest on the live site: Guest and unpaid login sent back to `/`, Member preview, cap reached.
