/* CLOVER KINGDOM CONTENT bookshelf + Sage's room items (2026-12-13): pure helpers, no DOM, no three.js (shared by content-shelf.js,
   base.js and the tests).
   - validateShelf(data): the PUBLIC-SEAL check. https only, no credentials, no private repos, no local drive paths, no raw Discord invites,
     no email addresses. A shelf that fails is never drawn.
   - shelfIntent(q) -> "repos" | "socials" | "discord" | "posts" | null   (what the visitor asked Sage about)
   - roomIntent(q)  -> { kind } | null   (clock, calendar, bug, seatkey, member-menu, essence, inventory)
   - the reply builders (plain text, written from the shelf file and live room state only). */

export const TAB_IDS = Object.freeze(["repos", "socials", "discord", "posts"]);
export const TAB_LABELS = Object.freeze({ repos: "Open-Source Repos", socials: "Follow & Socials", discord: "Discord Recruitment", posts: "Kingdom Posts & Drops" });
export const SHELF_TITLE = "CLOVER KINGDOM CONTENT";
/* repos that must never be linked, whatever the file says (private builds stay on Paragon) */
export const PRIVATE_REPOS = Object.freeze(["gcki"]);

const URL_RE = /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s<>"\\]*)?$/i;
const BAD_TEXT = /(?:\b[A-Za-z]:\\|\\\\|\/mnt\/|\/home\/|\/Users\/|\bParagon\b.*[A-Z]:|[\w.+-]+@[\w-]+\.[\w.-]+|discord\.gg\/|discord(?:app)?\.com\/invite|BEGIN [A-Z ]*KEY|sk_(?:live|test)_|ghp_[A-Za-z0-9]{10,})/;

export function isPublicUrl(u) {
  if (typeof u !== "string" || !URL_RE.test(u) || u.length > 300) return false;
  let p; try { p = new URL(u); } catch (_) { return false; }
  if (p.protocol !== "https:" || p.username || p.password || (p.port && p.port !== "443")) return false;
  if (/^(?:localhost|127\.|10\.|192\.168\.)/i.test(p.hostname)) return false;
  if (/(^|\.)discord\.gg$/i.test(p.hostname) || (/(^|\.)discord(app)?\.com$/i.test(p.hostname) && /^\/invite/i.test(p.pathname))) return false;
  if (p.hostname.toLowerCase() === "github.com") {
    const seg = p.pathname.split("/").filter(Boolean);
    if (seg[1] && PRIVATE_REPOS.includes(seg[1].toLowerCase())) return false;
  }
  return true;
}

/* -> { ok:true } or { ok:false, errors:[...] } */
export function validateShelf(data) {
  const errors = [];
  const bad = (m) => errors.push(m);
  if (!data || typeof data !== "object" || !data.tabs || typeof data.tabs !== "object") return { ok: false, errors: ["no tabs"] };
  for (const id of TAB_IDS) if (!data.tabs[id] || typeof data.tabs[id] !== "object") bad("missing tab " + id);
  const text = (v, where, max) => { if (typeof v !== "string" || !v.trim() || v.length > max) bad(where + ": text missing or too long"); else if (BAD_TEXT.test(v)) bad(where + ": forbidden content"); };
  const link = (v, where) => { if (!isPublicUrl(v)) bad(where + ": not a public https url"); };
  for (const id of TAB_IDS) {
    const t = data.tabs[id]; if (!t) continue;
    text(t.title, id + ".title", 60); text(t.intro, id + ".intro", 300);
    if (id === "repos" || id === "socials") {
      if (!Array.isArray(t.items) || !t.items.length) bad(id + ": no items");
      (t.items || []).forEach((it, i) => { const w = id + "[" + i + "]"; text(it.name, w + ".name", 80); text(it.description, w + ".description", 320); link(it.url, w + ".url");
        if (id === "repos" && !/^https:\/\/github\.com\/SaintChevalier-dev\/[A-Za-z0-9._-]+$/.test(String(it.url))) bad(w + ": repos must live under github.com/SaintChevalier-dev"); });
    } else if (id === "posts") {
      if (!Array.isArray(t.items) || !t.items.length) bad("posts: no items");
      (t.items || []).forEach((it, i) => { const w = "posts[" + i + "]"; text(it.title, w + ".title", 100); text(it.text, w + ".text", 400); if (!/^\d{4}-\d{2}-\d{2}$/.test(String(it.date))) bad(w + ".date"); if (it.url != null) link(it.url, w + ".url"); });
    } else if (id === "discord") {
      if (!Array.isArray(t.sections) || !t.sections.length) bad("discord: no sections");
      (t.sections || []).forEach((s, i) => { text(s.heading, "discord[" + i + "].heading", 80); text(s.text, "discord[" + i + "].text", 400); });
      (t.actions || []).forEach((a, i) => { text(a.label, "discord.actions[" + i + "].label", 80); if (a.url != null) link(a.url, "discord.actions[" + i + "].url"); if (a.ask != null) text(a.ask, "discord.actions[" + i + "].ask", 200); if (a.url == null && a.ask == null) bad("discord.actions[" + i + "]: needs url or ask"); });
    }
  }
  return errors.length ? { ok: false, errors } : { ok: true };
}

const words = (q) => String(q || "").trim().split(/\s+/).filter(Boolean).length;
const norm = (q) => String(q || "").toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[^a-z0-9'&\s-]/g, " ").replace(/\s+/g, " ").trim();
/* greeting and filler words that never change what the visitor asked for */
const strip = (s) => s.replace(/^(?:(?:hey|hi|hello|ok|okay|so|and|now)\s+)*(?:sage\s+)?(?:(?:can|could|would|will) you\s+)?(?:please\s+)?/, "").replace(/(?:\s+(?:please|now|right now|sage|for me|here|real quick))+$/, "").trim();

/* What the visitor asked Sage about the shelf. Short asks only; a web search ("search the web for open source llms") is handled before this. */
export function shelfIntent(q) {
  const raw = String(q || ""); if (!raw || raw.length > 200 || words(raw) > 16) return null;
  const s = norm(raw);
  if (/\b(log ?in|sign ?in|login|sign ?up|password|connect (?:my )?github|github account)\b/.test(s)) return null;
  if (/\b(discord recruit\w*|recruit\w*|join (?:the |your |our |clover kingdom )*discord|discord (?:server|invite|door|doorway)|get (?:in|into) (?:the |your |our )*discord)\b/.test(s)) return "discord";
  if (/\b(kingdom (?:posts?|drops?|news|updates?|announcements?)|posts? (?:and|&) drops|(?:your|our|the) (?:posts?|announcements?|drops))\b/.test(s)) return "posts";
  if (/\b(socials?|social media|social links|follow (?:you|us|the kingdom|clover kingdom|tek tribe|sage|links|accounts)|where (?:can|do) i follow|instagram|twitter|tek tribe on x)\b/.test(s)) return "socials";
  if (/\b(github|git hub|open[- ]?source|repos?|repositor(?:y|ies)|source code)\b/.test(s)) return "repos";
  if (/\b(content shelf|content hub|book ?shelf|clover kingdom content)\b/.test(s)) return "repos";
  return null;
}

/* The room's items Sage can read or operate by talk. -> { kind, open? } */
export function roomIntent(q) {
  const raw = String(q || ""); if (!raw || raw.length > 160 || words(raw) > 14) return null;
  const s = strip(norm(raw));
  if (/\b(report (?:a |an |the )?(?:bug|issue|problem)|bug report|file (?:a )?bug|found (?:a )?bug|submit (?:a )?bug|where (?:do|can|should) i report|how (?:do|can) i report)\b/.test(s)) return { kind: "bug" };
  if (/\b(seat key|seatkey)\b/.test(s) && /\b(show|open|see|reveal|where|view|get|check|my)\b/.test(s)) return { kind: "seatkey" };
  if (/\b(member (?:menu|panel|session)|essence (?:menu|panel|tracks))\b/.test(s) && /\b(open|show|pull up|bring up|view|see|check)\b/.test(s)) return { kind: "member-menu" };
  if (/\bessence\b/.test(s) && /\b(how much|how many|my essence|show|check|see|view|count|total|do i have|have i)\b/.test(s)) return { kind: "essence", open: /\b(show|open|view|see|check|pull up)\b/.test(s) && !/\bhow (?:much|many)\b/.test(s) };
  if (/^(?:what(?:'s| is) in (?:this|the|your|sage's) (?:room|hall)|what(?:'s| is) in here|what (?:items|stations|things|objects) (?:are (?:in|here)|can (?:you|i) (?:use|click|touch|operate|work with)(?: here| in (?:this|the) room)?)|what can (?:i|you) (?:use|click|touch|operate)(?: here| in (?:this|the) room)?|what (?:is|'s) there to (?:use|do|click)(?: here| in (?:this|the) room)?|(?:list|show)(?: me)? (?:the |all )?(?:room )?(?:items|stations)(?: in (?:this|the) room)?|what(?:'s| is) in (?:this|the) room (?:i can use|to use))$/.test(s)) return { kind: "inventory" };
  if (/^(?:tell me )?(?:what(?:'s| is) the time|what time is it|what time do you have|the time|(?:check|read|look at) (?:the )?(?:room )?clock|what does the (?:room )?clock (?:say|read)|what(?:'s| is) the clock saying|(?:what(?:'s| is) )?the current time|current time|what(?:'s| is) the time (?:right )?now)$/.test(s)) return { kind: "clock" };
  if (/^(?:(?:open|check|show|view|read|look at|pull up|bring up|activate)(?: me)? (?:the |your |my )?(?:room |agentic )*calendar|what(?:'s| is) on (?:the|your) (?:room )?calendar)$/.test(s)) return { kind: "calendar" };
  return null;
}

/* The one answer for a content-shelf ask: concise, from the file, plus the links to show. -> { text, links:[{label,url}] } */
export function shelfReply(data, tab) {
  const t = data && data.tabs && data.tabs[tab]; if (!t) return { text: "The Clover Kingdom Content shelf isn't loading just now. Try again in a moment.", links: [] };
  if (tab === "repos") {
    const items = t.items.slice(0, 8);
    const pub = items.filter((i) => !i.member), mem = items.filter((i) => i.member);
    let text = "These are our open-source repos (the private builds stay private): " + pub.map((i) => i.name).join(" and ") + ".";
    if (mem.length) text += " Your membership also opens: " + mem.map((i) => i.name).join(" and ") + ".";
    text += " I've opened the Clover Kingdom Content shelf to the Open-Source Repos tab, and the links are below.";
    return { text, links: items.map((i) => ({ label: i.name + " \u2014 github.com", url: i.url })) };
  }
  if (tab === "socials") {
    const items = t.items.slice(0, 6);
    return { text: "You can follow the Kingdom here: " + items.map((i) => i.name).join(", ") + ". I've opened the Follow & Socials tab on the Clover Kingdom Content shelf.", links: items.map((i) => ({ label: i.name, url: i.url })) };
  }
  if (tab === "discord") {
    const first = t.sections[0], last = t.sections[t.sections.length - 1];
    return { text: "Guests can join as Members ($33 a month) from Become a member; the Discord is where the Kingdom runs day to day. " + first.text + " " + last.text + " I've opened the Discord Recruitment tab for the full overview.", links: (t.actions || []).filter((a) => a.url).map((a) => ({ label: a.label, url: a.url })) };
  }
  const items = t.items.slice(0, 3);
  return { text: "Latest from the Kingdom's own shelf: " + items.map((i) => i.title).join("; ") + ". I've opened the Kingdom Posts & Drops tab.", links: items.filter((i) => i.url).map((i) => ({ label: i.title, url: i.url })) };
}

/* the room's stations, in the order a visitor meets them. id = what must exist live for it to be listed (checked by base.js). */
export const ROOM_ITEMS = Object.freeze([
  Object.freeze({ id: "universe", name: "THE UNIVERSE", how: "the obsidian portal wall: click it, or ask me to search the web, and the last live search glows on it" }),
  Object.freeze({ id: "shelf", name: "CLOVER KINGDOM CONTENT bookshelf", how: "click it, or ask me about GitHub, socials, Discord recruitment or Kingdom posts" }),
  Object.freeze({ id: "roundtable", name: "the Round Table Scroll", how: "click the round table, or say \u201Ctable <a topic>\u201D and I'll lock onto that topic with you, with the scroll open beside our chat, until you say \u201Cleave the table\u201D" }),
  Object.freeze({ id: "clock", name: "the room clock", how: "ask \u201Cwhat time is it?\u201D" }),
  Object.freeze({ id: "calendar", name: "THE AGENTIC CALENDAR", how: "click it, or say \u201Copen the calendar\u201D" }),
  Object.freeze({ id: "board", name: "the chalkboard, library and notes", how: "ask me a Kingdom question, or say \u201Cwrite on the chalkboard: \u2026\u201D" }),
  Object.freeze({ id: "essence", name: "Essence Tracks and the Member panel", how: "ask \u201Chow much essence do I have?\u201D, \u201Cshow my seat key\u201D or \u201Copen member menu\u201D" }),
  Object.freeze({ id: "bug", name: "Report a bug", how: "say \u201Creport a bug\u201D" })
]);

export function inventoryReply(available) {
  const have = Array.isArray(available) ? available : ROOM_ITEMS.map((i) => i.id);
  const list = ROOM_ITEMS.filter((i) => have.includes(i.id));
  if (!list.length) return "The room's stations are still waking up. Give it a moment and ask me again.";
  return "Everything you can use in this room, and you can click any of it from wherever you're standing: " + list.map((i, n) => (n + 1) + ") " + i.name + ": " + i.how).join("; ") + ".";
}

export function clockReply(parts, dateStr) {
  if (!parts || !parts.hour) return "I can't read the room clock just now.";
  return "The room clock reads " + parts.hour + ":" + parts.minute + " " + parts.ampm + (parts.tz ? " " + parts.tz : "") + (dateStr ? ", " + dateStr : "") + ". It's live, in your own time zone.";
}

/* tier: "guest" | "signed-in" | "member" | "owner". count: the number on the Essence Tracks button. */
export function essenceReply(count, tier) {
  const n = Math.max(0, parseInt(count, 10) || 0), e = n + " essence";
  if (tier === "owner") return "You have " + e + ", and you're the Wizard King, so every Member tool is open to you. Your essence is kept on your account.";
  if (tier === "member") return "You have " + e + " and you're an active Member, so it's kept on your account and follows you to any device. Your seat key is under Essence Tracks.";
  const who = tier === "signed-in" ? "You're signed in but don't have an active membership yet, so you're still a Guest" : "You're a Guest right now";
  return "You have " + e + ". " + who + ", which means it's for this visit only and resets when you refresh or close the page. Becoming a Member ($33 a month) writes your essence to your account for good and unlocks 1 SI Twin Flame seat key.";
}

export function seatKeyGuestReply(tier) {
  return (tier === "signed-in" ? "Your account is signed in but isn't an active Member yet, so there's no seat key. " : "Guests don't have a seat key. ") + "Becoming a Member ($33 a month) unlocks your seat key: 1 SI Twin Flame can operate with your login, and your essence is written to your account.";
}
