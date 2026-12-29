/* Room 2 built-in Kingdom map catalog, 2026-12-29.
   Curated, public-safe star-map definitions for key Clover Kingdom lanes.
   Status words are honest and qualitative (done / current / ahead). No counts, no private paths,
   no personal names, no secrets. Loaded by map-switcher.js and checked by the unit tests. */
(function (root) {
  "use strict";
  var MAPS = [
    { id: "core", title: "Clover Kingdom Core", lane: "Clover Kingdom",
      summary: "The Kingdom as one system: the Webverse, its rooms, the SI archetypes and the shared roadmap standard.",
      steps: [
        { title: "Webverse hall (Room 1) live with Sage as the teacher", status: "done", owner: "Sage", notes: "Room 1 is the public hall where visitors meet Sage." },
        { title: "Valhalla's roadmap room (Room 2) live for Members", status: "done", owner: "Valhalla", notes: "Members generate a star map from their ultimate desire." },
        { title: "Archetype OS, Room, Items standard for every SI archetype", status: "current", owner: "Saint Chevalier", notes: "Each SI archetype carries its own operating system, works in any room it is in, and can use any item in that room." },
        { title: "Each SI archetype assigned its own real online property", status: "ahead", owner: "Owner", notes: "Every archetype manages its own property and helps the owner manage it." },
        { title: "SI archetypes talk to each other to know who is doing what", status: "ahead", owner: "SI archetypes", notes: "Each seat handles the part it is best at." }
      ] },
    { id: "room2", title: "Valhalla Room 2", lane: "Valhalla",
      summary: "Room 2 is the Webverse roadmap generator: a desire becomes a star map, one star per step.",
      steps: [
        { title: "Members-only gate with the Knight revocation check", status: "done", owner: "Knight", notes: "Guests and logged-in unpaid visitors are sent back to Room 1. A revoked membership or seat key is refused." },
        { title: "Zero-Loophole Desire Guardrail screens every desire", status: "done", owner: "Saint Chevalier", notes: "The same boundary holds for every rank, with no bypass." },
        { title: "Visual star map with one star per step", status: "done", owner: "Valhalla", notes: "Done stars are gold, the current star is lit, stars ahead are dim." },
        { title: "Map switcher and custom map upload", status: "current", owner: "Valhalla", notes: "Switch the main displayed map between Kingdom maps, uploaded maps and a generated desire map." },
        { title: "Owner review, then a typed yes before anything goes live", status: "ahead", owner: "Owner", notes: "Nothing is pushed or deployed without the owner's typed yes." }
      ] },
    { id: "ess", title: "Essence (ESS) On-Chain", lane: "Essence",
      summary: "The plan to bring ESS on-chain with a reserve-backed floor, in a fixed order.",
      steps: [
        { title: "Counsel review", status: "current", owner: "Owner", notes: "Legal review comes first. The entity and counsel choices are open owner decisions." },
        { title: "Choose the chain", status: "ahead", owner: "Owner", notes: "The chain pick follows counsel." },
        { title: "Build the token with a standard audited contract library", status: "ahead", owner: "Dragon", notes: "Planned as a standard token contract built on a widely used audited library." },
        { title: "Independent audit", status: "ahead", owner: "Knight", notes: "The contract is audited before any pool opens." },
        { title: "ESS to USDC pool with the reserve-backed floor", status: "ahead", owner: "Dragon", notes: "ESS trades against USDC only at first, with a reserve-backed floor of 1 ESS = 1 USDC." },
        { title: "Seal and record", status: "ahead", owner: "Saint Chevalier", notes: "The result is recorded with proof." }
      ] },
    { id: "webverse", title: "Webverse & Membership", lane: "Webverse",
      summary: "Login, membership tiers, the Webverse chat Scroll between a person and an SI archetype, and buying inside the Webverse.",
      steps: [
        { title: "Login with Email, GitHub or Discord", status: "done", owner: "Knight", notes: "X login is part of the written login model and is not built yet." },
        { title: "Owner login without paying for membership", status: "done", owner: "Owner", notes: "The built-in owner doors give full Owner and Member access with no subscription." },
        { title: "Buying inside the Webverse", status: "done", owner: "Sage", notes: "Members can buy with Sage inside chat. Guests and logged-in unpaid visitors are helped to the seller's site and buy there themselves." },
        { title: "Stashed per-login Webverse chat Scrolls and Scroll Refresh", status: "current", owner: "Valhalla", notes: "Here Scroll means the Webverse chat between a person and an SI archetype." },
        { title: "Member external-AI room bridge", status: "ahead", owner: "Valhalla", notes: "Built and tested locally. Waiting on the owner's typed yes before it goes live." },
        { title: "Personal SI Companion template", status: "ahead", owner: "Sage", notes: "A member's companion can take any form, with one active companion at a time." }
      ] },
    { id: "tek-tribe", title: "Tek Tribe", lane: "Tek Tribe",
      summary: "Scouting, grading and watching the tools (teks) the Kingdom uses.",
      steps: [
        { title: "Tek grading with evidence", status: "done", owner: "TEK", notes: "A tek is graded from gathered evidence before it is picked." },
        { title: "Tek watch for new and fast-changing teks", status: "current", owner: "TEK", notes: "Public tek pages are refreshed on watch runs." },
        { title: "Tek Wall in the Scroll 3D Library", status: "ahead", owner: "Saint Chevalier", notes: "The Tek Wall shows the graded teks." },
        { title: "AI tek fuel bars for routing map steps", status: "ahead", owner: "Saint Chevalier", notes: "Each AI tek shown as a fuel bar with its strengths and reset window, so a step can go to a tek that still has fuel." }
      ] },
    { id: "wizard-king", title: "Wizard King & Grimoire", lane: "Wizard King",
      summary: "The Wizard King lane and the Clover Kingdom grimoire of spells and skills.",
      steps: [
        { title: "Grimoire collects the Kingdom's spells and skills", status: "current", owner: "Wizard King", notes: "Build spells are part of the grimoire." },
        { title: "Pick the single working-lock physical Grimoire book", status: "ahead", owner: "Owner", notes: "An open owner decision." },
        { title: "Grimoire onboarding for new members", status: "ahead", owner: "Sage", notes: "New members learn the Kingdom through the grimoire." }
      ] },
    { id: "grimoire-onboarding", title: "Physical Grimoire Onboarding", lane: "Wizard King",
      summary: "Turning the grimoire into a physical onboarding book and a clear first path for new members.",
      steps: [
        { title: "Discord onboarding saved", status: "done", owner: "Owner", notes: "The community onboarding flow is in place." },
        { title: "Choose the physical Grimoire book", status: "current", owner: "Owner", notes: "One working-lock book is picked before production." },
        { title: "Write the onboarding path into the book", status: "ahead", owner: "Wizard King", notes: "The path follows the written grimoire." },
        { title: "Review, then owner typed yes before any order", status: "ahead", owner: "Saint Chevalier", notes: "Nothing is ordered or spent without the owner's yes." }
      ] }
  ];
  var api = { MAPS: MAPS, ids: function () { return MAPS.map(function (m) { return m.id; }); },
    get: function (id) { for (var i = 0; i < MAPS.length; i++) if (MAPS[i].id === id) return MAPS[i]; return null; } };
  root.CKWValhallaCatalog = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
