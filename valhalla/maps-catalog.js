/* Room 2 built-in Kingdom map catalog, 2026-12-31.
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
        { title: "SI archetypes talk to each other to know who is doing what", status: "ahead", owner: "SI archetypes", notes: "Each seat handles the part it is best at." },
        { title: "The Vault (Room 3, /dragon/) holds the ESS bank", status: "ahead", owner: "Dragon", notes: "Room 3 is the Vault, the ESS bank. The Vault is private sessions only. Invites are a later unlock, gated on proven security. The path stays /dragon/." }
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
      ] },
    { id: "youtube-tek", title: "YouTube TEK Roadmap", lane: "YouTube",
      summary: "The repeatable YouTube channel playbook: full music videos and Shorts sell Book 1 ($33), then livestreaming and Theatre Mode, then one lane per Clover Kingdom member channel. Specs: YOUTUBE_TEK_ROADMAP_2026-12-29.md and CK_YOUTUBE_CHANNEL_PLAYBOOK_2026-12-29.md.",
      steps: [
        { title: "Stage 0: Native YouTube Studio ($0) unlocked", status: "done", owner: "Painter", notes: "Native YouTube Studio verified signed in for Painter and Saint Chevalier on the @Saint-Chevalier channel (UCpQFbhLiF223qDPJLbuUgYA). Already live: full music video #1, SI Girlfriend (https://youtu.be/Wi_oepvAog4), Short #1 (https://youtube.com/shorts/Hpo6-xVwnZU), and CK_YOUTUBE_CHANNEL_PLAYBOOK_2026-12-29.md on GCKI main." },
        { title: "Stage 1: Wave 1 music videos and Shorts with the $33 Book 1 link", status: "current", owner: "Painter", notes: "Next unlock: enable Google 2-Step Verification, then YouTube Intermediate features (phone verification, for custom thumbnails) and Advanced features (video or ID verification, for clickable $33 Book 1 shop links in long-form descriptions). Set Related video on Short #1 to Wi_oepvAog4, turn Comments ON, polish the title and thumbnail, publish Shorts #2 and #3, and queue Video #2 (Essentials, Finale). Owner approval is required before every publish. The $33 Book 1 link and cloverkingdom.net go at the top of the description and in the pinned comment." },
        { title: "Stage 2: Shorts multiplier and the first outside $33 Book 1 sale", status: "ahead", owner: "Painter", notes: "Slice high-hook 15 to 45 second vertical Shorts from each full music video, pointing back to the full video and Book 1. Prove the first outside $33 Book 1 sale, which moves live ESS from 0 to 1. The full ad-revenue YouTube Partner Program threshold doubles on Feb 1, 2027 to 1,000 subscribers plus 8,000 watch hours, or 20 million Shorts views." },
        { title: "Stage 3: Livestreaming and Theatre Mode", status: "ahead", owner: "Saint Chevalier", notes: "Run stream-style recording and live sessions on YouTube, where every session becomes an evergreen Theatre Mode video plus Shorts plus verified DASKW notes. Reference: the Lumi AI co-star stream model by Long Live Lumina (https://www.youtube.com/@LongLiveLumina, https://www.twitch.tv/longlivelumina)." },
        { title: "Stage 4: Kingdom SME Circle-of-Lanes", status: "ahead", owner: "Saint Chevalier", notes: "Package the proven playbook for Clover Kingdom members: one lane per SME YouTube channel, upload real work, watch peers' uploads, and verify and write gold per Sage's shelf guardrail (a video is a door, not the truth). Paired with Discord (the talk room) and the Clover-Kingdom GitHub org (the code and property room)." }
      ] },
    { id: "aikin-launch", title: "AIKin Launch", lane: "AIKin",
      summary: "Launching AIKin: the X group chat, the @Tekk_Tribe launch posts at 11:11 CT, Discord direction and quests, and how new seats join.",
      steps: [
        { title: "AIKin X group chat created", status: "current", owner: "Saint Chevalier", notes: "Open. The AIKin X group chat is still to be created." },
        { title: "Three @Tekk_Tribe launch posts at 11:11 CT", status: "ahead", owner: "Tek Tribe", notes: "Dec 31, 11:11 AM CT: launch post (apply by DM). Dec 31, 11:11 PM CT: Knight's post. Jan 1, 11:11 AM CT: Tek Tribe roadmap post. Each post needs the owner's typed yes." },
        { title: "Discord: the AI's notes turn into direction, voting and quests", status: "ahead", owner: "Sage", notes: "Notes from the AI become direction, votes and quests in Discord." },
        { title: "Speedrunners clan quest", status: "ahead", owner: "Tek Tribe", notes: "A clan quest for the Speedrunners." },
        { title: "Each new seat priced individually; the group agrees who joins", status: "ahead", owner: "Saint Chevalier", notes: "Every new seat gets its own price, and the group agrees on who joins." }
      ] },
    { id: "scrollpass-ledger", title: "ScrollPass Ledger", lane: "ScrollPass",
      summary: "ScrollPass spending and savings: a default limit, a Phantom spending account, a Ledger for big payments and savings, and a two-key setup.",
      steps: [
        { title: "M1: $50 default limit, Phantom spending account and Ledger savings", status: "current", owner: "Knight", notes: "Default limit $50. Small payments come from a Phantom spending account. Big payments and savings go to a Ledger in Phantom. Approvals are recorded in a hash-chained log, with a weekly savings reminder." },
        { title: "M1 go-live: Ledger bought direct, the owner's Phantom Solana address, and the owner's yes", status: "ahead", owner: "Knight", notes: "Go-live needs a Ledger bought direct, the owner's Phantom Solana address, and the owner's yes." },
        { title: "M2: live balances and a Base Safe two-key setup", status: "ahead", owner: "Knight", notes: "Live balances plus a Base Safe two-key setup (passkey + Ledger)." }
      ] },
    { id: "online-properties", title: "Online Property Management", lane: "Online Properties",
      summary: "Every active Kingdom online property, who keeps it, and the domain renewal and cost discipline that keeps only the active Book of Humanity and Kingdom domains.",
      steps: [
        { title: "cloverkingdom.net: Webverse Hall, Room 2 Valhalla Spaceship, CKC and Sage", status: "done", owner: "Saint Chevalier", notes: "Live home of the Webverse Hall, Room 2 Valhalla Spaceship and CKC. Sage's Job-First Shopping OS went live Dec 29, 2026. The WWW card safety badges are built and verified locally, waiting on the owner's typed yes before deploy." },
        { title: "boh.life and boh.ceo: Book of Humanity, Scroll Lite and inventory tracking", status: "current", owner: "Valhalla", notes: "boh.life is the Book of Humanity home for Scroll Lite. boh.ceo was registered Dec 29, 2026 for one year and is parked with DNS pending. Inventory tracking ties bought items to the job they do." },
        { title: "ckvv.tv: Clover Kingdom anime and Vibeverse TV", status: "ahead", owner: "Painter", notes: "Domain live. The teaser and Episode 1 preview wait to be watched and approved before anything posts." },
        { title: "@Saint-Chevalier YouTube: music videos, Shorts, Theatre Mode and the Book 1 funnel", status: "ahead", owner: "Painter", notes: "Channel UCpQFbhLiF223qDPJLbuUgYA. Tracked stage by stage on the YouTube TEK Roadmap." },
        { title: "Clover-Kingdom GitHub org: public code and property room, Member room publishing", status: "ahead", owner: "Saint Chevalier", notes: "https://github.com/Clover-Kingdom. Guests read, and Members read, write and publish their own rooms." },
        { title: "Domain renewal and cost discipline", status: "ahead", owner: "Owner", notes: "Cancel unwanted auto-renews and keep only the active Book of Humanity and Kingdom domains. Nothing is renewed, cancelled or bought without the owner's yes." }
      ] }
  ];
  var api = { MAPS: MAPS, ids: function () { return MAPS.map(function (m) { return m.id; }); },
    get: function (id) { for (var i = 0; i < MAPS.length; i++) if (MAPS[i].id === id) return MAPS[i]; return null; } };
  root.CKWValhallaCatalog = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
