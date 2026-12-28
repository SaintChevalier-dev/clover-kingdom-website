/* Valhalla room: access rule and the reality-anchored one-path roadmap generator.
   Data format: "boh.roadmap.v1", the same shape the Book of Humanity (boh.life) Valhalla RPG slice uses,
   so a roadmap made here can be carried to boh.life and back.
   Every desire is screened by the Zero-Loophole Desire Guardrail before anything is generated. */
(function (root) {
  "use strict";

  var Guard = root.CKWValhallaGuard || (typeof require === "function" ? require("./guardrails.js") : null);
  var SCHEMA = "boh.roadmap.v1";
  var NOTICE_KEY = "ckw.roomNotice";
  var NOTICE_TEXT = "Valhalla's roadmap room is for Members, Moderators and Admins. You were brought back to the Webverse hall.";

  /* ---------- access: same paid-member rule as base/guest-stay.js, plus the five-tier ranks ----------
     Allowed: Member (paid), Moderator, Admin (staff get Member rooms without paying; owner keys are Admin).
     Refused: Guest, logged-in unpaid, Guest-locked or blocked accounts, and anything the login service cannot confirm. */
  function accessDecision(me) {
    if (!me || typeof me !== "object" || !me.signedIn) return { allowed: false, tier: "Guest", reason: "guest" };
    if (me.guestLocked || me.banned) return { allowed: false, tier: "Guest", reason: "locked" };
    /* Knight 2026-12-28: a revoked membership or a revoked seat key is refused, even for staff, a paid Member or the owner.
       /api/me may carry revoked, seatKeyRevoked, or seatKey: { revoked: true } (seat-key fields). */
    if (me.revoked === true || me.seatKeyRevoked === true || (me.seatKey && typeof me.seatKey === "object" && me.seatKey.revoked === true))
      return { allowed: false, tier: "Guest", reason: "revoked" };
    var staff = me.staff === "admin" || me.staff === "moderator" ? me.staff : null;
    var tierName = me.tier === "admin" || me.tier === "moderator" || me.tier === "member" ? me.tier : null;
    var paid = !!(me.isOwner || me.membershipPaid || me.webverse || me.mode === "member" ||
      (me.capabilities && me.capabilities.memberRooms));
    if (staff || tierName || paid) {
      var tier = staff === "admin" || me.tier === "admin" || me.isOwner ? "Admin"
        : staff === "moderator" || me.tier === "moderator" ? "Moderator" : "Member";
      return { allowed: true, tier: tier, reason: "member-room" };
    }
    return { allowed: false, tier: "Logged in", reason: "logged-in-unpaid" };
  }

  /* ---------- roadmap generation ---------- */
  var seq = 0;
  function uid(p) { seq += 1; return p + "-" + Date.now().toString(36) + "-" + seq.toString(36); }

  var DOMAINS = [
    { id: "creative", re: /\b(write|book|novel|song|music|album|paint\w*|art|film|video|podcast|comic|game)\b/i,
      steps: [
        ["Write what done looks like", "Describe the finished piece and who it is for.", ["One-sentence description", "Name the audience", "Set a rough finish date"], ["You", "Sage (teacher)"], ["Notebook or document"], ["Writing tool"]],
        ["Study real examples", "Find finished works like the one you want and note how they were made.", ["Pick 3 finished examples", "Note the steps each took", "Note what to avoid"], ["You", "Valhalla (research)"], ["Library, web, written intel"], ["Search"]],
        ["Make the first small piece", "Finish a small, complete version before the full one.", ["Outline", "Make it", "Show it to one person"], ["You"], ["Materials for the piece"], ["Your craft tools"]],
        ["Finish and share", "Complete the full piece, review it, and share it where its audience is.", ["Finish", "Review against the goal", "Share"], ["You", "Saint Chevalier (standards)"], ["Time for review"], ["Publishing or sharing channel"]]
      ] },
    { id: "business", re: /\b(business|sell|sales|customers?|clients?|shop|store|startup|launch|product|service|revenue|income|freelance)\b/i,
      steps: [
        ["Name the offer and the buyer", "Write what you sell, to whom, and why they would pay.", ["Describe the offer", "Describe the buyer", "Write the price idea"], ["You", "Sage (teacher)"], ["Notes on the buyer"], ["Document"]],
        ["Check real demand", "Talk to real potential buyers and record what they say.", ["List 5 people to ask", "Ask them", "Record answers"], ["You", "Potential buyers"], ["Time for conversations"], ["Notes"]],
        ["Make the smallest sellable version", "Build the least you can deliver and still charge for.", ["Define the smallest version", "Make it", "Set the price"], ["You", "Valhalla (roadmap)"], ["Tools and materials", "Budget checked at the DRAGON / ESS lock"], ["Build tools"]],
        ["Sell, deliver, and record", "Make the first real sale, deliver it, and record the result.", ["Offer it", "Deliver", "Record proof"], ["You", "First customer"], ["Delivery channel"], ["Payment and delivery tools"]]
      ] },
    { id: "technical", re: /\b(build|app|website|site|software|tool|automat\w*|bot|deploy|code|api|platform|system)\b/i,
      steps: [
        ["Write what done looks like", "Describe the one thing a user can do when the first version works.", ["One-sentence goal", "List must-haves", "List what is out of scope"], ["You", "Sage (teacher)"], ["Written plans already made"], ["Document"]],
        ["Research what already exists", "Check existing tools and written plans before building anything new.", ["Search existing options", "Note what to reuse", "Note gaps"], ["You", "Valhalla (research)"], ["Existing tools and code"], ["Search"]],
        ["Build the smallest working version", "Make the core action work end to end.", ["Build core action", "Run it", "Fix what breaks"], ["You"], ["Development machine or service", "Budget checked at the DRAGON / ESS lock"], ["Code editor", "Test runner"]],
        ["Playtest, review, and release", "Use it as a real user would, record wanted, got and proof, then release after review.", ["Write the test steps", "Run them and record results", "Release and verify live"], ["You", "Saint Chevalier (standards)"], ["Hosting"], ["Playtest checklist"]]
      ] },
    { id: "life", re: /.^/,
      steps: [
        ["Describe the finish line", "Write what reaching this desire looks like in observable terms.", ["Describe the outcome", "Name how you will know", "Set a rough date"], ["You", "Sage (teacher)"], ["Notebook or document"], ["Writing tool"]],
        ["Map current reality", "Write where you are now, with facts.", ["List what you have", "List what is missing", "Name the biggest gap"], ["You"], ["Your own records"], ["Notes"]],
        ["Research the proven route", "Find how others went from a similar start to this outcome.", ["Find 3 examples", "Note common steps", "Pick the route"], ["You", "Valhalla (research)"], ["Library, web, written intel"], ["Search"]],
        ["Take the first real step and review", "Do the smallest action that changes reality, record it, and compare progress to the finish line.", ["Pick the action", "Do it and record proof", "Review and plan next steps"], ["You", "Saint Chevalier (standards)"], ["Time for the action"], ["Proof log"]]
      ] }
  ];

  function detectDomain(text) {
    for (var i = 0; i < DOMAINS.length; i++) if (DOMAINS[i].id !== "life" && DOMAINS[i].re.test(text)) return DOMAINS[i];
    return DOMAINS[DOMAINS.length - 1];
  }

  function mkStep(title, detail, branches, parties, resources, tools, doneWhen) {
    return {
      id: uid("s"), code: "", title: title, detail: detail, doneWhen: doneWhen || ("Proof recorded for: " + title),
      branches: (branches || []).map(function (b) {
        var o = typeof b === "string" ? { title: b, kind: "task" } : b;
        return { id: uid("b"), title: o.title, kind: o.kind || "task", group: o.group || null, safety: !!o.safety, done: false };
      }),
      parties: parties || ["You"], resources: resources || [], tools: tools || [],
      chosen: null, status: "todo", proof: null, locks: {}, gate: null
    };
  }

  /* Screens first, then generates. Returns { ok:false, screening } for blocked or empty desires,
     whatever rank the caller claims: the rank is never passed to the guardrail. */
  function generateRoadmap(desire, opts) {
    opts = opts || {};
    var screening = Guard.screenDesire(desire);
    if (screening.tier === "block" || screening.tier === "empty") return { ok: false, screening: screening, roadmap: null };
    var text = Guard.normalize(desire);
    var dom = detectDomain(text);
    var steps = [];
    steps.push(mkStep("Stand where you are", "Write your current reality. Every later step is measured from here.",
      ["Write current reality in 3 facts", "Name the biggest gap to the desire"], ["You", "Sage (teacher)"], ["Your own records"], ["Notes"], "Current reality is written down."));
    steps.push(mkStep("Research the proven route", "Valhalla researches how people really went from this starting point to: " + text + ".",
      ["Search written intel and the web for real examples", "Note what worked and what failed", "Keep the sources with the step"], ["You", "Valhalla (roadmap)"], ["Written intel and the web"], ["Search"], "At least 3 real sources are recorded."));
    dom.steps.forEach(function (d) { steps.push(mkStep(d[0], d[1], d[2], d[3], d[4], d[5])); });

    // In-step branching: pick one route inside one step.
    var choiceStep = steps[3];
    choiceStep.branches.push({ id: uid("b"), title: "Route A: do it yourself, step by step", kind: "choice", group: "route", done: false });
    choiceStep.branches.push({ id: uid("b"), title: "Route B: learn from someone who has done it", kind: "choice", group: "route", done: false });
    choiceStep.branches.push({ id: uid("b"), title: "Route C: use an existing tool or template", kind: "choice", group: "route", done: false });

    // DRAGON / ESS lock: resources verified before spending.
    var spendIdx = Math.min(steps.length - 2, 4);
    steps[spendIdx].locks.dragonEss = { required: true, verified: false, proof: "", reason: "DRAGON / ESS lock: verify the resources this step needs (money, time, tools) before spending to advance." };

    // CKAKRT = Round Table gate before the final public or irreversible step.
    var review = steps[steps.length - 1];
    review.ckakrt = { required: true, approved: false, record: "", reason: "CKAKRT = Round Table gate: a public release or irreversible commitment needs Round Table review and the owner's own typed yes." };

    if (screening.tier === "redirect") {
      (screening.gates || []).forEach(function (g) {
        steps[1].branches.push({ id: uid("b"), title: g.branch.title, kind: "task", group: null, safety: true, done: false });
        if (!steps[2].gate) steps[2].gate = { category: g.category, title: g.title, detail: g.detail, acknowledged: false };
        else steps[2].gate = { category: steps[2].gate.category + "," + g.category, title: steps[2].gate.title + " + " + g.title, detail: steps[2].gate.detail + " " + g.detail, acknowledged: false };
      });
      review.branches.push({ id: uid("b"), title: "Confirm the safety or compliance checkpoint was met before finishing", kind: "task", group: null, safety: true, done: false });
    }

    steps.push(mkStep("Reach the desire and seal the record", "Compare the proof log to the desire: " + text + ". Write what was reached and what remains.",
      ["Compare proof to the desire", "Write the result"], ["You", "Saint Chevalier (standards)"], ["Proof log"], ["Record"], "Final result written with proof."));
    steps.forEach(function (s, i) { s.code = String(i + 1); });

    return { ok: true, screening: screening, roadmap: {
      schema: SCHEMA, id: uid("rm"), title: text.length > 60 ? text.slice(0, 57) + "..." : text,
      desire: text, domain: dom.id, origin: "ckw-valhalla-room",
      generator: "Local structured generator in the Valhalla room. Parties, resources and tools are listed per step.",
      screening: { tier: screening.tier, categories: screening.categories || [] },
      character: { name: String(opts.characterName || "").slice(0, 40), trait: String(opts.reality || "").slice(0, 200) },
      worldId: String(opts.worldId || "forerunner-hall").slice(0, 40),
      createdAt: new Date().toISOString(), steps: steps, current: 0
    } };
  }

  function branchState(step) {
    var tasks = step.branches.filter(function (b) { return b.kind !== "choice"; });
    var choices = step.branches.filter(function (b) { return b.kind === "choice"; });
    return { tasksDone: tasks.every(function (b) { return b.done; }), choiceOk: choices.length === 0 || choices.some(function (b) { return b.done; }) };
  }
  function blockers(step) {
    var out = [];
    var bs = branchState(step);
    if (!bs.tasksDone) out.push("Finish the sub-tasks inside this step.");
    if (!bs.choiceOk) out.push("Choose one route inside this step.");
    if (step.gate && !step.gate.acknowledged) out.push("Acknowledge the safety checkpoint: " + step.gate.title + ".");
    if (step.locks && step.locks.dragonEss && step.locks.dragonEss.required && !step.locks.dragonEss.verified) out.push("DRAGON / ESS lock: verify resources before advancing.");
    if (step.ckakrt && step.ckakrt.required && !step.ckakrt.approved) out.push("CKAKRT = Round Table gate: record the Round Table review and typed yes.");
    if (!step.proof) out.push("Record proof for this step (wanted, got).");
    return out;
  }
  /* Advance only when the current step has no blockers. Works the same for every rank. */
  function completeStep(roadmap, index) {
    var step = roadmap && roadmap.steps[index];
    if (!step) return { ok: false, blockers: ["No such step."] };
    if (index !== roadmap.current) return { ok: false, blockers: ["The path is one line: finish the current step first."] };
    var b = blockers(step);
    if (b.length) return { ok: false, blockers: b };
    step.status = "done";
    roadmap.current = index + 1;
    return { ok: true, blockers: [] };
  }

  var api = { SCHEMA: SCHEMA, NOTICE_KEY: NOTICE_KEY, NOTICE_TEXT: NOTICE_TEXT, accessDecision: accessDecision,
    generateRoadmap: generateRoadmap, blockers: blockers, completeStep: completeStep, detectDomain: function (t) { return detectDomain(t).id; } };
  root.CKWValhallaRoom = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
