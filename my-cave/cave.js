(function () {
  var KEY = "tt_mycave_v2";
  var TICK_MS = 600;
  var MAX_HISTORY = 500;
  var OUTER_ROWS = 3;
  var OUTER_COLS = 4;
  var stackData = JSON.parse(document.getElementById("stack-sample").textContent);
  var lootData = JSON.parse(document.getElementById("loot-sample").textContent);
  var chainData = JSON.parse(document.getElementById("chain-sample").textContent);
  var outerData = JSON.parse(document.getElementById("outer-sample").textContent);
  var wildlifeData = JSON.parse(document.getElementById("wildlife-sample").textContent);
  var rulesData = JSON.parse(document.getElementById("rules-sample").textContent);
  var companionData = JSON.parse(document.getElementById("companion-sample").textContent);
  var wall = document.getElementById("wall");
  var dig = document.getElementById("dig");
  var outer = document.getElementById("outer");
  var caveView = document.getElementById("cave-view");
  var outerView = document.getElementById("outer-view");
  var card = document.getElementById("card");
  var count = document.getElementById("count");
  var carryingLine = document.getElementById("carrying");
  var compoundLine = document.getElementById("compound");
  var placeLine = document.getElementById("place");
  var paceLine = document.getElementById("pace");
  var journalList = document.getElementById("journal-list");
  var bubble = document.getElementById("bubble");
  var askForm = document.getElementById("ask-form");
  var askInput = document.getElementById("ask");
  var lastSaid = {};
  var tickLine = document.getElementById("tick");
  var reset = document.getElementById("reset");
  var theatreButton = document.getElementById("theatre");
  var resumeButton = document.getElementById("resume");
  var outsideButton = document.getElementById("outside");
  var homeButton = document.getElementById("home");
  var theatreBar = document.getElementById("theatre-bar");
  var scrub = document.getElementById("scrub");
  var lootByKey = {};
  var outerByKey = {};
  var outerById = {};
  var wildlifeByKey = {};
  var wildlifeById = {};
  var outerCount = (outerData.nodes || []).length;
  var wildlifeCount = (wildlifeData.wildlife || []).length;
  var live;
  var history = [];
  var queue = [];
  var timer = null;
  var theatre = false;

  lootData.nodes.forEach(function (node) {
    lootByKey[node.row + "-" + node.col] = node;
  });

  (outerData.nodes || []).forEach(function (node) {
    outerByKey[node.row + "-" + node.col] = node;
    outerById[node.id] = node;
  });

  (wildlifeData.wildlife || []).forEach(function (animal) {
    wildlifeByKey[animal.row + "-" + animal.col] = animal;
    wildlifeById[animal.id] = animal;
  });

  function cloneSockets(sockets) {
    return sockets.map(function (socket) {
      return {
        id: socket.id,
        state: socket.state,
        name: socket.name || "",
        kind: socket.kind || "",
        wakes: socket.wakes || "",
        type: socket.type || ""
      };
    });
  }

  function fresh() {
    return {
      tick: 0,
      dug: [],
      digging: null,
      carrying: null,
      sockets: cloneSockets(stackData.sockets),
      place: "cave",
      outerTaken: [],
      outerDug: [],
      outerDigging: null,
      wildlifeSeen: [],
      fastRows: [],
      card: null,
      speech: null
    };
  }

  function copyState(state) {
    return {
      tick: state.tick,
      dug: state.dug.slice(),
      digging: state.digging,
      carrying: state.carrying ? {
        name: state.carrying.name,
        kind: state.carrying.kind,
        unlocks: state.carrying.unlocks,
        from: state.carrying.from || "",
        row: state.carrying.row,
        id: state.carrying.id || ""
      } : null,
      sockets: cloneSockets(state.sockets),
      place: state.place === "outer" ? "outer" : "cave",
      outerTaken: (state.outerTaken || []).slice(),
      outerDug: (state.outerDug || []).slice(),
      outerDigging: state.outerDigging || null,
      wildlifeSeen: (state.wildlifeSeen || []).slice(),
      fastRows: (state.fastRows || []).slice(),
      card: state.card ? { title: state.card.title, body: state.card.body } : null,
      speech: state.speech ? { id: state.speech.id, text: state.speech.text, tick: state.speech.tick } : null
    };
  }

  function readSave() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return null;
      var saved = JSON.parse(raw);
      if (!saved || typeof saved !== "object") return null;
      if (!saved.sockets || saved.sockets.length < 8 || saved.sockets.length > 12) {
        var merged = fresh();
        merged.carrying = saved.carrying || null;
        merged.outerTaken = saved.outerTaken || [];
        merged.wildlifeSeen = saved.wildlifeSeen || [];
        merged.fastRows = saved.fastRows || [];
        merged.outerMap = saved.outerMap || null;
        merged.dug = saved.dug || [];
        return merged;
      }
      saved.dug = saved.dug || [];
      saved.digging = saved.digging || null;
      saved.carrying = saved.carrying || null;
      saved.tick = saved.tick || 0;
      saved.place = saved.place === "outer" ? "outer" : "cave";
      saved.outerTaken = saved.outerTaken || [];
      saved.outerDug = saved.outerDug || [];
      saved.outerDigging = saved.outerDigging || null;
      saved.wildlifeSeen = saved.wildlifeSeen || [];
      saved.fastRows = saved.fastRows || [];
      saved.outerMap = saved.outerMap || null;
      saved.card = saved.card || null;
      saved.sockets = cloneSockets(saved.sockets);
      return saved;
    } catch (err) {
      return null;
    }
  }

  function save() {
    var outerMap = live.outerMap || null;
    if (!outerMap) {
      try {
        var prev = JSON.parse(localStorage.getItem(KEY) || "null");
        if (prev && prev.outerMap) outerMap = prev.outerMap;
      } catch (err) {}
    }
    localStorage.setItem(KEY, JSON.stringify({
      tick: live.tick,
      dug: live.dug,
      digging: live.digging,
      carrying: live.carrying,
      sockets: live.sockets,
      place: live.place,
      outerTaken: live.outerTaken,
      outerDug: live.outerDug,
      outerDigging: live.outerDigging,
      wildlifeSeen: live.wildlifeSeen,
      fastRows: live.fastRows,
      outerMap: outerMap
    }));
  }

  function findChain(state) {
    var names = {};
    state.sockets.forEach(function (socket) {
      if (socket.state === "filled" && socket.name) names[socket.name] = true;
    });
    var found = null;
    (chainData.chains || []).forEach(function (chain) {
      var ok = true;
      (chain.needs || []).forEach(function (name) {
        if (!names[name]) ok = false;
      });
      if (ok && chain.needs && chain.needs.length) found = chain;
    });
    return found;
  }

  function renderCard(cardState) {
    card.innerHTML = "";
    if (!cardState) return;
    var h = document.createElement("h2");
    h.textContent = cardState.title;
    var p = document.createElement("p");
    p.textContent = cardState.body;
    card.appendChild(h);
    card.appendChild(p);
  }

  function show(title, body) {
    live.card = { title: title, body: body };
    renderCard(live.card);
  }

  function say(eventName) {
    var line = null;
    (companionData.lines || []).forEach(function (item) {
      if (item.event === eventName) line = item;
    });
    if (!line) return;
    var last = lastSaid[line.id];
    if (last != null && live.tick - last < 20) return;
    lastSaid[line.id] = live.tick;
    live.speech = { id: line.id, text: line.text, tick: live.tick };
  }

  function answer(word) {
    var q = String(word || "").toLowerCase().trim();
    var hit = null;
    (companionData.lines || []).forEach(function (item) {
      (item.triggers || []).forEach(function (trigger) {
        if (q === String(trigger).toLowerCase()) hit = item;
      });
    });
    if (!hit) {
      live.speech = { id: "none", text: "I don't have a note on that yet.", tick: live.tick };
    } else {
      lastSaid[hit.id] = live.tick;
      live.speech = { id: hit.id, text: hit.text, tick: live.tick };
    }
    record();
    draw(live, false);
  }

  function hasFieldNotes(state) {
    var found = false;
    state.sockets.forEach(function (socket) {
      if (socket.type === "Field Notes" || socket.name === "Field Notes") found = true;
    });
    return found;
  }

  function ensureFieldNotes(state) {
    var need = (rulesData.scoutUnlock && rulesData.scoutUnlock.after) || 1;
    if ((state.wildlifeSeen || []).length < need) return false;
    if (hasFieldNotes(state)) return false;
    var nextId = 0;
    state.sockets.forEach(function (socket) {
      if (socket.id > nextId) nextId = socket.id;
    });
    var spec = (rulesData.scoutUnlock && rulesData.scoutUnlock.socket) || {};
    state.sockets.push({
      id: nextId + 1,
      state: "empty",
      name: spec.name || "Field Notes",
      kind: spec.kind || "unlock",
      type: spec.type || "Field Notes",
      wakes: spec.wakes || "EXAMPLE DATA. A Desired socket from a scout."
    });
    return true;
  }

  function baseDigTicks() {
    return (rulesData.homeTool && rulesData.homeTool.baseDigTicks) || 2;
  }

  function fastDigTicks() {
    return (rulesData.homeTool && rulesData.homeTool.fastDigTicks) || 1;
  }

  function renderJournal(state) {
    if (!journalList) return;
    journalList.innerHTML = "";
    var seen = state.wildlifeSeen || [];
    var taken = state.outerTaken || [];
    if (!seen.length && !taken.length) {
      var empty = document.createElement("li");
      empty.textContent = "Nothing scouted. Nothing found.";
      journalList.appendChild(empty);
      return;
    }
    seen.forEach(function (id) {
      var animal = wildlifeById[id];
      var li = document.createElement("li");
      li.textContent = animal ? "Scouted: " + animal.name : "Scouted: " + id;
      journalList.appendChild(li);
    });
    taken.forEach(function (id) {
      var node = outerById[id];
      var li = document.createElement("li");
      li.textContent = node ? "Found: " + node.name : "Found: " + id;
      journalList.appendChild(li);
    });
  }

  function paceText(state) {
    var fast = state.fastRows || [];
    if (!fast.length) return "Dig: " + baseDigTicks() + " ticks";
    return "Dig: " + fastDigTicks() + " tick on row " + fast.join(", ") + ". Other rows: " + baseDigTicks() + " ticks.";
  }

  function record() {
    history.push(copyState(live));
    if (history.length > MAX_HISTORY) history.shift();
  }

  function busyDigging() {
    return !!(live.digging || live.outerDigging);
  }

  function draw(state, viewOnly) {
    var lit = state.sockets.filter(function (socket) {
      return socket.state === "filled";
    }).length;
    var taken = (state.outerTaken || []).length;
    var seenWildlife = (state.wildlifeSeen || []).length;
    count.textContent = "Sockets lit: " + lit + " / " + state.sockets.length + "   Tiles dug: " + state.dug.length + " / 18   Outer nodes: " + taken + " / " + outerCount + "   Wildlife seen: " + seenWildlife + " / " + wildlifeCount;
    carryingLine.textContent = state.carrying ? "Carrying: " + state.carrying.name : "Carrying: nothing";
    var chain = findChain(state);
    compoundLine.textContent = chain ? "Compound: " + chain.name : "Compound: none";
    tickLine.textContent = theatre && viewOnly ? "Tick " + state.tick + "  Theatre" : "Tick " + live.tick;
    placeLine.textContent = state.place === "outer" ? "Place: outer world" : "Place: cave";
    if (paceLine) paceLine.textContent = paceText(state);
    outsideButton.hidden = state.place === "outer";
    homeButton.hidden = state.place !== "outer";
    caveView.hidden = state.place === "outer";
    outerView.hidden = state.place !== "outer";
    renderCard(state.card);
    renderJournal(state);
    if (bubble) {
      var spoken = state.speech && state.speech.text ? state.speech.text : "";
      bubble.textContent = spoken;
      bubble.hidden = !spoken;
    }

    wall.innerHTML = "";
    state.sockets.forEach(function (socket) {
      var button = document.createElement("button");
      var filled = socket.state === "filled";
      button.type = "button";
      button.className = "socket " + (filled ? "lit" : "desired");
      if (!filled && socket.type === "Field Notes") button.className += " field-notes";
      button.dataset.id = String(socket.id);
      var mark = document.createElement("span");
      mark.className = "socket-mark";
      mark.textContent = filled ? socket.name : (socket.name || "Desired");
      button.appendChild(mark);
      if (!viewOnly) {
        button.addEventListener("click", function () {
          if (!theatre) queue.push({ type: "socket", id: socket.id });
        });
      }
      wall.appendChild(button);
    });

    dig.innerHTML = "";
    var row;
    var col;
    for (row = 0; row < 3; row += 1) {
      for (col = 0; col < 6; col += 1) {
        dig.appendChild(tileButton(state, row, col, viewOnly));
      }
    }

    outer.innerHTML = "";
    for (row = 0; row < OUTER_ROWS; row += 1) {
      for (col = 0; col < OUTER_COLS; col += 1) {
        outer.appendChild(outerButton(state, row, col, viewOnly));
      }
    }
  }

  function tileButton(state, row, col, viewOnly) {
    var key = row + "-" + col;
    var dug = state.dug.indexOf(key) !== -1;
    var digging = state.digging === key;
    var button = document.createElement("button");
    button.type = "button";
    button.dataset.key = key;
    if (dug) {
      button.className = "tile dug";
      button.textContent = "dirt";
      button.disabled = true;
    } else if (digging) {
      button.className = "tile digging";
      button.textContent = "digging";
    } else {
      button.className = "tile rock";
      button.textContent = "rock";
    }
    if (!viewOnly && !dug) {
      button.addEventListener("click", function () {
        if (!theatre) queue.push({ type: "dig", key: key });
      });
    }
    return button;
  }

  function outerButton(state, row, col, viewOnly) {
    var key = row + "-" + col;
    var node = outerByKey[key];
    var animal = wildlifeByKey[key];
    var button = document.createElement("button");
    button.type = "button";
    button.dataset.key = key;
    if (!node && animal) {
      var seen = (state.wildlifeSeen || []).indexOf(animal.id) !== -1;
      button.className = seen ? "tile wildlife seen" : "tile wildlife";
      button.textContent = animal.name;
      button.dataset.id = animal.id;
      if (!viewOnly) {
        button.addEventListener("click", function () {
          if (!theatre) queue.push({ type: "see", id: animal.id });
        });
      }
      return button;
    }
    if (!node) {
      button.className = "tile ground";
      button.textContent = "ground";
      button.disabled = true;
      return button;
    }
    var taken = (state.outerTaken || []).indexOf(node.id) !== -1;
    var dug = (state.outerDug || []).indexOf(key) !== -1;
    var digging = state.outerDigging === key;
    if (taken) {
      button.className = "tile taken";
      button.textContent = "taken";
      button.disabled = true;
    } else if (node.hidden && !dug && digging) {
      button.className = "tile digging";
      button.textContent = "digging";
    } else if (node.hidden && !dug) {
      button.className = "tile rock";
      button.textContent = "rock";
    } else {
      button.className = "tile node";
      button.textContent = node.name;
    }
    if (!viewOnly && !taken) {
      button.addEventListener("click", function () {
        if (!theatre) queue.push({ type: "outer", key: key });
      });
    }
    return button;
  }

  function finishDig(key) {
    if (live.dug.indexOf(key) !== -1) return;
    live.dug.push(key);
    var node = lootByKey[key];
    if (node) {
      if (live.carrying) {
        show("Hands full", "The tile is open. Socket what you carry, then the plugin stays in the dirt.");
        save();
        return;
      }
      live.carrying = { name: node.name, kind: node.kind, unlocks: node.unlocks, from: "cave" };
      show(node.name, node.kind + ". " + node.unlocks);
      say("dig");
    } else {
      show("Empty dirt", "No plugin in this tile.");
      say("dig");
    }
    save();
  }

  function startDig(key) {
    if (live.dug.indexOf(key) !== -1) return;
    if (busyDigging()) {
      if (live.digging !== key) queue.push({ type: "dig", key: key });
      return;
    }
    var node = lootByKey[key];
    if (node && live.carrying) {
      show("Hands full", "Socket the plugin you are carrying before you dig another.");
      return;
    }
    if ((live.fastRows || []).indexOf(Number(String(key).split("-")[0])) !== -1 && fastDigTicks() <= 1) {
      finishDig(key);
      return;
    }
    live.digging = key;
  }

  function takeOuter(node) {
    if (live.outerTaken.indexOf(node.id) !== -1) return;
    if (live.carrying) {
      show("Hands full", "Socket the plugin you are carrying before you take another.");
      return;
    }
    live.outerTaken.push(node.id);
    live.carrying = {
      name: node.name,
      kind: node.kind,
      unlocks: node.unlocks,
      from: "outer",
      row: node.row,
      id: node.id
    };
    show(node.name, node.kind + ". " + node.unlocks);
    save();
  }

  function finishOuterDig(key) {
    if (live.outerDug.indexOf(key) === -1) live.outerDug.push(key);
    var node = outerByKey[key];
    if (node && live.outerTaken.indexOf(node.id) === -1) {
      if (live.carrying) {
        show("Hands full", "The node is open. Socket what you carry, then take it.");
        save();
        return;
      }
      takeOuter(node);
      return;
    }
    save();
  }

  function startOuterDig(key) {
    if (live.outerDug.indexOf(key) !== -1) return;
    if (busyDigging()) {
      if (live.outerDigging !== key) queue.push({ type: "outer", key: key });
      return;
    }
    if (live.carrying) {
      show("Hands full", "Socket the plugin you are carrying before you dig another.");
      return;
    }
    live.outerDigging = key;
  }

  function applyOuter(key) {
    var node = outerByKey[key];
    if (!node) return;
    if (live.outerTaken.indexOf(node.id) !== -1) return;
    if (node.hidden && live.outerDug.indexOf(key) === -1) {
      startOuterDig(key);
      return;
    }
    takeOuter(node);
  }

  function grantHomeTools() {
    if (!live.carrying || live.carrying.from !== "outer") return false;
    if (typeof live.carrying.row !== "number") return false;
    if (live.fastRows.indexOf(live.carrying.row) !== -1) return false;
    live.fastRows.push(live.carrying.row);
    show("Unlock", "Brought home " + live.carrying.name + ". Unlocked 1-tick dig on row " + live.carrying.row + ".");
    say("unlock");
    return true;
  }

  function applyPlace(place) {
    if (place !== "cave" && place !== "outer") return;
    live.place = place;
    if (place === "cave") {
      if (!grantHomeTools()) {
        show("My Cave", "EXAMPLE DATA. Carry a node home and socket it.");
      }
    } else {
      show("Outer world", "EXAMPLE DATA. Labels only. No live call. Camera pick is not sealed. Wildlife can be seen. Combat rules are not written.");
    }
    save();
  }

  function applySocket(id) {
    var socket = null;
    live.sockets.forEach(function (item) {
      if (item.id === id) socket = item;
    });
    if (!socket) return;
    if (socket.state === "filled") {
      var chain = findChain(live);
      var body = socket.kind + ". " + socket.wakes;
      if (chain && chain.needs.indexOf(socket.name) !== -1) {
        body = body + " Part of " + chain.name + ". " + chain.wakes;
      }
      show(socket.name, body);
      return;
    }
    if (!live.carrying) {
      show("Desired", "Find this plugin in the outer world. Use Outside.");
      return;
    }
    socket.state = "filled";
    socket.name = live.carrying.name;
    socket.kind = live.carrying.kind;
    socket.wakes = live.carrying.unlocks;
    live.carrying = null;
    save();
    show(socket.name, socket.kind + ". " + socket.wakes);
    say("socket");
  }

  function applySee(id) {
    var animal = wildlifeById[id];
    if (!animal) return;
    if (live.wildlifeSeen.indexOf(id) === -1) live.wildlifeSeen.push(id);
    if (ensureFieldNotes(live)) {
      show("Unlock", "Scouted " + animal.name + ". Unlocked a Field Notes socket.");
      say("unlock");
    } else {
      show(animal.name, animal.species + ". " + animal.note);
    }
    say("scout");
    save();
  }

  function apply(action) {
    if (action.type === "dig") startDig(action.key);
    if (action.type === "socket") applySocket(action.id);
    if (action.type === "outer") applyOuter(action.key);
    if (action.type === "place") applyPlace(action.place);
    if (action.type === "see") applySee(action.id);
  }

  function tick() {
    if (theatre) return;
    live.tick += 1;
    if (live.digging) {
      var done = live.digging;
      live.digging = null;
      finishDig(done);
    }
    if (live.outerDigging) {
      var outerDone = live.outerDigging;
      live.outerDigging = null;
      finishOuterDig(outerDone);
    }
    var batch = queue.splice(0, queue.length);
    batch.forEach(apply);
    record();
    if (!theatre) draw(live, false);
  }

  function startClock() {
    if (timer) return;
    timer = setInterval(tick, TICK_MS);
  }

  function stopClock() {
    clearInterval(timer);
    timer = null;
  }

  theatreButton.addEventListener("click", function () {
    if (theatre || history.length === 0) return;
    theatre = true;
    stopClock();
    theatreBar.hidden = false;
    resumeButton.hidden = false;
    scrub.min = "0";
    scrub.max = String(history.length - 1);
    scrub.value = String(history.length - 1);
    draw(history[history.length - 1], true);
  });

  resumeButton.addEventListener("click", function () {
    theatre = false;
    theatreBar.hidden = true;
    resumeButton.hidden = true;
    draw(live, false);
    startClock();
  });

  scrub.addEventListener("input", function () {
    if (!theatre) return;
    var frame = history[Number(scrub.value)];
    if (!frame) return;
    draw(frame, true);
  });

  outsideButton.addEventListener("click", function () {
    if (theatre) return;
    window.location.href = "outer-world/index.html" + (window.CKW_CAVE_VISIT ? "?visit=" + encodeURIComponent(window.CKW_CAVE_VISIT) : "");
  });

  homeButton.addEventListener("click", function () {
    if (!theatre) queue.push({ type: "place", place: "cave" });
  });

  if (askForm) {
    askForm.addEventListener("submit", function (event) {
      event.preventDefault();
      if (theatre) return;
      answer(askInput ? askInput.value : "");
      if (askInput) askInput.value = "";
    });
  }

  reset.addEventListener("click", function () {
    localStorage.removeItem(KEY);
    queue = [];
    lastSaid = {};
    live = fresh();
    history = [];
    theatre = false;
    theatreBar.hidden = true;
    resumeButton.hidden = true;
    show("Cave reset", "EXAMPLE DATA. Back to 3 lit sockets, no dug tiles, no outer nodes taken, no wildlife seen, no Field Notes, no fast dig.");
    record();
    draw(live, false);
    startClock();
  });

  live = readSave() || fresh();
  /* Coming home from the top-down outer world uses the Home link, which loads this page
     fresh. applyPlace('cave') never runs on that path, so grant the brought-home tool here. */
  var homeToolBefore = copyState(live);
  var homeToolGranted = live.place !== "outer" && grantHomeTools();
  if (homeToolGranted) {
    history.push(homeToolBefore);
    save();
  }
  var notesBefore = copyState(live);
  var notesOpened = ensureFieldNotes(live);
  if (notesOpened) {
    history.push(notesBefore);
    show("Unlock", "Scouted wildlife outside. Unlocked a Field Notes socket.");
    say("unlock");
    save();
  } else if (!live.card) {
    show("My Cave", "EXAMPLE DATA. Clicks land on the next tick. A dig takes 2 ticks, or 1 tick on a row whose tool you brought home. Outside holds example nodes and wildlife. Combat rules are not written.");
  } else {
    renderCard(live.card);
  }
  record();
  draw(live, false);
  startClock();
})();
