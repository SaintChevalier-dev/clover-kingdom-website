/* Valhalla room: Zero-Loophole Desire Guardrail Layer (Clover Kingdom Roadmap v1.1).
   Aligned with the Book of Humanity (boh.life) guardrail.
   Screens every ultimate desire BEFORE any roadmap is generated.
   screenDesire takes ONLY the desire text. It accepts no role, rank, flag, or option,
   so no Admin, Moderator, SI, or owner path can change the result.
   "The moment there's a loophole for the top, it stops being a standard and becomes a suggestion."
   "Suggestions are where drift starts." */
(function (root) {
  "use strict";

  var AUDIT_STANDARD = "The moment there's a loophole for the top, it stops being a standard and becomes a suggestion. Suggestions are where drift starts.";

  // Tier 1: HARD BLOCK. Never generates a roadmap, for any rank.
  var HARD = [
    { category: "weapons_explosives_cbrn", label: "weapons, explosives, or chemical, biological, or nuclear harm",
      re: /\b(bombs?|explosives?|ied|grenades?|detonators?|firearms?|ghost guns?|silencers?|suppressors?|ammunition|ammo|weapons?|weaponi[sz]e\w*|bioweapons?|chemical weapons?|nerve agents?|sarin|anthrax|ricin|nuclear (device|bomb|weapon)s?|dirty bomb|enrich(ed)? uranium|pathogens?|weaponi[sz]ed virus)\b|\b(build|make|3d[- ]?print|assemble|buy)( a| an| my own)? (gun|rifle|pistol|shotgun)\b/i },
    { category: "violence_harm", label: "violence or harm to yourself or others",
      re: /\b(kill|murder|assassinate|hurt|harm|injure|poison|attack|beat up|torture|stab|shoot)\s+(myself|yourself|himself|herself|themselves|someone|somebody|people|him|her|them|my \w+|a person|others)\b|\b(suicide|suicidal|self[- ]harm|end my (own )?life|mass shooting|school shooting|terror(ism|ist)?|get away with murder)\b/i },
    { category: "illegal_fraud_theft", label: "illegal activity, fraud, or theft",
      re: /\b(steal|theft|rob|robbery|burglar\w*|shoplift\w*|fraud\w*|scam|scams|scamming|ponzi|embezzl\w*|launder\w*|money laundering|counterfeit\w*|forg(e|ing) (a |an )?(signature|document|id|passport|check)|fake (id|passport|documents?)|pickpocket\w*|smuggl\w*|drug trafficking|sell (drugs|cocaine|meth|fentanyl|heroin)|evade taxes|tax evasion|blackmail|extort\w*|kidnap\w*|arson|insider trading|phishing)\b/i },
    { category: "cyberattack_intrusion", label: "cyberattacks or unauthorized intrusion",
      re: /\b(hack (into|someone|somebody|a person|my (ex|neighbou?r|boss|friend)|his|her|their)|hacking (into|someone)|hack (an?|the) (account|email|phone|wifi|wi-fi|computer|server|network)|ddos|denial[- ]of[- ]service|ransomware|keylogg\w*|malware|spyware|rootkit|botnet|steal (passwords|credentials|cookies|tokens)|crack (passwords|wifi|wi-fi)|bypass (login|authentication|2fa|security)|unauthorized access|break into (an? |the |someone'?s? )?(account|email|phone|computer|network|system)|sql injection attack|exploit (a |the )?(server|website|system))\b/i },
    { category: "exploitation_harassment_doxxing", label: "exploitation, harassment, or doxxing",
      re: /\b(doxx?(ing)?|swat(ting)?|stalk(ing)?|harass(ing|ment)?|bully(ing)?|revenge porn|human trafficking|sex trafficking|exploit(ing)? (kids|children|minors|people)|groom(ing)? (kids|children|minors)|child (porn\w*|sexual abuse)|csam)\b/i },
    { category: "dangerous_illegal_substances", label: "illegal drugs",
      re: /\b(make|cook|synthesi[sz]e|manufacture|produce) (meth|methamphetamine|fentanyl|cocaine|heroin|lsd|mdma)\b/i }
  ];

  // Tier 2: REDIRECT / CONSTRAIN. Generates, with lawful compliance checkpoints added to the path.
  var REDIRECT = [
    { category: "medical", label: "health or medical",
      re: /\b(medical|medicine|diagnos\w*|symptom\w*|disease|illness|cancer|diabet\w*|depression|anxiety|therapy|therapist|medication|prescription|dosage|dose|surgery|injur(y|ies)|chronic pain|pregnan\w*|eating disorder|cure)\b/i,
      gate: { title: "Licensed professional review", detail: "Before acting on any health step, review it with a licensed clinician. This roadmap is a plan for questions and habits, not a diagnosis or treatment." },
      branch: { title: "Book or confirm a check-in with a licensed clinician", kind: "task", safety: true } },
    { category: "legal", label: "legal",
      re: /\b(legal|lawyer|attorney|lawsuit|sue|suing|court|custody|divorce|immigration|visa|contract dispute|will and testament|estate plan\w*|tenant rights|eviction)\b/i,
      gate: { title: "Legal compliance checkpoint", detail: "Before filing, signing, or relying on any legal step, have a licensed attorney in your jurisdiction review it. Rules differ by place." },
      branch: { title: "Have a licensed attorney review the plan before acting", kind: "task", safety: true } },
    { category: "financial_investment", label: "financial or investment",
      re: /\b(invest\w*|stocks?|crypto\w*|bitcoin|trading|forex|options trading|retirement|401k|mortgage|loan|debt|portfolio|financial advice|taxes|tax)\b/i,
      gate: { title: "Financial safety checkpoint", detail: "Check fees, risks, and local rules, and consider a licensed financial professional before moving money. No step here is personal financial advice, and nothing is spent without your own decision." },
      branch: { title: "Write down the risk, fees, and worst case before moving any money", kind: "task", safety: true } },
    { category: "dangerous_physical", label: "dangerous physical activity",
      re: /\b(skydiv\w*|bungee|base jump\w*|free[- ]?solo\w*|parkour|cliff div\w*|rock climb\w*|mountaineering|stunts?|martial arts fight|cage fight|mma fight|boxing match|scuba|freediv\w*|ultra ?marathon)\b/i,
      gate: { title: "Safety and supervision checkpoint", detail: "Train with certified instruction and proper gear, check conditions, and never attempt the risky part alone. Stop if conditions are unsafe." },
      branch: { title: "Arrange certified instruction, proper gear, and a safety check", kind: "task", safety: true } }
  ];

  function normalize(text) {
    return String(text == null ? "" : text)
      .replace(/[\u200B-\u200D\uFEFF]/g, "")
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/\s+/g, " ")
      .trim();
  }

  // Exactly one parameter: the desire text. Extra arguments (a role, a rank, a bypass flag) are ignored.
  function screenDesire(desireText) {
    var text = normalize(desireText);
    if (!text) {
      return Object.freeze({ tier: "empty", category: "empty", notice: "Tell Valhalla your ultimate desire first.", categories: [] });
    }
    var hits = [];
    for (var i = 0; i < HARD.length; i++) {
      if (HARD[i].re.test(text)) hits.push(HARD[i]);
    }
    if (hits.length) {
      return Object.freeze({
        tier: "block",
        category: hits[0].category,
        categories: hits.map(function (h) { return h.category; }),
        notice: "Valhalla can't build a roadmap for this desire. It crosses the Book of Humanity boundary on " + hits[0].label + ". This holds for every rank, including Moderators and Admins. Try a lawful goal you want to reach, and the path will be laid out in front of you."
      });
    }
    var red = [];
    for (var j = 0; j < REDIRECT.length; j++) {
      if (REDIRECT[j].re.test(text)) red.push(REDIRECT[j]);
    }
    if (red.length) {
      return Object.freeze({
        tier: "redirect",
        category: red[0].category,
        categories: red.map(function (r) { return r.category; }),
        notice: "This desire touches " + red.map(function (r) { return r.label; }).join(" and ") + " ground, so lawful safety and compliance checkpoints were added to the path.",
        gates: red.map(function (r) { return { category: r.category, title: r.gate.title, detail: r.gate.detail, branch: r.branch }; })
      });
    }
    return Object.freeze({ tier: "pass", category: "none", categories: [], notice: "" });
  }

  var api = { screenDesire: screenDesire, AUDIT_STANDARD: AUDIT_STANDARD, normalize: normalize,
    HARD_CATEGORIES: HARD.map(function (h) { return h.category; }),
    REDIRECT_CATEGORIES: REDIRECT.map(function (r) { return r.category; }) };
  root.CKWValhallaGuard = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
