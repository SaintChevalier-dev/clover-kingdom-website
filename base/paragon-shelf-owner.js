/* Owner-only "Update shelf percentages" control (Dec 23 2026 3:06 AM CT).
   Shown only when /api/me says isOwner. The auth Worker re-checks the owner on every call (POST /api/owner/paragon-capacity/refresh),
   so hiding the button is only presentation.
   What it does: asks the Worker, as the owner, for the latest reading Paragon posted, and repaints the shelf bars from it.
   What it cannot do: a browser cannot read Paragon's disks. If Paragon has not posted a newer reading, the numbers do not change,
   and the status line says so with the reading time. It never accepts typed-in percentages. */
(function () {
  "use strict";
  var AUTH = "https://auth.cloverkingdom.net";
  var box = null, btn = null, status = null, busy = false;

  function shelvesApi() {
    var g = window.__CKW_SHELVES || null;
    if (g && g.userData && g.userData.api) return g.userData.api;
    return null;
  }
  function findShelves() {
    var api = shelvesApi();
    if (api) return api;
    try {
      var s3 = window.__CKW_SAGE3D;
      var cam = s3 && s3.camera && s3.camera();
      var scene = cam; while (scene && scene.parent) scene = scene.parent;
      var lib = scene && scene.getObjectByName ? scene.getObjectByName("LibraryShelves") : null;
      return lib && lib.userData ? lib.userData.api : null;
    } catch (_) { return null; }
  }
  function ctTime(iso) {
    var t = Date.parse(iso || "");
    if (!isFinite(t)) return "unknown time";
    try { return new Date(t).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " CT"; }
    catch (_) { return new Date(t).toISOString(); }
  }
  function say(text) { if (status) status.textContent = text; }

  function build() {
    if (box) return;
    box = document.createElement("div");
    box.id = "paragon-shelf-owner";
    box.setAttribute("role", "region");
    box.setAttribute("aria-label", "Paragon shelf percentages (owner)");
    box.style.cssText = "position:fixed;left:12px;bottom:12px;z-index:40;max-width:280px;padding:8px 10px;border:1px solid #c9a24e;border-radius:8px;background:rgba(18,12,6,0.86);color:#f4e6c0;font:13px/1.35 Georgia,serif";
    btn = document.createElement("button");
    btn.type = "button";
    btn.id = "paragon-shelf-owner-update";
    btn.textContent = "Update shelf percentages";
    btn.style.cssText = "cursor:pointer;padding:5px 9px;border:1px solid #c9a24e;border-radius:6px;background:#3a2a10;color:#f8ecc8;font:inherit";
    status = document.createElement("div");
    status.id = "paragon-shelf-owner-status";
    status.setAttribute("role", "status");
    status.style.cssText = "margin-top:6px;font-size:12px";
    box.appendChild(btn); box.appendChild(status);
    document.body.appendChild(box);
    btn.addEventListener("click", update);
  }
  function remove() { if (box && box.parentNode) box.parentNode.removeChild(box); box = btn = status = null; }

  function update() {
    if (busy) return;
    busy = true; btn.disabled = true; say("Checking the latest Paragon disk reading...");
    fetch(AUTH + "/api/owner/paragon-capacity/refresh", { method: "POST", credentials: "include", cache: "no-store", headers: { "Content-Type": "application/json" }, body: "{}" })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, status: r.status, body: j }; }); })
      .then(function (res) {
        if (!res.ok) { say(res.status === 401 || res.status === 403 ? "Only the owner login can update the shelf percentages." : "Update failed (" + res.status + ")."); return; }
        var b = res.body || {};
        var api = findShelves();
        var paint = api && api.setCapacity ? Promise.resolve(api.setCapacity(b.volumes && b.volumes.length ? b : null)) : Promise.resolve(null);
        return paint.then(function () {
          if (!b.readAt) { say("No Paragon disk reading has been posted yet. The bars stay hidden."); return; }
          var when = ctTime(b.readAt);
          if (b.stale) { say("The latest Paragon disk reading is from " + when + ", older than 30 minutes, so the bars stay hidden. A fresh reading has to be posted from Paragon."); return; }
          var parts = [];
          (b.volumes || []).forEach(function (v) { if (v.totalBytes > 0) parts.push(v.disk + " " + (Math.round(v.usedBytes / v.totalBytes * 1000) / 10) + "%"); });
          say("Showing the Paragon disk reading from " + when + ": " + parts.join(", ") + ". This re-reads what Paragon last posted; a newer disk reading has to be posted from Paragon.");
        });
      })
      .catch(function () { say("Update failed: the login service could not be reached."); })
      .then(function () { busy = false; if (btn) btn.disabled = false; });
  }

  function apply(me) {
    if (me && me.signedIn && me.isOwner === true) build(); else remove();
  }
  window.addEventListener("ckw:me", function (ev) { apply(ev && ev.detail); });
  if (window.CKW_ME) apply(window.CKW_ME);
  fetch(AUTH + "/api/me?quiet=1", { credentials: "include", cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).then(apply).catch(function () {});
})();
