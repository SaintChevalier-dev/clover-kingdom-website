/* Kingdom intel check for the homeroom UNIVERSE path.
   Uses the public digest already shipped on this site. No private notes, no paths, no keys.
   The check is read-only and returns plain text. It does not write essence or save a session. */

const SKIP_KEYS = new Set(["note", "name", "version", "tier"]);
const STOP = new Set(["the", "and", "for", "with", "you", "your", "that", "this", "from", "are", "was", "what", "how", "who", "why", "can", "about", "into", "then"]);

function pushNote(out, text) {
  const t = String(text || "").replace(/\s+/g, " ").trim();
  if (t.length < 20 || t.length > 4000) return;
  out.push(t.slice(0, 320));
}

function walk(value, key, out) {
  if (typeof value === "string") { if (!SKIP_KEYS.has(key)) pushNote(out, value); return; }
  if (Array.isArray(value)) { value.forEach((item) => walk(item, key, out)); return; }
  if (value && typeof value === "object") Object.keys(value).forEach((k) => walk(value[k], k, out));
}

/* -> string[] of public notes, de-duplicated, order preserved. */
export function notesFromDigest(digest) {
  const out = [];
  walk(digest && typeof digest === "object" ? digest : {}, "", out);
  const seen = new Set();
  return out.filter((t) => (seen.has(t) ? false : (seen.add(t), true)));
}

/* -> up to 3 public notes that share a real word with the query. Empty when nothing matches. */
export function matchKingdomIntel(query, notes) {
  const tokens = String(query || "").toLowerCase().match(/[a-z0-9]{3,}/g) || [];
  const keys = tokens.filter((t) => !STOP.has(t));
  if (!keys.length || !Array.isArray(notes)) return [];
  const scored = [];
  notes.forEach((text) => {
    if (typeof text !== "string" || !text) return;
    const hay = text.toLowerCase();
    let score = 0;
    keys.forEach((k) => { if (hay.includes(k)) score += 1; });
    if (score) scored.push({ text, score });
  });
  scored.sort((a, b) => b.score - a.score || a.text.length - b.text.length);
  return scored.slice(0, 3).map((s) => s.text);
}
