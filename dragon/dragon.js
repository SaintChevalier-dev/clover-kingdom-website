/* DRAGON's private room (Room 3, the owner only), 2026-12-26 local build.
   DRAGON is the Clover Kingdom Money and ESS SME. This file holds the room's pure logic: the member access rule (local draft),
   the agentic money calendar filter, the wallet rows and the live money doors. It never writes anywhere:
   no charge, no mint, no seal, no price change, no post. It holds no keys or secrets; every number in the room
   comes from the login service's own read routes, answered only for the signed-in session. */
(function (root) {
  "use strict";
  var NOTICE_KEY = "ckw.roomNotice";
  var NOTICE_TEXT = "DRAGON's room is for Members, Moderators and Admins. You were brought back to the Webverse hall.";

  /* Local draft, 2026-12-27 night, from the owner at 10:11 PM CT: a member should be able to go to DRAGON's room,
     where the ESS bank will be. Until 2026-12-11 this room was the owner only. This draft uses the same member rule
     as Valhalla's room: the owner, Admin, Moderator and paid Member enter. A Guest, a person logged in but not a
     paid Member, and a locked or banned account are sent back. Not deployed; going live waits on the owner's typed yes. */
  function accessDecision(me) {
    if (!me || typeof me !== "object" || me.signedIn !== true) return { allowed: false, tier: "Guest", reason: "guest" };
    if (me.guestLocked || me.banned) return { allowed: false, tier: "Guest", reason: "locked" };
    /* Knight 2026-12-28: a revoked membership or a revoked seat key is refused, even for staff, a paid Member or the owner.
       /api/me may carry revoked, seatKeyRevoked, or seatKey: { revoked: true } (seat-key fields). */
    if (me.revoked === true || me.seatKeyRevoked === true || (me.seatKey && typeof me.seatKey === "object" && me.seatKey.revoked === true))
      return { allowed: false, tier: "Guest", reason: "revoked" };
    if (me.isOwner === true) return { allowed: true, tier: "Owner", reason: "owner-room" };
    var staff = me.staff === "admin" || me.staff === "moderator" ? me.staff : null;
    var tierName = me.tier === "admin" || me.tier === "moderator" || me.tier === "member" ? me.tier : null;
    var paid = !!(me.membershipPaid === true || me.webverse === true || me.mode === "member" ||
      (me.capabilities && me.capabilities.memberRooms === true));
    if (staff || tierName || paid) {
      var tier = staff === "admin" || me.tier === "admin" ? "Admin"
        : staff === "moderator" || me.tier === "moderator" ? "Moderator" : "Member";
      return { allowed: true, tier: tier, reason: "member-room" };
    }
    return { allowed: false, tier: "Logged in", reason: "logged-in-unpaid" };
  }

  /* ---------- agentic money calendar ---------- */
  var MONEY_RE = /\$\s?\d|\b(ESS|Essence|Stripe|sales?|sold|price|pricing|membership|payout|tax|invoice|revenue|refund|checkout|offer|drop|wallet|fund\w*|money)\b/i;
  function isMoneyPost(p) {
    if (!p || typeof p !== "object" || Number(p.archived)) return false;
    if (p.kind === "drop") return true;
    return MONEY_RE.test(String(p.title || "")) || MONEY_RE.test(String(p.body || ""));
  }
  function dayOf(p) { var d = String(p.event_date || p.post_date || ""); return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : ""; }
  function moneyCalendar(posts, todayIso) {
    var today = /^\d{4}-\d{2}-\d{2}$/.test(String(todayIso || "")) ? String(todayIso) : "";
    var items = (Array.isArray(posts) ? posts : []).filter(isMoneyPost).map(function (p) {
      return { id: String(p.id || ""), date: dayOf(p), time: p.event_time || p.post_time || "", kind: String(p.kind || ""),
        title: String(p.title || "").slice(0, 140), visibility: p.visibility === "member" ? "Members" : "Guests" };
    }).filter(function (i) { return !!i.date; });
    items.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    return {
      upcoming: items.filter(function (i) { return !today || i.date >= today; }),
      past: items.filter(function (i) { return today && i.date < today; }).reverse()
    };
  }

  /* ---------- wallets ---------- */
  function whole(n) { var v = Number(n); return Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0; }
  function walletRows(ess) {
    if (!ess || ess.signedIn !== true) return [{ label: "Held ESS", value: "Not read", note: "The login service did not answer for this session." }];
    return [
      { label: "Held ESS", value: String(whole(ess.held_ess)), note: "Your own balance from the Essence ledger. Non-transferable, non-saleable, non-cash." },
      { label: "Seat Essence", value: String(whole(ess.seat_essence)) + " " + String(ess.tier || "Seed").slice(0, 20), note: "Power level. A separate number from held ESS." },
      { label: "Ledger row", value: ess.hasRow ? "Present" : "None yet", note: "No row means no sealed ESS has been issued to this seat." }
    ];
  }

  /* ---------- ESS bank (local draft, 2026-12-27) ----------
     The owner at 10:11 PM CT: in DRAGON's room there will be the ESS bank, where an in-game ESS wallet is set up.
     This draft shows the signed-in member's own in-game ESS wallet from the room's existing read of /api/ess/me:
     held ESS, and the ledger row when the answer says whether there is one. Read-only. No buying, investing, trading,
     minting, charging or crypto wallet. If there is no session, the read fails, or held ESS is not a real number,
     it says "Not read". It never turns a missing number into 0. */
  function heldEssText(v) {
    if (typeof v === "number") return Number.isFinite(v) && v >= 0 ? String(Math.floor(v)) : null;
    if (typeof v === "string" && /^\d+(\.\d+)?$/.test(v.trim())) return String(Math.floor(Number(v.trim())));
    return null;
  }
  function essBank(ess) {
    var notRead = { read: false, rows: [{ label: "In-game ESS wallet", value: "Not read",
      note: "No session, or the Essence read did not answer. No balance is shown." }] };
    if (!ess || typeof ess !== "object" || ess.signedIn !== true) return notRead;
    var held = heldEssText(ess.held_ess);
    var rows = [{ label: "Held ESS", value: held == null ? "Not read" : held,
      note: held == null ? "The Essence read did not include a held ESS balance. No balance is shown."
        : "Your own held ESS from the Essence ledger." }];
    if (ess.hasRow === true) rows.push({ label: "Ledger row", value: "Present", note: "This seat has a row in the Essence ledger." });
    else if (ess.hasRow === false) rows.push({ label: "Ledger row", value: "None yet", note: "No ledger row is present for this seat yet." });
    return { read: held != null, rows: rows };
  }

  /* ---------- ESS total and how it was generated (local draft, 2026-12-28) ----------
     The owner, 2026-12-27: the ESS bank can show a profile/person exactly what their ESS total number is and how it
     all comprises, like how every number was generated.
     GET /api/ess/me (workers/ckw-auth/ess-me.js) returns one summary row for the session's own login:
       { signedIn, held_ess, seat_essence, power, tier, hasRow, ledgerGenerated }
     It returns no itemized generation entries. So the total is held_ess, the real summary fields are shown as they are,
     and the itemized list says it is not available yet. If a later answer does carry an itemized list, it is read from
     one of the list names below and shown entry by entry, with a sum check against the total. Nothing is invented.
     Read-only: no buying, investing, trading, minting, charging or wallet connection. */
  var BREAKDOWN_KEYS = ["breakdown", "entries", "sources", "history", "events", "generation"];
  function firstText(o, keys, max) {
    for (var i = 0; i < keys.length; i++) {
      var v = o[keys[i]];
      if (typeof v === "string" && v.trim()) return v.trim().slice(0, max);
      if (typeof v === "number" && Number.isFinite(v)) return String(v);
    }
    return "";
  }
  function signedAmount(v) {
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    if (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v.trim())) return Number(v.trim());
    return null;
  }
  function amountText(n) {
    if (n == null) return "Not read";
    var t = String(Math.round(n * 1000) / 1000);
    return n > 0 ? "+" + t : t;
  }
  function findBreakdownList(ess) {
    for (var i = 0; i < BREAKDOWN_KEYS.length; i++) {
      var v = ess[BREAKDOWN_KEYS[i]];
      if (Array.isArray(v)) return { key: BREAKDOWN_KEYS[i], list: v };
      if (v && typeof v === "object" && Array.isArray(v.entries)) return { key: BREAKDOWN_KEYS[i], list: v.entries };
    }
    return null;
  }
  function essBreakdown(ess) {
    var out = { read: false, total: null, totalNote: "", details: [], breakdown: { available: false, key: null, entries: [], sum: null, check: "", message: "" } };
    if (!ess || typeof ess !== "object" || ess.signedIn !== true) {
      out.totalNote = "No session, or the Essence read did not answer. No total is shown.";
      out.breakdown.message = "No session, or the Essence read did not answer. Nothing is shown.";
      return out;
    }
    var held = heldEssText(ess.held_ess);
    out.read = held != null;
    out.total = held;
    out.totalNote = held == null ? "The Essence read did not include a held ESS balance. No total is shown."
      : "Your own held ESS from the Essence ledger. Non-transferable, non-saleable, non-cash.";
    if (ess.hasRow === true) out.details.push({ label: "Ledger row", value: "Present", note: "This seat has a row in the Essence ledger." });
    else if (ess.hasRow === false) out.details.push({ label: "Ledger row", value: "None yet", note: "No ledger row is present for this seat yet." });
    if (typeof ess.ledgerGenerated === "string" && ess.ledgerGenerated.trim()) {
      out.details.push({ label: "Ledger generated", value: ess.ledgerGenerated.trim().slice(0, 40), note: "When the Essence ledger copy behind this total was generated." });
    } else if (ess.ledgerGenerated === null) {
      out.details.push({ label: "Ledger generated", value: "Not recorded", note: "The Essence read has no ledger generation time for this seat." });
    }
    var seat = heldEssText(ess.seat_essence);
    if (seat != null) {
      var tier = typeof ess.tier === "string" && ess.tier.trim() ? " " + ess.tier.trim().slice(0, 20) : "";
      out.details.push({ label: "Seat Essence", value: seat + tier, note: "Power level. A separate number; it is not part of your ESS total." });
    }

    var b = out.breakdown;
    var found = findBreakdownList(ess);
    if (!found) {
      b.message = "How this total was generated is not available yet. The Essence read for this session gives the total and its ledger details, but not the itemized list of what generated each number.";
      return out;
    }
    b.available = true;
    b.key = found.key;
    var sum = 0, allNumeric = true;
    found.list.forEach(function (e) {
      if (!e || typeof e !== "object") { allNumeric = false; return; }
      var amt = null;
      var amtKeys = ["ess_delta", "ess", "amount", "delta", "value"];
      for (var i = 0; i < amtKeys.length && amt == null; i++) amt = signedAmount(e[amtKeys[i]]);
      if (amt == null) allNumeric = false; else sum += amt;
      b.entries.push({
        source: firstText(e, ["source", "reason", "what", "label", "title", "kind", "event_kind", "event"], 140) || "Source not named",
        amount: amt,
        amountText: amountText(amt),
        when: firstText(e, ["recorded_at", "ts", "date", "at", "timestamp", "when", "created_at"], 40),
        status: firstText(e, ["status"], 30),
        note: firstText(e, ["note"], 200)
      });
    });
    if (!b.entries.length) {
      b.message = "The Essence read lists no generation entries for this seat.";
      if (held != null && Number(held) === 0) b.check = "The total is 0, which matches an empty list.";
      else if (held != null) b.check = "The total is " + held + ", but no entries are listed, so the list does not account for the total.";
      return out;
    }
    if (!allNumeric) { b.check = "Some entries have no readable ESS amount, so the entries were not added up."; return out; }
    b.sum = Math.round(sum * 1000) / 1000;
    if (held == null) b.check = "Entries add up to " + b.sum + ". The total was not read, so they were not compared.";
    else if (b.sum === Number(held)) b.check = "Entries add up to " + b.sum + ", which matches your total of " + held + ".";
    else b.check = "Entries add up to " + b.sum + ", which does not match your total of " + held + ".";
    return out;
  }

  /* ---------- Kingdom Cards: Items & Places (local draft, 2026-12-28) ----------
     The owner, 2026-12-27: DRAGON's room is where someone can also track their Kingdom cards, "only item and places tho".
     Kingdom smart cards have three tabs: People, Places and Items. This tracker shows Item and Place cards only.
     GET /api/cards/me (workers/ckw-auth/cards-me.js) returns the session's own tracked cards:
       { signedIn, scope, tableReady, counts: { total, items, places }, cards: [ { card_id, card_type, name, nickname,
         subtype, place_category, status, readiness, note, quantity, edition, acquired_at, track_status } ] }
     Every card is checked again here: only card_type "item" or "place" is kept. Counts are counted from the kept cards.
     No session, a failed read, or an answer without a cards list says "Not read". Nothing is invented. Read-only. */
  var TRACKED_CARD_TYPES = ["item", "place"];
  function cardTypeOf(c) {
    if (!c || typeof c !== "object" || typeof c.card_type !== "string") return null;
    var t = c.card_type.trim().toLowerCase();
    return TRACKED_CARD_TYPES.indexOf(t) >= 0 ? t : null;
  }
  function cardText(v, max) {
    if (typeof v === "string" && v.trim()) return v.trim().slice(0, max);
    if (typeof v === "number" && Number.isFinite(v)) return String(v);
    return "";
  }
  function placeCategoryLabel(v) {
    var t = typeof v === "string" ? v.trim().toLowerCase() : "";
    return t === "real_life" ? "Real Life" : t === "ethereal" ? "Ethereal" : "";
  }
  function readinessText(v) {
    var n = typeof v === "number" ? v : (typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v.trim()) : NaN);
    return Number.isInteger(n) && n >= 0 && n <= 100 ? n + "%" : "";
  }
  function kingdomCards(body) {
    var notRead = { read: false, total: null, items: null, places: null, cards: [], hidden: 0,
      message: "No session, or the Kingdom Cards read did not answer. Nothing is shown." };
    if (!body || typeof body !== "object" || body.signedIn !== true || !Array.isArray(body.cards)) return notRead;
    var cards = [], hidden = 0;
    body.cards.forEach(function (c) {
      var t = cardTypeOf(c);
      if (!t) { if (c && typeof c === "object") hidden++; return; }
      var qty = typeof c.quantity === "number" && Number.isInteger(c.quantity) && c.quantity >= 0 ? c.quantity : null;
      cards.push({
        cardId: cardText(c.card_id, 120),
        type: t,
        typeLabel: t === "item" ? "Item" : "Place",
        name: cardText(c.name, 160) || "Unnamed card",
        nickname: cardText(c.nickname, 80),
        subtype: cardText(c.subtype, 60),
        placeCategory: t === "place" ? placeCategoryLabel(c.place_category) : "",
        status: cardText(c.status, 40),
        readiness: readinessText(c.readiness),
        note: cardText(c.note, 400),
        quantity: qty,
        edition: cardText(c.edition, 60),
        acquired: cardText(c.acquired_at, 40),
        trackStatus: cardText(c.track_status, 30)
      });
    });
    var items = cards.filter(function (c) { return c.type === "item"; }).length;
    var places = cards.length - items;
    return { read: true, total: cards.length, items: items, places: places, cards: cards, hidden: hidden,
      message: cards.length ? "" : "No Item or Place cards tracked yet." };
  }

  /* ---------- live money doors ---------- */
  function safeStripe(u) {
    try { var x = new URL(String(u)); return x.protocol === "https:" && x.hostname === "buy.stripe.com" ? x.href : null; } catch (_) { return null; }
  }
  function priceLabel(o) {
    if (o.priceLabel) return String(o.priceLabel).slice(0, 20);
    var c = Number(o.priceCents);
    if (!Number.isFinite(c) || c <= 0) return "No price";
    return "$" + (c % 100 ? (c / 100).toFixed(2) : String(c / 100)) + (o.interval === "month" ? "/mo" : "");
  }
  function moneyDoors(offers) {
    return (Array.isArray(offers) ? offers : []).filter(function (o) {
      return o && o.state === "live" && o.kind !== "grok_bot_template" && !!safeStripe(o.buyUrl);
    }).map(function (o) { return { id: String(o.id), name: String(o.name || o.id).slice(0, 80), price: priceLabel(o), url: safeStripe(o.buyUrl) }; });
  }

  /* DRAGON's money gates, as recorded on the roadmap (read-only here; changing any of them is an owner act elsewhere). */
  var LOCKS = [
    { id: "supply", title: "ESS live supply stays 0", detail: "Issuance is locked until it is explicitly unlocked. Sealing stays owner-only." },
    { id: "mk-map", title: "MK# map waits on one decision", detail: "MK#0 (the owner) vs MK-0001 (first outside member) is mapped only from a real record or the owner's typed confirmation." },
    { id: "first-sale", title: "First outside $33 sale, then the owner seal", detail: "That pair is the first 1 ESS. Nothing is credited before it." },
    { id: "no-live-acts", title: "No live spend, mint, price change or public post", detail: "Each one waits on Saint Chevalier's typed yes." },
    { id: "ess-nature", title: "ESS is never cash", detail: "Non-transferable, non-saleable, never marketed as a profit investment. Earned through real service and participation." }
  ];

  /* Money teks: the four lanes every Clover Kingdom map carries. */
  var MONEY_TEKS = [
    { lane: "How money comes in", text: "Live Stripe Payment Links and the members-only Webverse checkout (Texas sales tax on)." },
    { lane: "Where it sits", text: "The Clover Kingdom Stripe account. Balances are not shown in this room; reading them needs a server-side owner route, never a key in the page." },
    { lane: "How it moves", text: "Stripe payouts to the Kingdom's bank. ESS never moves as money." },
    { lane: "What it gets spent on", text: "Running costs first (hosting, tokens, tools), each spend on the roadmap before it happens." }
  ];

  var api = { NOTICE_KEY: NOTICE_KEY, NOTICE_TEXT: NOTICE_TEXT, accessDecision: accessDecision, isMoneyPost: isMoneyPost,
    moneyCalendar: moneyCalendar, walletRows: walletRows, essBank: essBank, essBreakdown: essBreakdown, heldEssText: heldEssText, kingdomCards: kingdomCards, moneyDoors: moneyDoors, safeStripe: safeStripe, LOCKS: LOCKS, MONEY_TEKS: MONEY_TEKS };
  root.CKWDragonRoom = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
