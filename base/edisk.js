/* Local eDisk stub. Silent background writes only.
   Memory layer (2026-11-29): visitors reset. This stub now lives in sessionStorage (gone when the tab closes), and the
   old localStorage copy is removed, so nothing of a chat stays on the device between visits. Members are remembered
   by Sage on the server (ck-sage-live, verified sage-pass), not in the browser.
   TODO(server): replace write() with a POST to a first-party server
   endpoint. Do not store credentials here. Do not write from the
   browser to any back-end store. A real hookup needs a typed yes. */
(function (G) {
  "use strict";

  var STORAGE_KEY = "ckw-edisk-stub-v1";
  var queue = [];
  var store = (function () { try { return G.sessionStorage; } catch (e) { return null; } })();
  try { G.localStorage.removeItem(STORAGE_KEY); } catch (e) {}

  function loadStub() {
    try {
      var raw = store ? store.getItem(STORAGE_KEY) : null;
      return raw ? JSON.parse(raw) : [];
    } catch (e) {
      return [];
    }
  }

  function persist(list) {
    try {
      if (store) store.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch (e) {
      /* private mode or quota: keep the in-memory queue only */
    }
  }

  function write(record) {
    if (!record || typeof record !== "object") return false;
    queue.push(record);
    var all = loadStub();
    all.push(record);
    persist(all);
    return true;
  }

  function exportJson() {
    return JSON.stringify(loadStub(), null, 2);
  }

  function download() {
    var blob = new Blob([exportJson()], { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "ckw-edisk-stub.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  G.edisk = {
    write: write,
    exportJson: exportJson,
    download: download,
    STORAGE_KEY: STORAGE_KEY
  };
})(window);
