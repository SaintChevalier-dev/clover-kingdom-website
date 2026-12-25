/* Valhalla room UI: the roadmap generator station with Sage, Valhalla and Saint Chevalier present.
   Roadmaps are kept in this browser only (localStorage "ckw.valhalla.room.v1"). Nothing is sent anywhere. */
(function () {
  "use strict";
  var R = window.CKWValhallaRoom;
  var KEY = "ckw.valhalla.room.v1";
  var state = { roadmap: null, view: "corridor" };

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ roadmap: state.roadmap, view: state.view })); } catch (_) {}
  }
  function load() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY) || "null");
      if (s && s.roadmap && s.roadmap.schema === R.SCHEMA && Array.isArray(s.roadmap.steps)) state.roadmap = s.roadmap;
      if (s && (s.view === "map" || s.view === "corridor")) state.view = s.view;
    } catch (_) {}
  }
  function say(who, line) {
    var id = who === "sage" ? "vh-sage-line" : who === "valhalla" ? "vh-valhalla-line" : "vh-sc-line";
    var n = $(id);
    if (n) n.textContent = line;
  }
  function notice(text, kind) {
    var n = $("vh-notice");
    n.textContent = text || "";
    n.setAttribute("data-kind", kind || "");
  }

  function badge(text, cls) { return el("span", "vh-badge " + cls, text); }

  function renderStep(step, i, rm) {
    var li = el("li", "vh-step");
    li.setAttribute("data-state", step.status === "done" ? "done" : i === rm.current ? "current" : "ahead");
    var head = el("div", "vh-step-head");
    head.appendChild(el("span", "vh-step-code", "Step " + step.code));
    head.appendChild(el("h3", "", step.title));
    li.appendChild(head);
    li.appendChild(el("p", "vh-step-detail", step.detail));

    var badges = el("p", "vh-badges");
    if (step.status === "done") badges.appendChild(badge("Done", "done"));
    else if (i === rm.current) badges.appendChild(badge("You are here", "here"));
    if (step.locks && step.locks.dragonEss && step.locks.dragonEss.required) {
      badges.appendChild(badge("DRAGON / ESS lock" + (step.locks.dragonEss.verified ? " \u00b7 verified" : " \u00b7 locked"), "dragon" + (step.locks.dragonEss.verified ? " ok" : "")));
    }
    if (step.ckakrt && step.ckakrt.required) {
      badges.appendChild(badge("CKAKRT = Round Table gate" + (step.ckakrt.approved ? " \u00b7 recorded" : " \u00b7 waiting"), "ckakrt" + (step.ckakrt.approved ? " ok" : "")));
    }
    if (step.gate) badges.appendChild(badge("Compliance checkpoint: " + step.gate.title, "gate" + (step.gate.acknowledged ? " ok" : "")));
    li.appendChild(badges);

    var prt = el("dl", "vh-prt");
    [["Parties", step.parties], ["Resources", step.resources], ["Tools", step.tools]].forEach(function (row) {
      prt.appendChild(el("dt", "", row[0]));
      prt.appendChild(el("dd", "", (row[1] && row[1].length) ? row[1].join(", ") : "None listed"));
    });
    li.appendChild(prt);

    var active = i === rm.current && step.status !== "done";
    var ul = el("ul", "vh-branches");
    step.branches.forEach(function (b) {
      var item = el("li", "vh-branch" + (b.safety ? " safety" : ""));
      var lab = el("label");
      var input = document.createElement("input");
      input.type = b.kind === "choice" ? "radio" : "checkbox";
      if (b.kind === "choice") input.name = "vh-choice-" + step.id;
      input.checked = !!b.done;
      input.disabled = !active;
      input.addEventListener("change", function () {
        if (b.kind === "choice") {
          step.branches.forEach(function (o) { if (o.kind === "choice" && o.group === b.group) o.done = false; });
          step.chosen = b.id;
        }
        b.done = input.checked;
        save(); render();
      });
      lab.appendChild(input);
      lab.appendChild(el("span", "", (b.kind === "choice" ? "Route: " : "") + b.title + (b.safety ? " (safety)" : "")));
      item.appendChild(lab);
      ul.appendChild(item);
    });
    li.appendChild(ul);

    if (step.gate) {
      li.appendChild(el("p", "vh-gate-detail", step.gate.detail));
      var gl = el("label", "vh-check");
      var gi = document.createElement("input");
      gi.type = "checkbox"; gi.checked = !!step.gate.acknowledged; gi.disabled = !active;
      gi.addEventListener("change", function () { step.gate.acknowledged = gi.checked; save(); render(); });
      gl.appendChild(gi); gl.appendChild(el("span", "", "I have read this checkpoint and will follow it."));
      li.appendChild(gl);
    }
    if (step.locks && step.locks.dragonEss && step.locks.dragonEss.required) {
      li.appendChild(el("p", "vh-lock-detail", step.locks.dragonEss.reason));
      var dl = el("label", "vh-field");
      dl.appendChild(el("span", "", "Resources verified (write what you checked): "));
      var di = document.createElement("input");
      di.type = "text"; di.maxLength = 200; di.value = step.locks.dragonEss.proof || ""; di.disabled = !active;
      di.addEventListener("change", function () {
        var v = di.value.trim();
        step.locks.dragonEss.proof = v;
        step.locks.dragonEss.verified = v.length >= 3;
        save(); render();
      });
      dl.appendChild(di);
      li.appendChild(dl);
    }
    if (step.ckakrt && step.ckakrt.required) {
      li.appendChild(el("p", "vh-lock-detail", step.ckakrt.reason));
      var cl = el("label", "vh-field");
      cl.appendChild(el("span", "", "Round Table record (review note and the typed yes): "));
      var ci = document.createElement("input");
      ci.type = "text"; ci.maxLength = 200; ci.value = step.ckakrt.record || ""; ci.disabled = !active;
      ci.addEventListener("change", function () {
        var v = ci.value.trim();
        step.ckakrt.record = v;
        step.ckakrt.approved = v.length >= 3;
        save(); render();
      });
      cl.appendChild(ci);
      li.appendChild(cl);
    }

    var pl = el("div", "vh-proof");
    var wl = el("label", "vh-field");
    wl.appendChild(el("span", "", "Wanted: "));
    var wi = document.createElement("input");
    wi.type = "text"; wi.maxLength = 200; wi.value = step.proof ? step.proof.wanted : ""; wi.disabled = !active;
    wl.appendChild(wi);
    var gl2 = el("label", "vh-field");
    gl2.appendChild(el("span", "", "Got: "));
    var gi2 = document.createElement("input");
    gi2.type = "text"; gi2.maxLength = 200; gi2.value = step.proof ? step.proof.got : ""; gi2.disabled = !active;
    gl2.appendChild(gi2);
    pl.appendChild(wl); pl.appendChild(gl2);
    if (active) {
      var pb = el("button", "vh-small", "Record proof");
      pb.type = "button";
      pb.addEventListener("click", function () {
        var w = wi.value.trim(), g = gi2.value.trim();
        if (!w || !g) { notice("Write both Wanted and Got to record proof.", "warn"); return; }
        step.proof = { wanted: w, got: g, at: new Date().toISOString() };
        save(); render();
      });
      pl.appendChild(pb);
    } else if (step.proof) {
      pl.appendChild(el("p", "vh-proof-done", "Proof: wanted " + step.proof.wanted + "; got " + step.proof.got + "."));
    }
    li.appendChild(pl);

    if (active) {
      var blockers = R.blockers(step);
      if (blockers.length) {
        var bl = el("ul", "vh-blockers");
        blockers.forEach(function (t) { bl.appendChild(el("li", "", t)); });
        li.appendChild(bl);
      }
      var done = el("button", "vh-complete", "Complete step " + step.code);
      done.type = "button";
      done.disabled = blockers.length > 0;
      done.addEventListener("click", function () {
        var out = R.completeStep(rm, i);
        if (!out.ok) { notice(out.blockers.join(" "), "warn"); return; }
        notice("Step " + step.code + " complete. The next step is in front of you.", "ok");
        say("sage", "Good. Proof first, then the next step.");
        save(); render();
      });
      li.appendChild(done);
    }
    return li;
  }

  function renderCorridor(rm) {
    var box = $("vh-corridor");
    box.textContent = "";
    var ol = el("ol", "vh-path");
    rm.steps.forEach(function (s, i) { ol.appendChild(renderStep(s, i, rm)); });
    box.appendChild(ol);
    if (rm.current >= rm.steps.length) box.appendChild(el("p", "vh-finished", "Every step on this path is complete. The record is sealed."));
  }

  function renderMap(rm) {
    var box = $("vh-map");
    box.textContent = "";
    box.appendChild(el("p", "vh-map-note", "Overhead map of the whole roadmap. The path is one line; branches sit inside their step."));
    var ol = el("ol", "vh-map-line");
    rm.steps.forEach(function (s, i) {
      var li = el("li", "vh-map-node");
      li.setAttribute("data-state", s.status === "done" ? "done" : i === rm.current ? "current" : "ahead");
      li.appendChild(el("span", "vh-map-code", s.code));
      li.appendChild(el("span", "vh-map-title", s.title));
      var tags = [];
      if (s.branches.some(function (b) { return b.kind === "choice"; })) tags.push("routes inside");
      if (s.locks && s.locks.dragonEss && s.locks.dragonEss.required) tags.push(s.locks.dragonEss.verified ? "DRAGON/ESS verified" : "DRAGON/ESS locked");
      if (s.ckakrt && s.ckakrt.required) tags.push(s.ckakrt.approved ? "Round Table recorded" : "Round Table gate");
      if (s.gate) tags.push("compliance checkpoint");
      if (tags.length) li.appendChild(el("span", "vh-map-tags", tags.join(" \u00b7 ")));
      ol.appendChild(li);
    });
    box.appendChild(ol);
  }

  function render() {
    var rm = state.roadmap;
    var out = $("vh-output");
    if (!rm) { out.hidden = true; return; }
    out.hidden = false;
    $("vh-meta").textContent = rm.title + " \u00b7 " + rm.steps.length + " steps \u00b7 world: " + rm.worldId +
      (rm.character && rm.character.name ? " \u00b7 character: " + rm.character.name : "") +
      " \u00b7 screening: " + rm.screening.tier;
    var map = state.view === "map";
    $("vh-corridor").hidden = map;
    $("vh-map").hidden = !map;
    $("vh-view-corridor").setAttribute("aria-pressed", String(!map));
    $("vh-view-map").setAttribute("aria-pressed", String(map));
    if (map) renderMap(rm); else renderCorridor(rm);
    $("vh-json").textContent = JSON.stringify(rm, null, 2);
  }

  function generate(e) {
    if (e) e.preventDefault();
    var desire = $("vh-desire").value;
    // The guardrail sees only the desire text. No rank or role is passed, so no rank can bypass it.
    var res = R.generateRoadmap(desire, { characterName: $("vh-character").value.trim(), worldId: $("vh-world").value });
    if (!res.ok) {
      notice(res.screening.notice, res.screening.tier === "block" ? "block" : "warn");
      if (res.screening.tier === "block") {
        state.roadmap = null; save(); render();
        say("valhalla", "I won't lay a path for that. The boundary is the same for everyone in this room.");
        say("saint-chevalier", "Suggestions are where drift starts. The standard holds at the top too.");
      }
      return;
    }
    state.roadmap = res.roadmap;
    state.view = "corridor";
    notice(res.screening.tier === "redirect" ? res.screening.notice : "Your roadmap is laid out in front of you.", res.screening.tier === "redirect" ? "warn" : "ok");
    say("valhalla", "Here is your path: " + res.roadmap.steps.length + " steps, one line ahead. Parties, resources and tools are listed on each step.");
    say("sage", "Begin with Step 1: stand where you are, and write your current reality.");
    save(); render();
  }

  function init() {
    if (!R) return;
    load();
    $("vh-form").addEventListener("submit", generate);
    $("vh-clear").addEventListener("click", function () {
      state.roadmap = null; $("vh-desire").value = ""; notice(""); save(); render();
    });
    $("vh-view-corridor").addEventListener("click", function () { state.view = "corridor"; save(); render(); });
    $("vh-view-map").addEventListener("click", function () { state.view = "map"; save(); render(); });
    $("vh-copy").addEventListener("click", function () {
      var text = $("vh-json").textContent;
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { notice("Roadmap data copied.", "ok"); }, function () {});
    });
    render();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
