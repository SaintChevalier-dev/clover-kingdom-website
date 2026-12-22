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
    if (m.isOwner) return "Wizard King";
    return paid(m) ? "Member" : "Signed in";
  }
  function renderAccount() {
    var box = $("ck-account"), nm = $("ck-account-name"), tier = $("ck-account-tier");
    var signed = !!(me && me.signedIn);
    if (box) box.hidden = !signed;
    if (nm) nm.textContent = signed ? String(me.name || me.email || "your account").slice(0, 60) : "";
    if (tier) { tier.textContent = tierLabel(me); tier.className = "ck-account-tier" + (paid(me) ? " is-member" : ""); }
    var mm = $("manage-membership-menu-btn"); if (mm) mm.hidden = !(signed && paid(me));
    var sk = $("seat-key-btn"); if (sk) sk.hidden = !(signed && paid(me));
    if (!(signed && paid(me))) closeSeatPanel();
    renderSeatStatus();
    renderOwnerLink(signed && me.isOwner === true);
    var contact = $("bug-contact-row"); if (contact) contact.hidden = signed; /* logged in: the report is tied to the login server-side */
    renderTextColor();
  }

  /* Member text color: paid Members and the owner. Guests never see the control and cannot save. */
  var draftHex = "";
  function membered() { return !!(me && me.signedIn && paid(me)); }
  function colorApi() { return window.CKWMemberTextColor || null; }
  function renderTextColor() {
    var box = $("member-text-color");
    if (box) box.hidden = !membered();
    if (!membered()) return;
    var C = colorApi();
    var saved = C ? C.publicTextColor(me && me.textColor) : null;
    if (!draftHex) draftHex = saved || "";
    paintColorDraft(draftHex, saved);
  }
  function paintColorDraft(hex, saved) {
    var C = colorApi(), preview = $("ck-mtc-preview"), status = $("ck-mtc-status"), input = $("ck-mtc-hex"), save = $("ck-mtc-save");
    var checked = C && hex ? C.validateColorInput(hex) : { ok: false, error: hex ? "bad_hex" : "empty" };
    if (input && document.activeElement !== input) input.value = hex || "";
    if (preview) {
      preview.classList.add("ckw-member-text");
      if (checked.ok) { preview.style.color = checked.hex; }
      else { preview.style.color = "#ffe3a0"; }
    }
    var sw = typeof document.querySelectorAll === "function" ? document.querySelectorAll(".ck-mtc-swatch") : [];
    for (var i = 0; i < sw.length; i++) sw[i].setAttribute("aria-pressed", C && checked.ok && sw[i].getAttribute("data-hex") === checked.hex ? "true" : "false");
    if (status) {
      status.classList.remove("is-error", "is-ok");
      if (!hex) status.textContent = saved ? "Saved color " + saved + "." : "Default member text color.";
      else if (!checked.ok && checked.error === "bad_hex") { status.textContent = "Use a 6-digit hex like #FFE3A0."; status.classList.add("is-error"); }
      else if (!checked.ok) { status.textContent = "That color is too hard to read on the dark message plate (needs contrast 4.5:1)."; status.classList.add("is-error"); }
      else { status.textContent = "Contrast " + checked.ratio.toFixed(2) + ":1 on the dark message plate."; status.classList.add("is-ok"); }
    }
    if (save) save.disabled = !checked.ok;
  }
  function buildPresets() {
    var box = $("ck-mtc-presets"), C = colorApi();
    if (!box || !C || box.childNodes.length) return;
    C.PRESETS.forEach(function (p) {
      var b = document.createElement("button");
      b.type = "button"; b.className = "ck-mtc-swatch ck-mtc-swatch-" + p.id;
      b.setAttribute("data-hex", p.hex); b.setAttribute("aria-label", p.label + " " + p.hex); b.setAttribute("aria-pressed", "false");
      b.addEventListener("click", function (e) { e.stopPropagation(); draftHex = p.hex; paintColorDraft(draftHex, C.publicTextColor(me && me.textColor)); });
      box.appendChild(b);
    });
  }
  function saveTextColor(reset) {
    var C = colorApi(), status = $("ck-mtc-status");
    if (!membered() || !C) return;
    var body = reset ? { reset: true } : null;
    if (!reset) {
      var checked = C.validateColorInput(draftHex);
      if (!checked.ok) { paintColorDraft(draftHex, C.publicTextColor(me && me.textColor)); return; }
      body = { color: checked.hex };
    }
    if (status) { status.textContent = reset ? "Resetting\u2026" : "Saving\u2026"; status.classList.remove("is-error", "is-ok"); }
    fetch(AUTH + "/api/member/text-color", { method: "POST", credentials: "include", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return null; }).then(function (j) { return { r: r, j: j }; }); })
      .then(function (o) {
        if (o.r.ok && o.j && o.j.ok) {
          me.textColor = o.j.textColor || null;
          draftHex = me.textColor || "";
          try { window.CKW_ME = me; } catch (_) {}
          C.paintOwnMessages(C.publicTextColor(me.textColor));
          paintColorDraft(draftHex, me.textColor);
          if (status) { status.textContent = reset ? "Default member text color restored." : "Text color saved."; status.classList.add("is-ok"); }
        } else if (status) {
          status.textContent = o.r.status === 401 ? "Log in as a Member to save a text color." : (o.j && o.j.error === "contrast_too_low" ? "That color is too hard to read on the dark message plate." : "The color didn't save. Please try again.");
          status.classList.add("is-error");
        }
      })
      .catch(function () { if (status) { status.textContent = "The login service couldn't be reached."; status.classList.add("is-error"); } });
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
  /* Dec 13: straight to the core (Jacob): this is for reporting an issue or bug, no "feedback" framing and no tag in front of the text */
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
    var mm = $("manage-membership-menu-btn"); if (mm) mm.addEventListener("click", function (e) { e.stopPropagation(); if (window.CKWStartPortal) window.CKWStartPortal(); else { var x = $("manage-membership-btn"); if (x) x.click(); } });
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
    window.addEventListener("ckw:me", function (ev) { me = ev && ev.detail; draftHex = ""; renderAccount(); });
    if (window.CKW_ME) me = window.CKW_ME;
    buildPresets();
    var hex = $("ck-mtc-hex");
    if (hex) hex.addEventListener("input", function () { draftHex = hex.value; paintColorDraft(draftHex, colorApi() && colorApi().publicTextColor(me && me.textColor)); });
    if (hex) hex.addEventListener("click", function (e) { e.stopPropagation(); });
    var save = $("ck-mtc-save"); if (save) save.addEventListener("click", function (e) { e.stopPropagation(); saveTextColor(false); });
    var reset = $("ck-mtc-reset"); if (reset) reset.addEventListener("click", function (e) { e.stopPropagation(); draftHex = ""; saveTextColor(true); });
    var panel = $("member-text-color"); if (panel) panel.addEventListener("click", function (e) { e.stopPropagation(); });
    renderAccount();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wire); else wire();
})();
