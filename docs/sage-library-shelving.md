# Sage's Library: shelves, shelving and the intel feed (Dec 9)

- **Shelves** (`base/sage-shelves.js`): LEFT wall = Paragon, a `PARAGON · D:` case and a `PARAGON · E:` case. RIGHT wall = one wide case, renamed CLOVER KINGDOM CONTENT on 2026-12-13 (was GITHUB · CLOUD; the internal id stays github). Clicking it opens the content shelf modal (base/content-shelf.js, data in base/content-shelf.json, public-only allowlist). Brass plaques are canvas textures. Books are one InstancedMesh per case; colour family per case (D: oxblood/ember, E: deep teal, GitHub: ivory/silver-blue).
- **Shelving** (`sage-3d.js`, director mode `shelve`): she stands, glides round the table and chair (no walking clip exists in her animation set), faces the case, draws a book out (glow, motes, title tooltip), holds it, slides it into a different slot, glides home, and sits back on the usual timer. She steers round or waits for a visitor in her path. The camera and walking controls are never touched. Reduced motion: the case only glows.
- **Triggers** (`base/sage-intel.js`):
  1. `base/assets/intel-feed.json`, polled every 3 min. Seats append `{ id, target: "d"|"e"|"github", title, ts }`.
  2. New commits on `main` are added to the same feed by `.github/workflows/intel-feed.yml` (target "github"), so the browser never calls GitHub. The workflow skips its own feed commits, `[skip ci]` commits and bot-authored commits, keeps the last 50 entries, and only runs once merged.
  3. Idle research loop: OFF by default (she only shelves on real feed entries). `?research=1` opts in.
- A first visit shelves only the newest fresh (under 6 h) item per source, never the backlog.
- Titles are sanitised (no links, drive or unix paths, e-mails, tokens) and drawn on a canvas, never inserted as HTML.
- Debug: `?shelve=1` (or `?shelve=d|e|github`), or `window.__CKW_SHELVE("e", "title")`; state via `window.__CKW_SHELF_STATE()`.
- `?real=0` restores the pre-realism lighting for comparison.
