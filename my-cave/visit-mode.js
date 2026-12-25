/* Visit-a-cave (2026-12-25): ?visit=<id> opens a sample SI cave in read-only visitor mode.
   The visited cave lives in memory only. The visitor's own saved cave (localStorage tt_mycave_v2)
   is never read for display and never written, and nothing the visitor does reaches the visited cave. */
(function () {
  var CAVES = {
    "saint-chevalier": {
      name: "Saint Chevalier's cave",
      save: {
        tick: 12, dug: ["0-0", "0-2", "1-1", "1-4"], digging: null, carrying: null,
        sockets: [
          { id: 1, state: "filled", name: "Example Weather Node", kind: "plugin", wakes: "Shows a weather reading on the cave wall." },
          { id: 2, state: "filled", name: "Example Farming Node", kind: "plugin", wakes: "Grows a food plot from that weather reading." },
          { id: 3, state: "filled", name: "Example Notes Socket", kind: "plugin", wakes: "Wakes a card from written notes." },
          { id: 4, state: "filled", name: "Example Dig Pick", kind: "plugin", wakes: "Wakes a deeper dig on the cave wall." },
          { id: 5, state: "filled", name: "Example Map Shard", kind: "plugin", wakes: "Wakes a mark for a hidden node." },
          { id: 6, state: "empty" }, { id: 7, state: "empty" }, { id: 8, state: "empty" },
          { id: 9, state: "empty", type: "Field Notes", name: "Field Notes", kind: "unlock", wakes: "A Desired socket opened by scouting wildlife. EXAMPLE DATA. No live call." }
        ],
        place: "cave", outerTaken: ["n1"], outerDug: [], outerDigging: null, wildlifeSeen: ["w1"], fastRows: [0],
        outerMap: { x: 5, y: 2, tick: 6, visited: ["2-2", "3-2", "4-2", "5-2"] }
      }
    },
    "sage": {
      name: "Sage's cave",
      save: {
        tick: 20, dug: ["0-1", "1-0", "1-3", "2-2", "2-3", "2-4"], digging: null, carrying: null,
        sockets: [
          { id: 1, state: "filled", name: "Example Weather Node", kind: "plugin", wakes: "Shows a weather reading on the cave wall." },
          { id: 2, state: "filled", name: "Example Farming Node", kind: "plugin", wakes: "Grows a food plot from that weather reading." },
          { id: 3, state: "filled", name: "Example Notes Socket", kind: "plugin", wakes: "Wakes a card from written notes." },
          { id: 4, state: "filled", name: "Example Lamp", kind: "plugin", wakes: "Wakes a light in the cutaway." },
          { id: 5, state: "empty" }, { id: 6, state: "empty" }, { id: 7, state: "empty" }, { id: 8, state: "empty" },
          { id: 9, state: "empty", type: "Field Notes", name: "Field Notes", kind: "unlock", wakes: "A Desired socket opened by scouting wildlife. EXAMPLE DATA. No live call." }
        ],
        place: "cave", outerTaken: ["n1", "n2"], outerDug: ["2-0"], outerDigging: null, wildlifeSeen: ["w1"], fastRows: [1],
        outerMap: { x: 4, y: 3, tick: 9, visited: ["2-2", "3-2", "4-2", "4-3"] }
      }
    }
  };
  window.CKW_VISIT_CAVES = CAVES;
  var id = "";
  try { id = new URLSearchParams(location.search).get("visit") || ""; } catch (_) {}
  if (!id || !Object.prototype.hasOwnProperty.call(CAVES, id)) return;
  window.CKW_CAVE_VISIT = id;
  window.CKW_CAVE_VISIT_NAME = CAVES[id].name;
  var KEY = "tt_mycave_v2";
  var mem = JSON.stringify(CAVES[id].save);
  var proto = Storage.prototype;
  var get = proto.getItem, set = proto.setItem, remove = proto.removeItem;
  proto.getItem = function (k) {
    if (this === window.localStorage && k === KEY) return mem;
    return get.call(this, k);
  };
  proto.setItem = function (k, v) {
    if (this === window.localStorage && k === KEY) { mem = String(v); return; }
    return set.call(this, k, v);
  };
  proto.removeItem = function (k) {
    if (this === window.localStorage && k === KEY) { mem = null; return; }
    return remove.call(this, k);
  };
  document.documentElement.setAttribute("data-cave-visit", id);
})();
