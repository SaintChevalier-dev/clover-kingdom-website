// Cloudflare edge side of Level 2 (2026-12-13). A WAF custom rule on cloverkingdom.net blocks "ip.src in $ckw_level2_blocks", so a blocked
// network never loads the page at all. This module keeps that Cloudflare IP List in step with the penalties.
// Raw IPs go into the Cloudflare list ONLY, at block time, and only when the owner typed the address; D1 keeps hashes. Each entry carries the comment
// "ckw-penalty-<id>", which is how a Lift finds and removes it (nothing else remembers the address).
// Needs three things on the Worker (the token is a secret, never in git): CF_API_TOKEN (Account Filter Lists: Edit), CF_ACCOUNT_ID, CF_BLOCK_LIST_ID.
// Without them every call answers { status: "not_connected" } and the Worker-side block still works.
const API = "https://api.cloudflare.com/client/v4";
export const edgeConfigured = (env) => !!(env && env.CF_API_TOKEN && env.CF_ACCOUNT_ID && env.CF_BLOCK_LIST_ID);
export const penaltyComment = (id) => "ckw-penalty-" + Number(id);

async function cf(env, method, path, body) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(API + path, { method, signal: ctl.signal, headers: { Authorization: "Bearer " + env.CF_API_TOKEN, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.success === false) throw new Error("cf_" + r.status);
    return j;
  } finally { clearTimeout(t); }
}
const base = (env) => "/accounts/" + env.CF_ACCOUNT_ID + "/rules/lists/" + env.CF_BLOCK_LIST_ID + "/items";

// entries: ["203.0.113.5", "2001:db8:1:2::/64"]. Never throws.
export async function edgeAdd(env, penaltyId, entries) {
  if (!entries || !entries.length) return { status: "none" };
  if (!edgeConfigured(env)) return { status: "not_connected" };
  try {
    await cf(env, "POST", base(env), entries.map((ip) => ({ ip, comment: penaltyComment(penaltyId) })));
    return { status: "added", count: entries.length };
  } catch (e) { console.error("[edge-list][add-failed] " + String((e && e.message) || e).slice(0, 80)); return { status: "failed" }; }
}

// Removes every entry carrying this penalty's comment. Never throws.
export async function edgeRemove(env, penaltyId) {
  if (!edgeConfigured(env)) return { status: "not_connected" };
  try {
    const want = penaltyComment(penaltyId), ids = [];
    let cursor = "";
    for (let i = 0; i < 20; i++) {
      const j = await cf(env, "GET", base(env) + "?per_page=100" + (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""));
      for (const it of j.result || []) if (it && it.comment === want && it.id) ids.push(it.id);
      cursor = j.result_info && j.result_info.cursors && j.result_info.cursors.after;
      if (!cursor) break;
    }
    if (!ids.length) return { status: "none" };
    await cf(env, "DELETE", base(env), { items: ids.map((id) => ({ id })) });
    return { status: "removed", count: ids.length };
  } catch (e) { console.error("[edge-list][remove-failed] " + String((e && e.message) || e).slice(0, 80)); return { status: "failed" }; }
}
