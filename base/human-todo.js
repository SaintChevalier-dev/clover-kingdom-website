/* Human to-do board (World One D5). Saint Chevalier, 2026-11-30: 12:08 AM CT "let's put it in the webverse somewhere... everybody
   needs one, especially if they have a lot of SI"; 12:19 AM "make the board have up to six things at a time on it, and as
   things are done, they get crossed off and essence is gained"; 12:20 AM: the board is the wall of pinned parchment notes.
   - The study's pinboard shows up to 6 open items (short title + the SI asking). The rest wait in line on the server and
     fill a slot as one is done. Tap a note to open it in the side panel (the full detail view) and check it off there.
   - A checked note is crossed out for a moment, then the next one in line takes its place; the server logs +1 essence
     tally per item (a tally, not a coin), once per item.
   - While the board is up, the member's milestone notes (account, first talk, passage...) move into the panel under
     "Your steps so far" and still open their cards. With no open items the wall goes back to the milestones.
   - The list lives server-side on ck-sage-live (keyed by the hashed member id). The page sends only the sage-pass.
   - Behind HUMAN_TODO (off): while off, only the owner sees it, and only with ?todo=review.
   Own files only (human-todo.js/.css); the scene and base.js are untouched: the wall's note count follows the
   existing ckw:essence event, re-sent with the board's count. */
(() => {
  const API = "https://ck-sage-live.cloverkingdom.workers.dev";
  const REVIEW = new URLSearchParams(location.search).get("todo") === "review";
  const KIND = { yes: "Your yes", key: "A key", "sign-in": "A sign-in", decision: "A decision" };
  const CROSS_MS = 1600;
  let items = [], shown = false, inStudy = false, open = false, loading = null, reviewOpened = false;
  let waiting = 0, tally = 0, isReview = false, crossing = new Set(), realEssence = null, raf = 0;

  /* --- the side panel (full detail view) --- */
  const btn = document.createElement("button");
  btn.type = "button"; btn.className = "study-todo-btn"; btn.hidden = true; btn.setAttribute("aria-expanded", "false"); btn.setAttribute("aria-controls", "study-todo");
  const panel = document.createElement("section");
  panel.id = "study-todo"; panel.className = "study-todo"; panel.hidden = true; panel.setAttribute("aria-labelledby", "study-todo-h");
  panel.innerHTML = '<h3 id="study-todo-h">Only you can do these</h3><p class="study-todo-sub"></p>' +
    '<p class="study-todo-tally" aria-live="polite"></p><ol class="study-todo-list"></ol><p class="study-todo-queue"></p>' +
    '<p class="study-todo-msg" role="status" aria-live="polite"></p>' +
    '<div class="study-todo-steps" hidden><h4>Your steps so far</h4><ul></ul></div>' +
    '<button type="button" class="study-todo-x">Close</button>';
  const list = panel.querySelector(".study-todo-list"), sub = panel.querySelector(".study-todo-sub"), msg = panel.querySelector(".study-todo-msg");
  const tallyEl = panel.querySelector(".study-todo-tally"), queueEl = panel.querySelector(".study-todo-queue");
  const stepsBox = panel.querySelector(".study-todo-steps"), stepsList = stepsBox.querySelector("ul");
  /* --- the wall: labels over the scene's pinned notes, in the study's own note style --- */
  const wall = document.createElement("div");
  wall.className = "study-ui todo-wall"; wall.hidden = true; wall.setAttribute("aria-label", "Your to-do board");
  wall.innerHTML = '<ol class="study-notes"></ol>';
  const wallList = wall.querySelector("ol");
  document.body.append(wall, btn, panel);

  const pass = async () => { try { return window.CKWGetSagePass ? await window.CKWGetSagePass() : null; } catch (_) { return null; } };
  const safeHref = (l) => { if (!l) return null; if (/^\/(?!\/)/.test(l)) return l; try { const u = new URL(l); return u.protocol === "https:" ? u.href : null; } catch (_) { return null; } };
  const openItems = () => items.filter((i) => !i.done || crossing.has(i.id));
  const shortTitle = (t) => { if (t.length <= 30) return t; const cut = t.slice(0, 30); return cut.slice(0, Math.max(cut.lastIndexOf(" "), 18)).replace(/[,:;.-]+$/, "") + "…"; };
  const boardOn = () => shown && inStudy && openItems().length > 0;

  /* the scene shows one pinned note per "step"; while the board is up it shows one per board item */
  function syncWall() {
    const on = boardOn();
    document.body.classList.toggle("ckw-todo-wall", on);
    wall.hidden = !on;
    const base = realEssence || window.CKW_ESSENCE || { turns: 0, steps: 0, objects: [] };
    const detail = on ? { ...base, steps: Math.min(6, openItems().length), __todo: true } : { ...base, __todo: true };
    window.dispatchEvent(new CustomEvent("ckw:essence", { detail }));
    mirrorSteps();
    kick();
  }
  window.addEventListener("ckw:essence", (ev) => {
    const d = ev && ev.detail; if (!d || d.__todo) return;
    realEssence = d;
    if (boardOn()) setTimeout(syncWall, 0); /* after the scene has applied the page's own count */
  });
  /* the milestone notes base.js renders stay reachable: mirrored into the panel, each opening its own card */
  function mirrorSteps() {
    const src = [...document.querySelectorAll(".study-ui:not(.todo-wall) .study-notes li button")];
    const on = boardOn() && src.length > 0;
    stepsBox.hidden = !on;
    if (!on) { stepsList.replaceChildren(); return; }
    stepsList.replaceChildren(...src.map((b) => {
      const li = document.createElement("li"), m = document.createElement("button");
      m.type = "button"; m.textContent = b.textContent; m.addEventListener("click", () => { setOpen(false); b.click(); });
      li.append(m); return li;
    }));
  }
  function placeWall() {
    raf = 0;
    if (!boardOn()) return;
    const api = window.__CKW_SAGE3D, anchors = (api && api.anchors && api.anchors("study")) || [];
    [...wallList.children].forEach((li, k) => {
      const a = anchors.find((x) => x.key === "note" + k);
      if (!a || !a.vis) { li.style.opacity = "0"; li.style.pointerEvents = "none"; return; }
      li.style.opacity = "1"; li.style.pointerEvents = "";
      li.style.transform = `translate(${a.x}px, ${a.y}px) translate(-50%, -50%)`;
    });
    raf = requestAnimationFrame(placeWall);
  }
  const kick = () => { if (!raf && boardOn()) raf = requestAnimationFrame(placeWall); };

  function renderWall() {
    wallList.replaceChildren(...openItems().slice(0, 6).map((it) => {
      const li = document.createElement("li"), b = document.createElement("button");
      li.className = "todo-note" + (it.done ? " is-crossed" : ""); li.dataset.id = it.id;
      b.type = "button"; b.setAttribute("aria-label", it.title + ", asked by " + it.seat + (it.done ? ", done" : ""));
      const t = document.createElement("span"); t.className = "todo-note-t"; t.textContent = shortTitle(it.title);
      const s = document.createElement("small"); s.textContent = it.seat;
      b.append(t, s); b.addEventListener("click", () => focusItem(it.id));
      li.style.opacity = "0"; li.append(b); return li;
    }));
  }
  function focusItem(id) {
    setOpen(true);
    const el = document.getElementById("todo-" + id);
    if (el) { const li = el.closest("li"); li.classList.add("is-focus"); li.scrollIntoView({ block: "nearest" }); setTimeout(() => el.focus({ preventScroll: true }), 60); setTimeout(() => li.classList.remove("is-focus"), 1800); }
  }
  function setOpen(on) {
    open = !!on && shown && inStudy; panel.hidden = !open; btn.setAttribute("aria-expanded", String(open));
    if (open && !panel.contains(document.activeElement)) setTimeout(() => { if (!panel.contains(document.activeElement)) panel.querySelector(".study-todo-x").focus({ preventScroll: true }); }, 30);
  }
  function paint() {
    const n = items.filter((i) => !i.done).length;
    btn.hidden = !(shown && inStudy); btn.replaceChildren("Your to-do");
    const s = document.createElement("small");
    s.textContent = n ? n + " on your board" + (waiting ? " · +" + waiting + " waiting" : "") : (items.length ? "all done" : "nothing waiting");
    btn.append(s);
    tallyEl.textContent = "Essence tally: " + tally + " (one for each thing you finish; a count, not a coin)";
    queueEl.textContent = waiting ? "+" + waiting + " waiting in line. Each one takes the next free spot on your board." : "";
  }
  function render() {
    sub.textContent = (isReview ? "Review: members don't see this yet. " : "") + "Up to six at a time, pinned on your wall. Each one names which SI is asking and why.";
    list.replaceChildren(...items.map((it) => {
      const li = document.createElement("li"); li.className = "study-todo-item" + (it.done ? " is-done" : "");
      const id = "todo-" + it.id;
      const cb = document.createElement("input"); cb.type = "checkbox"; cb.id = id; cb.checked = !!it.done;
      const lab = document.createElement("label"); lab.htmlFor = id; lab.className = "study-todo-title"; lab.textContent = it.title;
      const who = document.createElement("p"); who.className = "study-todo-who"; who.textContent = (KIND[it.kind] || "A decision") + " · asked by " + it.seat;
      const why = document.createElement("p"); why.className = "study-todo-why"; why.textContent = it.reason || "";
      li.append(cb, lab, who, why);
      const href = safeHref(it.link);
      if (href) { const a = document.createElement("a"); a.href = href; a.textContent = "Open"; a.className = "study-todo-link"; if (/^https:/.test(href)) { a.target = "_blank"; a.rel = "noopener noreferrer"; } li.append(a); }
      cb.addEventListener("change", () => check(it, cb));
      return li;
    }));
    if (!items.length) { const li = document.createElement("li"); li.className = "study-todo-empty"; li.textContent = "Nothing is waiting on you right now. When one of your SIs needs a yes, a key or a decision, it shows up here."; list.append(li); }
    renderWall(); paint(); syncWall();
  }
  async function check(it, cb) {
    const want = cb.checked; cb.disabled = true; msg.textContent = "";
    try {
      const p = await pass(); if (!p) throw new Error("no pass");
      const r = await fetch(API + "/todo/check", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + p }, body: JSON.stringify({ id: it.id, done: want }) });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j) throw new Error(String(r.status));
      it.done = want; if (j.essence) tally = +j.essence.tally || 0;
      cb.closest("li").classList.toggle("is-done", want);
      msg.textContent = want ? (j.awarded > 0 ? "Crossed off. Essence +" + j.awarded + " on your tally." : "Crossed off.") + " It stays done on your other devices." : "Back on your board.";
      if (want) { crossing.add(it.id); const note = wallList.querySelector(`li[data-id="${it.id}"]`); if (note) note.classList.add("is-crossed"); paint(); setTimeout(() => { crossing.delete(it.id); load(true); }, CROSS_MS); }
      else load(true);
    } catch (_) { cb.checked = !want; msg.textContent = "Couldn't save that. Try again in a moment."; }
    cb.disabled = false;
  }
  async function load(keepOpen) {
    if (loading) return loading;
    loading = (async () => {
      const p = await pass(); if (!p) { shown = false; paint(); syncWall(); return; }
      try {
        const r = await fetch(API + "/todo", { headers: { Authorization: "Bearer " + p } });
        const j = r.ok ? await r.json() : null;
        shown = !!(j && j.ok && (j.enabled || (j.review && j.owner && REVIEW)));
        items = shown ? (j.items || []) : []; waiting = shown ? +j.waiting || 0 : 0;
        tally = shown && j.essence ? +j.essence.tally || 0 : 0; isReview = !!(j && !j.enabled);
        if (shown) render();
      } catch (_) { shown = false; }
      paint(); syncWall(); if (!shown && !keepOpen) setOpen(false);
    })().finally(() => { loading = null; });
    return loading;
  }
  btn.addEventListener("click", () => setOpen(!open));
  panel.querySelector(".study-todo-x").addEventListener("click", () => { setOpen(false); btn.focus({ preventScroll: true }); });
  document.addEventListener("keydown", (e) => { if (open && e.key === "Escape") { e.stopImmediatePropagation(); setOpen(false); btn.focus({ preventScroll: true }); } }, true);
  window.addEventListener("ckw:study-state", (ev) => {
    inStudy = !!(ev && ev.detail && ev.detail.in);
    if (inStudy) load().then(() => { if (REVIEW && !reviewOpened && shown && inStudy) { reviewOpened = true; setOpen(true); } });
    else { setOpen(false); syncWall(); }
    paint();
  });
  try { window.__CKW_TODO = { load, state: () => ({ shown, inStudy, open, n: items.length, open_n: items.filter((i) => !i.done).length, waiting, tally, wall: wall.hidden ? 0 : wallList.children.length, notes: (window.__CKW_SAGE3D && window.__CKW_SAGE3D.anchors ? (window.__CKW_SAGE3D.anchors("study") || []).filter((a) => /^note/.test(a.key)).length : -1) }) }; } catch (_) {}
})();
