/* Member text color codes (2026-12-22). Shared client rules for the profile control, chat, and
   calendar. Same hex + WCAG equations as workers/ckw-auth/member-text-color.js.
   HEX = /^#[0-9A-Fa-f]{6}$/
   lin(c) = c/12.92 if c <= 0.04045 else ((c+0.055)/1.055)^2.4
   L = 0.2126*lin(R) + 0.7152*lin(G) + 0.0722*lin(B)
   contrast = (max(L1,L2)+0.05) / (min(L1,L2)+0.05)
   Guard: contrast(color, #2b2516) >= 4.5
   Color is applied with CSSOM (element.style.color), never an HTML style="" string, so CSP
   style-src 'self' stays intact. Sage system lines never receive a member color. */
(function (root) {
  "use strict";
  var HEX_RE = /^#[0-9A-Fa-f]{6}$/;
  var MESSAGE_SURFACE = "#2b2516";
  var CONTRAST_MIN = 4.5;
  var PRESETS = [
    { id: "gold", label: "Gold", hex: "#FFE3A0" },
    { id: "cream", label: "Cream", hex: "#F6EFDC" },
    { id: "mint", label: "Mint", hex: "#9EE0C0" },
    { id: "sky", label: "Sky", hex: "#9EC8FF" },
    { id: "rose", label: "Rose", hex: "#FFB3C1" },
    { id: "white", label: "White", hex: "#F7F3EA" }
  ];

  function normalizeHex(value) {
    if (typeof value !== "string") return null;
    var t = value.trim();
    if (!HEX_RE.test(t)) return null;
    return "#" + t.slice(1).toUpperCase();
  }
  function channelLin(C) {
    var c = C / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  function relativeLuminance(hex) {
    var n = normalizeHex(hex);
    if (!n) return null;
    var r = parseInt(n.slice(1, 3), 16), g = parseInt(n.slice(3, 5), 16), b = parseInt(n.slice(5, 7), 16);
    return 0.2126 * channelLin(r) + 0.7152 * channelLin(g) + 0.0722 * channelLin(b);
  }
  function contrastRatio(hexA, hexB) {
    var La = relativeLuminance(hexA), Lb = relativeLuminance(hexB);
    if (La == null || Lb == null) return null;
    var hi = Math.max(La, Lb), lo = Math.min(La, Lb);
    return (hi + 0.05) / (lo + 0.05);
  }
  function passesContrast(hex, surface) {
    var ratio = contrastRatio(hex, surface || MESSAGE_SURFACE);
    return ratio != null && ratio >= CONTRAST_MIN;
  }
  function validateColorInput(value) {
    var hex = normalizeHex(value);
    if (!hex) return { ok: false, error: "bad_hex" };
    var ratio = contrastRatio(hex, MESSAGE_SURFACE);
    if (ratio == null || ratio < CONTRAST_MIN) return { ok: false, error: "contrast_too_low", hex: hex, ratio: ratio, surface: MESSAGE_SURFACE, min: CONTRAST_MIN };
    return { ok: true, hex: hex, ratio: ratio, surface: MESSAGE_SURFACE, min: CONTRAST_MIN };
  }
  function publicTextColor(value) {
    var hex = normalizeHex(value);
    return hex && passesContrast(hex) ? hex : null;
  }
  function applyColor(el, hex) {
    if (!el || !el.style) return;
    var n = publicTextColor(hex);
    if (!n) { el.style.removeProperty("color"); el.classList.remove("ckw-member-text"); return; }
    el.style.color = n;
    el.classList.add("ckw-member-text");
  }
  function clearColor(el) {
    if (!el || !el.style) return;
    el.style.removeProperty("color");
    el.classList.remove("ckw-member-text");
  }
  function paintOwnMessages(hex) {
    var nodes = document.querySelectorAll(".msg-you");
    for (var i = 0; i < nodes.length; i++) {
      if (hex) applyColor(nodes[i], hex); else clearColor(nodes[i]);
    }
    var name = document.getElementById("ck-account-name");
    if (name) { if (hex) applyColor(name, hex); else clearColor(name); }
  }

  var api = {
    HEX_RE: HEX_RE,
    MESSAGE_SURFACE: MESSAGE_SURFACE,
    CONTRAST_MIN: CONTRAST_MIN,
    PRESETS: PRESETS,
    normalizeHex: normalizeHex,
    relativeLuminance: relativeLuminance,
    contrastRatio: contrastRatio,
    passesContrast: passesContrast,
    validateColorInput: validateColorInput,
    publicTextColor: publicTextColor,
    applyColor: applyColor,
    clearColor: clearColor,
    paintOwnMessages: paintOwnMessages
  };
  root.CKWMemberTextColor = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
