# Member Agentic Calendar test receipts (2027-01-02)

Branch `feat/member-agentic-calendar-2027-01-02`. Run on the build box with node's built-in runner (`node --test`), the repo's existing setup.
Calendar tables run on real SQLite (`node:sqlite`) with migrations 0011 + 0012 + 0041 (+ 0028 for the rank tables); the rest on the shared
fake D1 (`workers/ckw-auth/test/support/auth-db.js`). No Stripe, Cloudflare or production D1 was touched. Migration 0041 is NOT applied anywhere.

| File | Result |
|---|---|
| `new-member-calendar-tests.log` | 8 / 8 pass (`workers/ckw-auth/test/member-agentic-calendar-2027-01-02.test.js`) |
| `worker-full-suite.log` | 585 / 585 pass (`workers/ckw-auth`: `npm test`; 577 before this branch + 8 new) |
| `site-full-suite.log` | 416 / 416 pass (`node --test test/*.test.js test/*.test.mjs`) |

Knight's deploy-GREEN conditions, mapped to tests:
- **(a)** Guests, unpaid, unpaid staff Admin, free SI Admin: identical Guest projection, 403 on all 14 Member / shared / spend / owner / overlay routes (56 checks) -> test "(a) ...".
- **(b)** Missing seat key or capability fields (each of `paid`, `seat_key_hash`, `seat_key_revoked_at`), 0010 columns missing, seat read error, session lookup error: Guest (owner included) -> test "(b) ...".
- **(c)** past_due: Member with banner through day 7, Guest from day 8; new billing period restarts grace; canceled and unpaid Guest at once -> test "(c) ...".
- **(d)** Guest payloads: no quest real name / body / post id (plain, base64, hex, URL-encoded), no email local parts, no spend / card / address fields; placeholder keys are an exact allowlist; spend serializer allowlist -> test "(d) ...".
- **(e)** Header, query, bearer, cookie and seat-key side doors; staff/SI ranks; owner rows never reach paid Members; members cannot write owner visibility or act on owner rows; roadmap owner-only -> test "(e) ...".
- Also: quest grant / revoke / quest-only updates / manual public unlock; sharing opt-in, handles only, lapse freeze and 90-day purge (not scheduled); calendar response headers.

Existing tests changed on purpose (behaviour changes from the spec): `calendar-activities.test.js` and `calendar-feed.test.js` (worker) apply 0041
and give paid test Members a seat key; a Guest now sees the quest as "Quest I"; the RSVP test uses a milestone; the empty feed response adds
`access`, `quests`, `billing`. Site `test/calendar-feed.test.js`: /api/me claims alone no longer make a client-side Member.
