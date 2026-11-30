/* Human to-do list (World One D5, Jacob 2026-11-30 12:08 AM CT): in the member's study, the things only the human can do
   (yeses, keys, sign-ins, decisions), each naming the SI that asks and why, with a check-off.
   The list lives server-side on ck-sage-live (D1, keyed by the hashed member id). The page never sends a tier or an id:
   it sends the sage-pass and the server decides. Behind HUMAN_TODO (off): while off, only the owner sees it, and only with ?todo=review. */
(() => {
  const API = "https://ck-sage-live.cloverkingdom.workers.dev";
  const REVIEW = new URLSearchParams(location.search).get("todo") === "review";
  const KIND = { yes: "Your yes", key: "A key", "sign-in": "A sign-in", decision: "A decision" };
  let items = [], shown = false, inStudy = false, open = false, loading = null, reviewOpened = false;

  const btn = document.createElement("button");
  btn.type = "button"; btn.className = "study-todo-btn"; btn.hidden = true; btn.setAttribute("aria-expanded", "false"); btn.setAttribute("aria-controls", "study-todo");
  const panel = document.createElement("section");
  panel.id = "study-todo"; panel.className = "study-todo"; panel.hidden = true; panel.setAttribute("aria-labelledby", "study-todo-h");
  panel.innerHTML = '<h3 id="study-todo-h">Only you can do these</h3><p class="study-todo-sub"></p><ol class="study-todo-list"></ol>' +
    '<p class="study-todo-msg" role="status" aria-live="polite"></p><button type="button" class="study-todo-x">Close</button>';
  const list = panel.querySelector(".study-todo-list"), sub = panel.querySelector(".study-todo-sub"), msg = panel.querySelector(".study-todo-msg");
  document.body.append(btn, panel);

  const pass = async () => { try { return window.CKWGetSagePass ? await window.CKWGetSagePass() : null; } catch (_) { return null; } };
  const safeHref = (l) => { if (!l) return null; if (/^\/(?!\/)/.test(l)) return l; try { const u = new URL(l); return u.protocol === "https:" ? u.href : null; } catch (_) { return null; } };
  const openCount = () => items.filter((i) => !i.done).length;

  function setOpen(on) {
    open = !!on && shown && inStudy; panel.hidden = !open; btn.setAttribute("aria-expanded", String(open));
    if (open) setTimeout(() => panel.querySelector(".study-todo-x").focus({ preventScroll: true }), 30);
  }
  function paintBtn() { btn.hidden = !(shown && inStudy); btn.innerHTML = ""; btn.append("Your to-do"); const s = document.createElement("small"); s.textContent = openCount() ? openCount() + " waiting on you" : (items.length ? "all done" : "nothing waiting"); btn.append(s); }
  function render(review) {
    sub.textContent = (review ? "Review: members don't see this yet. " : "") + "Each one names which SI is asking and why.";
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
    paintBtn();
  }
  async function check(it, cb) {
    const want = cb.checked; cb.disabled = true; msg.textContent = "";
    try {
      const p = await pass(); if (!p) throw new Error("no pass");
      const r = await fetch(API + "/todo/check", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + p }, body: JSON.stringify({ id: it.id, done: want }) });
      if (!r.ok) throw new Error(String(r.status));
      it.done = want; cb.closest("li").classList.toggle("is-done", want); paintBtn();
      msg.textContent = want ? "Checked off. It stays checked on your other devices." : "Back on your list.";
    } catch (_) { cb.checked = !want; msg.textContent = "Couldn't save that. Try again in a moment."; }
    cb.disabled = false;
  }
  async function load() {
    if (loading) return loading;
    loading = (async () => {
      const p = await pass(); if (!p) { shown = false; paintBtn(); return; }
      try {
        const r = await fetch(API + "/todo", { headers: { Authorization: "Bearer " + p } });
        const j = r.ok ? await r.json() : null;
        shown = !!(j && j.ok && (j.enabled || (j.review && j.owner && REVIEW)));
        items = shown ? (j.items || []) : [];
        if (shown) render(!j.enabled);
      } catch (_) { shown = false; }
      paintBtn(); if (!shown) setOpen(false);
    })().finally(() => { loading = null; });
    return loading;
  }
  btn.addEventListener("click", () => setOpen(!open));
  panel.querySelector(".study-todo-x").addEventListener("click", () => { setOpen(false); btn.focus({ preventScroll: true }); });
  document.addEventListener("keydown", (e) => { if (open && e.key === "Escape") { e.stopImmediatePropagation(); setOpen(false); btn.focus({ preventScroll: true }); } }, true);
  window.addEventListener("ckw:study-state", (ev) => {
    inStudy = !!(ev && ev.detail && ev.detail.in);
    if (inStudy) load().then(() => { if (REVIEW && !reviewOpened && shown && inStudy) { reviewOpened = true; setOpen(true); } }); else setOpen(false);
    paintBtn();
  });
  try { window.__CKW_TODO = { load, state: () => ({ shown, inStudy, open, n: items.length, open_n: openCount() }) }; } catch (_) {}
})();
