# Sage's operating system: recognizing the Member (2026-12-12)

Saint Chevalier, 2026-12-12 6:45 AM CT: "how the flip of the prompt goes for sage's operating system. recognizing the member. we can just call it that. and make the discord the magic knights for now ... let them define themselves as they wish ... each person can have 1 si that can operate with their login."

Branch: webverse-p1-ready-on-main-2026-12-12. Nothing merged, nothing deployed, PAID_LOGIN_GATE untouched, Stripe untouched.

## The four locks

1. **Member.** The website calls a paying $33/month login a **Member** (memberStatus: "Member"). It never assigns "Magic Knight"; that is the Discord community's name for now, and anyone who wants it grows into it by their own choice and work. Copy changed: base/base.js and app.js Magic Knight answer, app.js Ranks line, the membership screen in index.html.
2. **Essence stays on the Member login.** One D1 row per login in member_essence (no files, no extra per-user tables). Routes: GET/POST /api/essence, POST /api/essence/turn (server awards one essence per real chat turn, 3 s apart, 60 a day), POST /api/essence/carry (a guest's visit essence carries once on login, max 20). Progress only ratchets forward; a stale browser cannot reset it, and the legacy save cannot jump turns more than +5. With PAID_LOGIN_GATE on, unpaid logins get 402 and keep nothing on the account; revoked and banned get 401. The page (base/base.js) already called /turn and /carry; this branch adds them to the worker (ported from b1e59d7).
3. **Sage recognizes the Member.** memberIdentity() in workers/ckw-auth/index.js is the one server-side answer, used by /api/me, GET and POST /api/sage-pass and /api/sage-pass/verify:

| field | Member (active paid or owner, not banned, not revoked; gate on: paid row with a live seat key) | everyone else |
|---|---|---|
| mode | "member" | "public" |
| memberStatus | "Member" | null |
| operator | "member", or "seated_si" when its one seat key was presented and matches | "none" |
| adaptiveBrainAllowed | true | false |
| siLimit | 1 | 1 |

   The pass carries claims { mid, name, mode, op }. /api/sage-pass/verify never trusts them: it recomputes mode from billing and the login row on every call, and keeps seated_si only while the row still holds a live, paid, unrevoked key. Banned or revoked: verify answers 401 (error "banned" / "seat_key_revoked"), as before. Existing verify fields (signedIn, mid, name, owner, membershipPaid, libraryTier) are unchanged.
4. **1 SI per Member login.** The login row has one seat_key_hash. Issuing keeps the one key (redelivered or renewal checkouts never add a second). POST /api/seat-key/rotate replaces it in place with a compare-and-swap on the old hash, so the old SI is cut off immediately and concurrent rotations can never leave two live keys. Banned, revoked, unpaid or never-seated logins cannot rotate. /api/me (gate on) shows si: { limit: 1, activeKeys: 0|1 }. Page copy: "1 SI per Member login".

## Companion change needed in GCKI (ck-sage-live) — not committed

ck-sage-live lives in GCKI (workers/ck-sage-live/worker.js, checked read-only on origin/sage-d2-fix-2026-12-08). It already verifies the pass at /api/sage-pass/verify in resolveLibraryTier() and picks MEMBERS_DEPTH vs PUBLIC_DEPTH from access.tier. It does not yet read the new fields, so Sage does not yet greet or treat the visitor as a Member by name. Two small hooks:

1. In resolveLibraryTier(), the signed-in return (around line 340), carry the new fields through:

   return { tier: members ? "members" : "public", signedIn: true, owner: !!j.owner, paid: !!j.membershipPaid, midHash, mode: j.mode === "member" ? "member" : "public", memberName: j.mode === "member" ? String(j.name || "").slice(0, 64) : null, operator: j.operator === "seated_si" ? "seated_si" : (j.mode === "member" ? "member" : "none"), adaptive: j.adaptiveBrainAllowed === true };

2. Right after the depth line (around line 883, sys += "\n\n" + (access.tier === "members" ? MEMBERS_DEPTH : PUBLIC_DEPTH);):

   if (access.mode === "member") sys += "\n\nTHIS VISITOR\n- A verified Member of the Clover Kingdom" + (access.memberName ? ": " + access.memberName : "") + (access.operator === "seated_si" ? ", operated right now by their one seated SI" : "") + ". Call them a Member. Do not give them any other title (Magic Knight is the Discord community's name for now and people choose it themselves).";

   and gate any adaptive-brain / memory write on access.adaptive (memory.js memoryEligible already requires tier members plus owner or paid, so add && access.adaptive !== false there).

The ck-sage-live fallback stays fail-closed: an older auth worker without these fields leaves mode undefined, so nothing changes.

## Tests

- workers/ckw-auth/test/member-locks-2026-12-12.test.js: 11 tests across the four locks (through the real worker, mocks only).
- test/member-locks.test.js: 4 page-side tests (copy, 1-SI line, essence routes, seated-SI pass request).
