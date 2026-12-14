/* SAGE-SIGNED ESSENCE TICKETS (Jacob 2026-12-13 9:00 PM CT, pt4517u "finish everything"). This file is byte-identical in
   ck-sage-live (GCKI workers/ck-sage-live/essence-ticket.js) and ckw-auth (workers/ckw-auth/essence-ticket.js).
   ck-sage-live signs each real answered turn: an HMAC over (version, one-time id, time, kind, hash of the question) with the shared
   secret ESSENCE_TICKET_KEY (a Worker secret on both workers, never in code). ckw-auth credits a question or teach-back only when the
   page brings back a ticket that verifies, is fresh (5 minutes), matches the question text and has never been used before.
   Anything unsigned, forged, stale, mismatched or replayed earns nothing. */
export const TICKET_VERSION = "ess1";
export const TICKET_MAX_AGE_MS = 5 * 60 * 1000;
export const TICKET_SKEW_MS = 60 * 1000;
/* The same teach-back test the page uses; Sage decides the kind so the page cannot upgrade a question to a teach-back. */
export const TICKET_TEACH_RE = /\bteach (you|sage|u)\b|\bi(?:'|’)?d like to teach\b|\blet me teach\b|\bhere(?:'|’)?s (?:something|a lesson)\b/i;
export function ticketText(s) {
  return String(s == null ? "" : s).normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().slice(0, 400);
}
const enc = new TextEncoder();
const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
async function sha256hex(s) { return hex(await crypto.subtle.digest("SHA-256", enc.encode(s))); }
async function hmacHex(key, msg) {
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, enc.encode(msg)));
}
function sameHex(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
const ID_RE = /^[a-f0-9]{32}$/, H_RE = /^[a-f0-9]{32}$/, SIG_RE = /^[a-f0-9]{64}$/;
function newId() { const b = new Uint8Array(16); crypto.getRandomValues(b); return hex(b); }
const payload = (t) => [TICKET_VERSION, t.id, t.ts, t.k, t.h].join(".");
export async function signTicket(key, text, now = Date.now(), id = newId()) {
  if (typeof key !== "string" || key.length < 32) return null;
  const t = { v: TICKET_VERSION, id, ts: now, k: TICKET_TEACH_RE.test(String(text || "")) ? "teach" : "ask", h: (await sha256hex(ticketText(text))).slice(0, 32) };
  t.sig = await hmacHex(key, payload(t));
  return t;
}
export async function verifyTicket(key, t, text, now = Date.now()) {
  if (typeof key !== "string" || key.length < 32) return { ok: false, reason: "unsigned" };
  if (!t || typeof t !== "object" || Array.isArray(t)) return { ok: false, reason: "unsigned" };
  if (t.v !== TICKET_VERSION || !ID_RE.test(String(t.id)) || !H_RE.test(String(t.h)) || !SIG_RE.test(String(t.sig)) || (t.k !== "ask" && t.k !== "teach") || !Number.isSafeInteger(t.ts)) return { ok: false, reason: "bad_ticket" };
  if (!sameHex(await hmacHex(key, payload(t)), t.sig)) return { ok: false, reason: "bad_ticket" };
  if (t.ts > now + TICKET_SKEW_MS || now - t.ts > TICKET_MAX_AGE_MS) return { ok: false, reason: "stale_ticket" };
  if (!sameHex((await sha256hex(ticketText(text))).slice(0, 32), t.h)) return { ok: false, reason: "ticket_mismatch" };
  return { ok: true, id: t.id, kind: t.k };
}
