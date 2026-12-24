"use strict";
// Owner-only Kingdom catalogue review (2026-12-13). Community item submissions and XP intel notes wait here as pending; one click approves or
// rejects. Kits and room-conversion packs (2026-12-19) group approved items for a room or area. Nothing of the panel exists in the page unless
// GET /api/me says isOwner, and the auth Worker re-checks the owner session on every call (GET /api/catalog/queue, POST /api/catalog/review,
// GET /api/catalog/kits/queue, POST /api/catalog/kit, POST /api/catalog/kit/item, POST /api/catalog/kit/delete). All text goes in as plain text,
// never as markup. No Discord ping: a quiet in-panel badge only.
(function () {
  var API = "https://auth.cloverkingdom.net";
  var card = document.getElementById("card");
  var view = "pending";
  var kitView = "all";
  var editing = null;
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { if (k === "text") n.textContent = attrs[k]; else if (k === "class") n.className = attrs[k]; else n.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function (c) { n.appendChild(c); });
    return n;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function api(method, path, body) {
    return fetch(API + path, { method: method, credentials: "include", cache: "no-store", headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, body: j }; }); });
  }
  function neutral(signedOut) {
    clear(card);
    card.appendChild(el("p", { text: "Nothing to see here." }));
    if (signedOut) card.appendChild(el("p", { class: "muted" }, [el("a", { href: API + "/auth/login", text: "Sign in" })]));
  }
  function say(msg, ok) { var s = document.getElementById("status"); if (s) { s.textContent = msg; s.className = ok ? "ok" : "err"; } }
  function safeHref(u) { try { var x = new URL(u); return x.protocol === "https:" ? x.href : null; } catch (_) { return null; } }
  function when(iso) { var d = new Date(iso); return isNaN(d.getTime()) ? "" : d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); }
  function setBadge(n) { var b = document.getElementById("pending-badge"); if (!b) return; b.textContent = String(n); b.className = "badge" + (n ? "" : " zero"); b.setAttribute("aria-label", n + " pending"); }
  function review(kind, id, action, note) {
    say("Saving…", true);
    return api("POST", "/api/catalog/review", { kind: kind, id: id, action: action, note: note || undefined }).then(function (r) {
      if (r.body && r.body.ok) { say((action === "approve" ? "Approved" : "Rejected") + ".", true); load(); loadKits(); }
      else say(r.status === 403 ? "Only the owner can review." : "That didn't save (" + ((r.body && r.body.error) || r.status) + ").", false);
    });
  }
  function itemRow(it) {
    var href = safeHref(it.url);
    var box = el("div", { class: "item", "data-id": it.id }, [
      el("strong", { text: it.name }),
      href ? el("a", { href: href, target: "_blank", rel: "noopener noreferrer nofollow", text: it.url }) : el("span", { class: "muted", text: it.url }),
      it.why ? el("p", { text: it.why }) : el("span"),
      el("p", { class: "muted", text: "From a " + (it.submitter_tier || "guest") + (it.query ? ", searching for \u201c" + it.query + "\u201d" : "") + " \u00b7 " + when(it.created_at) + (it.review_note ? " \u00b7 note: " + it.review_note : "") })
    ]);
    if (it.status === "pending") {
      var note = el("input", { type: "text", maxlength: "200", placeholder: "Reason (optional, for reject)", "aria-label": "Reason" });
      var ok = el("button", { type: "button", class: "approve", text: "Approve" }), no = el("button", { type: "button", class: "reject", text: "Reject" });
      ok.addEventListener("click", function () { ok.disabled = no.disabled = true; review("item", it.id, "approve"); });
      no.addEventListener("click", function () { ok.disabled = no.disabled = true; review("item", it.id, "reject", note.value.trim()); });
      box.appendChild(el("div", { class: "row" }, [ok, no, note]));
    }
    return box;
  }
  function noteRow(n) {
    var box = el("div", { class: "item", "data-note": n.id }, [
      el("strong", { text: "XP intel on " + (n.item_name || "an item") }),
      el("p", { text: n.body }),
      el("p", { class: "muted", text: "From a " + (n.submitter_tier || "guest") + " \u00b7 " + when(n.created_at) })
    ]);
    if (n.status === "pending") {
      var ok = el("button", { type: "button", class: "approve", text: "Approve" }), no = el("button", { type: "button", class: "reject", text: "Reject" });
      ok.addEventListener("click", function () { ok.disabled = no.disabled = true; review("note", n.id, "approve"); });
      no.addEventListener("click", function () { ok.disabled = no.disabled = true; review("note", n.id, "reject"); });
      box.appendChild(el("div", { class: "row" }, [ok, no]));
    }
    return box;
  }
  function field(label, name, value, extra) {
    var wrap = el("label", { class: "field" }, [el("span", { text: label })]);
    var inp = el(extra && extra.area ? "textarea" : "input", Object.assign({ name: name, "aria-label": label }, extra && extra.area ? { rows: "2" } : { type: extra && extra.type ? extra.type : "text" }));
    if (extra && extra.max) inp.setAttribute("maxlength", String(extra.max));
    if (extra && extra.placeholder) inp.setAttribute("placeholder", extra.placeholder);
    inp.value = value || "";
    wrap.appendChild(inp);
    return wrap;
  }
  function kitForm(kit) {
    var box = el("form", { id: "kit-form", class: "kit-form" });
    box.appendChild(el("h2", { text: kit ? "Edit kit" : "New kit" }));
    box.appendChild(el("p", { class: "muted", text: "A kit groups approved catalogue items for a room or area. It stays hidden until you set it to approved. Items still link out to the seller." }));
    box.appendChild(field("Title", "title", kit && kit.title, { max: 80, placeholder: "Studio Kit" }));
    box.appendChild(field("Slug", "slug", kit && kit.slug, { max: 60, placeholder: "studio-kit" }));
    box.appendChild(field("Room or area", "room_type", kit && kit.room_type, { max: 40, placeholder: "studio, command room, workshop" }));
    box.appendChild(field("What this unlocks", "ability", kit && kit.ability, { max: 280, area: true, placeholder: "Short summary of the ability this kit unlocks" }));
    var st = el("label", { class: "field" }, [el("span", { text: "Status" })]);
    var sel = el("select", { name: "status", "aria-label": "Status" });
    ["pending", "approved", "rejected"].forEach(function (v) {
      var o = el("option", { value: v, text: v.charAt(0).toUpperCase() + v.slice(1) });
      if ((kit && kit.status === v) || (!kit && v === "pending")) o.setAttribute("selected", "selected");
      sel.appendChild(o);
    });
    st.appendChild(sel); box.appendChild(st);
    var save = el("button", { type: "submit", class: "approve", text: kit ? "Save kit" : "Create kit" });
    var cancel = el("button", { type: "button", text: "Clear" });
    cancel.addEventListener("click", function () { editing = null; fillKitForm(null); });
    box.appendChild(el("div", { class: "row" }, [save, cancel]));
    box.addEventListener("submit", function (e) {
      e.preventDefault();
      var body = { title: box.querySelector("[name=title]").value.trim(), slug: box.querySelector("[name=slug]").value.trim(), room_type: box.querySelector("[name=room_type]").value.trim(), ability: box.querySelector("[name=ability]").value.trim(), status: box.querySelector("[name=status]").value };
      if (kit && kit.id) body.id = kit.id;
      say("Saving kit…", true);
      api("POST", "/api/catalog/kit", body).then(function (r) {
        if (r.body && r.body.ok) { say(r.body.created ? "Kit created." : "Kit saved.", true); editing = null; fillKitForm(null); loadKits(); }
        else say("That kit didn't save (" + ((r.body && r.body.error) || r.status) + ").", false);
      });
    });
    return box;
  }
  function fillKitForm(kit) {
    var old = document.getElementById("kit-form"); if (!old || !old.parentNode) return;
    old.parentNode.replaceChild(kitForm(kit), old);
  }
  function attachRow(kit, approved) {
    var row = el("div", { class: "row attach" });
    var sel = el("select", { "aria-label": "Approved item" });
    sel.appendChild(el("option", { value: "", text: approved.length ? "Attach an approved item" : "No approved items yet" }));
    approved.forEach(function (it) { sel.appendChild(el("option", { value: it.id, text: it.name })); });
    var qty = el("input", { type: "number", min: "1", max: "99", placeholder: "Qty", "aria-label": "Quantity" });
    var note = el("input", { type: "text", maxlength: "200", placeholder: "Note (optional)", "aria-label": "Item note" });
    var add = el("button", { type: "button", class: "approve", text: "Attach" });
    add.addEventListener("click", function () {
      if (!sel.value) { say("Pick an approved item first.", false); return; }
      add.disabled = true;
      var body = { action: "attach", kit: kit.id, item: sel.value };
      if (qty.value) body.quantity = Number(qty.value);
      if (note.value.trim()) body.note = note.value.trim();
      api("POST", "/api/catalog/kit/item", body).then(function (r) {
        add.disabled = false;
        if (r.body && r.body.ok) { say("Item attached.", true); loadKits(); }
        else say("That item didn't attach (" + ((r.body && r.body.error) || r.status) + ").", false);
      });
    });
    row.appendChild(sel); row.appendChild(qty); row.appendChild(note); row.appendChild(add);
    return row;
  }
  function kitCard(kit, approved) {
    var box = el("div", { class: "item kit", "data-kit": kit.id }, [
      el("strong", { text: kit.title }),
      el("p", { class: "muted", text: kit.slug + " \u00b7 " + kit.room_type + " \u00b7 " + kit.status }),
      kit.ability ? el("p", { text: kit.ability }) : el("span")
    ]);
    (kit.items || []).forEach(function (it) {
      var line = el("div", { class: "kit-item", "data-kit-item": it.id }, [
        el("span", { text: (it.quantity ? it.quantity + " \u00d7 " : "") + it.name + (it.note ? " \u2014 " + it.note : "") + (it.status && it.status !== "approved" ? " (" + it.status + ")" : "") })
      ]);
      var rm = el("button", { type: "button", class: "reject", text: "Remove" });
      rm.addEventListener("click", function () {
        rm.disabled = true;
        api("POST", "/api/catalog/kit/item", { action: "detach", kit: kit.id, item: it.id }).then(function (r) {
          if (r.body && r.body.ok) { say("Item removed.", true); loadKits(); }
          else { rm.disabled = false; say("That item didn't come off (" + ((r.body && r.body.error) || r.status) + ").", false); }
        });
      });
      line.appendChild(rm); box.appendChild(line);
    });
    box.appendChild(attachRow(kit, approved));
    var edit = el("button", { type: "button", text: "Edit" });
    edit.addEventListener("click", function () { editing = kit; fillKitForm(kit); });
    var del = el("button", { type: "button", class: "reject", text: "Delete kit" });
    del.addEventListener("click", function () {
      del.disabled = true;
      api("POST", "/api/catalog/kit/delete", { id: kit.id }).then(function (r) {
        if (r.body && r.body.ok) { say("Kit deleted.", true); if (editing && editing.id === kit.id) { editing = null; fillKitForm(null); } loadKits(); }
        else { del.disabled = false; say("That kit didn't delete (" + ((r.body && r.body.error) || r.status) + ").", false); }
      });
    });
    box.appendChild(el("div", { class: "row" }, [edit, del]));
    return box;
  }
  function loadKits() {
    var list = document.getElementById("kit-list"); if (!list) return;
    var q = kitView === "all" ? "/api/catalog/kits/queue" : "/api/catalog/kits/queue?status=" + kitView;
    Promise.all([api("GET", q), api("GET", "/api/catalog/queue?status=approved")]).then(function (pair) {
      var r = pair[0], itemsR = pair[1];
      clear(list);
      if (!r.body || !r.body.ok) { list.appendChild(el("p", { class: "muted", text: r.status === 403 ? "Only the owner can see this." : "Kits couldn't be reached. Try again in a moment." })); return; }
      var kits = r.body.kits || [], approved = (itemsR.body && itemsR.body.ok && itemsR.body.items) || [];
      list.appendChild(el("h2", { text: "Kits (" + kits.length + ")" }));
      if (!kits.length) list.appendChild(el("p", { class: "muted", text: "None yet." }));
      kits.forEach(function (k) { list.appendChild(kitCard(k, approved)); });
    });
  }
  function load() {
    var list = document.getElementById("list"); if (!list) return;
    api("GET", "/api/catalog/queue?status=" + view).then(function (r) {
      clear(list);
      if (!r.body || !r.body.ok) { list.appendChild(el("p", { class: "muted", text: r.status === 403 ? "Only the owner can see this." : "The queue couldn't be reached. Try again in a moment." })); return; }
      var items = r.body.items || [], notes = r.body.notes || [];
      if (view === "pending") setBadge(items.length + notes.length);
      list.appendChild(el("h2", { text: "Items (" + items.length + ")" }));
      if (!items.length) list.appendChild(el("p", { class: "muted", text: "None." }));
      items.forEach(function (it) { list.appendChild(itemRow(it)); });
      list.appendChild(el("h2", { text: "XP intel notes (" + notes.length + ")" }));
      if (!notes.length) list.appendChild(el("p", { class: "muted", text: "None." }));
      notes.forEach(function (n) { list.appendChild(noteRow(n)); });
    });
  }
  function build() {
    clear(card);
    card.appendChild(el("h1", {}, [document.createTextNode("Kingdom catalogue review"), el("span", { id: "pending-badge", class: "badge zero", text: "0" })]));
    card.appendChild(el("p", { class: "muted", text: "Community items and XP intel notes from Guests and Members wait here. Approved items become quick-searchable for everyone and link out to the seller; they never get a Kingdom buy link." }));
    var tabs = el("div", { class: "tabs", role: "group", "aria-label": "Show" });
    ["pending", "approved", "rejected"].forEach(function (v) {
      var b = el("button", { type: "button", "aria-pressed": String(v === view), text: v.charAt(0).toUpperCase() + v.slice(1) });
      b.addEventListener("click", function () { view = v; Array.prototype.forEach.call(tabs.children, function (c) { c.setAttribute("aria-pressed", String(c === b)); }); load(); });
      tabs.appendChild(b);
    });
    card.appendChild(tabs);
    card.appendChild(el("p", { id: "status", role: "status" }));
    card.appendChild(el("div", { id: "list" }));
    card.appendChild(el("h2", { text: "Kits and room-conversion packs" }));
    card.appendChild(el("p", { class: "muted", text: "Group approved items into a named kit for a studio, command room, workshop or other area. Approved kits show on the catalogue page." }));
    var kitTabs = el("div", { class: "tabs", role: "group", "aria-label": "Show kits" });
    ["all", "pending", "approved", "rejected"].forEach(function (v) {
      var b = el("button", { type: "button", "aria-pressed": String(v === kitView), text: v.charAt(0).toUpperCase() + v.slice(1) });
      b.addEventListener("click", function () { kitView = v; Array.prototype.forEach.call(kitTabs.children, function (c) { c.setAttribute("aria-pressed", String(c === b)); }); loadKits(); });
      kitTabs.appendChild(b);
    });
    card.appendChild(kitTabs);
    card.appendChild(kitForm(null));
    card.appendChild(el("div", { id: "kit-list" }));
    if (view !== "pending") api("GET", "/api/catalog/queue?status=pending").then(function (r) { if (r.body && r.body.ok) setBadge((r.body.items || []).length + (r.body.notes || []).length); });
    load();
    loadKits();
  }
  api("GET", "/api/me?quiet=1").then(function (r) { return r.body; }, function () { return null; })
    .then(function (me) { if (me && me.signedIn && me.isOwner === true) build(); else neutral(!(me && me.signedIn)); });
})();
