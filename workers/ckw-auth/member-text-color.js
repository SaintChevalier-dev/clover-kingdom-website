// Member text color codes (2026-12-22). A paid Member (or the owner) may save one #RRGGBB
// text color on their login profile. Guests never write a color. Sage system messages never
// read this value. Other signed-in Members see the saved color on shared calendar messages.
//
// Hex rule: only a 6-digit sRGB triple is accepted.
//   HEX = /^#[0-9A-Fa-f]{6}$/
//   normalize(h) = '#' + upper(h without '#')
// Anything else (3-digit, 8-digit, named CSS, url(), expression(), rgb()) is rejected so a
// stored value cannot become a CSS injection when a page later assigns element.style.color.
//
// WCAG 2.x relative luminance of an sRGB channel C in 0..255:
//   c = C / 255
//   lin(c) = c / 12.92                         if c <= 0.04045
//   lin(c) = ((c + 0.055) / 1.055) ^ 2.4       otherwise
//   L = 0.2126 * lin(R) + 0.7152 * lin(G) + 0.0722 * lin(B)
//
// Contrast ratio of two luminances:
//   contrast(L1, L2) = (max(L1, L2) + 0.05) / (min(L1, L2) + 0.05)
//
// Guard surface: the dark member-message plate #2b2516 (base.css .msg-you). A saved color
// must meet WCAG AA for normal text:
//   contrast(L(color), L(#2b2516)) >= 4.5
// Calendar replies sit on an even darker panel, so a color that passes #2b2516 also reads there.
// When a custom color is on, the open parchment scroll keeps that same dark plate behind the
// member's own lines so the saved color stays on the surface the guard measured.

export const HEX_RE = /^#[0-9A-Fa-f]{6}$/;
export const MESSAGE_SURFACE = "#2b2516";
export const CONTRAST_MIN = 4.5;
export const DEFAULT_TEXT_COLOR = null; // stylesheet default; Reset writes NULL

export const PRESETS = Object.freeze([
  { id: "gold", label: "Gold", hex: "#FFE3A0" },
  { id: "cream", label: "Cream", hex: "#F6EFDC" },
  { id: "mint", label: "Mint", hex: "#9EE0C0" },
  { id: "sky", label: "Sky", hex: "#9EC8FF" },
  { id: "rose", label: "Rose", hex: "#FFB3C1" },
  { id: "white", label: "White", hex: "#F7F3EA" },
]);

export function normalizeHex(value) {
  if (typeof value !== "string") return null;
  const t = value.trim();
  if (!HEX_RE.test(t)) return null;
  return "#" + t.slice(1).toUpperCase();
}

function channelLin(C) {
  const c = C / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex) {
  const n = normalizeHex(hex);
  if (!n) return null;
  const r = parseInt(n.slice(1, 3), 16);
  const g = parseInt(n.slice(3, 5), 16);
  const b = parseInt(n.slice(5, 7), 16);
  return 0.2126 * channelLin(r) + 0.7152 * channelLin(g) + 0.0722 * channelLin(b);
}

export function contrastRatio(hexA, hexB) {
  const La = relativeLuminance(hexA);
  const Lb = relativeLuminance(hexB);
  if (La == null || Lb == null) return null;
  const hi = Math.max(La, Lb), lo = Math.min(La, Lb);
  return (hi + 0.05) / (lo + 0.05);
}

export function passesContrast(hex, surface = MESSAGE_SURFACE) {
  const ratio = contrastRatio(hex, surface);
  return ratio != null && ratio >= CONTRAST_MIN;
}

export function validateColorInput(value) {
  const hex = normalizeHex(value);
  if (!hex) return { ok: false, error: "bad_hex" };
  const ratio = contrastRatio(hex, MESSAGE_SURFACE);
  if (ratio == null || ratio < CONTRAST_MIN) return { ok: false, error: "contrast_too_low", hex, ratio, surface: MESSAGE_SURFACE, min: CONTRAST_MIN };
  return { ok: true, hex, ratio, surface: MESSAGE_SURFACE, min: CONTRAST_MIN };
}

export function publicTextColor(value) {
  const hex = normalizeHex(value);
  return hex && passesContrast(hex) ? hex : null;
}

export async function readMemberTextColor(env, memberKey) {
  if (!memberKey) return null;
  try {
    const row = await env.DB.prepare("SELECT text_color FROM member_profile WHERE discord_id = ?").bind(memberKey).first();
    return publicTextColor(row && row.text_color);
  } catch (_) {
    return null; /* migration 0024 not applied yet: treat as default */
  }
}

export async function colorsForMembers(env, keys) {
  const map = new Map();
  const uniq = [...new Set((keys || []).filter((k) => typeof k === "string" && k))];
  if (!uniq.length) return map;
  try {
    for (let i = 0; i < uniq.length; i += 90) {
      const chunk = uniq.slice(i, i + 90);
      const q = chunk.map(() => "?").join(", ");
      const res = await env.DB.prepare("SELECT discord_id, text_color FROM member_profile WHERE discord_id IN (" + q + ")").bind(...chunk).all();
      for (const row of (res && res.results) || []) {
        const hex = publicTextColor(row.text_color);
        if (hex) map.set(row.discord_id, hex);
      }
    }
  } catch (_) { /* missing column or table: no colors leave the worker */ }
  return map;
}

async function ensureProfileRow(env, memberKey, nowIso) {
  await env.DB.prepare(
    "INSERT INTO member_profile (discord_id, avatar_hash, updated_at) VALUES (?, NULL, ?) ON CONFLICT(discord_id) DO UPDATE SET updated_at = excluded.updated_at"
  ).bind(memberKey, nowIso).run();
}

export async function saveMemberTextColor(env, memberKey, body, nowIso) {
  if (!memberKey) return { status: 401, error: "signed_out" };
  if (!body || typeof body !== "object") return { status: 400, error: "bad_json" };
  if (body.reset === true) {
    try {
      await ensureProfileRow(env, memberKey, nowIso);
      await env.DB.prepare("UPDATE member_profile SET text_color = NULL, updated_at = ? WHERE discord_id = ?").bind(nowIso, memberKey).run();
    } catch (_) {
      return { status: 503, error: "text_color_unavailable" };
    }
    return { status: 200, textColor: DEFAULT_TEXT_COLOR, reset: true };
  }
  const checked = validateColorInput(body.color);
  if (!checked.ok) return { status: 400, error: checked.error, ratio: checked.ratio, surface: checked.surface, min: checked.min };
  try {
    await ensureProfileRow(env, memberKey, nowIso);
    await env.DB.prepare("UPDATE member_profile SET text_color = ?, updated_at = ? WHERE discord_id = ?").bind(checked.hex, nowIso, memberKey).run();
  } catch (_) {
    return { status: 503, error: "text_color_unavailable" };
  }
  return { status: 200, textColor: checked.hex, ratio: checked.ratio };
}
