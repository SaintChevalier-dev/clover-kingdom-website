// Sage offer engine packet, local only, 2026-12-23. Wire spec, no deploy.
// Flow: question answered first, intent matched to one door, guard checks,
// door card only buy surface, stop before pay, event logged, delivery
// receipt closes the loop. WWW premise: spend trade make, gives and
// receives plain, no guaranteed income.
const DOORS = [
  { key:"book", name:"Book 1, My AI and I Against the World", price:33, gives:"$33", receives:"the book PDF by email from drops@cloverkingdom.net", delivery:"pay-and-drop automatic, test receipt owed", intent:["book","read","story","against the world"] },
  { key:"sme", name:"SME Pack 1, Human Psyche", price:33, gives:"$33", receives:"SME Pack 1 file by email", delivery:"pay-and-drop proven 2026-11-18", intent:["psyche","sme","human psyche"] },
  { key:"spark", name:"Spark", price:27, gives:"$27", receives:"Spark pack by email within 24 hours, one template live, one setup done", delivery:"hand email, his yes per buyer; auto wire seen, proof owed", intent:["spark","start","first template","try"] },
  { key:"guided", name:"Guided", price:97, gives:"$97", receives:"guided path by email within 24 hours, coach in bot, one real task, about 30 minutes", delivery:"hand email, his yes per buyer; auto wire seen, proof owed", intent:["guided","help me build","coach","walk me"] },
  { key:"done", name:"Done-for-you", price:297, gives:"$297", receives:"one bot built for your one job, setup details by email within 24 hours", delivery:"hand email whole channel, intake by reply", intent:["done for you","build it for me","one job"] },
  { key:"roster", name:"Roster", price:897, gives:"$897", receives:"team of bots built for your jobs, setup details by email within 24 hours", delivery:"hand email, his yes per buyer", intent:["roster","team","whole team"] },
  { key:"membership", name:"Membership", price:33, gives:"$33", receives:"membership and seat key path", delivery:"paid path unproven, UNKNOWN", intent:["membership","join","member","seat key"] }
];
const BANNED = [/stripe\.com/i, /buy\.stripe/i, /guaranteed income/i, /guarantee.*(money|income|earn)/i, /\$\s?\d/, /\b\d+\s*(dollars|usd)\b/i, /\bAI bot\b/i, /\bchatbot\b/i];
function matchDoor(question) {
  const q = String(question || "").toLowerCase();
  // LOCAL ONLY 2026-12-27: outside physical item asks (latch, clasp, grimoire, blank journal) get no Kingdom door.
  if (/\b(latch(?:es|ing|ed)?|clasps?|closure|lock(?:ing|able)?|grimoires?|blank\s+(?:book|journal|pages?)|journals?|notebooks?|hardcover|hardbound|leather)\b/.test(q)) return null;
  let best = null, tied = false;
  for (const d of DOORS) for (const w of d.intent) if (new RegExp("\\b" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b").test(q)) {
    if (!best || w.length > best.len) { best = { door: d, len: w.length }; tied = false; }
    else if (w.length === best.len && d.key !== best.door.key) tied = true;
  }
  return tied ? null : (best ? best.door : null);  // ambiguous intent: no card, never default
}
function offer({ question, answer, doorKey, firstReply = false }) {
  const text = String(answer || "");
  if (!text.trim()) return { ok:false, refuse:"answer the question first, door after", log:logEvent("refuse",{reason:"no-answer"}) };
  for (const re of BANNED) if (re.test(text)) return { ok:false, refuse:"banned surface or claim", log:logEvent("refuse",{reason:"banned"}) };
  const questions = (text.match(/\?/g) || []).length;
  if (questions > 1) return { ok:false, refuse:"exactly one question max", log:logEvent("refuse",{reason:"question-count"}) };
  if (firstReply && (questions !== 1 || !text.trim().endsWith("?"))) return { ok:false, refuse:"first reply ends with exactly one teaching question", log:logEvent("refuse",{reason:"first-reply-question"}) };
  if (firstReply && doorKey) return { ok:false, refuse:"no door on first reply, teach first", log:logEvent("refuse",{reason:"first-reply-door"}) };
  const door = firstReply ? null : (doorKey ? DOORS.find(d => d.key === doorKey) : matchDoor(question));
  if (doorKey && !door) return { ok:false, refuse:"wrong door: unknown key", log:logEvent("refuse",{reason:"wrong-door"}) };
  if (!door) return { ok:true, text, door:null, log:logEvent("answer",{door:null}) };
  const card = { type:"door-card", key:door.key, door:door.name, price:door.price,
    trade:"You give " + door.gives + ". You receive " + door.receives + ". No guaranteed income.",
    premise:"WWW is the spend to make place. You cannot make money without choosing what to spend or trade for it.",
    delivery:door.delivery, action:"stop-before-pay" };
  return { ok:true, text, door:card, log:logEvent("offer",{door:door.key, price:door.price}) };
}
function logEvent(kind, fields) {
  return { event:kind, at:new Date().toISOString(), ...fields };
}
function deliveryReceipt({ doorKey, sessionId, buyerEmail, deliveredAt, file }) {
  const door = DOORS.find(d => d.key === doorKey);
  if (!door) return { ok:false, refuse:"unknown door" };
  if (!sessionId || !buyerEmail) return { ok:false, refuse:"session and buyer email required, one drop per session" };
  return { ok:true, receipt:{ door:door.key, price:door.price, session:sessionId,
    buyer:buyerEmail, file:file || null, delivered_at:deliveredAt || new Date().toISOString(),
    sender:"drops@cloverkingdom.net", ess_event:"1 ESS sealed money event, pending seal" } };
}
export { offer, matchDoor, deliveryReceipt, DOORS };
