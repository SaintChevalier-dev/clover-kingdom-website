/* Room 2 custom map parser, 2026-12-29. Turns an uploaded .md or .json map into plain-text star-map data.
   Pure functions, no DOM: every returned string is plain text and is only ever placed with textContent.
   Limits: 512 KB per file, 60 steps per map. Empty, binary, oversized and malformed uploads are refused with a reason. */
(function (root) {
  "use strict";
  var MAX_BYTES = 512 * 1024;
  var MAX_STEPS = 60;
  var MAX_TITLE = 120;
  var MAX_TEXT = 600;
  var SCHEMA = "ckw.valhalla.upload.v1";

  function byteLength(s) {
    if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(s).length;
    return unescape(encodeURIComponent(s)).length;
  }
  function clean(s, max) {
    s = String(s == null ? "" : s);
    s = s.replace(/<!--[\s\S]*?-->/g, " ");
    s = s.replace(/<\s*(script|style|iframe|object|embed|template|noscript)\b[\s\S]*?<\s*\/\s*\1\s*>/gi, " ");
    s = s.replace(/<[^>]*>/g, " ");
    s = s.replace(/[<>]/g, " ");
    s = s.replace(/!?\[([^\]]*)\]\(\s*(?:javascript|data|vbscript):[^)]*\)/gi, "$1");
    s = s.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1");
    s = s.replace(/\b(?:javascript|vbscript)\s*:/gi, "");
    s = s.replace(/[*_`~]+/g, "");
    s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, "");
    s = s.replace(/\s+/g, " ").trim();
    if (max && s.length > max) s = s.slice(0, max - 1).trim() + "\u2026";
    return s;
  }
  function normStatus(s) {
    s = String(s || "").toLowerCase().trim();
    if (/^(done|complete|completed|finished|\u2713|x)$/.test(s)) return "done";
    if (/^(current|in progress|in-progress|doing|active|now|you are here)$/.test(s)) return "current";
    return "ahead";
  }
  /* Pulls "[done]", "(current)", "status: done", "owner: X" and "notes: Y" out of a step line. */
  function parseStepLine(raw) {
    var text = String(raw || "");
    var status = null, owner = "", notes = "";
    text = text.replace(/^\s*\[([ xX\u2713])\]\s*/, function (_, m) { status = m === " " ? "ahead" : "done"; return ""; });
    text = text.replace(/\[(done|complete|completed|current|in progress|ahead|todo|to do)\]/i, function (_, m) { status = normStatus(m); return ""; });
    text = text.replace(/\(\s*(done|complete|completed|current|in progress|ahead|todo)\s*\)/i, function (_, m) { if (!status) status = normStatus(m); return ""; });
    var nm = text.match(/(?:^|\s|[|\u00b7;-])\s*notes?\s*:\s*(.+)$/i);
    if (nm) { notes = nm[1]; text = text.slice(0, nm.index); }
    var om = text.match(/(?:^|\s|[|\u00b7;-])\s*owner\s*:\s*([^|\u00b7;]+)/i);
    if (om) { owner = om[1]; text = text.slice(0, om.index) + " " + text.slice(om.index + om[0].length); }
    var sm = text.match(/(?:^|\s|[|\u00b7;-])\s*status\s*:\s*([a-z -]+)/i);
    if (sm) { if (!status) status = normStatus(sm[1]); text = text.slice(0, sm.index) + " " + text.slice(sm.index + sm[0].length); }
    text = text.replace(/\*\*/g, "").replace(/[|\u00b7;-]+\s*$/, "");
    return { title: clean(text, MAX_TITLE), status: status, owner: clean(owner, 60), notes: clean(notes, MAX_TEXT) };
  }
  function finish(title, summary, steps, source) {
    steps = steps.filter(function (s) { return s && s.title; }).slice(0, MAX_STEPS);
    if (!steps.length) return { ok: false, error: "No steps found. Use Markdown headings or bullet / numbered list items, or JSON with a steps list." };
    var seenCurrent = false;
    var firstOpen = -1;
    steps.forEach(function (s, i) {
      s.status = s.status ? normStatus(s.status) : null;
      if (s.status === "current") { if (seenCurrent) s.status = "ahead"; seenCurrent = true; }
      if (s.status !== "done" && firstOpen < 0) firstOpen = i;
    });
    if (!seenCurrent && firstOpen >= 0) steps[firstOpen].status = "current";
    steps.forEach(function (s, i) { if (!s.status) s.status = "ahead"; s.code = String(i + 1); });
    var current = steps.length;
    for (var i = 0; i < steps.length; i++) if (steps[i].status === "current") { current = i; break; }
    return { ok: true, map: { schema: SCHEMA, title: clean(title, MAX_TITLE) || "Uploaded map", summary: clean(summary, MAX_TEXT),
      source: source, steps: steps.map(function (s) { return { code: s.code, title: s.title, status: s.status, owner: s.owner || "", notes: s.notes || "" }; }), current: current } };
  }

  function parseMarkdown(text, fallbackTitle) {
    var lines = String(text).replace(/\r\n?/g, "\n").split("\n");
    var title = "", summary = [], listSteps = [], headSteps = [], inFence = false, cur = null;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; continue; }
      if (inFence) continue;
      var h = line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
      if (h) {
        cur = null;
        if (!title && h[1].length === 1) { title = clean(h[2], MAX_TITLE); continue; }
        var hs = parseStepLine(h[2]);
        if (hs.title) { headSteps.push(hs); cur = hs; }
        continue;
      }
      var li = line.match(/^\s*(?:[-*+]|\d{1,3}[.)])\s+(.+)$/);
      if (li) {
        var ls = parseStepLine(li[1]);
        if (ls.title) { listSteps.push(ls); cur = ls; }
        continue;
      }
      var t = line.trim();
      if (!t) continue;
      if (cur && /^\s{2,}\S/.test(line) && !cur.notes) { cur.notes = clean(t, MAX_TEXT); continue; }
      if (!listSteps.length && !headSteps.length && summary.length < 3 && !/^\s*[-*_]{3,}\s*$/.test(t)) summary.push(t);
    }
    var steps = listSteps.length ? listSteps : headSteps;
    return finish(title || fallbackTitle, summary.join(" "), steps, "md");
  }

  function parseJson(text, fallbackTitle) {
    var data;
    try { data = JSON.parse(String(text)); } catch (_) { return { ok: false, error: "That .json file is not valid JSON." }; }
    if (Array.isArray(data)) data = { steps: data };
    if (!data || typeof data !== "object") return { ok: false, error: "That .json file is not a map object." };
    var rawSteps = Array.isArray(data.steps) ? data.steps : null;
    if (!rawSteps) return { ok: false, error: "That .json map has no steps list." };
    var steps = rawSteps.map(function (s) {
      if (typeof s === "string" || typeof s === "number") return parseStepLine(String(s));
      if (!s || typeof s !== "object") return null;
      var base = parseStepLine(typeof s.title === "string" ? s.title : (typeof s.name === "string" ? s.name : (typeof s.step === "string" ? s.step : "")));
      var owner = typeof s.owner === "string" ? clean(s.owner, 60) : base.owner;
      var notes = typeof s.notes === "string" ? clean(s.notes, MAX_TEXT) : (typeof s.detail === "string" ? clean(s.detail, MAX_TEXT) : base.notes);
      var status = typeof s.status === "string" ? normStatus(s.status) : base.status;
      return { title: base.title, status: status, owner: owner, notes: notes };
    });
    var title = typeof data.title === "string" ? data.title : (typeof data.name === "string" ? data.name : fallbackTitle);
    var summary = typeof data.summary === "string" ? data.summary : (typeof data.desire === "string" ? data.desire : (typeof data.description === "string" ? data.description : ""));
    return finish(title, summary, steps, "json");
  }

  function looksBinary(text) {
    if (/\u0000/.test(text)) return true;
    var bad = 0, n = Math.min(text.length, 4096);
    for (var i = 0; i < n; i++) { var c = text.charCodeAt(i); if (c === 0xFFFD || (c < 32 && c !== 9 && c !== 10 && c !== 13)) bad++; }
    return n > 0 && bad / n > 0.05;
  }
  function extOf(name) { var m = String(name || "").toLowerCase().match(/\.([a-z0-9]+)$/); return m ? m[1] : ""; }

  /* file: { name, size } from the file input; text: what FileReader read. */
  function parseUpload(file, text) {
    file = file || {};
    var ext = extOf(file.name);
    if (ext !== "md" && ext !== "markdown" && ext !== "json") return { ok: false, error: "Only .md or .json map files can be uploaded." };
    if (typeof file.size === "number" && file.size > MAX_BYTES) return { ok: false, error: "That file is larger than 512 KB. Upload a smaller map." };
    text = String(text == null ? "" : text);
    if (byteLength(text) > MAX_BYTES) return { ok: false, error: "That file is larger than 512 KB. Upload a smaller map." };
    if (looksBinary(text)) return { ok: false, error: "That file looks like a binary file, not a text map." };
    if (!text.replace(/^\uFEFF/, "").trim()) return { ok: false, error: "That file is empty." };
    text = text.replace(/^\uFEFF/, "");
    var fallback = clean(String(file.name || "").replace(/\.[a-z0-9]+$/i, ""), MAX_TITLE);
    var out = ext === "json" ? parseJson(text, fallback) : parseMarkdown(text, fallback);
    if (out.ok && fallback) out.map.fileName = fallback;
    return out;
  }

  /* Re-checks a stored upload read back from localStorage, so tampered storage cannot inject odd shapes. */
  function sanitizeStored(m) {
    if (!m || typeof m !== "object" || !Array.isArray(m.steps)) return null;
    var steps = m.steps.slice(0, MAX_STEPS).map(function (s) {
      if (!s || typeof s !== "object") return null;
      return { title: clean(s.title, MAX_TITLE), status: typeof s.status === "string" ? normStatus(s.status) : null,
        owner: clean(s.owner, 60), notes: clean(s.notes, MAX_TEXT) };
    });
    var out = finish(clean(m.title, MAX_TITLE), clean(m.summary, MAX_TEXT), steps, m.source === "json" ? "json" : "md");
    if (!out.ok) return null;
    out.map.id = typeof m.id === "string" ? m.id.replace(/[^a-z0-9-]/gi, "").slice(0, 40) : "";
    return out.map.id ? out.map : null;
  }

  var api = { MAX_BYTES: MAX_BYTES, MAX_STEPS: MAX_STEPS, SCHEMA: SCHEMA, clean: clean, parseMarkdown: parseMarkdown,
    parseJson: parseJson, parseUpload: parseUpload, sanitizeStored: sanitizeStored, looksBinary: looksBinary };
  root.CKWValhallaMapParser = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
