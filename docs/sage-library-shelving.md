# Sage's Library: shelves, shelving and the intel feed (Dec 9)

- **Shelves** (`base/sage-shelves.js`): LEFT wall = Paragon, a `PARAGON · D:` case and a `PARAGON · E:` case. RIGHT wall = one wide `GITHUB · CLOUD` case. Brass plaques are canvas textures. Books are one InstancedMesh per case; colour family per case (D: oxblood/ember, E: deep teal, GitHub: ivory/silver-blue).
- **Shelving** (`sage-3d.js`, director mode `shelve`): she stands, glides round the table and chair (no walking clip exists in her animation set), faces the case, draws a book out (glow, motes, title tooltip), holds it, slides it into a different slot, glides home, and sits back on the usual timer. She steers round or waits for a visitor in her path. The camera and walking controls are never touched. Reduced motion: the case only glows.
- **Triggers** (`base/sage-intel.js`):
  1. `base/assets/intel-feed.json`, polled every 3 min. Seats append `{ id, target: "d"|"e"|"github", title, ts }`.
  2. New commits on `main` (public GitHub API, unauthenticated, every 5 min, ETag, 30 min back-off on 403/429) go to the GitHub shelf. Needs `https://api.github.com` in the CSP `connect-src`.
  3. Idle research loop, first at 2.5 min then every 4 to 7 min. `?research=0` turns it off.
- A first visit shelves only the newest fresh (under 6 h) item per source, never the backlog.
- Titles are sanitised (no links, drive or unix paths, e-mails, tokens) and drawn on a canvas, never inserted as HTML.
- Debug: `?shelve=1` (or `?shelve=d|e|github`), or `window.__CKW_SHELVE("e", "title")`; state via `window.__CKW_SHELF_STATE()`.
- `?real=0` restores the pre-realism lighting for comparison.
