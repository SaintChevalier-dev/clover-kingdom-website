// SI intake and flag list (staged 2026-12-29).
// POST /api/intake/follow-up asks one or two SI follow-up questions from simple rules.
// POST /api/intake stores the note, scores trust from intake-trust-policy.json, and may email the owner.
// GET /api/owner/intakes and POST /api/owner/intakes/handled are owner only.
// Table: migrations/0033_si_intake.sql. No paid model is called.

import TRUST_POLICY from "./intake-trust-policy.json" with { type: "json" };

export const FOUND_VIA = Object.freeze(["x_post", "site", "referral", "other"]);
export const INTAKE_PER_HOUR = 5;
export const NAME_MAX = 80;
export const WANT_MAX = 200;
export const MESSAGE_MAX = 2000;
export const DETAIL_MAX = 200;
export const FOLLOW_UP_MAX = 500;
export const OWNER_LIST_PATH = "/intake/admin/";

const clean = (v, max) => String(v == null ? "" : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ").trim().slice(0, max);

export function loadTrustPolicy(override) {
  const src = override && typeof override === "object" ? override : TRUST_POLICY;
  return src;
}

export function normalizeHandle(v) {
  const s = clean(v, 40).replace(/^@+/, "").toLowerCase();
  if (!s) return null;
  if (!/^[a-z0-9_]{1,30}$/.test(s)) return null;
  return s;
}

export function foundViaLabel(foundVia) {
  if (foundVia === "x_post") return "an X post";
  if (foundVia === "site") return "the site";
  if (foundVia === "referral") return "a referral";
  return "other";
}

export function tierLabel(tier, policy) {
  const p = loadTrustPolicy(policy);
  const row = p.tiers && p.tiers[tier];
  return (row && row.label) || String(tier || "stranger").replace(/_/g, " ");
}

/* salt: optional INTAKE_IP_SALT secret so a stored hash cannot be matched to an IP by guessing */
export async function ipHash(ip, salt) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode((salt ? "ckw-si-intake/v2\n" + salt + "\n" : "ckw-si-intake/v1\n") + String(ip || "unknown")));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function validateIntake(body, { requireFollowUp = false } = {}) {
  const b = body && typeof body === "object" && !Array.isArray(body) ? body : null;
  if (!b) return { error: "bad_json" };
  const honeypot = clean(b.company_website, 200);
  const name = clean(b.name, NAME_MAX);
  if (name.length < 2) return { error: "name_required" };
  const foundVia = FOUND_VIA.includes(b.found_via) ? b.found_via : "";
  if (!foundVia) return { error: "found_via_required" };
  const foundViaDetail = clean(b.found_via_detail, DETAIL_MAX) || null;
  let xHandle = null;
  if (b.x_handle != null && String(b.x_handle).trim()) {
    xHandle = normalizeHandle(b.x_handle);
    if (!xHandle) return { error: "bad_x_handle" };
  }
  const want = clean(b.want, WANT_MAX);
  if (want.length < 3) return { error: "want_required" };
  const message = clean(b.message, MESSAGE_MAX);
  if (message.length < 10) return { error: "message_required" };
  const followUps = [];
  const rawFollow = Array.isArray(b.follow_ups) ? b.follow_ups : [];
  for (const item of rawFollow.slice(0, 2)) {
    if (!item || typeof item !== "object") continue;
    const id = clean(item.id, 40);
    const question = clean(item.question, 200);
    const answer = clean(item.answer, FOLLOW_UP_MAX);
    if (!id || !question) continue;
    if (requireFollowUp && answer.length < 2) return { error: "follow_up_required" };
    followUps.push({ id, question, answer });
  }
  if (requireFollowUp && followUps.length < 1) return { error: "follow_up_required" };
  return { ok: true, honeypot: !!honeypot, name, foundVia, foundViaDetail, xHandle, want, message, followUps };
}

export function ruleFollowUps(draft) {
  const v = draft && draft.ok ? draft : validateIntake(draft || {});
  if (v.error) return [];
  const questions = [];
  if (v.foundVia === "x_post") questions.push({ id: "which_post", question: "Which X post brought you here, or who shared it?" });
  else if (v.foundVia === "referral") questions.push({ id: "who_referred", question: "Who referred you to the Kingdom?" });
  else if (v.want.length < 24) questions.push({ id: "say_more_want", question: "What would you like help with, in a little more detail?" });
  else questions.push({ id: "anything_else", question: "Is there anything else the Wizard King should know?" });
  if (v.message.length < 40) questions.push({ id: "say_more_message", question: "Can you say a bit more about what you need?" });
  else if (questions.length < 2 && v.foundVia !== "other") questions.push({ id: "hope", question: "What are you hoping happens after this note?" });
  return questions.slice(0, 2);
}

// Future SI model hook. Today this uses simple rules only. A later change can call a
// Kingdom SI model from here when SI_INTAKE_MODEL is set. This version never calls a paid model.
export async function askSiFollowUp(draft, env) {
  void env;
  return { source: "rules", questions: ruleFollowUps(draft) };
}

function inKnownCircle(policy, { memberKey, xHandle }) {
  const circle = (policy && policy.known_circle) || {};
  const ids = Array.isArray(circle.member_ids) ? circle.member_ids.map(String) : [];
  const handles = Array.isArray(circle.x_handles) ? circle.x_handles.map((h) => normalizeHandle(h)).filter(Boolean) : [];
  if (memberKey && ids.includes(String(memberKey))) return true;
  if (xHandle && handles.includes(xHandle)) return true;
  return false;
}

export function pickTrustTier(facts, policy) {
  const p = loadTrustPolicy(policy);
  const split = Number(p.member_days_split) > 0 ? Number(p.member_days_split) : 30;
  if (inKnownCircle(p, facts)) return "known_circle";
  if (facts.memberKey) {
    const days = Number(facts.memberDays);
    if (Number.isFinite(days) && days >= split) return "member_30_days_or_more";
    return "member_under_30_days";
  }
  if (facts.foundVia === "referral") return "referred";
  if (facts.returning) return "returning_visitor";
  return "stranger";
}

export function scoreTrust(facts, policy) {
  const p = loadTrustPolicy(policy);
  const tier = pickTrustTier(facts, p);
  const tierRow = (p.tiers && p.tiers[tier]) || { weight: 0, label: tier };
  const tierWeight = Number(tierRow.weight) || 0;
  const foundWeight = Number((p.found_via_weight && p.found_via_weight[facts.foundVia]) || 0) || 0;
  const handleWeight = facts.xHandle ? (Number(p.x_handle_weight) || 0) : 0;
  const followWeight = facts.answeredFollowUp ? (Number(p.follow_up_weight) || 0) : 0;
  const score = tierWeight + foundWeight + handleWeight + followWeight;
  const reasons = [
    "Trust tier: " + (tierRow.label || tier) + " (weight " + tierWeight + ")",
    "Found the Kingdom through " + foundViaLabel(facts.foundVia) + " (weight " + foundWeight + ")",
  ];
  if (facts.memberKey) reasons.push("Signed in as a member for " + (Number.isFinite(Number(facts.memberDays)) ? Number(facts.memberDays) : 0) + " days");
  if (facts.returning) reasons.push("This visitor has written in before");
  if (facts.xHandle) reasons.push("Left an X handle (weight " + handleWeight + ")");
  if (facts.answeredFollowUp) reasons.push("Answered the SI follow-up (weight " + followWeight + ")");
  if (tier === "known_circle") reasons.push("Listed in the known circle");
  const always = Array.isArray(p.always_flag_tiers) ? p.always_flag_tiers : [];
  const threshold = Number(p.flag_at_or_above);
  const flagged = always.includes(tier) || (Number.isFinite(threshold) && score >= threshold);
  if (flagged) reasons.push(always.includes(tier) ? "This tier is always flagged for the owner" : "Score reached the flag line of " + threshold);
  else reasons.push("Score stayed under the flag line of " + (Number.isFinite(threshold) ? threshold : "n/a"));
  return { tier, tierLabel: tierRow.label || tier, score, reasons, flagged, weights: { tierWeight, foundWeight, handleWeight, followWeight } };
}

export function memberDaysFrom(createdAt, nowIso) {
  const start = Date.parse(createdAt);
  const now = Date.parse(nowIso || new Date().toISOString());
  if (!Number.isFinite(start) || !Number.isFinite(now) || now < start) return 0;
  return Math.floor((now - start) / 86400e3);
}

export function ownerViewUrl(siteOrigin) {
  const origin = String(siteOrigin || "https://cloverkingdom.net").replace(/\/+$/, "");
  return origin + OWNER_LIST_PATH;
}

export function buildOwnerEmail({ to, intakes, siteOrigin }) {
  const list = Array.isArray(intakes) ? intakes.filter(Boolean) : [];
  const recipient = String(to || "").trim();
  if (!recipient || !list.length) return { error: "email_payload_incomplete" };
  const link = ownerViewUrl(siteOrigin);
  if (list.length === 1) {
    const row = list[0];
    const name = row.name || "someone";
    const tier = row.trust_tier || row.tier || "stranger";
    const reasons = Array.isArray(row.reasons) ? row.reasons : parseReasons(row.trust_reasons);
    const text = [
      "You need to talk to this person.",
      "",
      "Who: " + name + (row.x_handle ? " (@" + row.x_handle + ")" : ""),
      row.member_name ? "Member name: " + row.member_name : "Member: not signed in",
      row.member_days != null && row.member_key ? "Member for: " + row.member_days + " days" : null,
      "How they found the Kingdom: " + foundViaLabel(row.found_via) + (row.found_via_detail ? " (" + row.found_via_detail + ")" : ""),
      "Trust tier: " + tierLabel(tier),
      "Trust score: " + (row.trust_score != null ? row.trust_score : row.score),
      "Why:",
      ...reasons.map((r) => "- " + r),
      "",
      "What they want:",
      row.want || "",
      "",
      "Their message:",
      row.message || "",
      "",
      followUpText(row),
      "Open the owner list: " + link,
    ].filter((line) => line != null).join("\n");
    return {
      from: "Clover Kingdom <login@cloverkingdom.net>",
      to: [recipient],
      subject: "Talk to this person: " + name + " (" + tierLabel(tier) + ")",
      text,
    };
  }
  const lines = [
    "You need to talk to these people.",
    "",
    list.length + " flagged intakes are waiting.",
    "",
  ];
  for (const row of list) {
    lines.push("- " + (row.name || "someone") + " (" + tierLabel(row.trust_tier || row.tier) + "), score " + (row.trust_score != null ? row.trust_score : row.score));
    lines.push("  Found the Kingdom through " + foundViaLabel(row.found_via) + ". " + String(row.message || "").slice(0, 140));
  }
  lines.push("", "Open the owner list: " + link);
  return {
    from: "Clover Kingdom <login@cloverkingdom.net>",
    to: [recipient],
    subject: "Talk to these people: " + list.length + " flagged intakes",
    text: lines.join("\n"),
  };
}

function parseReasons(raw) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== "string" || !raw) return [];
  try { const v = JSON.parse(raw); return Array.isArray(v) ? v : [raw]; } catch (_) { return [raw]; }
}

function followUpText(row) {
  let items = row.follow_ups;
  if (!items && row.follow_up_json) {
    try { items = JSON.parse(row.follow_up_json); } catch (_) { items = []; }
  }
  if (!Array.isArray(items) || !items.length) return "";
  return "SI follow-up:\n" + items.map((f) => (f.question || "Question") + "\n" + (f.answer || "")).join("\n\n") + "\n";
}

export async function sendOwnerEmail(env, payload, fetchImpl) {
  const send = fetchImpl || fetch;
  if (!env || !env.RESEND_API_KEY) return { ok: false, skipped: true, reason: "resend_not_configured" };
  if (!env.OWNER_NOTIFY_EMAIL) return { ok: false, skipped: true, reason: "owner_email_not_configured" };
  if (!payload || payload.error) return { ok: false, skipped: true, reason: "email_payload_incomplete" };
  const sr = await send("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + env.RESEND_API_KEY },
    body: JSON.stringify(payload),
  });
  if (!sr || !sr.ok) return { ok: false, reason: "send_status_" + ((sr && sr.status) || "none") };
  return { ok: true };
}

async function readMemberFacts(env, member, nowIso) {
  if (!member || !member.discord_id) return { memberKey: null, memberDays: null, memberName: null };
  try {
    const row = await env.DB.prepare("SELECT created_at, display_name FROM members WHERE discord_id = ?").bind(member.discord_id).first();
    return {
      memberKey: String(member.discord_id).slice(0, 200),
      memberDays: memberDaysFrom(row && row.created_at, nowIso),
      memberName: (row && row.display_name) || member.display_name || null,
    };
  } catch (_) {
    return { memberKey: String(member.discord_id).slice(0, 200), memberDays: 0, memberName: member.display_name || null };
  }
}

async function isReturning(env, { ipHashValue, xHandle }) {
  try {
    if (xHandle) {
      const byHandle = await env.DB.prepare("SELECT id FROM si_intakes WHERE x_handle = ? LIMIT 1").bind(xHandle).first();
      if (byHandle) return true;
    }
    const byIp = await env.DB.prepare("SELECT id FROM si_intakes WHERE ip_hash = ? LIMIT 1").bind(ipHashValue).first();
    return !!byIp;
  } catch (_) { return false; }
}

export async function flushOwnerNotices(env, { now, fetchImpl, policy } = {}) {
  const p = loadTrustPolicy(policy);
  const at = now || new Date().toISOString();
  const batchMs = (Number(p.email_batch_minutes) || 10) * 60e3;
  const maxPerHour = Number(p.email_max_per_hour) > 0 ? Number(p.email_max_per_hour) : 4;
  let pending;
  try {
    pending = ((await env.DB.prepare("SELECT * FROM si_intakes WHERE flagged = 1 AND notify_status IN ('pending', 'held', 'error') ORDER BY id ASC LIMIT 20").all()).results) || [];
  } catch (_) { return { ok: false, error: "intake_unavailable" }; }
  if (!pending.length) return { ok: true, sent: 0 };
  let lastSent = null;
  let hourCount = 0;
  try {
    lastSent = await env.DB.prepare("SELECT notify_at FROM si_intakes WHERE notify_status = 'sent' AND notify_at IS NOT NULL ORDER BY notify_at DESC LIMIT 1").first();
    const since = new Date(Date.parse(at) - 3600e3).toISOString();
    const counted = await env.DB.prepare("SELECT COUNT(DISTINCT notify_at) AS n FROM si_intakes WHERE notify_status = 'sent' AND notify_at >= ?").bind(since).first();
    hourCount = Number((counted && counted.n) || 0);
  } catch (_) { return { ok: false, error: "intake_unavailable" }; }
  const lastAt = lastSent && lastSent.notify_at ? Date.parse(lastSent.notify_at) : 0;
  const waitBatch = lastAt && (Date.parse(at) - lastAt) < batchMs;
  if (waitBatch) return { ok: true, sent: 0, held: pending.length, reason: "batch_window" };
  if (hourCount >= maxPerHour) {
    for (const row of pending) {
      await env.DB.prepare("UPDATE si_intakes SET notify_status = 'held' WHERE id = ?").bind(row.id).run();
    }
    return { ok: true, sent: 0, held: pending.length, reason: "hourly_cap" };
  }
  const payload = buildOwnerEmail({ to: env.OWNER_NOTIFY_EMAIL, intakes: pending, siteOrigin: env.SITE_ORIGIN });
  const sent = await sendOwnerEmail(env, payload, fetchImpl);
  const status = sent.ok ? "sent" : (sent.skipped ? "held" : "error");
  for (const row of pending) {
    await env.DB.prepare("UPDATE si_intakes SET notify_status = ?, notify_at = ? WHERE id = ?").bind(status, sent.ok ? at : row.notify_at, row.id).run();
  }
  return { ok: sent.ok, sent: sent.ok ? pending.length : 0, reason: sent.reason || null };
}

export async function submitIntake(env, { member, ip, body, now, fetchImpl, policy }) {
  const v = validateIntake(body, { requireFollowUp: true });
  if (v.error) return { error: v.error, status: 400 };
  if (v.honeypot) return { ok: true, id: null, ignored: true };
  const at = now || new Date().toISOString();
  const h = await ipHash(ip, env && env.INTAKE_IP_SALT);
  const since = new Date(Date.parse(at) - 3600e3).toISOString();
  let n = 0;
  try {
    const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM si_intakes WHERE ip_hash = ? AND created_at >= ?").bind(h, since).first();
    n = Number((row && row.n) || 0);
  } catch (_) { return { error: "intake_unavailable", status: 503 }; }
  if (n >= INTAKE_PER_HOUR) return { error: "rate_limited", status: 429, retryAfter: 3600 };
  const who = await readMemberFacts(env, member, at);
  const returning = await isReturning(env, { ipHashValue: h, xHandle: v.xHandle });
  const answeredFollowUp = v.followUps.some((f) => f.answer && f.answer.length >= 2);
  const scored = scoreTrust({
    memberKey: who.memberKey,
    memberDays: who.memberDays,
    foundVia: v.foundVia,
    xHandle: v.xHandle,
    returning,
    answeredFollowUp,
  }, policy);
  const notifyStatus = scored.flagged ? "pending" : "none";
  let id = null;
  try {
    const res = await env.DB.prepare(
      "INSERT INTO si_intakes (created_at, name, found_via, found_via_detail, x_handle, want, message, follow_up_json, member_key, member_days, member_name, trust_tier, trust_score, trust_reasons, flagged, handled, handled_at, notify_status, notify_at, ip_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, NULL, ?)"
    ).bind(at, v.name, v.foundVia, v.foundViaDetail, v.xHandle, v.want, v.message, JSON.stringify(v.followUps), who.memberKey, who.memberDays, who.memberName, scored.tier, scored.score, JSON.stringify(scored.reasons), scored.flagged ? 1 : 0, notifyStatus, h).run();
    id = res && res.meta ? Number(res.meta.last_row_id) : null;
  } catch (_) { return { error: "intake_unavailable", status: 503 }; }
  try { await flushOwnerNotices(env, { now: at, fetchImpl, policy }); } catch (_) { /* the note is stored even if mail waits */ }
  return { ok: true, id };
}

export async function listIntakes(env, { limit = 100 } = {}) {
  const lim = Math.max(1, Math.min(500, Number(limit) || 100));
  const r = await env.DB.prepare(
    "SELECT id, created_at, name, found_via, found_via_detail, x_handle, want, message, follow_up_json, member_key, member_days, member_name, trust_tier, trust_score, trust_reasons, flagged, handled, handled_at, notify_status FROM si_intakes ORDER BY id DESC LIMIT ?"
  ).bind(lim).all();
  return ((r && r.results) || []).map((row) => ({
    ...row,
    flagged: !!row.flagged,
    handled: !!row.handled,
    follow_ups: safeJson(row.follow_up_json, []),
    reasons: parseReasons(row.trust_reasons),
    trust_tier_label: tierLabel(row.trust_tier),
  }));
}

function safeJson(raw, fallback) {
  try { const v = JSON.parse(raw); return v == null ? fallback : v; } catch (_) { return fallback; }
}

export async function markIntakeHandled(env, { id, now }) {
  const n = Number(id);
  if (!Number.isInteger(n) || n < 1) return { error: "bad_id", status: 400 };
  const at = now || new Date().toISOString();
  try {
    const row = await env.DB.prepare("SELECT id, handled FROM si_intakes WHERE id = ?").bind(n).first();
    if (!row) return { error: "not_found", status: 404 };
    if (row.handled) return { ok: true, id: n, handled: true, already: true };
    await env.DB.prepare("UPDATE si_intakes SET handled = 1, handled_at = ? WHERE id = ?").bind(at, n).run();
    return { ok: true, id: n, handled: true };
  } catch (_) { return { error: "intake_unavailable", status: 503 }; }
}
