"use strict";
// Public showing = visibility is "public" AND kingdom_intelligence_enabled is true.
// Missing settings stay private. Cards marked "kingdom" stay off the public page.
(function (root) {
  function isPublic(card) {
    return !!card && card.visibility === "public" && card.kingdom_intelligence_enabled === true;
  }
  function project(cards, catalog) {
    var out = {};
    var ids = { people: Object.create(null), places: Object.create(null), items: Object.create(null) };
    ["people", "places", "items"].forEach(function (group) {
      out[group] = ((cards && cards[group]) || []).filter(isPublic).map(function (card) {
        return JSON.parse(JSON.stringify(card));
      });
      out[group].forEach(function (card) { ids[group][card.id] = true; });
    });
    ["people", "places", "items"].forEach(function (group) {
      out[group].forEach(function (card) {
        if (card.linked_items) card.linked_items = card.linked_items.filter(function (id) { return ids.items[id]; });
        if (card.linked_places) card.linked_places = card.linked_places.filter(function (id) { return ids.places[id]; });
        if ("maker_ref" in card && !ids.people[card.maker_ref]) card.maker_ref = null;
        if ("place_ref" in card && !ids.places[card.place_ref]) card.place_ref = null;
      });
    });
    var sources = ((catalog && catalog.items) || []).filter(function (item) {
      return ids.items[item.id];
    });
    var publicCatalog = {
      name: catalog && catalog.name,
      version: catalog && catalog.version,
      note: catalog && catalog.note,
      items: sources
    };
    return { cards: out, catalog: publicCatalog, items: sources };
  }
  var api = { isPublic: isPublic, project: project };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.CKVisibility = api;
})(typeof window !== "undefined" ? window : globalThis);
