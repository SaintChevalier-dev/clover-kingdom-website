/* Room 2 map switcher, 2026-12-29. Lists the built-in Kingdom maps, the uploaded custom maps and the generated
   desire map, and lets the visitor pick which one is the main displayed star map. Uploads are read client-side with
   FileReader and parsed by map-parser.js. All text is placed with textContent or DOM creation only.
   Uploaded maps are saved in this browser only. */
(function (root) {
  "use strict";
  var KEY = "ckw.valhalla.switcher.v1";
  var MAX_UPLOADS = 12;
  var Catalog = root.CKWValhallaCatalog;
  var Parser = root.CKWValhallaMapParser;
  var uploads = [];
  var active = "none";
  var hasDesire = false;
  var onShow = null;
  var seq = 0;

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function status(text, kind) { var n = $("st-switcher-status"); if (!n) return; n.textContent = text || ""; n.setAttribute("data-kind", kind || ""); }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ active: active, uploads: uploads })); } catch (_) { status("This browser could not save the uploaded maps. They stay for this visit only.", "warn"); }
  }
  function load() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY) || "null");
      if (s && Array.isArray(s.uploads)) {
        uploads = s.uploads.map(function (m) { return Parser.sanitizeStored(m); }).filter(Boolean).slice(0, MAX_UPLOADS);
      }
      if (s && typeof s.active === "string") active = s.active;
    } catch (_) { uploads = []; }
  }
  function findUpload(id) { for (var i = 0; i < uploads.length; i++) if (uploads[i].id === id) return uploads[i]; return null; }

  /* Resolves an id to { id, kind, map } or null. */
  function resolve(id) {
    if (id === "desire") return hasDesire ? { id: "desire", kind: "desire", map: null } : null;
    if (id === "none") return { id: "none", kind: "none", map: null };
    if (id.indexOf("builtin:") === 0) { var b = Catalog.get(id.slice(8)); return b ? { id: id, kind: "builtin", map: b } : null; }
    if (id.indexOf("upload:") === 0) { var u = findUpload(id.slice(7)); return u ? { id: id, kind: "upload", map: u } : null; }
    return null;
  }

  function fillSelect() {
    var sel = $("st-map-select");
    if (!sel) return;
    sel.textContent = "";
    function opt(value, label, group) { var o = el("option", "", label); o.value = value; group.appendChild(o); }
    if (!hasDesire && active === "none") opt("none", "No map yet (generate one below)", sel);
    if (hasDesire) opt("desire", "Your generated desire map", sel);
    var g1 = el("optgroup"); g1.label = "Kingdom maps";
    Catalog.MAPS.forEach(function (m) { opt("builtin:" + m.id, m.title, g1); });
    sel.appendChild(g1);
    if (uploads.length) {
      var g2 = el("optgroup"); g2.label = "Uploaded maps";
      uploads.forEach(function (m) { opt("upload:" + m.id, m.title, g2); });
      sel.appendChild(g2);
    }
    sel.value = active;
    var rm = $("st-map-remove");
    if (rm) rm.hidden = active.indexOf("upload:") !== 0;
  }

  function show(id, quiet) {
    var r = resolve(id) || resolve(hasDesire ? "desire" : "none");
    active = r.id;
    fillSelect();
    save();
    if (onShow) onShow(r);
    if (!quiet && r.kind !== "none") status("Now showing: " + (r.kind === "desire" ? "your generated desire map" : r.map.title) + ".", "ok");
  }

  function addUpload(map) {
    if (uploads.length >= MAX_UPLOADS) { status("You already have " + MAX_UPLOADS + " uploaded maps. Remove one before uploading another.", "warn"); return; }
    seq += 1;
    map.id = "u" + Date.now().toString(36) + seq.toString(36);
    uploads.push(map);
    show("upload:" + map.id, true);
    status("Uploaded \u201c" + map.title + "\u201d: " + map.steps.length + " stars. It is now the main displayed map.", "ok");
  }

  function readFile(file) {
    if (!file) return;
    if (file.size > Parser.MAX_BYTES) { status("That file is larger than 512 KB. Upload a smaller map.", "warn"); return; }
    if (!/\.(md|markdown|json)$/i.test(file.name || "")) { status("Only .md or .json map files can be uploaded.", "warn"); return; }
    var reader = new FileReader();
    reader.onerror = function () { status("That file could not be read.", "warn"); };
    reader.onload = function () {
      var out;
      try { out = Parser.parseUpload({ name: file.name, size: file.size }, String(reader.result || "")); }
      catch (_) { out = { ok: false, error: "That file could not be read as a map." }; }
      if (!out.ok) { status(out.error, "warn"); return; }
      addUpload(out.map);
    };
    reader.readAsText(file);
  }

  function removeActive() {
    if (active.indexOf("upload:") !== 0) return;
    var id = active.slice(7);
    var gone = findUpload(id);
    uploads = uploads.filter(function (m) { return m.id !== id; });
    show(hasDesire ? "desire" : "none", true);
    status("Removed uploaded map" + (gone ? " \u201c" + gone.title + "\u201d" : "") + ".", "ok");
  }

  function init(opts) {
    opts = opts || {};
    if (!Catalog || !Parser || !$("st-map-select")) return;
    onShow = opts.onShow || null;
    hasDesire = !!opts.hasDesire;
    load();
    /* 2026-12-29: with no saved choice and no desire map, the bridge opens on the Valhalla Room 2 Kingdom map so the holo-table shows a constellation on arrival. */
    if (!resolve(active) || active === "none") active = hasDesire ? "desire" : "builtin:room2";
    $("st-map-select").addEventListener("change", function () { show(this.value); });
    $("st-map-file").addEventListener("change", function () { var f = this.files && this.files[0]; readFile(f); this.value = ""; });
    $("st-map-remove").addEventListener("click", removeActive);
    show(active, true);
  }
  /* Called by star.js when a desire map is generated, refused or cleared. */
  function desireChanged(has, makeActive) {
    hasDesire = !!has;
    if (makeActive && hasDesire) { show("desire", true); return; }
    if (!hasDesire && active === "desire") { show("none", true); return; }
    fillSelect();
  }

  root.CKWValhallaSwitcher = { init: init, desireChanged: desireChanged, show: show, KEY: KEY };
})(typeof window !== "undefined" ? window : this);
