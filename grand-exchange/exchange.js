/* Grand Exchange board (2026-12-25). Rising-step rule: opens at step 1, up one step after each
   completed trade, stops at the listing's ceiling. Ranked by completed trades; ties go to the
   listing that reached its step first. Showcase only: browsing never writes anything. */
(function () {
  var LISTINGS = [
    { id: "trail-mark", name: "Example Trail Mark", kind: "plugin", wakes: "Wakes a mark back to the cave mouth.", step: 1, trades: 0, ceiling: 10, reached: 1 },
    { id: "field-glass", name: "Example Field Glass", kind: "plugin", wakes: "Wakes a look at a far node.", step: 1, trades: 0, ceiling: 10, reached: 2 },
    { id: "buried-compass", name: "Example Buried Compass", kind: "plugin", wakes: "Wakes a direction on the outer grid.", step: 1, trades: 0, ceiling: 10, reached: 3 },
    { id: "dig-pick", name: "Example Dig Pick", kind: "plugin", wakes: "Wakes a deeper dig on the cave wall.", step: 1, trades: 0, ceiling: 10, reached: 4 },
    { id: "map-shard", name: "Example Map Shard", kind: "plugin", wakes: "Wakes a mark for a hidden node.", step: 1, trades: 0, ceiling: 10, reached: 5 },
    { id: "lamp", name: "Example Lamp", kind: "plugin", wakes: "Wakes a light in the cutaway.", step: 1, trades: 0, ceiling: 10, reached: 6 },
    { id: "rope", name: "Example Rope", kind: "plugin", wakes: "Wakes a way down to the next room.", step: 1, trades: 0, ceiling: 10, reached: 7 }
  ];
  var rows = document.getElementById("gx-rows");
  var search = document.getElementById("gx-search");
  var empty = document.getElementById("gx-empty");
  var detail = document.getElementById("gx-detail");

  function ranked() {
    return LISTINGS.slice().sort(function (a, b) {
      return b.trades - a.trades || a.reached - b.reached;
    });
  }
  function show(item) {
    detail.hidden = false;
    detail.textContent = "";
    var h = document.createElement("h3");
    h.textContent = item.name;
    var p = document.createElement("p");
    p.textContent = item.kind + ". " + item.wakes + " Step " + item.step + " of a ceiling of " + item.ceiling + ". Completed trades: " + item.trades + ".";
    detail.appendChild(h);
    detail.appendChild(p);
  }
  function draw() {
    var q = (search.value || "").trim().toLowerCase();
    rows.textContent = "";
    var shown = 0;
    ranked().forEach(function (item, i) {
      if (q && item.name.toLowerCase().indexOf(q) === -1) return;
      shown++;
      var tr = document.createElement("tr");
      tr.setAttribute("data-listing", item.id);
      var rank = document.createElement("td");
      rank.textContent = String(i + 1);
      var name = document.createElement("td");
      var b = document.createElement("button");
      b.type = "button";
      b.textContent = item.name;
      b.addEventListener("click", function () { show(item); });
      name.appendChild(b);
      [String(item.step), String(item.trades), String(item.ceiling)].forEach(function (v, idx) {
        if (idx === 0) { tr.appendChild(rank); tr.appendChild(name); }
        var td = document.createElement("td");
        td.textContent = v;
        tr.appendChild(td);
      });
      rows.appendChild(tr);
    });
    empty.hidden = shown !== 0;
  }
  search.addEventListener("input", draw);
  draw();
})();
