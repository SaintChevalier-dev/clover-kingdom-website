"use strict";
// Public SI intake. The Worker scores trust and decides flags. This page never shows scores, flags, or owner tools.
(function () {
  var API = "https://auth.cloverkingdom.net";
  var form = document.getElementById("intake-form");
  var follow = document.getElementById("intake-follow");
  var questionsBox = document.getElementById("intake-questions");
  var statusEl = document.getElementById("intake-status");
  var doneEl = document.getElementById("intake-done");
  var whoEl = document.getElementById("intake-who");
  var draft = null;
  var questions = [];

  function setStatus(text) { statusEl.textContent = text || ""; }
  function val(id) { var n = document.getElementById(id); return n ? String(n.value || "").trim() : ""; }

  function readDraft() {
    return {
      name: val("intake-name"),
      found_via: val("intake-found"),
      found_via_detail: val("intake-detail"),
      x_handle: val("intake-x"),
      want: val("intake-want"),
      message: val("intake-message"),
      company_website: val("intake-hp")
    };
  }

  function post(path, body) {
    return fetch(API + path, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body)
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, body: j }; });
    });
  }

  function showQuestions(list) {
    questions = list || [];
    while (questionsBox.firstChild) questionsBox.removeChild(questionsBox.firstChild);
    questions.forEach(function (q, i) {
      var label = document.createElement("label");
      label.textContent = q.question;
      var input = document.createElement("textarea");
      input.id = "intake-fu-" + i;
      input.maxLength = 500;
      input.rows = 3;
      input.setAttribute("data-qid", q.id);
      label.appendChild(input);
      questionsBox.appendChild(label);
    });
    form.hidden = true;
    follow.hidden = false;
    setStatus("");
  }

  fetch(API + "/api/me?quiet=1", { method: "GET", credentials: "include", cache: "no-store" })
    .then(function (r) { return r.json().catch(function () { return {}; }); })
    .then(function (me) {
      if (!me || !me.signedIn) return;
      whoEl.hidden = false;
      whoEl.textContent = "You are signed in as " + (me.name || "a Member") + ". The SI will attach your membership to this note.";
    })
    .catch(function () {});

  form.addEventListener("submit", function (ev) {
    ev.preventDefault();
    draft = readDraft();
    if (draft.company_website) {
      form.hidden = true;
      doneEl.hidden = false;
      return;
    }
    setStatus("The SI is reading your note...");
    post("/api/intake/follow-up", draft).then(function (r) {
      if (r.status === 429) { setStatus("That is a lot of notes for now. Try again later."); return; }
      if (!r.body || !r.body.ok) { setStatus(errorText(r.body && r.body.error)); return; }
      showQuestions(r.body.questions || []);
    }).catch(function () { setStatus("The SI could not be reached just now. Try again in a moment."); });
  });

  document.getElementById("intake-back").addEventListener("click", function () {
    follow.hidden = true;
    form.hidden = false;
    setStatus("");
  });

  document.getElementById("intake-send").addEventListener("click", function () {
    if (!draft) return;
    var followUps = questions.map(function (q, i) {
      var input = document.getElementById("intake-fu-" + i);
      return { id: q.id, question: q.question, answer: input ? String(input.value || "").trim() : "" };
    });
    if (followUps.some(function (f) { return f.answer.length < 2; })) {
      setStatus("Please answer each SI question.");
      return;
    }
    setStatus("Sending your note...");
    var body = {};
    Object.keys(draft).forEach(function (k) { body[k] = draft[k]; });
    body.follow_ups = followUps;
    post("/api/intake", body).then(function (r) {
      if (r.status === 429) { setStatus("That is a lot of notes for now. Try again later."); return; }
      if (!r.body || !r.body.ok) { setStatus(errorText(r.body && r.body.error)); return; }
      follow.hidden = true;
      doneEl.hidden = false;
      setStatus("");
    }).catch(function () { setStatus("The SI could not be reached just now. Try again in a moment."); });
  });

  function errorText(code) {
    if (code === "name_required") return "Please give a name or handle.";
    if (code === "found_via_required") return "Please say where you found the Kingdom.";
    if (code === "bad_x_handle") return "That X handle does not look right.";
    if (code === "want_required") return "Please say what you want.";
    if (code === "message_required") return "Please write a short message.";
    if (code === "follow_up_required") return "Please answer each SI question.";
    if (code === "intake_unavailable") return "The intake door is not open yet. Try again later.";
    return "The SI could not take that note. Check the fields and try again.";
  }
})();
