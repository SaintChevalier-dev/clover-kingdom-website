/* Valhalla room (Room 2, members only), 2026-12-28: desire -> visual star map a person keeps working on.
   Each step is a star on a drawn path. Done stars are gold and checked, the current star is lit, stars ahead are dim.
   Opening a star shows its work: sub-tasks, route choice, locks, Wanted / Got proof, Complete.
   Uses the live room's guardrails.js and roadmap.js unchanged. Saved in this browser only. */
(function () {
  "use strict";
  var R = window.CKWValhallaRoom;
  var KEY = "ckw.valhalla.starmap.v1";
  var NS = "http://www.w3.org/2000/svg";
  var state = { roadmap: null, selected: 0 };
  /* Map switcher, 2026-12-29: state.roadmap is the generated desire map; view is a built-in or uploaded
     Kingdom map shown as the main displayed map instead (inspect only). */
  var view = null;
  var viewSelected = 0;
  function shown() { return view || state.roadmap; }
  function selIndex() { return view ? viewSelected : state.selected; }
  function toView(entry) {
    var m = entry.map;
    var steps = m.steps.map(function (s, i) {
      return { id: entry.id + "-" + (i + 1), code: String(i + 1), title: s.title, status: s.status === "done" ? "done" : "todo",
        detail: s.notes || "", owner: s.owner || "", notes: s.notes || "", laneStatus: s.status,
        branches: [], parties: s.owner ? [s.owner] : [], resources: [], tools: [], locks: {}, gate: null, proof: null };
    });
    var current = steps.length;
    for (var i = 0; i < steps.length; i++) if (m.steps[i].status === "current") { current = i; break; }
    if (current === steps.length) { for (var j = 0; j < steps.length; j++) if (steps[j].status !== "done") { current = j; break; } }
    return { inspectOnly: true, kind: entry.kind, mapId: entry.id, title: m.title, summary: m.summary || "", lane: m.lane || "",
      steps: steps, current: current };
  }

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function svg(tag, attrs) { var n = document.createElementNS(NS, tag); for (var k in attrs) n.setAttribute(k, attrs[k]); return n; }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ roadmap: state.roadmap, selected: state.selected })); } catch (_) {}
  }
  function load() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY) || "null");
      if (s && s.roadmap && s.roadmap.schema === R.SCHEMA && Array.isArray(s.roadmap.steps)) {
        state.roadmap = s.roadmap;
        state.selected = typeof s.selected === "number" ? s.selected : s.roadmap.current;
      }
    } catch (_) {}
  }
  function say(who, line) { var n = $(who === "valhalla" ? "st-say-valhalla" : "st-say-sc"); if (n) n.textContent = line; }
  function pulse(who) {
    var f = $(who === "valhalla" ? "st-fig-valhalla" : "st-fig-sc");
    if (!f) return;
    f.classList.remove("speaking"); void f.offsetWidth; f.classList.add("speaking");
  }
  function notice(text, kind) { var n = $("vh-notice"); n.textContent = text || ""; n.setAttribute("data-kind", kind || ""); }

  /* ---------- rank ---------- */
  function showRank() {
    var v = window.CKWValhallaVisit || { tier: document.documentElement.getAttribute("data-valhalla-tier") || "Member", source: "login-service", as: "person" };
    $("st-rank-tier").textContent = v.tier;
    $("st-rank-si").textContent = v.as === "si"
      ? "You entered as an SI. This SI carries its person's rank: " + v.tier + "."
      : "An SI of this person carries this same rank: " + v.tier + ".";
  }

  /* ---------- star map ---------- */
  function starPoints(cx, cy, outer, inner) {
    var pts = [];
    for (var i = 0; i < 10; i++) {
      var r = i % 2 === 0 ? outer : inner;
      var a = -Math.PI / 2 + (i * Math.PI) / 5;
      pts.push((cx + r * Math.cos(a)).toFixed(1) + "," + (cy + r * Math.sin(a)).toFixed(1));
    }
    return pts.join(" ");
  }
  function positions(n) {
    var out = [];
    var perRow = n <= 5 ? n : Math.ceil(n / 2);
    var rows = Math.ceil(n / perRow);
    for (var i = 0; i < n; i++) {
      var row = Math.floor(i / perRow);
      var k = i % perRow;
      var count = Math.min(perRow, n - row * perRow);
      var idx = k; /* every row reads left to right */
      var x = count === 1 ? 500 : 110 + (idx * 780) / (count - 1);
      var y = rows === 1 ? 280 : 170 + row * 230;
      y += (k % 2 === 0 ? -28 : 28);
      out.push({ x: x, y: y });
    }
    return out;
  }
  function stepState(rm, i) {
    var s = rm.steps[i];
    if (s.status === "done") return "done";
    if (i === rm.current) return "current";
    return "ahead";
  }
  function hasLock(s) {
    return !!((s.locks && s.locks.dragonEss && s.locks.dragonEss.required && !s.locks.dragonEss.verified) ||
      (s.ckakrt && s.ckakrt.required && !s.ckakrt.approved) || (s.gate && !s.gate.acknowledged));
  }
  function background(root) {
    var seed = 7;
    function rnd() { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; }
    for (var i = 0; i < 90; i++) {
      root.appendChild(svg("circle", { cx: (rnd() * 1000).toFixed(1), cy: (rnd() * 560).toFixed(1), r: (0.6 + rnd() * 1.4).toFixed(2), fill: "#cfe3ff", opacity: (0.25 + rnd() * 0.5).toFixed(2) }));
    }
  }
  function drawMap() {
    var root = $("st-svg");
    root.textContent = "";
    var rm = shown();
    background(root);
    $("st-empty").hidden = !!rm;
    $("st-map-title").textContent = view ? view.title : "Your star map";
    if (!rm) { $("st-map-meta").textContent = "No map yet. Each step of your desire becomes a star."; return; }
    var steps = rm.steps;
    var pos = positions(steps.length);
    var doneCount = steps.filter(function (s) { return s.status === "done"; }).length;
    if (view) {
      $("st-map-meta").textContent = (view.kind === "upload" ? "Uploaded map" : "Kingdom map") + (view.summary ? ": " + view.summary : "") +
        "  ·  " + doneCount + " of " + steps.length + " stars done" +
        (rm.current >= steps.length ? "  ·  map complete" : "  ·  current star " + (rm.current + 1));
    } else {
      $("st-map-meta").textContent = "Desire: " + rm.desire + "  ·  " + doneCount + " of " + steps.length + " stars done" +
        (rm.current >= steps.length ? "  ·  map complete" : "  ·  you are at star " + (rm.current + 1));
    }

    // desire star at the end label
    for (var i = 0; i < steps.length - 1; i++) {
      var a = pos[i], b = pos[i + 1];
      var lit = steps[i].status === "done";
      root.appendChild(svg("line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y, "class": "st-link" + (lit ? " lit" : "") }));
    }
    steps.forEach(function (s, i) {
      var p = pos[i];
      var st = stepState(rm, i);
      var g = svg("g", { "class": "st-star " + st + (i === selIndex() ? " selected" : ""), tabindex: "0", role: "button",
        "aria-label": "Star " + s.code + ": " + s.title + " (" + (st === "done" ? "done" : st === "current" ? "you are here" : "ahead") + ")", "data-step": String(i) });
      if (st === "current") g.appendChild(svg("circle", { cx: p.x, cy: p.y, r: 40, "class": "st-glow" }));
      if (i === selIndex()) g.appendChild(svg("circle", { cx: p.x, cy: p.y, r: 34, "class": "st-ring" }));
      g.appendChild(svg("polygon", { points: starPoints(p.x, p.y, st === "current" ? 27 : 22, st === "current" ? 12 : 10), "class": "st-shape" }));
      var num = svg("text", { x: p.x, y: p.y + 5, "class": "st-num", "text-anchor": "middle" });
      num.textContent = st === "done" ? "\u2713" : s.code;
      g.appendChild(num);
      if (hasLock(s) && st !== "done") {
        var lk = svg("text", { x: p.x + 24, y: p.y - 18, "class": "st-lock", "text-anchor": "middle" });
        lk.textContent = "\u25c6";
        g.appendChild(lk);
      }
      var label = svg("text", { x: p.x, y: p.y + 50, "class": "st-label", "text-anchor": "middle" });
      label.textContent = s.title.length > 26 ? s.title.slice(0, 24) + "\u2026" : s.title;
      g.appendChild(label);
      if (st === "current") {
        var here = svg("text", { x: p.x, y: p.y - 40, "class": "st-here", "text-anchor": "middle" });
        here.textContent = "YOU ARE HERE";
        g.appendChild(here);
      }
      function pick() { pickStar(i); }
      g.addEventListener("click", pick);
      g.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } });
      root.appendChild(g);
    });
  }

  /* ---------- work panel ---------- */
  var draft = {};
  var shownStepId = null;
  function rememberDraft() {
    var w = $("st-wanted"), g = $("st-got");
    if (!w || !g || !state.roadmap) return;
    if (shownStepId) draft[shownStepId] = { wanted: w.value, got: g.value };
  }

  function renderInspect(rm) {
    var body = $("st-step");
    $("st-work").hidden = false;
    $("st-work-title").textContent = "Inspect this star";
    body.textContent = "";
    var i = Math.max(0, Math.min(viewSelected, rm.steps.length - 1));
    var step = rm.steps[i];
    shownStepId = null;
    var st = stepState(rm, i);
    var head = el("div", "st-step-head");
    head.appendChild(el("span", "st-step-code", "Star " + step.code + " of " + rm.steps.length));
    head.appendChild(el("h3", "", step.title));
    head.appendChild(el("span", "st-badge " + st, st === "done" ? "Done" : st === "current" ? "Current" : "Ahead"));
    body.appendChild(head);
    var dl = el("dl", "vh-prt st-prt st-inspect");
    [["Map", rm.title + (rm.kind === "upload" ? " (uploaded)" : " (Kingdom map)")], ["Status", st === "done" ? "Done" : st === "current" ? "Current" : "Ahead"],
      ["Owner", step.owner || "Not listed"], ["Notes", step.notes || "No notes on this step."]].forEach(function (row) {
      dl.appendChild(el("dt", "", row[0]));
      dl.appendChild(el("dd", "", row[1]));
    });
    body.appendChild(dl);
    body.appendChild(el("p", "st-locked-note", "Kingdom and uploaded maps are shown for inspection. To work a map star by star, generate your own map from a desire below."));
  }

  function renderWork() {
    rememberDraft();
    if (view) { renderInspect(view); return; }
    $("st-work-title").textContent = "Work this star";
    var rm = state.roadmap;
    var box = $("st-work");
    var body = $("st-step");
    if (!rm) { box.hidden = true; return; }
    box.hidden = false;
    body.textContent = "";
    var i = Math.max(0, Math.min(state.selected, rm.steps.length - 1));
    if (rm.current >= rm.steps.length && state.selected >= rm.steps.length) i = rm.steps.length - 1;
    var step = rm.steps[i];
    shownStepId = step.id;
    var st = stepState(rm, i);
    var active = st === "current";

    var head = el("div", "st-step-head");
    head.appendChild(el("span", "st-step-code", "Star " + step.code + " of " + rm.steps.length));
    head.appendChild(el("h3", "", step.title));
    head.appendChild(el("span", "st-badge " + st, st === "done" ? "Done" : st === "current" ? "You are here" : "Ahead"));
    body.appendChild(head);
    body.appendChild(el("p", "st-detail", step.detail));
    if (!active && st === "ahead") body.appendChild(el("p", "st-locked-note", "The path is one line. Finish star " + (rm.current + 1) + " before working this one. You can look, not change."));
    if (st === "done") body.appendChild(el("p", "st-locked-note", "This star is done." + (step.proof ? " Proof: wanted " + step.proof.wanted + "; got " + step.proof.got + "." : "")));

    var prt = el("dl", "vh-prt st-prt");
    [["Parties", step.parties], ["Resources", step.resources], ["Tools", step.tools]].forEach(function (row) {
      prt.appendChild(el("dt", "", row[0]));
      prt.appendChild(el("dd", "", row[1] && row[1].length ? row[1].join(", ") : "None listed"));
    });
    body.appendChild(prt);

    if (step.branches && step.branches.length) {
      var ul = el("ul", "vh-branches");
      step.branches.forEach(function (b) {
        var item = el("li", "vh-branch" + (b.safety ? " safety" : ""));
        var lab = el("label");
        var input = document.createElement("input");
        input.type = b.kind === "choice" ? "radio" : "checkbox";
        if (b.kind === "choice") input.name = "st-choice-" + step.id;
        input.checked = !!b.done;
        input.disabled = !active;
        input.addEventListener("change", function () {
          if (b.kind === "choice") step.branches.forEach(function (o) { if (o.kind === "choice" && o.group === b.group) o.done = false; });
          if (b.kind === "choice") step.chosen = b.id;
          b.done = input.checked;
          save(); render();
        });
        lab.appendChild(input);
        lab.appendChild(el("span", "", (b.kind === "choice" ? "Route: " : "") + b.title + (b.safety ? " (safety)" : "")));
        item.appendChild(lab);
        ul.appendChild(item);
      });
      body.appendChild(ul);
    }

    if (step.gate) {
      body.appendChild(el("p", "vh-gate-detail", step.gate.detail));
      var gl = el("label", "vh-check");
      var gi = document.createElement("input");
      gi.type = "checkbox"; gi.checked = !!step.gate.acknowledged; gi.disabled = !active;
      gi.addEventListener("change", function () { step.gate.acknowledged = gi.checked; save(); render(); });
      gl.appendChild(gi); gl.appendChild(el("span", "", "I have read this checkpoint and will follow it."));
      body.appendChild(gl);
    }
    if (step.locks && step.locks.dragonEss && step.locks.dragonEss.required) {
      body.appendChild(el("p", "vh-lock-detail", step.locks.dragonEss.reason));
      var dl = el("label", "vh-field");
      dl.appendChild(el("span", "", "Resources verified (write what you checked): "));
      var di = document.createElement("input");
      di.type = "text"; di.maxLength = 200; di.value = step.locks.dragonEss.proof || ""; di.disabled = !active;
      di.addEventListener("change", function () { var v = di.value.trim(); step.locks.dragonEss.proof = v; step.locks.dragonEss.verified = v.length >= 3; save(); render(); });
      dl.appendChild(di);
      body.appendChild(dl);
    }
    if (step.ckakrt && step.ckakrt.required) {
      body.appendChild(el("p", "vh-lock-detail", step.ckakrt.reason));
      var cl = el("label", "vh-field");
      cl.appendChild(el("span", "", "Round Table record (review note and the typed yes): "));
      var ci = document.createElement("input");
      ci.type = "text"; ci.maxLength = 200; ci.value = step.ckakrt.record || ""; ci.disabled = !active;
      ci.addEventListener("change", function () { var v = ci.value.trim(); step.ckakrt.record = v; step.ckakrt.approved = v.length >= 3; save(); render(); });
      cl.appendChild(ci);
      body.appendChild(cl);
    }

    if (active) {
      var pl = el("div", "vh-proof st-proof");
      var wl = el("label", "vh-field"); wl.appendChild(el("span", "", "Wanted: "));
      var wi = document.createElement("input"); wi.type = "text"; wi.maxLength = 200; wi.id = "st-wanted"; wi.value = draft[step.id] ? draft[step.id].wanted : (step.proof ? step.proof.wanted : "");
      wl.appendChild(wi);
      var gl2 = el("label", "vh-field"); gl2.appendChild(el("span", "", "Got: "));
      var gi2 = document.createElement("input"); gi2.type = "text"; gi2.maxLength = 200; gi2.id = "st-got"; gi2.value = draft[step.id] ? draft[step.id].got : (step.proof ? step.proof.got : "");
      gl2.appendChild(gi2);
      pl.appendChild(wl); pl.appendChild(gl2);
      var pb = el("button", "vh-small", step.proof ? "Update proof" : "Record proof"); pb.type = "button"; pb.id = "st-record-proof";
      pb.addEventListener("click", function () {
        var w = wi.value.trim(), g = gi2.value.trim();
        if (!w || !g) { notice("Write both Wanted and Got to record proof.", "warn"); return; }
        step.proof = { wanted: w, got: g, at: new Date().toISOString() };
        delete draft[step.id];
        notice("Proof recorded for star " + step.code + ".", "ok");
        say("saint-chevalier", "Proof first. Wanted and got, both written. That is the standard.");
        pulse("saint-chevalier");
        save(); render();
      });
      pl.appendChild(pb);
      if (step.proof) pl.appendChild(el("p", "vh-proof-done", "Proof saved: wanted " + step.proof.wanted + "; got " + step.proof.got + "."));
      body.appendChild(pl);

      var blockers = R.blockers(step);
      if (blockers.length) {
        var bl = el("ul", "vh-blockers");
        blockers.forEach(function (t) { bl.appendChild(el("li", "", t)); });
        body.appendChild(bl);
      }
      var done = el("button", "vh-complete", "Complete star " + step.code); done.type = "button"; done.id = "st-complete";
      done.disabled = blockers.length > 0;
      done.addEventListener("click", function () {
        var out = R.completeStep(rm, i);
        if (!out.ok) { notice(out.blockers.join(" "), "warn"); return; }
        if (rm.current >= rm.steps.length) {
          notice("Every star on this map is done. The record is sealed.", "ok");
          say("valhalla", "Every star is lit. Your desire is reached and the record is sealed.");
          say("saint-chevalier", "Done means proven. This map is proven.");
        } else {
          state.selected = rm.current;
          notice("Star " + step.code + " complete. Star " + (rm.current + 1) + " is now lit.", "ok");
          say("valhalla", "Star " + step.code + " is done. Star " + (rm.current + 1) + ", " + rm.steps[rm.current].title + ", is lit for you now.");
          say("saint-chevalier", "Good. Proof first, then the next star.");
        }
        pulse("valhalla"); pulse("saint-chevalier");
        save(); render();
      });
      body.appendChild(done);
    }
  }

  /* 3D Spaceship Command Bridge, 2026-12-29: after every render, hand the shown map to bridge-3d.js (read-only copy),
     and let a click on a 3D star select it exactly like a click on the 2D star. */
  function bridgeSnapshot() {
    var rm = shown();
    if (!rm) return { map: null, selected: 0 };
    return {
      selected: selIndex(),
      map: {
        title: view ? view.title : "Your star map",
        inspectOnly: !!view,
        current: rm.current,
        steps: rm.steps.map(function (s, i) {
          var st = stepState(rm, i);
          return { code: String(s.code), title: String(s.title || ""), state: st, lock: hasLock(s) && st !== "done" };
        })
      }
    };
  }
  function publishBridge() {
    var snap = bridgeSnapshot();
    window.CKWValhallaBridgeState = snap;
    try { document.dispatchEvent(new CustomEvent("ckw:valhalla-map", { detail: snap })); } catch (_) {}
  }
  function pickStar(i) {
    var rm = shown();
    if (!rm || typeof i !== "number" || !(i >= 0) || i >= rm.steps.length) return;
    i = Math.floor(i);
    if (view) viewSelected = i; else { state.selected = i; save(); }
    render();
  }
  document.addEventListener("ckw:valhalla-pick", function (e) { if (e && e.detail) pickStar(e.detail.index); });

  function render() {
    drawMap();
    renderWork();
    var rm = shown();
    $("vh-json").textContent = rm ? JSON.stringify(rm, null, 2) : "";
    publishBridge();
  }

  function generate(e) {
    if (e) e.preventDefault();
    var desire = $("vh-desire").value;
    var res = R.generateRoadmap(desire, { characterName: $("vh-character").value.trim(), worldId: $("vh-world").value });
    if (!res.ok) {
      if (res.screening.tier === "empty") {
        notice(res.screening.notice, "warn");
        say("valhalla", "Tell me your ultimate desire first. The map starts from what you want.");
        pulse("valhalla");
        return;
      }
      notice(res.screening.notice, "block");
      state.roadmap = null; state.selected = 0; save();
      if (SW) SW.desireChanged(false, false);
      render();
      say("valhalla", "I won't lay a path for that. The boundary is the same for everyone in this room.");
      say("saint-chevalier", "Suggestions are where drift starts. The standard holds at the top too.");
      pulse("valhalla"); pulse("saint-chevalier");
      return;
    }
    state.roadmap = res.roadmap;
    state.selected = 0;
    view = null; viewSelected = 0;
    draft = {}; shownStepId = null;
    notice(res.screening.tier === "redirect" ? res.screening.notice : "Your star map is laid out. Star 1 is lit.", res.screening.tier === "redirect" ? "warn" : "ok");
    say("valhalla", "Here is your map: " + res.roadmap.steps.length + " stars, one path. Open the lit star to work it.");
    say("saint-chevalier", "Begin with star 1: stand where you are, and write your current reality.");
    pulse("valhalla"); pulse("saint-chevalier");
    save();
    if (SW) SW.desireChanged(true, true);
    render();
  }

  var SW = window.CKWValhallaSwitcher || null;
  function onShow(entry) {
    if (entry.kind === "builtin" || entry.kind === "upload") {
      view = toView(entry);
      viewSelected = Math.min(view.current, view.steps.length - 1);
      say("valhalla", "Showing " + view.title + ". Open any star to inspect its status, owner and notes.");
    } else {
      view = null;
    }
    render();
  }

  function init() {
    if (!R) return;
    load();
    showRank();
    $("vh-form").addEventListener("submit", generate);
    $("vh-clear").addEventListener("click", function () {
      state.roadmap = null; state.selected = 0; $("vh-desire").value = ""; notice(""); save();
      if (SW) SW.desireChanged(false, false);
      render();
      say("valhalla", "Name your ultimate desire. I will lay your map out in stars in front of you.");
    });
    if (state.roadmap) $("vh-desire").value = state.roadmap.desire || "";
    if (SW) SW.init({ hasDesire: !!state.roadmap, onShow: onShow });
    else render();
  }
  document.addEventListener("ckw:valhalla-open", showRank);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
