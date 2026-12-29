// The owner keys: Saint Chevalier's Discord, email and GitHub door keys. One list, shared by index.js, billing.js and
// revoke-state.js (no imports here, so there is no import cycle).
//
// VRA-72 (2026-12-29): the built-in keys stay as the default so the Owner keeps $0 access with nothing configured.
// Extra owner door keys can be added through Worker vars/secrets, never by editing git:
//   OWNER_DISCORD_IDS  comma/space separated Discord user ids            -> key "<id>"
//   OWNER_GITHUB_IDS   comma/space separated GitHub numeric ids          -> key "gh:<id>"
//   OWNER_EMAILS       comma/space separated owner email addresses      -> key "em:<sha256 base64url of lowercase email>"
//   OWNER_EMAIL_IDS    comma/space separated "em:<hash>" keys           -> used as-is
//   OWNER_X_IDS        comma/space separated X user ids                 -> key "x:<id>" (ready for an X login door)
// The request env is bound once per request in index.js fetch (bindOwnerEnv). Direct callers without a bound env see
// only the built-in keys.
export const OWNER_DISCORD_ID = "284731104999768067";
export const OWNER_EMAIL_ID = "em:P5JDpfDYudLT3VwMQmM5ViotuE8P9lFAOWBugth7sV0";
export const OWNER_GITHUB_ID = "gh:223178989";

const BUILTIN = new Set([OWNER_DISCORD_ID, OWNER_EMAIL_ID, OWNER_GITHUB_ID]);
const extraByEnv = new WeakMap();
let currentExtra = new Set();

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function sha256(s) { return b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))); }
const split = (v) => String(v || "").split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);

export const OWNER_ENV_VARS = Object.freeze(["OWNER_DISCORD_IDS", "OWNER_GITHUB_IDS", "OWNER_EMAILS", "OWNER_EMAIL_IDS", "OWNER_X_IDS"]);

export async function ownerKeysFromEnv(env) {
  const out = new Set();
  if (!env) return out;
  for (const id of split(env.OWNER_DISCORD_IDS)) if (/^\d{5,25}$/.test(id)) out.add(id);
  for (const id of split(env.OWNER_GITHUB_IDS)) {
    const n = id.replace(/^gh:/, "");
    if (/^\d{1,20}$/.test(n)) out.add("gh:" + n);
  }
  for (const e of split(env.OWNER_EMAILS)) {
    if (e.startsWith("em:")) out.add(e);
    else if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) out.add("em:" + (await sha256(e.toLowerCase())));
  }
  for (const e of split(env.OWNER_EMAIL_IDS)) if (/^em:[A-Za-z0-9_-]{20,64}$/.test(e)) out.add(e);
  for (const id of split(env.OWNER_X_IDS)) {
    const n = id.replace(/^x:/, "");
    if (/^\d{1,25}$/.test(n)) out.add("x:" + n);
  }
  return out;
}

// Binds the owner allowlist for this request. Cheap: computed once per env object.
export async function bindOwnerEnv(env) {
  if (!env || typeof env !== "object") { currentExtra = new Set(); return currentExtra; }
  let set = extraByEnv.get(env);
  if (!set) { set = await ownerKeysFromEnv(env); extraByEnv.set(env, set); }
  currentExtra = set;
  return set;
}

export const isOwnerKey = (k) => typeof k === "string" && (BUILTIN.has(k) || currentExtra.has(k));
