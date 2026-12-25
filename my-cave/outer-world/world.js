(function () {
  var KEY = "tt_mycave_v2";
  var TICK_MS = 600;
  var MAX_HISTORY = 500;
  var world = JSON.parse(document.getElementById("world-sample").textContent);
  var map = document.getElementById("map");
  var tickLine = document.getElementById("tick");
  var carryingLine = document.getElementById("carrying");
  var bubble = document.getElementById("bubble");
  var theatreButton = document.getElementById("theatre");
  var resumeButton = document.getElementById("resume");
  var theatreBar = document.getElementById("theatre-bar");
  var scrub = document.getElementById("scrub");
  var resetButton = document.getElementById("reset");
  var water = {};
  var rock = {};
  var items = {};
  var wildlife = {};
  var save;
  var history = [];
  var queue = [];
  var timer = null;
  var theatre = false;

  world.water.forEach(function (tile) { water[tile.x + "-" + tile.y] = true; });
  world.rock.forEach(function (tile) { rock[tile.x + "-" + tile.y] = true; });
  world.items.forEach(function (item) { items[item.x + "-" + item.y] = item; });
  world.wildlife.forEach(function (animal) { wildlife[animal.x + "-" + animal.y] = animal; });

  function blankSave() {
    return {
      tick: 0,
      dug: [],
      digging: null,
      carrying: null,
      sockets: [],
      place: "outer",
      outerTaken: [],
      outerDug: [],
      outerDigging: null,
      wildlifeSeen: [],
      fastRows: [],
      outerMap: null
    };
  }

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return blankSave();
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return blankSave();
      parsed.outerTaken = parsed.outerTaken || [];
      parsed.wildlifeSeen = parsed.wildlifeSeen || [];
      parsed.carrying = parsed.carrying || null;
      return parsed;
    } catch (err) {
      return blankSave();
    }
  }

  function ensureMap() {
    if (!save.outerMap) {
      save.outerMap = {
        x: world.entrance.x,
        y: world.entrance.y,
        tick: 0,
        visited: [world.entrance.x + "-" + world.entrance.y]
      };
    }
    save.outerMap.visited = save.outerMap.visited || [];
  }

  function persist() {
    localStorage.setItem(KEY, JSON.stringify(save));
  }

  function key(x, y) { return x + "-" + y; }

  function blocked(x, y) {
    if (x < 0 || y < 0 || x >= world.width || y >= world.height) return true;
    return !!water[key(x, y)];
  }

  function nearWildlife() {
    var found = null;
    world.wildlife.forEach(function (animal) {
      var dx = Math.abs(animal.x - save.outerMap.x);
      var dy = Math.abs(animal.y - save.outerMap.y);
      if (dx + dy === 1) found = animal;
    });
    return found;
  }

  var OUTER_ROWS = { n1: 0, n2: 1, n3: 2 };
  function outerRowFor(item) {
    if (typeof item.row === "number") return item.row;
    if (Object.prototype.hasOwnProperty.call(OUTER_ROWS, item.id)) return OUTER_ROWS[item.id];
    return item.y;
  }

  function pickup() {
    var item = items[key(save.outerMap.x, save.outerMap.y)];
    if (!item) return;
    if (save.outerTaken.indexOf(item.id) !== -1) return;
    if (save.carrying) {
      save.outerMap.speech = "Hands full";
      return;
    }
    save.outerTaken.push(item.id);
    save.carrying = {
      name: item.name,
      kind: item.kind,
      unlocks: item.unlocks,
      from: "outer",
      /* The cave row this tool speeds up is the tool's own row (same ids as the cave's outer nodes),
         not the top-down map's y coordinate. */
      row: outerRowFor(item),
      id: item.id
    };
    save.outerMap.speech = "Picked up " + item.name;
  }

  function scout() {
    var animal = nearWildlife();
    if (!animal) return;
    if (save.wildlifeSeen.indexOf(animal.id) === -1) save.wildlifeSeen.push(animal.id);
    save.outerMap.speech = "Scouted " + animal.name + ". No fight.";
  }

  function visit() {
    var here = key(save.outerMap.x, save.outerMap.y);
    if (save.outerMap.visited.indexOf(here) === -1) save.outerMap.visited.push(here);
  }

  function visible(x, y, frame) {
    var dx = Math.abs(x - frame.x);
    var dy = Math.abs(y - frame.y);
    if (Math.max(dx, dy) <= 3) return true;
    return frame.visited.indexOf(key(x, y)) !== -1;
  }

  function draw(frame, viewOnly) {
    tickLine.textContent = viewOnly ? "Tick " + frame.tick + "  Theatre" : "Tick " + save.outerMap.tick;
    carryingLine.textContent = save.carrying ? "Carrying: " + save.carrying.name : "Carrying: nothing";
    bubble.textContent = frame.speech || "";
    map.innerHTML = "";
    var y;
    var x;
    for (y = 0; y < world.height; y += 1) {
      for (x = 0; x < world.width; x += 1) {
        var cell = document.createElement("div");
        cell.className = "cell";
        if (rock[key(x, y)]) cell.className += " rock";
        if (water[key(x, y)]) cell.className += " water";
        if (x === world.entrance.x && y === world.entrance.y) cell.className += " entrance";
        if (!visible(x, y, frame)) cell.className += " fog";
        if (frame.x === x && frame.y === y && visible(x, y, frame)) {
          var player = document.createElement("span");
          player.className = "player";
          var ghost = document.createElement("span");
          ghost.className = "ghost";
          cell.appendChild(player);
          cell.appendChild(ghost);
        }
        map.appendChild(cell);
      }
    }
  }

  function snapshot() {
    return {
      x: save.outerMap.x,
      y: save.outerMap.y,
      tick: save.outerMap.tick,
      visited: save.outerMap.visited.slice(),
      speech: save.outerMap.speech || ""
    };
  }

  function record() {
    history.push(snapshot());
    if (history.length > MAX_HISTORY) history.shift();
  }

  function move(dx, dy) {
    var nx = save.outerMap.x + dx;
    var ny = save.outerMap.y + dy;
    if (blocked(nx, ny)) {
      save.outerMap.speech = "Water blocks";
      return;
    }
    save.outerMap.x = nx;
    save.outerMap.y = ny;
    visit();
    pickup();
    scout();
  }

  function tick() {
    if (theatre) return;
    save.outerMap.tick += 1;
    var step = queue.shift();
    if (step) move(step.dx, step.dy);
    else save.outerMap.speech = "";
    persist();
    record();
    if (!theatre) draw(snapshot(), false);
  }

  function startClock() {
    if (timer) return;
    timer = setInterval(tick, TICK_MS);
  }

  function stopClock() {
    clearInterval(timer);
    timer = null;
  }

  function queueMove(dx, dy) {
    if (theatre) return;
    if (queue.length > 2) return;
    queue.push({ dx: dx, dy: dy });
  }

  document.addEventListener("keydown", function (event) {
    if (event.repeat) return;
    var keyName = event.key.toLowerCase();
    var step = null;
    if (event.key === "ArrowUp" || keyName === "w") step = { dx: 0, dy: -1 };
    if (event.key === "ArrowDown" || keyName === "s") step = { dx: 0, dy: 1 };
    if (event.key === "ArrowLeft" || keyName === "a") step = { dx: -1, dy: 0 };
    if (event.key === "ArrowRight" || keyName === "d") step = { dx: 1, dy: 0 };
    if (!step) return;
    event.preventDefault();
    queueMove(step.dx, step.dy);
  });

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
    draw(snapshot(), false);
    startClock();
  });

  scrub.addEventListener("input", function () {
    if (!theatre) return;
    var frame = history[Number(scrub.value)];
    if (!frame) return;
    draw(frame, true);
  });

  resetButton.addEventListener("click", function () {
    localStorage.removeItem(KEY);
    queue = [];
    save = blankSave();
    ensureMap();
    history = [];
    theatre = false;
    theatreBar.hidden = true;
    resumeButton.hidden = true;
    record();
    draw(snapshot(), false);
    startClock();
  });

  save = load();
  ensureMap();
  visit();
  persist();
  record();
  draw(snapshot(), false);
  startClock();
})();
