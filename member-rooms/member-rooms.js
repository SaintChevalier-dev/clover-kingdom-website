/* Member rooms page (staged 2026-12-25). Talks only to the login service's /api/member-rooms routes.
   The server decides who is a Member. If the server says member_required, the visitor goes back to the first room at /.
   No generation, no outside paid calls. */
(function () {
  "use strict";
  var AUTH = "https://auth.cloverkingdom.net";
  var statusEl = document.getElementById("mr-status");
  var form = document.getElementById("mr-form");
  var list = document.getElementById("mr-list");
  var quotaEl = document.getElementById("mr-quota");
  var preview = document.getElementById("mr-preview");

  function say(t) { statusEl.textContent = t; }
  function back() { location.replace("/"); }

  function api(method, path, body) {
    var opts = { method: method, credentials: "include", cache: "no-store" };
    if (body !== undefined) { opts.headers = { "Content-Type": "application/json" }; opts.body = JSON.stringify(body); }
    return fetch(AUTH + path, opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, body: j }; });
    });
  }

  function el(tag, text, cls) { var e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; }

  function showQuota(q) {
    if (!q) return;
    quotaEl.hidden = false;
    quotaEl.textContent = "";
    quotaEl.appendChild(el("h2", "Your caps"));
    var ul = el("ul");
    ul.appendChild(el("li", "New rooms today: " + q.day.createsUsed + " of " + q.day.createsCap));
    ul.appendChild(el("li", "New rooms this month: " + q.month.createsUsed + " of " + q.month.createsCap));
    ul.appendChild(el("li", "Changes today: " + q.day.changesUsed + " of " + q.day.changesCap));
    ul.appendChild(el("li", "Rooms open: " + q.rooms.open + " of " + q.rooms.cap));
    ul.appendChild(el("li", "Storage: " + q.storage.bytesUsed + " of " + q.storage.bytesCap + " bytes"));
    ul.appendChild(el("li", "Room generation: off. Charged: $0."));
    quotaEl.appendChild(ul);
  }

  function showPreview(room) {
    preview.hidden = false;
    preview.textContent = "";
    preview.setAttribute("data-start", room.start);
    preview.appendChild(el("h2", room.title));
    if (room.templateNote) preview.appendChild(el("p", room.templateNote));
    if (room.purpose) preview.appendChild(el("p", "For: " + room.purpose));
    preview.appendChild(el("p", "Start: " + room.start + ". Visitors: " + room.visibility + ". Status: " + room.status + "."));
  }

  function showRooms(rooms) {
    list.textContent = "";
    (rooms || []).forEach(function (room) {
      var li = el("li", "", "visit-item");
      li.appendChild(el("h2", room.title));
      li.appendChild(el("p", room.template + ", " + room.visibility + ", " + room.status));
      var b = el("button", "Open preview");
      b.type = "button";
      b.addEventListener("click", function () {
        api("GET", "/api/member-rooms/" + encodeURIComponent(room.roomId)).then(function (res) {
          if (res.status === 403 && res.body.error === "member_required") return back();
          if (res.status === 200) showPreview(res.body.room); else say("That preview could not be opened.");
        });
      });
      li.appendChild(b);
      list.appendChild(li);
    });
  }

  function load() {
    return api("GET", "/api/member-rooms").then(function (res) {
      if (res.status === 403 && res.body.error === "member_required") return back();
      if (res.status === 503) { say("Member rooms are not open yet."); return; }
      if (res.status !== 200) { say("Your rooms could not be loaded right now."); return; }
      form.hidden = false;
      say(res.body.rooms.length ? "Your room previews:" : "You have no room previews yet.");
      showRooms(res.body.rooms);
      showQuota(res.body.quota);
    }).catch(function () { say("Your rooms could not be loaded right now."); });
  }

  form.addEventListener("submit", function (ev) {
    ev.preventDefault();
    var body = {
      template: document.getElementById("mr-template").value,
      title: document.getElementById("mr-title").value,
      purpose: document.getElementById("mr-purpose").value,
      start: document.getElementById("mr-start").value,
      visibility: document.getElementById("mr-visibility").value
    };
    api("POST", "/api/member-rooms", body).then(function (res) {
      if (res.status === 403 && res.body.error === "member_required") return back();
      if (res.status === 201) { say("Your room preview is ready."); showPreview(res.body.room); return load(); }
      if (res.status === 429) { say("A cap was reached (" + (res.body.reason || "quota") + "). Nothing was generated and nothing was charged."); showQuota(res.body.quota); return; }
      if (res.status === 422) { say("The Kingdom will not build this room."); return; }
      if (res.status === 503) { say("Member rooms are not open yet."); return; }
      say("That room preview could not be made (" + (res.body.error || res.status) + ").");
    }).catch(function () { say("That room preview could not be made right now."); });
  });

  load();
})();
