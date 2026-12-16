/* Wires the homeroom on the Webverse chamber (/):
   UNIVERSE click, Kingdom intel then internet search, session proof, Sage's free-will line,
   the purchase research portal, and optional playtest notes.
   Session memory only. No storage, no card field, no pay click, no new checkout. */
import { notesFromDigest, matchKingdomIntel } from "./kingdom-intel-core.js?v=1";
import { createSession, gateClick } from "./session-proof-core.js?v=1";
import { choose } from "./free-will-core.js?v=1";
import { rowsFromSearch, approvalCard, beginResearch, selectRow, submitYes } from "./purchase-portal-core.js?v=1";

const PROOF_CLOSED = "Universe search in this tab is not done yet. Buy links stay closed until Kingdom intel is checked and an internet search finishes here.";
const PROOF_OPEN = "Universe search in this tab is done. The buy links keep the same addresses. You can open them. This page will not press them.";
const BLOCKED = "Search the UNIVERSE in this tab first. Kingdom intel is checked, then the internet. The buy link is unchanged.";

function add(parent, tag, cls, text) {
  const n = parent.ownerDocument.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  parent.appendChild(n);
  return n;
}
function clear(node) { while (node && node.firstChild) node.removeChild(node.firstChild); }

function bloop(win) {
  try {
    if (win.matchMedia && win.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const AC = win.AudioContext || win.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "sine";
    o.frequency.value = 660;
    g.gain.value = 0.03;
    o.connect(g);
    g.connect(ctx.destination);
    o.start();
    const stopAt = ctx.currentTime + 0.12;
    if (g.gain.exponentialRampToValueAtTime) g.gain.exponentialRampToValueAtTime(0.0001, stopAt);
    o.stop(stopAt);
    setTimeout(() => { try { ctx.close(); } catch (_) {} }, 400);
  } catch (_) {}
}

export function boot(doc, win) {
  if (!doc || !win || !doc.getElementById("homeroom")) return null;
  const session = createSession();
  const seen = {};
  let notes = [];
  let purchaseState = beginResearch();
  let rows = [];
  const ready = (typeof win.fetch === "function" ? win.fetch("/sage/intel-digest.json", { cache: "no-store" }) : Promise.reject())
    .then((r) => (r && r.ok ? r.json() : null))
    .then((d) => { notes = notesFromDigest(d); })
    .catch(() => { notes = []; });
  win.ckwKingdomIntel = { ready, match: (q) => matchKingdomIntel(q, notes) };
  win.ckwSessionProof = {
    proof: () => session.proof(),
    state: () => session.state()
  };

  function renderProof() {
    const el = doc.getElementById("homeroom-proof");
    if (!el) return;
    el.textContent = session.proof() ? PROOF_OPEN : PROOF_CLOSED;
    const root = doc.getElementById("homeroom");
    if (root) root.setAttribute("data-proof", session.proof() ? "open" : "closed");
  }
  function renderNotes(id, detail) {
    const box = doc.getElementById(id);
    if (!box) return;
    clear(box);
    const list = detail && Array.isArray(detail.notes) ? detail.notes : [];
    add(box, "p", "homeroom-kicker", "Kingdom intel");
    if (!list.length) add(box, "p", "homeroom-quiet", "No Kingdom note for that. The internet search follows in this same tab.");
    else list.forEach((t) => add(box, "p", "homeroom-note-line", t));
  }
  function maybeSpeak(trigger) {
    const c = choose(trigger, seen);
    seen[trigger] = c.seen;
    if (!c.speak || !c.line) return;
    const box = doc.getElementById("sage-freewill");
    const text = doc.getElementById("sage-freewill-text");
    if (text) text.textContent = c.line;
    if (box) box.hidden = false;
    bloop(win);
    try { win.dispatchEvent(new win.CustomEvent("ckw:sage-mouth", { detail: { trigger } })); } catch (_) {}
  }
  function onBuyClick(e) {
    const t = e.target;
    if (!t || !t.closest) return;
    const a = t.closest("a[href]");
    if (!a) return;
    const g = gateClick(a.getAttribute("href") || "", session.proof());
    if (!g.stripe || g.allow) return;
    if (e.preventDefault) e.preventDefault();
    const el = doc.getElementById("homeroom-proof");
    if (el) el.textContent = BLOCKED;
  }
  function paintCard() {
    const card = doc.getElementById("purchase-card");
    const hand = doc.getElementById("purchase-handoff");
    const err = doc.getElementById("purchase-error");
    if (err) err.textContent = purchaseState.error === "yes_required" ? "Type yes for this item, seller, and total." : purchaseState.error === "pick_first" ? "Pick a result first." : purchaseState.error === "bad_link" ? "That link can't be used for a handoff." : "";
    if (!card) return;
    clear(card);
    const view = approvalCard(purchaseState.row);
    if (!view) { card.hidden = true; if (hand) { hand.hidden = true; clear(hand); } return; }
    card.hidden = false;
    add(card, "p", "homeroom-kicker", "Approval");
    add(card, "p", null, "Item: " + view.item);
    add(card, "p", null, "Seller: " + view.seller);
    add(card, "p", null, "Total: " + view.total);
    add(card, "p", null, view.delivery);
    if (hand) {
      clear(hand);
      if (purchaseState.handoff) {
        hand.hidden = false;
        const a = add(hand, "a", "homeroom-handoff", "Open " + purchaseState.handoff.domain);
        a.href = purchaseState.handoff.url;
        a.target = "_blank";
        a.rel = "noopener noreferrer nofollow";
        add(hand, "p", "homeroom-quiet", "The link is yours to open. This page stops before Pay.");
      } else hand.hidden = true;
    }
  }
  function paintRows() {
    const box = doc.getElementById("purchase-rows");
    if (!box) return;
    clear(box);
    if (!rows.length) { add(box, "p", "homeroom-quiet", "No outside seller link to hand off from that search."); return; }
    rows.forEach((row, i) => {
      const b = add(box, "button", "homeroom-pick", row.name + " — " + row.seller + (row.total ? " — " + row.total : " — total not shown here"));
      b.type = "button";
      b.setAttribute("data-index", String(i));
    });
  }

  doc.addEventListener("click", onBuyClick, true);
  doc.addEventListener("auxclick", onBuyClick, true);

  win.addEventListener("ckw:kingdom-intel", (ev) => {
    const d = ev && ev.detail;
    session.noteIntel(d && d.query);
    renderNotes("universe-intel", d);
    if (doc.getElementById("purchase-panel") && !doc.getElementById("purchase-panel").hidden) renderNotes("purchase-intel", d);
  });
  win.addEventListener("ckw:universe-search", (ev) => {
    const d = ev && ev.detail;
    const search = d && d.search;
    if (!d || d.pulse === false || !search) return;
    session.noteSearch(search);
    session.noteAwareness("universe-search", search.query || "");
    if (d.source !== "purchase") maybeSpeak("universe-search");
    if (d.source === "purchase") { rows = rowsFromSearch(search); purchaseState = beginResearch(); paintRows(); paintCard(); }
    renderProof();
  });
  win.addEventListener("ckw:universe-click", (ev) => {
    session.noteClick();
    session.noteAwareness("universe-click", "UNIVERSE");
    maybeSpeak("universe-click");
    const panel = doc.getElementById("universe-panel");
    if (panel) panel.hidden = false;
    const fromHome = ev && ev.detail && ev.detail.source === "homeroom";
    const input = doc.getElementById("universe-q");
    if (!fromHome || !input) return;
    const q = input.value.trim();
    const U = win.ckwUniverseSearch;
    if (q.length >= 2 && U && typeof U.run === "function") U.run(q, "portal");
    else { try { input.focus(); } catch (_) {} }
  });

  const open = doc.getElementById("universe-open");
  if (open) open.addEventListener("click", () => {
    try { win.dispatchEvent(new win.CustomEvent("ckw:universe-click", { detail: { source: "homeroom" } })); } catch (_) {}
  });
  const form = doc.getElementById("universe-form");
  if (form) form.addEventListener("submit", (e) => {
    if (e && e.preventDefault) e.preventDefault();
    session.noteClick();
    const input = doc.getElementById("universe-q");
    const status = doc.getElementById("universe-status");
    const q = input ? input.value.trim() : "";
    if (q.length < 2) { if (status) status.textContent = "Type what to search for."; return; }
    const U = win.ckwUniverseSearch;
    if (!U || typeof U.run !== "function") { if (status) status.textContent = "The UNIVERSE search is not available in this browser."; return; }
    if (status) status.textContent = "Checking Kingdom intel, then the internet…";
    U.run(q, "portal").then((r) => {
      if (!status) return;
      status.textContent = r && r.ok ? "Kingdom intel was checked, then the internet search. It is on the UNIVERSE screen." : "Kingdom intel was checked. The internet search did not finish. Buy links stay closed.";
    }).catch(() => { if (status) status.textContent = "Kingdom intel was checked. The internet search did not finish. Buy links stay closed."; });
  });

  const purchaseOpen = doc.getElementById("purchase-open");
  const purchasePanel = doc.getElementById("purchase-panel");
  if (purchaseOpen && purchasePanel) purchaseOpen.addEventListener("click", () => {
    const show = purchasePanel.hidden;
    purchasePanel.hidden = !show;
    purchaseOpen.setAttribute("aria-expanded", show ? "true" : "false");
    if (show) { session.noteAwareness("purchase", "open"); maybeSpeak("purchase"); }
  });
  const purchaseForm = doc.getElementById("purchase-form");
  if (purchaseForm) purchaseForm.addEventListener("submit", (e) => {
    if (e && e.preventDefault) e.preventDefault();
    const input = doc.getElementById("purchase-q");
    const status = doc.getElementById("purchase-status");
    const q = input ? input.value.trim() : "";
    if (q.length < 2) { if (status) status.textContent = "Say what you want to research."; return; }
    const U = win.ckwUniverseSearch;
    if (!U || typeof U.run !== "function") { if (status) status.textContent = "The UNIVERSE search is not available in this browser."; return; }
    session.noteAwareness("purchase", q);
    maybeSpeak("purchase");
    if (status) status.textContent = "Checking Kingdom intel, then outside listings. Research stops before Pay.";
    U.run(q, "purchase").then((r) => {
      if (!status) return;
      status.textContent = r && r.ok ? "Comparison is below. Pick one, then type yes if it is the item, seller, and total you mean." : "Kingdom intel was checked. The internet search did not finish.";
    }).catch(() => { if (status) status.textContent = "Kingdom intel was checked. The internet search did not finish."; });
  });
  const rowBox = doc.getElementById("purchase-rows");
  if (rowBox) rowBox.addEventListener("click", (e) => {
    const b = e.target && e.target.closest ? e.target.closest("button[data-index]") : null;
    if (!b) return;
    const row = rows[Number(b.getAttribute("data-index"))];
    purchaseState = selectRow(purchaseState, row);
    session.noteAwareness("item", row ? row.name : "");
    maybeSpeak("item");
    paintCard();
  });
  const yesBtn = doc.getElementById("purchase-yes-btn");
  if (yesBtn) yesBtn.addEventListener("click", () => {
    const input = doc.getElementById("purchase-yes");
    purchaseState = submitYes(purchaseState, input ? input.value : "");
    paintCard();
  });

  doc.addEventListener("click", (e) => {
    const t = e.target && e.target.closest ? e.target.closest(".sp-result, .find-buy, #purchase-handoff a") : null;
    if (!t) return;
    session.noteAwareness("item", t.textContent || "");
    maybeSpeak("item");
  });

  const keep = doc.getElementById("fb-keep");
  if (keep) keep.addEventListener("click", () => {
    const u = doc.getElementById("fb-universe");
    const p = doc.getElementById("fb-purchase");
    const status = doc.getElementById("fb-status");
    const universe = u ? u.value.trim().slice(0, 1000) : "";
    const purchase = p ? p.value.trim().slice(0, 1000) : "";
    if (!universe && !purchase) { if (status) status.textContent = "Both notes are optional. Write one to keep it for this tab."; return; }
    if (!win.__CKW_HOMEROOM_NOTES) win.__CKW_HOMEROOM_NOTES = [];
    win.__CKW_HOMEROOM_NOTES.push({ universe, purchase });
    if (win.__CKW_HOMEROOM_NOTES.length > 20) win.__CKW_HOMEROOM_NOTES.shift();
    if (u) u.value = "";
    if (p) p.value = "";
    if (status) status.textContent = "Kept in this tab only. Refresh clears it.";
  });

  renderProof();
  return { session, renderProof };
}

const rootDoc = typeof document !== "undefined" ? document : null;
if (rootDoc && rootDoc.getElementById && rootDoc.getElementById("homeroom")) boot(rootDoc, window);
