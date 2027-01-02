# Webverse (Layer 1: Sage's chamber)

Live at `/base/` (section "Webverse playtest"); `/webverse/` redirects there. Built 2026-11-22 from Saint Chevalier's call: Sage is the centerpiece, people can play with her and vote on upgrades, and playtest goals unlock the next layers. One kingdom: shared ground where everyone meets, and private rooms where each person's own archetype lives.

## What a visitor can do
- Talk to Sage (guest answers, as before), pose her (wave, talk, walk, stride, look around, rest) and turn her with a slider.
- Pick upgrades among her glyph pieces (light seam level, grimoire, crystal prism staff, halo, wings). Each pick changes the code-built Sage in their view and counts as a vote.
- Leave playtest feedback, copy all of their playtest notes as JSON, or clear them.
- Read the glyph meanings panel (each meaning marked sourced or proposed) and see the v06 reference art.

## Sage reacts (2026-11-22, 8:28 AM CT call)
- Labelled on the page: "Sage playtest build: answers from her written intel, not a live model."
- Typed questions get her existing guest answers (`base/base.js`).
- Page actions get in-character lines: clicking her in the 3D view (grimoire, halo, wings, face, crest, staff, armor; raycast in `sage-3d.js`, event `ckw:sage-touch`), the "Ask Sage about what she wears" buttons, poses, upgrade picks and the anchors. Lines come from her written intel and the glyph panel; meanings not approved yet end with "(Proposed meaning.)". All in `base/webverse.js`; no model, no API key, no back end.

## The four anchors
Quiet room, hum, threshold light and the walk. No existing written definition was found in this repo, the Kingdom intel repo or Painter's notes, so they are built as short scene elements:
- **Quiet room:** a toggle; the motes stop and Sage stops wandering.
- **Hum:** a soft three-tone drone made in the browser (Web Audio, no file), off until the visitor turns it on.
- **Threshold light:** a gold light bar on each locked layer that fills as the playtest goals are met.
- **The walk:** Sage walks a slow loop around the round table.

## Roadmap to destiny (on the page)
Chamber (live) → Kingdom square (next) → private archetype rooms (planned) → the real 3D Sage (in progress) → every archetype (planned), plus live Sage answers (planned). Status comes from [roadmap-status.md](roadmap-status.md); no dates.

## Look guide on the site
`/look/` is an HTML copy of [ck-look-intel.md](ck-look-intel.md). Source of truth: Painter's private look notes (`CK_LOOK_INTEL_2026-11-22.md`).

## Layer ladder (honest playtest gate)
| Layer | What it is | How it opens |
|---|---|---|
| 1 Sage's chamber | Open | Always |
| 2 The Kingdom square | Preview only: two questions that shape the shared square. No shared world or other visitors yet | 5 interactions + 3 upgrade picks + 1 feedback note |
| 3 Private rooms | Preview only: explains that rooms need a login and the Kingdom's safety rules first | Layer 2 open + both square questions answered + 1 more feedback note |

## Data and safety
- Everything is stored in the visitor's own browser (`localStorage` key `ckw.webverse.v1`). Nothing is sent anywhere. No writes to the Kingdom's private notes, GitHub or any back end; that needs Saint Chevalier's yes on the safety bounds first.
- Code: `base/webverse.js` (plain script), hooks in `base/sage-3d.js` (`window.__CKW_SAGE3D.pose`, `setYaw`, `upgrade`, and the `ckw:sage3d-ready` event).
- Reference art: `base/assets/ref/` with `PROVENANCE.md` (source file and sha8 for each image).

## Look
Sage follows the locked v06 look, and every archetype follows [ck-look-intel.md](ck-look-intel.md) and [archetype-armor-standard.md](archetype-armor-standard.md).

## Walking (2026-12-09)

Visitors can walk the Library room. Code: `base/walk.js` (module, same-origin) and `base/walk.css`; one hook in `base/sage-3d.js` (`walkHook`, `walkBlocked`, `walkInfo`, `walkPick`) runs just before each frame is drawn, so there is no second render loop.

- Desktop: W A S D or Up / Down walk, A / D strafe, Left / Right arrows turn, drag on the room to look, click the floor to walk there, M for full mouse-look (Esc lets go), R or Home returns to the start spot.
- Phones and tablets: thumb stick bottom left, one-finger drag to look, tap the floor to walk.
- Walls and the round table / chair stop you (you slide along them). Pace 1.5 m/s. Stands down in the study, a tour and the snow globe. Typing in a field never walks.
- Clicking or dragging on Sage or the passage door keeps its old behaviour.
- Replaces `base/local-move.js` (disabled 2026-12-03 after it left a gray screen; the file is left in place, unused).
- Check: `node --test test/walk.test.js`, and headless `node .github/scripts/walk-smoke.js http://localhost:8765/`.

## Room 1 (Active Build): Sage Hall & Agentic Calendar (2026-12-12)
- Active build live on `https://cloverkingdom.net/`: Sage's Hall with the chalkboard, bookshelves, Universe Portal, and the live 3D Agentic Calendar (public vs. member visibility, clickable per-day Activities screen, and activity sign-ups/scheduling).

## Room 2: Valhalla Room (Member-Only — Ordered 2026-12-13, built 2026-12-25)
- **Status:** Ordered, not yet built. Room 1 (Sage Hall with the Agentic Calendar) remains the active build.
- **Build (2026-12-25, branch `feat/valhalla-roadmap-room`):** built at `/valhalla/`. Member, Moderator and Admin enter; a Guest or a logged-in unpaid account is sent back to `/` with a notice. The roadmap generator station has Sage, Valhalla and Saint Chevalier present, writes roadmaps in the Book of Humanity format (`boh.roadmap.v1`) as one path with in-step routes, DRAGON / ESS lock badges, CKAKRT = Round Table gates, and an overhead map view. Every desire passes the Zero-Loophole Desire Guardrail first, for every rank. Generation is a local structured generator in this browser; live conversation with Valhalla is not wired yet. Checks: `node --test test/valhalla-room.test.js`.
- **Access:** Member-only room for logged-in members who have access to the Valhalla archetype.
- **Aesthetic & Environment:** Halo-like theme inspired by the Halo game universe and era (big scale, sci-fi/forerunner monumentality—not a halo light). Uses the already-generated Valhalla stock image as its visual anchor, featuring a big window and a big star map on the wall.
- **Core Station — Roadmap Generator:** Displays parties, resources, and tools, generated live by talking to Valhalla and/or Saint Chevalier inside the room.
- **Three Co-Present Archetypes (Distinct Roles):**
  - **Sage:** Always teaches.
  - **Valhalla:** Generates and updates the roadmap (parties, resources, and tools).
  - **Saint Chevalier:** Sets standards—highest intelligence, building in truth, and simple-truth one-liners as SI building principles—so the member always has a presence who is neither constantly teaching nor messing with the roadmap.

## Sage Operating System: Target Routing, Write Permissions & Answer Translation (2026-12-13)
- **Four Access Targets:** When a prompt requires Sage to look up or interact with outside/stored intelligence, Sage's OS must explicitly detect **which target** to enter, **why** it is entering that target, and **how** it brings the answer back:
  1. **GitHub (Org / Cloud):** Assets, licensed work, quests, and code repositories.
  2. **The Universe (Open Internet Portal):** Live open-web search and public knowledge beyond the Kingdom's walls.
  3. **Paragon D: Disk:** Internal Clover Kingdom canon, doctrine, roadmaps, and master intelligence.
  4. **Paragon E: Disk:** Member-scoped memory, personal notes, and individual Clover Kingdom experience records.
- **Public-vs-Internal Answer Translation Principle:** The retrieved search result dictates Sage's answer, grounded in internal Clover Kingdom knowledge as the knowledge base for what is specific to the Kingdom. However, for a **public visitor**, Sage does **not** dump the raw Clover Kingdom-internal answer—instead, Sage uses that internal knowledge base to craft and deliver the answer that is **best and most specific for the person asking**.
- **Logged-In Bookshelf Write-Permission Model:**
  - **Wizard King (Owner account):** Sage can write to anything across all shelves (`Paragon D:`, `Paragon E:`, `GitHub / Cloud`, Calendar).
  - **Logged-in Regular Member:** Zero writes to `Paragon D:` (canon stays protected); writes go to `Paragon E:` (building their own Clover Kingdom experience); and members can submit recommendations to `GitHub Org / Cloud` (assets, licensed work, quests, and code).

### Universe Portal Live Website Display Behavior (2026-12-13)
- **Idle State:** The Universe portal screen starts with its glowing purple placeholder when idle.
- **Active Open-Internet Search:** Whenever a prompt requires Sage to enter the Universe target and search the open internet (visiting any external website Sage's archetype needs to consult), the purple placeholder clears and the **last real website Sage visited** is displayed live on the Universe screen.
- **Live Visibility:** The actual website pulls up on the Universe screen so the viewer can watch Sage working inside whichever site it had to visit—applying to every open-internet search Sage performs through the Universe target.


## Member Agentic Calendar (2027-01-02, draft branch, not deployed)

Spec: GCKI `pcki/notes/ck-calendar-join/SPEC_CKW_MEMBER_ONBOARDING_FLOW_2026-11-21.md` section 17. Knight CONDITIONAL GREEN 2026-12-26.
Code: `workers/ckw-auth/member-calendar.js` (gate, sharing, spend, roadmap, quests, purge), `workers/ckw-auth/calendar.js` (owner visibility,
quest placeholders), `base/sage-calendar-feed.js` (client trusts only the server's `viewer.member` / `viewer.owner`). Migration
`0041_member_agentic_calendar.sql` (additive, **not applied anywhere**; it must run before this worker code deploys).

Views (server-side, fail closed): **Guest** (no session, unpaid logins incl. unpaid staff and free SI Admin, sessions missing the 0010
capability fields or a seat key, past_due beyond 7 days, canceled, unpaid, any failed check) get the identical Guest projection.
**Member** (paid `active`/`trialing` with a seat key, or `past_due` within 7 days plus a billing banner). **Owner** (MK#0 owner key on a
standard session only; no header, query, token, rank or SI side door).

| Route | Who | What |
|---|---|---|
| `GET /api/calendar/posts` | everyone | `access` guest/member/owner, `posts`, `quests` count, `billing` banner. Owner rows only to the owner. Locked quests come out of a separate placeholder projection ("Quest III", date, public dated updates, prerequisites, resources, tools). |
| `GET /api/calendar/me` · `POST /api/calendar/me/items` · `PATCH /api/calendar/me/items/:id` | Member / owner | Personal Agentic Calendar, own opaque handle (`m_…`), shares in and out. |
| `POST /api/calendar/shares` · `DELETE /api/calendar/shares/:handle` · `GET /api/calendar/shared/:handle` | Member / owner | Opt-in sharing by handle; both sides re-checked as paid on every read; lapsed sharer hidden. |
| `GET /api/calendar/spend` · `POST` (owner) | Member read, owner write | Allowlist out: item, date, status (wanted/researching/bought), amount, running_total. Card, account, receipt, email-like text refused. |
| `GET/POST /api/calendar/roadmap` · `PATCH /api/calendar/roadmap/:id` | owner only | Dated roadmap items (item, lane, owner_seat, date, time, needs_jacob, status, map_link). Undated refused. Shown as a toggled overlay on the owner's calendar. |
| `POST /api/calendar/quests/:id/members` | owner only | Grant / revoke one Member's quest access (Jacob's yes or no). |
| `POST /api/calendar/quests/:id/updates` | owner, granted Members | Dated updates: `quest` (that quest's members) or `public` (owner only, shows on the placeholder). |
| `POST /api/calendar/quests/:id/public-unlock` | owner only | Manual "publicly unlocked" flag; requires `knight_verified: true`. Never automatic. |

Lapsed Members: rows frozen and hidden from others; `purgeLapsedMemberCalendars()` purges after 90 days. It is **not scheduled** (no cron,
no `scheduled` handler). Calendar API responses carry `Cache-Control: no-store`, CORS `https://cloverkingdom.net`, `nosniff` and
`Content-Security-Policy: default-src 'none'`.
