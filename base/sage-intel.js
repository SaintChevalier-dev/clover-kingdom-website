/* Kingdom intel -> Sage's shelves (Dec 9).
   The site is static and cannot see Paragon, so the trigger is public:
   1) base/assets/intel-feed.json (same origin): seats append entries { id, target: "d" | "e" | "github", title, ts }. Paragon entries come in this way.
   2) New commits on this repo's main branch (GitHub's public API, unauthenticated, every 5 min, conditional requests so a 304 costs no rate limit):
      each new commit makes her shelve a book on the GitHub shelf, titled by the commit's first line.
   3) A gentle idle "research" loop every few minutes, so the room stays alive between entries.
   Everything that reaches the room goes through sanitize(): no private paths, no names or e-mails, no links, no long tokens. ?research=0 turns the
   idle loop off. Debug: window.__CKW_SHELVE("d" | "e" | "github", "title") and ?shelve=1 (or ?shelve=e) shelve one book at load. */

const FEED_URL = "/base/assets/intel-feed.json";
const COMMITS_URL = "https://api.github.com/repos/SaintChevalier-dev/clover-kingdom-website/commits?sha=main&per_page=5";
const SEEN_KEY = "ckw-intel-seen-v1";
const TARGETS = ["d", "e", "github"];
const MAX_TITLE = 56;
const FRESH_MS = 6 * 3600 * 1000;

/* Titles are drawn on a canvas tooltip, never inserted as HTML; this still removes anything private-looking first. */
export function sanitize(raw) {
  let t = String(raw == null ? "" : raw);
  t = t.split(/\r?\n/)[0];
  t = t.replace(/https?:\/\/\S+/gi, " ");                                   /* links */
  t = t.replace(/\b[A-Za-z]:[\\/][^\s"']*/g, " ");                          /* drive paths: D:\... */
  t = t.replace(/(^|\s)(~|\.{1,2})?\/(?:[\w.\-]+\/)+[\w.\-]*/g, " ");       /* unix-style paths */
  t = t.replace(/\\\\[^\s]+/g, " ");                                         /* UNC paths */
  t = t.replace(/[\w.+\-]+@[\w\-]+(?:\.[\w\-]+)+/g, " ");                    /* e-mail addresses */
  t = t.replace(/\b(?:[A-Fa-f0-9]{24,}|[A-Za-z0-9_\-]{28,})\b/g, " ");      /* hashes, keys, tokens */
  t = t.replace(/(?:co-authored-by|signed-off-by)\s*:.*/i, " ");
  t = t.replace(/[^\w .,:;!?'"()&+#\/\-]/g, " ");                           /* letters, digits and a little punctuation only */
  t = t.replace(/\s+/g, " ").trim();
  if (t.length > MAX_TITLE) t = t.slice(0, MAX_TITLE - 1).replace(/\s+\S*$/, "") + "…";
  return t;
}

function loadSeen() { try { const v = JSON.parse(localStorage.getItem(SEEN_KEY) || "null"); return v && Array.isArray(v.ids) ? v : null; } catch (e) { return null; } }
function saveSeen(v) { try { localStorage.setItem(SEEN_KEY, JSON.stringify({ ids: v.ids.slice(-80) })); } catch (e) {} }

export function startIntel(api) {
  /* api.shelve(target, title, src) -> bool; api.ok() -> true when the room is up */
  const flags = new URLSearchParams(location.search);
  let seen = loadSeen(); const firstVisit = !seen; if (!seen) seen = { ids: [] };
  const has = (id) => seen.ids.indexOf(id) >= 0;
  const mark = (id) => { if (!has(id)) { seen.ids.push(id); saveSeen(seen); } };
  const pending = [];
  const fresh = (ts) => { const n = Date.parse(ts); return !isFinite(n) || Date.now() - n < FRESH_MS; };
  function offer(id, target, title, ts, src) {
    if (!id || has(id)) return;
    const clean = sanitize(title);
    if (firstVisit && !fresh(ts)) { mark(id); return; }               /* a first visit does not replay the whole backlog */
    if (!TARGETS.includes(target)) target = "github";
    if (!clean) { mark(id); return; }
    pending.push({ id, target, title: clean, src });
  }
  function drain() {
    if (!pending.length || !api.ok()) return;
    const e = pending[0];
    if (api.shelve(e.target, e.title, e.src)) { pending.shift(); mark(e.id); }
  }
  setInterval(drain, 4000);

  /* 1) the feed file (same origin) */
  let feedOk = true, firstFeed = firstVisit, firstCom = firstVisit;
  async function pollFeed() {
    if (!feedOk || document.hidden) return;
    try {
      const r = await fetch(FEED_URL + "?t=" + Math.floor(Date.now() / 60000), { cache: "no-store" });
      if (!r.ok) { feedOk = false; return; }
      const j = await r.json();
      const list = Array.isArray(j) ? j : Array.isArray(j.entries) ? j.entries : [];
      const L = list.slice(-10).filter((e) => e && typeof e === "object");
      const ff = firstFeed; firstFeed = false;
      if (ff) L.slice(0, -1).forEach((e) => mark("feed:" + String(e.id || e.ts || e.title).slice(0, 60))); /* a first visit shelves only the newest */
      (ff ? L.slice(-1) : L).forEach((e) => { offer("feed:" + String(e.id || e.ts || e.title).slice(0, 60), String(e.target || "github").toLowerCase(), e.title, e.ts, "feed"); });
    } catch (e) { /* offline or malformed: try again next time */ }
  }

  /* 2) new commits on main (public, unauthenticated; ETag so unchanged polls are free) */
  let etag = null, commitsOk = true;
  async function pollCommits() {
    if (!commitsOk || document.hidden) return;
    try {
      const r = await fetch(COMMITS_URL, { headers: Object.assign({ Accept: "application/vnd.github+json" }, etag ? { "If-None-Match": etag } : {}) });
      if (r.status === 304) return;
      if (r.status === 403 || r.status === 429) { commitsOk = false; setTimeout(() => { commitsOk = true; }, 30 * 60 * 1000); return; } /* rate limited: sit out half an hour */
      if (!r.ok) return;
      etag = r.headers.get("ETag") || etag;
      const j = await r.json();
      if (!Array.isArray(j)) return;
      const cl = j.slice().reverse();
      const fc = firstCom; firstCom = false;
      if (fc) cl.slice(0, -1).forEach((c) => { if (c && c.sha) mark("sha:" + c.sha); });
      (fc ? cl.slice(-1) : cl).forEach((c) => { const m = c && c.commit; if (m && c.sha) offer("sha:" + c.sha, "github", m.message, m.committer && m.committer.date, "commit"); });
    } catch (e) { commitsOk = false; } /* blocked (CSP, offline): stop for this visit */
  }

  /* 3) the idle research loop */
  const RESEARCH = ["Cross-checking notes", "Filing the day's findings", "Reconciling the index", "Reviewing sources", "Tidying the stacks", "Linking related entries"];
  function scheduleResearch(first) {
    if (flags.get("research") === "0") return;
    const wait = first ? 150000 : 240000 + Math.random() * 180000; /* first at 2.5 min, then every 4 to 7 min */
    setTimeout(() => {
      if (!document.hidden && api.ok() && !pending.length) {
        const t = TARGETS[Math.floor(Math.random() * TARGETS.length)];
        api.shelve(t, RESEARCH[Math.floor(Math.random() * RESEARCH.length)], "research");
      }
      scheduleResearch(false);
    }, wait);
  }

  setTimeout(pollFeed, 6000); setInterval(pollFeed, 180000);
  setTimeout(pollCommits, 15000); setInterval(pollCommits, 300000);
  scheduleResearch(true);

  /* debug triggers */
  window.__CKW_SHELVE = (target, title) => { const t = TARGETS.includes(target) ? target : TARGETS[Math.floor(Math.random() * 3)]; return api.shelve(t, sanitize(title || "Debug shelving"), "debug"); };
  window.__CKW_INTEL = { sanitize, pending: () => pending.slice(), seen: () => seen.ids.slice(), pollFeed, pollCommits };
  const dbg = flags.get("shelve");
  if (dbg) setTimeout(() => window.__CKW_SHELVE(TARGETS.includes(dbg) ? dbg : null, "Debug shelving"), 3500);
}
