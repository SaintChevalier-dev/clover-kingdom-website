"use strict";
(function () {
  var STOP = { a:1, an:1, the:1, and:1, or:1, for:1, of:1, to:1, in:1, on:1, with:1, that:1, can:1, my:1, me:1, i:1, is:1, some:1 };
  var LATCH = { latch:1, latches:1, latching:1, latched:1, clasp:1, clasps:1, closure:1 };
  var HARD = { hardcover:1, hardbound:1, hard:1 };
  var doc = { people: [], places: [], items: [] };
  var sources = {};
  var tab = "items";
  var query = "";

  function norm(s) {
    return String(s || "").toLowerCase().replace(/hard[\s-]+cover/g, "hardcover").replace(/[^a-z0-9 ]+/g, " ");
  }
  function tokens(s) {
    return norm(s).split(/\s+/).filter(function (w) { return w.length > 1 && !STOP[w]; });
  }
  function sourceOf(item) {
    return sources[item.id] || {};
  }
  function haystack(item) {
    var src = sourceOf(item);
    var facts = (item.facts || []).map(function (f) { return f.text; }).join(" ");
    return norm([item.name, src.maker, item.description, item.badge, facts, (item.tags || []).join(" ")].join(" "));
  }
  function wantsLatch(qTokens) { return qTokens.some(function (w) { return LATCH[w]; }); }
  function wantsHard(qTokens) { return qTokens.some(function (w) { return HARD[w]; }); }
  function scoreItem(queryText, item) {
    var q = tokens(queryText);
    if (!q.length) return 0;
    var hay = haystack(item);
    var set = {};
    hay.split(/\s+/).forEach(function (w) { set[w] = 1; });
    var hit = 0;
    q.forEach(function (w) {
      if (set[w]) hit += 1;
      else if (LATCH[w] && (set.latch || set.clasp || set.clasps || set.closure)) hit += 1;
      else if (HARD[w] && (set.hardcover || set.hardbound || set.hard)) hit += 1;
    });
    var score = hit;
    if (wantsLatch(q)) {
      if (item.latch === "closest") score += 6;
      else if (item.latch === "unconfirmed") score += 4;
      else score -= 1;
    }
    if (wantsHard(q) && item.hardcover === true) score += 2;
    return score;
  }
  function searchItems(queryText) {
    var q = tokens(queryText);
    if (!q.length) return doc.items.map(function (item) { return { item: item, score: 0 }; });
    return doc.items.map(function (item) { return { item: item, score: scoreItem(queryText, item) }; })
      .filter(function (row) { return row.score > 0; })
      .sort(function (a, b) { return b.score - a.score; });
  }
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") n.textContent = attrs[k];
      else if (k === "class") n.className = attrs[k];
      else n.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { n.appendChild(c); });
    return n;
  }
  function safeHref(u) {
    try { var x = new URL(u); return x.protocol === "https:" ? x.href : null; } catch (e) { return null; }
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function byId(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function valueNode(v) {
    var unknown = v == null || v === "" || v === "unknown";
    return el("span", { class: unknown ? "unknown" : "", text: unknown ? "unknown" : String(v) });
  }
  function refButton(label, nextTab, id) {
    var b = el("button", { type: "button", class: "linkish", text: label });
    b.addEventListener("click", function () {
      tab = nextTab;
      query = "";
      document.getElementById("q").value = "";
      render();
      var target = document.querySelector('[data-id="' + id + '"]');
      if (target) target.scrollIntoView({ block: "nearest" });
    });
    return b;
  }
  function field(dl, label, node) {
    dl.appendChild(el("dt", { text: label }));
    var dd = el("dd");
    if (typeof node === "string" || node == null) dd.appendChild(valueNode(node));
    else dd.appendChild(node);
    dl.appendChild(dd);
  }
  function itemCard(item, opts) {
    opts = opts || {};
    var src = sourceOf(item);
    var cls = "card" + (opts.match ? " match" : "") + (opts.latchHit ? " latch-hit" : "");
    var badgeClass = (item.latch === "closest" || item.latch === "unconfirmed") ? "badge" : "badge neutral";
    var kids = [el("div", { class: "card-top" }, [
      el("h2", { text: item.name }),
      el("span", { class: badgeClass, text: item.badge || "Item" })
    ])];
    if (opts.rank) kids.push(el("div", { class: "rank", text: opts.rank }));
    var dl = el("dl", { class: "fields" });
    field(dl, "Name", item.name);
    field(dl, "Description", item.description);
    field(dl, "Type", item.type);
    field(dl, "Status", item.status);
    field(dl, "Condition", item.condition);
    field(dl, "Quantity", item.quantity);
    field(dl, "Price", item.price);
    var maker = byId(doc.people, item.maker_ref);
    var place = byId(doc.places, item.place_ref);
    field(dl, "Maker", maker ? refButton(maker.name, "people", maker.id) : "unknown");
    field(dl, "Place", place ? refButton(place.name, "places", place.id) : "unknown");
    kids.push(dl);
    if (item.image && item.image !== "unknown") {
      var href = safeHref(item.image);
      if (href) {
        var img = el("img", { class: "thumb", src: href, alt: item.name });
        kids.push(img);
        kids.push(el("p", { class: "ref", text: "Image linked by reference: " + href }));
      }
    } else {
      kids.push(el("p", {}, [el("span", { text: "Image: " }), valueNode("unknown")]));
    }
    kids.push(el("p", { class: "ref", text: "Facts linked by reference to " + item.source_ref }));
    var ul = el("ul", { class: "facts" });
    (item.facts || []).forEach(function (f) {
      ul.appendChild(el("li", { text: f.text }));
    });
    kids.push(ul);
    var page = safeHref(src.url);
    if (page) kids.push(el("p", {}, [el("a", { href: page, target: "_blank", rel: "noopener noreferrer", text: "Open the seller's page" })]));
    kids.push(el("p", { class: "ref", text: "Source " + item.source_ref + " · Exists or Desired: " + (item.exists_or_desired || "unknown") }));
    return el("article", { class: cls, "data-id": item.id, "data-card": "item" }, kids);
  }
  function personCard(person) {
    var kids = [el("div", { class: "card-top" }, [
      el("h2", { text: person.name }),
      el("span", { class: "badge neutral", text: "Person · maker" })
    ])];
    var dl = el("dl", { class: "fields" });
    field(dl, "Name", person.name);
    field(dl, "Description", person.description);
    field(dl, "Type", person.intelligence_type);
    field(dl, "Status", person.status);
    kids.push(dl);
    var links = el("p");
    links.appendChild(document.createTextNode("Linked items: "));
    (person.linked_items || []).forEach(function (id, i) {
      var item = byId(doc.items, id);
      if (i) links.appendChild(document.createTextNode(", "));
      links.appendChild(refButton(item ? item.name : id, "items", id));
    });
    kids.push(links);
    kids.push(el("p", { class: "ref", text: "Source " + person.source_ref + ". Linked by reference, not copied." }));
    return el("article", { class: "card", "data-id": person.id, "data-card": "person" }, kids);
  }
  function placeCard(place) {
    var kids = [el("div", { class: "card-top" }, [
      el("h2", { text: place.name }),
      el("span", { class: "badge neutral", text: "Place · online" })
    ])];
    var dl = el("dl", { class: "fields" });
    field(dl, "Name", place.name);
    field(dl, "Description", place.description);
    field(dl, "Category", place.place_category);
    field(dl, "Type", place.type);
    field(dl, "Status", place.status);
    field(dl, "Readiness", place.readiness);
    var maker = byId(doc.people, place.maker_ref);
    field(dl, "Maker", maker ? refButton(maker.name, "people", maker.id) : "unknown");
    kids.push(dl);
    var links = el("p");
    links.appendChild(document.createTextNode("Linked items: "));
    (place.linked_items || []).forEach(function (id, i) {
      var item = byId(doc.items, id);
      if (i) links.appendChild(document.createTextNode(", "));
      links.appendChild(refButton(item ? item.name : id, "items", id));
    });
    kids.push(links);
    var href = safeHref(place.url_ref);
    if (href) kids.push(el("p", {}, [el("a", { href: href, target: "_blank", rel: "noopener noreferrer", text: "Open the seller's page" })]));
    kids.push(el("p", { class: "ref", text: "Source " + place.source_ref + ". Linked by reference, not copied." }));
    return el("article", { class: "card", "data-id": place.id, "data-card": "place" }, kids);
  }
  function setTabs() {
    ["people", "places", "items"].forEach(function (name) {
      document.getElementById("tab-" + name).setAttribute("aria-selected", tab === name ? "true" : "false");
    });
  }
  function render() {
    setTabs();
    var cards = document.getElementById("cards");
    var reply = document.getElementById("sage-reply");
    var external = document.getElementById("external");
    clear(cards); clear(reply); clear(external);
    external.hidden = true;
    var hits = query ? searchItems(query) : doc.items.map(function (item) { return { item: item, score: 0 }; });
    var hitIds = {};
    hits.forEach(function (row) { hitIds[row.item.id] = row; });

    if (query) {
      var latchAsk = wantsLatch(tokens(query));
      if (hits.length) {
        var lead = latchAsk
          ? "In the Clover Kingdom catalog first: latch and clasp cards that match “" + query + "”."
          : "In the Clover Kingdom catalog first: " + hits.length + " card" + (hits.length === 1 ? "" : "s") + " matching “" + query + "”.";
        reply.appendChild(el("p", {}, [el("strong", { text: "Sage · catalog first. " }), document.createTextNode(lead + " These are places to look, not something Sage is selling.")]));
      } else {
        reply.appendChild(el("p", { text: "Nothing in the Clover Kingdom catalog matches “" + query + "”. Sage is not offering a Kingdom product instead. Outside options are below." }));
      }
      external.hidden = false;
      external.appendChild(el("h2", { text: "Outside the catalog · web search, secondary" }));
      external.appendChild(el("p", { class: "muted", text: "If you want more than the catalog, Sage can search the web for the same words. This does not replace a catalog match, and it is not a sale." }));
      external.appendChild(el("p", {}, [el("a", { href: "https://duckduckgo.com/?q=" + encodeURIComponent(query), target: "_blank", rel: "noopener noreferrer", text: "Search the web for “" + query + "”" })]));
    } else {
      reply.appendChild(el("p", { text: "All Kingdom cards. People " + doc.people.length + ", Places " + doc.places.length + ", Items " + doc.items.length + ". Search to have Sage check the catalog first." }));
    }

    if (tab === "items") {
      hits.forEach(function (row, i) {
        var latchHit = query && wantsLatch(tokens(query)) && (row.item.latch === "closest" || row.item.latch === "unconfirmed");
        cards.appendChild(itemCard(row.item, { match: !!query, latchHit: latchHit, rank: query ? "Catalog match " + (i + 1) : "" }));
      });
    } else if (tab === "people") {
      doc.people.forEach(function (person) {
        if (query && !(person.linked_items || []).some(function (id) { return hitIds[id]; })) return;
        cards.appendChild(personCard(person));
      });
    } else {
      doc.places.forEach(function (place) {
        if (query && !(place.linked_items || []).some(function (id) { return hitIds[id]; })) return;
        cards.appendChild(placeCard(place));
      });
    }
  }
  function applyQuery(next, push) {
    query = String(next || "").trim();
    document.getElementById("q").value = query;
    if (query) tab = "items";
    render();
    if (push) {
      var url = new URL(location.href);
      if (query) url.searchParams.set("q", query);
      else url.searchParams.delete("q");
      history.replaceState(null, "", url.pathname + url.search);
    }
  }
  document.getElementById("sage-search").addEventListener("submit", function (e) {
    e.preventDefault();
    applyQuery(document.getElementById("q").value, true);
  });
  document.getElementById("show-all").addEventListener("click", function () { applyQuery("", true); });
  document.querySelectorAll(".tabs button").forEach(function (b) {
    b.addEventListener("click", function () {
      tab = b.getAttribute("data-tab");
      render();
    });
  });

  Promise.all([
    fetch("kingdom-cards.json", { cache: "no-store" }).then(function (r) { return r.json(); }),
    fetch("catalog.json", { cache: "no-store" }).then(function (r) { return r.json(); })
  ]).then(function (pair) {
    doc = pair[0];
    (pair[1].items || []).forEach(function (item) { sources[item.id] = item; });
    query = new URL(location.href).searchParams.get("q") || "";
    if (query) tab = "items";
    render();
    window.__ckCatalog = { doc: doc, search: searchItems };
  }).catch(function () {
    document.getElementById("sage-reply").textContent = "The local catalog files could not be read.";
  });
})();
