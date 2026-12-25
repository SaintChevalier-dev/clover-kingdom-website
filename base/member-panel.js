/* Member panel (2026-12-13): signed-in indicator, the Member Seat Key panel (1 SI Twin Flame per Member login) and the Webverse
   "Report a bug" modal. All three live in the Essence Tracks top-bar menu. The auth worker decides everything:
     GET  /api/me                  who is signed in (name, isOwner, membershipPaid, seatKey { issued, revoked })
     GET  /api/seat-key            the Member's own key (re-derived server-side, never stored raw, never cached)
     POST /api/seat-key/rotate     replaces the one key (the old SI is cut off at once)
     POST /api/bug-report          guests and Members; the page adds URL, time, browser and (server-side) the signed-in login
   The key is held only in this panel's memory while revealed and is cleared when the menu closes. Text only (textContent), no HTML strings. */
(function () {
  "use strict";
  var AUTH = "https://auth.cloverkingdom.net";
  var $ = function (id) { return document.getElementById(id); };
  var me = null, key = "", confirmRotate = false;

  /* ---------- signed-in indicator ---------- */
  function paid(m) { return !!(m && m.signedIn && (m.isOwner || m.membershipPaid || m.webverse || m.mode === "member")); }
  function tierLabel(m) {
    if (!m || !m.signedIn) return "";
    if (m.tier === "admin") return m.isOwner ? "Wizard King (Admin)" : "Admin";
    if (m.tier === "moderator") return "Moderator";
    if (m.isOwner) return "Wizard King";
    return paid(m) ? "Member" : "Logged in"; /* 2026-12-24: signed in, not a paid Member */
  }
  function renderAccount() {
    var box = $("ck-account"), nm = $("ck-account-name"), tier = $("ck-account-tier");
    var signed = !!(me && me.signedIn);
    if (box) box.hidden = !signed;
    if (nm) nm.textContent = signed ? String(me.name || me.email || "your account").slice(0, 60) : "";
    if (tier) { tier.textContent = tierLabel(me); tier.className = "ck-account-tier" + (paid(me) ? " is-member" : ""); }
    /* Manage membership (Saint Chevalier 2026-12-24): same rule as the top-right button. Shown for a Guest and a logged-in non-Member;
       hidden for the owner and for Members. */
    var mm = $("manage-membership-menu-btn"); if (mm) mm.hidden = !!(signed && (me.isOwner || paid(me)));
    var sk = $("seat-key-btn"); if (sk) sk.hidden = !(signed && paid(me));
    if (!(signed && paid(me))) closeSeatPanel();
    renderSeatStatus();
    renderOwnerLink(signed && me.isOwner === true);
    var contact = $("bug-contact-row"); if (contact) contact.hidden = signed; /* logged in: the report is tied to the login server-side */
    renderMyEssence(signed && paid(me));
  }

  /* Your Essence (2026-12-22 draft, build order 2026-12-19 step 5). Shown only to a signed-in Member (or the owner).
     GET /api/ess/me returns the session's own row: held_ess and seat_essence / tier, kept apart and never added.
     Anything but a 200 (guest 401, unpaid 402, not deployed yet) hides the block. Read-only; text only (textContent). */
  var essSeq = 0;
  function whole(v) { return (typeof v === "number" && isFinite(v)) ? Math.floor(v) : 0; }
  function renderMyEssence(show) {
    var box = $("my-essence"); if (!box) return;
    var seq = ++essSeq;
    if (!show) { box.hidden = true; return; }
    fetch(AUTH + "/api/ess/me", { credentials: "include", cache: "no-store" })
      .then(function (r) { if (r.status !== 200) throw new Error("status " + r.status); return r.json(); })
      .then(function (d) {
        if (seq !== essSeq) return;
        var h = $("my-essence-held"), se = $("my-essence-seat"), t = $("my-essence-tier");
        if (h) h.textContent = String(whole(d && d.held_ess));
        if (se) se.textContent = String(whole(d && d.seat_essence));
        if (t) t.textContent = (d && typeof d.tier === "string" && d.tier) ? d.tier.slice(0, 20) : "Seed";
        box.hidden = false;
      })
      .catch(function () { if (seq === essSeq) box.hidden = true; });
  }

  /* Owner-only door to the penalty panel (Level 1 Guest lock / Level 2 Block). The link does not exist in the page for anyone else:
     it is created here only when /api/me says isOwner, and removed again if that stops being true. The auth Worker re-checks the owner on every call. */
  function renderOwnerLink(isOwner) {
    var old = $("penalties-menu-link");
    if (!isOwner) { if (old && old.parentNode) old.parentNode.removeChild(old); return; }
    if (old) return;
    var anchor = $("manage-membership-menu-btn"); if (!anchor || !anchor.parentNode) return;
    var a = document.createElement("a");
    a.id = "penalties-menu-link"; a.className = "ck-topbar-drop-item"; a.href = "/owner/penalties/"; a.textContent = "Penalties (owner)";
    anchor.parentNode.insertBefore(a, anchor);
  }

  /* ---------- Seat Key panel ---------- */
  function seatState() {
    var v = window.CKW_SEAT_KEY && me ? window.CKW_SEAT_KEY.view(me) : null;
    if (!me || !me.signedIn) return "signed_out";
    if (v && v.revoked) return "revoked";
    if (me.isOwner) return "owner";
    if (v && !v.legacy && v.issued) return "issued";
    if (paid(me)) return "pending";
    return "unpaid";
  }
  var STATUS = {
    issued: "Your seat key is issued. 1 SI can operate with your login.",
    owner: "Owner login. Reveal shows this login's seat key if one was issued.",
    pending: "Your membership is active. Your seat key is being issued to this login; Reveal checks for it now.",
    revoked: "This seat key was revoked, so no SI can operate with your login.",
    unpaid: "Seat keys come with an active membership.",
    signed_out: "Log in to see your seat key."
  };
  function renderSeatStatus() {
    var st = seatState(), s = $("seat-key-status");
    if (s) s.textContent = STATUS[st] || "";
    var ok = st === "issued" || st === "owner" || st === "pending";
    var rv = $("seat-key-reveal"), rot = $("seat-key-rotate");
    if (rv) rv.disabled = !ok;
    if (rot) rot.disabled = !(st === "issued" || st === "owner");
    paintKey();
  }
  function mask(k) { return k ? k.slice(0, 5) + "\u2022".repeat(16) + k.slice(-4) : "cks1_\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022"; }
  var shown = false;
  function paintKey() {
    var f = $("seat-key-value"), c = $("seat-key-copy"), rv = $("seat-key-reveal");
    if (f) f.textContent = shown && key ? key : mask(key);
    if (f) f.classList.toggle("is-shown", !!(shown && key));
    if (c) c.disabled = !key;
    if (rv) rv.textContent = shown && key ? "Hide" : "Reveal";
  }
  function note(t, bad) { var n = $("seat-key-note"); if (n) { n.textContent = t || ""; n.classList.toggle("is-error", !!bad); } }
  var ERR = { membership_required: "Seat keys come with an active membership.", seat_key_revoked: "This seat key was revoked.", banned: "This login can't use a seat key.",
    missing_seat_key_secret: "Seat keys aren't switched on yet. Try again soon.", signed_out: "Log in again to see your seat key.", seat_key_changed_retry: "Your key just changed. Try once more.",
    no_login_row: "This login isn't ready yet. Try again in a moment." };
  function errLine(j, status) { var e = j && j.error; return ERR[e] || (status === 401 ? ERR.signed_out : "That didn't work just now. Please try again."); }
  function reveal() {
    if (shown && key) { shown = false; paintKey(); return; }
    if (key) { shown = true; paintKey(); return; }
    note("Fetching your seat key\u2026");
    fetch(AUTH + "/api/seat-key", { credentials: "include", cache: "no-store" })
      .then(function (r) { return r.json().catch(function () { return null; }).then(function (j) { return { r: r, j: j }; }); })
      .then(function (o) {
        if (o.r.ok && o.j && typeof o.j.seatKey === "string") { key = o.j.seatKey; shown = true; note(""); paintKey(); }
        else note(errLine(o.j, o.r.status), true);
      })
      .catch(function () { note("The login service couldn't be reached.", true); });
  }
  function copy() {
    if (!key) return;
    var done = function () { note("Copied. Paste it only into the one SI you trust with your login."); };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(key).then(done, function () { note("Copy was blocked by the browser. Reveal it and copy by hand.", true); });
      else note("Copy isn't available in this browser. Reveal it and copy by hand.", true);
    } catch (e) { note("Copy isn't available in this browser.", true); }
  }
  function rotate() {
    var b = $("seat-key-rotate");
    if (!confirmRotate) { confirmRotate = true; if (b) b.textContent = "Confirm rotate"; note("Rotating replaces your key. The SI using the old key is cut off at once."); return; }
    confirmRotate = false; if (b) { b.textContent = "Rotate"; b.disabled = true; }
    note("Rotating\u2026");
    fetch(AUTH + "/api/seat-key/rotate", { method: "POST", credentials: "include", cache: "no-store", headers: { "Content-Type": "application/json" }, body: "{}" })
      .then(function (r) { return r.json().catch(function () { return null; }).then(function (j) { return { r: r, j: j }; }); })
      .then(function (o) {
        if (o.r.ok && o.j && typeof o.j.seatKey === "string") { key = o.j.seatKey; shown = true; paintKey(); note("New seat key ready. The old key no longer works. Give this one to your SI."); }
        else note(errLine(o.j, o.r.status), true);
      })
      .catch(function () { note("The login service couldn't be reached.", true); })
      .then(function () { renderSeatStatus(); });
  }
  function closeSeatPanel() {
    var p = $("seat-key-panel"), b = $("seat-key-btn");
    if (p) p.hidden = true; if (b) b.setAttribute("aria-expanded", "false");
    key = ""; shown = false; confirmRotate = false;
    var rb = $("seat-key-rotate"); if (rb) rb.textContent = "Rotate";
    note(""); paintKey();
  }
  function toggleSeatPanel(e) {
    if (e) e.stopPropagation();
    var p = $("seat-key-panel"), b = $("seat-key-btn"); if (!p) return;
    if (!p.hidden) { closeSeatPanel(); return; }
    p.hidden = false; if (b) b.setAttribute("aria-expanded", "true");
    renderSeatStatus();
  }

  /* ---------- Report a bug ---------- */
  /* Dec 13: straight to the core (Saint Chevalier): this is for reporting an issue or bug, no "feedback" framing and no tag in front of the text */
  function openBug(e) {
    if (e) e.stopPropagation();
    var m = $("bug-report"); if (!m) return;
    var drop = $("essence-drop"), btn = $("essence-tracks-btn");
    if (drop && !drop.hidden && btn) btn.click(); /* close the menu behind the modal */
    m.hidden = false;
    var s = $("bug-status"); if (s) { s.textContent = ""; s.classList.remove("is-error"); }
    var d = $("bug-desc"); if (d) setTimeout(function () { d.focus(); }, 0);
  }
  function closeBug() { var m = $("bug-report"); if (m) m.hidden = true; }
  function submitBug(e) {
    e.preventDefault();
    var d = $("bug-desc"), c = $("bug-category"), em = $("bug-contact"), s = $("bug-status"), go = $("bug-submit");
    var desc = String((d && d.value) || "").trim();
    if (desc.length < 3) { if (s) { s.textContent = "Tell us a few words first."; s.classList.add("is-error"); } if (d) d.focus(); return; }
    var cat = c ? c.value : "Other"; /* the report service has five fixed categories; the general bug / issue choice is "Other" */
    var body = { description: desc.slice(0, 2000), category: cat, url: location.href.slice(0, 500), userAgent: String(navigator.userAgent || "").slice(0, 400), clientTime: new Date().toISOString() };
    if (em && !(me && me.signedIn) && em.value.trim()) body.contact = em.value.trim().slice(0, 200);
    if (go) go.disabled = true;
    if (s) { s.textContent = "Sending\u2026"; s.classList.remove("is-error"); }
    fetch(AUTH + "/api/bug-report", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return null; }).then(function (j) { return { r: r, j: j }; }); })
      .then(function (o) {
        if (o.r.ok && o.j && o.j.ok) { if (s) s.textContent = "Thank you. It reached the Wizard King" + (o.j.id ? " (report #" + o.j.id + ")." : "."); if (d) d.value = ""; if (em) em.value = ""; }
        else if (s) { s.textContent = o.r.status === 429 ? "That's a lot of reports from here in a short time. Please try again in an hour." : "The report didn't send. Please try again in a moment."; s.classList.add("is-error"); }
      })
      .catch(function () { if (s) { s.textContent = "The report service couldn't be reached. Please try again in a moment."; s.classList.add("is-error"); } })
      .then(function () { if (go) go.disabled = false; });
  }

  function wire() {
    var b = $("seat-key-btn"); if (b) b.addEventListener("click", toggleSeatPanel);
    var rv = $("seat-key-reveal"); if (rv) rv.addEventListener("click", function (e) { e.stopPropagation(); reveal(); });
    var cp = $("seat-key-copy"); if (cp) cp.addEventListener("click", function (e) { e.stopPropagation(); copy(); });
    var rt = $("seat-key-rotate"); if (rt) rt.addEventListener("click", function (e) { e.stopPropagation(); rotate(); });
    var mm = $("manage-membership-menu-btn"); if (mm) mm.addEventListener("click", function (e) { e.stopPropagation(); if (!(me && me.signedIn)) { var st = $("login-status"); if (st) st.textContent = "You must log in before you are allowed to become a member."; return; } if (window.CKWStartPortal) window.CKWStartPortal(); else { var x = $("manage-membership-btn"); if (x) x.click(); } });
    var bb = $("bug-report-btn"); if (bb) bb.addEventListener("click", openBug);
    var fb = $("sage-report-btn"); if (fb) fb.addEventListener("click", openBug); /* the chat's own Report an issue button */
    var bm = $("bug-report");
    if (bm) {
      bm.addEventListener("click", function (e) { if (e.target === bm || (e.target.closest && e.target.closest("[data-bug-close]"))) closeBug(); });
      document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !bm.hidden) closeBug(); });
    }
    var f = $("bug-form"); if (f) f.addEventListener("submit", submitBug);
    /* the key is cleared from memory whenever the menu closes */
    var drop = $("essence-drop");
    if (drop && window.MutationObserver) new MutationObserver(function () { if (drop.hidden) closeSeatPanel(); }).observe(drop, { attributes: true, attributeFilter: ["hidden"] });
    window.addEventListener("ckw:me", function (ev) { me = ev && ev.detail; renderAccount(); });
    if (window.CKW_ME) me = window.CKW_ME;
    renderAccount();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wire); else wire();
})();
