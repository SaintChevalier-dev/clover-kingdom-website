/* Sage inline offer dismiss (Saint Chevalier: "Not interested").
   Clicking the button hides that offer until the stored expiry.
   The button copy never mentions a timer. Storage prefers localStorage and falls back to memory
   when localStorage is missing or blocked. Keys use the offer's id, then slug, then URL. */
(function (root) {
  "use strict";
  const STORE_KEY = "ckw-sage-offer-hide";
  const HIDE_MS = 24 * 60 * 60 * 1000;
  const BUTTON_LABEL = "Not interested";

  function cleanToken(v) {
    return typeof v === "string" ? v.replace(/[^a-z0-9._:-]/gi, "").slice(0, 80) : "";
  }
  function offerKey(offer) {
    if (!offer || typeof offer !== "object") return "";
    const id = cleanToken(offer.id);
    if (id) return "id:" + id;
    const slug = cleanToken(offer.slug);
    if (slug) return "slug:" + slug;
    const url = typeof offer.url === "string" ? offer.url.trim() : "";
    if (url) return "url:" + url.slice(0, 240);
    const title = typeof offer.title === "string" ? offer.title.trim() : (typeof offer.name === "string" ? offer.name.trim() : "");
    return title ? "title:" + title.slice(0, 90) : "";
  }
  function muteIdOf(offer) {
    if (!offer || typeof offer !== "object") return "";
    return cleanToken(offer.id) || cleanToken(offer.slug) || offerKey(offer).slice(0, 80);
  }

  function memoryStorage() {
    const mem = Object.create(null);
    return {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
      setItem: function (k, v) { mem[k] = String(v); },
      removeItem: function (k) { delete mem[k]; }
    };
  }

  function usableStorage(storage) {
    if (!storage || typeof storage.getItem !== "function" || typeof storage.setItem !== "function") return null;
    try { storage.getItem(STORE_KEY); return storage; } catch (_) { return null; }
  }
  function resolveStorage(storage) {
    return usableStorage(storage) || usableStorage(root && root.localStorage) || memoryStorage();
  }

  function create(storage) {
    let store = resolveStorage(storage);
    const fallback = memoryStorage();

    function readRaw() {
      try {
        const raw = store.getItem(STORE_KEY);
        const obj = raw ? JSON.parse(raw) : {};
        return obj && typeof obj === "object" && !Array.isArray(obj) ? obj : {};
      } catch (_) {
        store = fallback;
        try {
          const raw = store.getItem(STORE_KEY);
          const obj = raw ? JSON.parse(raw) : {};
          return obj && typeof obj === "object" && !Array.isArray(obj) ? obj : {};
        } catch (__) { return {}; }
      }
    }
    function writeRaw(map) {
      const payload = JSON.stringify(map);
      try { store.setItem(STORE_KEY, payload); }
      catch (_) {
        store = fallback;
        try { store.setItem(STORE_KEY, payload); } catch (__) {}
      }
    }
    function prune(now) {
      const src = readRaw(), out = {};
      Object.keys(src).forEach(function (k) {
        const exp = Number(src[k]);
        if (k && Number.isFinite(exp) && exp > now) out[k] = exp;
      });
      writeRaw(out);
      return out;
    }

    function suppress(offerOrKey, now) {
      const key = typeof offerOrKey === "string" ? offerOrKey : offerKey(offerOrKey);
      if (!key) return "";
      const t = now == null ? Date.now() : Number(now);
      const map = prune(t);
      map[key] = t + HIDE_MS;
      writeRaw(map);
      return key;
    }
    function isSuppressed(offerOrKey, now) {
      const key = typeof offerOrKey === "string" ? offerOrKey : offerKey(offerOrKey);
      if (!key) return false;
      const t = now == null ? Date.now() : Number(now);
      const map = prune(t);
      return Number(map[key]) > t;
    }
    function eligible(list, now) {
      const t = now == null ? Date.now() : Number(now);
      prune(t);
      return (Array.isArray(list) ? list : []).filter(function (o) {
        const key = offerKey(o);
        return !!key && !isSuppressed(key, t);
      });
    }
    function suppressedOfferIds(now) {
      const t = now == null ? Date.now() : Number(now);
      const map = prune(t), ids = [];
      Object.keys(map).forEach(function (k) {
        let id = "";
        if (k.indexOf("id:") === 0) id = k.slice(3);
        else if (k.indexOf("slug:") === 0) id = k.slice(5);
        if (id && ids.indexOf(id) < 0) ids.push(id);
      });
      return ids.slice(0, 12);
    }
    function createQueue(list, now) {
      let remaining = eligible(list, now);
      return {
        current: function () { return remaining[0] || null; },
        remaining: function () { return remaining.slice(); },
        dismiss: function (at) {
          const cur = remaining[0];
          if (!cur) return null;
          const t = at == null ? Date.now() : Number(at);
          suppress(cur, t);
          remaining = eligible(remaining.slice(1), t);
          return remaining[0] || null;
        }
      };
    }

    return {
      STORE_KEY: STORE_KEY,
      HIDE_MS: HIDE_MS,
      BUTTON_LABEL: BUTTON_LABEL,
      offerKey: offerKey,
      muteIdOf: muteIdOf,
      suppress: suppress,
      isSuppressed: isSuppressed,
      eligible: eligible,
      suppressedOfferIds: suppressedOfferIds,
      createQueue: createQueue
    };
  }

  function renderBuyCard(doc, offer, onDismiss) {
    const wrap = doc.createElement("p");
    wrap.className = "msg msg-buy msg-offer-card";
    const card = doc.createElement("span");
    card.className = "offer-card-inline";
    const a = doc.createElement("a");
    a.className = "offer-chip buy-chip";
    a.href = offer.url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.textContent = "Get it: " + offer.name + (offer.price ? " $" + offer.price : "");
    card.appendChild(a);
    const m = doc.createElement("button");
    m.type = "button";
    m.className = "offer-chip mute-chip not-interested";
    const muteId = muteIdOf(offer);
    if (muteId) m.setAttribute("data-mute", muteId);
    m.textContent = BUTTON_LABEL;
    m.setAttribute("aria-label", BUTTON_LABEL);
    m.addEventListener("click", function () { if (typeof onDismiss === "function") onDismiss(offer, wrap); });
    card.appendChild(m);
    wrap.appendChild(card);
    return wrap;
  }

  function renderGatedCard(doc, offer, onDismiss) {
    const wrap = doc.createElement("p");
    wrap.className = "msg msg-buy msg-offer-card";
    const card = doc.createElement("span");
    card.className = "offer-card-inline";
    const a = doc.createElement("a");
    a.className = "offer-chip gated-chip";
    a.href = "/offers/";
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    const name = (offer && (offer.name || offer.title)) ? String(offer.name || offer.title) : "Grok Bot archetype template";
    a.textContent = name + " — Paid · Gated · Not open yet";
    if (offer && offer.id) a.setAttribute("data-offer", offer.id);
    card.appendChild(a);
    const m = doc.createElement("button");
    m.type = "button";
    m.className = "offer-chip mute-chip not-interested";
    const muteId = muteIdOf(offer);
    if (muteId) m.setAttribute("data-mute", muteId);
    m.textContent = BUTTON_LABEL;
    m.setAttribute("aria-label", BUTTON_LABEL);
    m.addEventListener("click", function () { if (typeof onDismiss === "function") onDismiss(offer, wrap); });
    card.appendChild(m);
    wrap.appendChild(card);
    return wrap;
  }

  function renderMoreCard(doc, offer, onTellMore, onDismiss) {
    const wrap = doc.createElement("p");
    wrap.className = "msg msg-offer msg-offer-card";
    const card = doc.createElement("span");
    card.className = "offer-card-inline";
    const b = doc.createElement("button");
    b.type = "button";
    b.className = "offer-chip";
    if (offer.id) b.setAttribute("data-offer", offer.id);
    b.textContent = "Tell me more: " + offer.title;
    b.setAttribute("aria-label", "Yes, tell me more about " + offer.title);
    b.addEventListener("click", function () { if (typeof onTellMore === "function") onTellMore(offer, wrap); });
    card.appendChild(b);
    const m = doc.createElement("button");
    m.type = "button";
    m.className = "offer-chip mute-chip not-interested";
    const muteId = muteIdOf(offer);
    if (muteId) m.setAttribute("data-mute", muteId);
    m.textContent = BUTTON_LABEL;
    m.setAttribute("aria-label", BUTTON_LABEL);
    m.addEventListener("click", function () { if (typeof onDismiss === "function") onDismiss(offer, wrap); });
    card.appendChild(m);
    wrap.appendChild(card);
    return wrap;
  }

  const api = {
    STORE_KEY: STORE_KEY,
    HIDE_MS: HIDE_MS,
    BUTTON_LABEL: BUTTON_LABEL,
    offerKey: offerKey,
    muteIdOf: muteIdOf,
    create: create,
    renderBuyCard: renderBuyCard,
    renderGatedCard: renderGatedCard,
    renderMoreCard: renderMoreCard,
    memoryStorage: memoryStorage
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.CKWSageOfferDismiss = api;
})(typeof window !== "undefined" ? window : (typeof globalThis !== "undefined" ? globalThis : this));
