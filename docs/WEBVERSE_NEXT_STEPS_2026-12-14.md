# Webverse Next Steps — 2026-12-14

Room 1 (Sage Hall with Agentic Calendar) is the active live build.
Room 2 (Valhalla Room) is ordered, not yet built.

## Current state
- Sage Hall live with walking, chalkboard, shelves, Universe Portal placeholder, and Agentic Calendar.
- Guest surface open. Member surface gated on paid login (foundation still incomplete on main).
- Seat key currently only labels the operator; does not grant rooms.
- Image processing for Sage not yet live (worker source not in this repo).
- Playtest verification is required on every landed change.

## Immediate next steps (in order)
1. Confirm paid membership login is live and correctly sets the `paid` flag on the login row. Verify guests and unpaid accounts cannot enter the study.
2. Wire Sage image acceptance on the Cloudflare worker once source is available. Frontend stop-rejecting attachments.
3. Build the Universe Portal screen (obsidian square, purple idle, live site display when Sage searches).
4. Place and activate the Agentic Calendar between chalkboard and Paragon shelf.
5. After Phases 1–4 verified, begin Valhalla Room (member-only, Halo aesthetic, roadmap generator, three co-present archetypes).
6. Continuous playtest: every change gets a written verification note (what was tested, result, evidence) filed here or to GCKI delta.

## Verification rule
No phase advances until the prior phase has a written pass/fail with evidence. All ten seat-key verification results must accompany the landing commits.

Status will be updated in this file and in project memory after each verified step.
