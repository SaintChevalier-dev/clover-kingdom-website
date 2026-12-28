(function () {
  var KEY = "tt_mycave_v2";
  var TICK_MS = 600;
  var COLS = 6;
  var ROWS = 3;
  var notes = JSON.parse(document.getElementById("companion-sample").textContent);
  var tick = 0;
  var lastSaid = -100;
  var speakCount = 0;
  var queue = null;
  var yaw = 0.2;
  var pitch = 0.2;
  var dragging = false;
  var lastX = 0;
  var lastY = 0;
  var blocks = {};
  var save = load();
  var view = document.getElementById("view");
  var tickLine = document.getElementById("tick");
  var bubble = document.getElementById("bubble");
  var renderer = new THREE.WebGLRenderer({ antialias: true });
  var scene = new THREE.Scene();
  var camera = new THREE.PerspectiveCamera(60, 1, 0.1, 80);
  var goal = new THREE.Vector3(0, 0.55, 3.2);
  var player = new THREE.Mesh(
    new THREE.BoxGeometry(0.5, 1.1, 0.4),
    new THREE.MeshStandardMaterial({ color: 0xd7c3a4 })
  );
  var ghost = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.22, 0),
    new THREE.MeshStandardMaterial({ color: 0xdcecff, emissive: 0x88aaff, emissiveIntensity: 0.8 })
  );
  var clock = new THREE.Clock();
  var raycaster = new THREE.Raycaster();
  var pointer = new THREE.Vector2();

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return { dug: [] };
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return { dug: [] };
      parsed.dug = parsed.dug || [];
      return parsed;
    } catch (err) {
      return { dug: [] };
    }
  }

  function persist() {
    var current = load();
    current.dug = (save.dug || []).slice();
    localStorage.setItem(KEY, JSON.stringify(current));
    save = current;
  }

  function dugHas(key) {
    return (save.dug || []).indexOf(key) !== -1;
  }

  function lineFor(eventName) {
    var found = null;
    (notes.lines || []).forEach(function (item) {
      if (item.event === eventName) found = item;
    });
    return found;
  }

  scene.background = new THREE.Color(0x140e0a);
  scene.fog = new THREE.Fog(0x140e0a, 10, 28);
  scene.add(new THREE.AmbientLight(0x6a5340, 0.7));
  var lamp = new THREE.DirectionalLight(0xffd2a0, 1.3);
  lamp.position.set(4, 8, 6);
  scene.add(lamp);
  player.position.copy(goal);
  scene.add(player);
  scene.add(ghost);
  var row;
  var col;
  for (row = 0; row < ROWS; row += 1) {
    for (col = 0; col < COLS; col += 1) {
      var id = row + "-" + col;
      if (dugHas(id)) continue;
      var mesh = new THREE.Mesh(
        new THREE.BoxGeometry(1.05, 1.05, 1.05),
        new THREE.MeshStandardMaterial({ color: row === 0 ? 0x6a5340 : 0x3b342c })
      );
      mesh.position.set((col - 2.5) * 1.2, (1 - row) * 1.2, -row * 0.55);
      mesh.userData.key = id;
      scene.add(mesh);
      blocks[id] = mesh;
    }
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  view.appendChild(renderer.domElement);

  function resize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  }
  window.addEventListener("resize", resize);
  resize();

  function speak(eventName) {
    if (tick - lastSaid < 20) return;
    var line = lineFor(eventName);
    if (!line) return;
    lastSaid = tick;
    speakCount += 1;
    bubble.textContent = line.text;
    document.body.dataset.speaks = String(speakCount);
  }

  function dig(key) {
    var mesh = blocks[key];
    if (!mesh || dugHas(key)) return;
    save.dug.push(key);
    goal.set(mesh.position.x, 0.55, mesh.position.z + 1.6);
    scene.remove(mesh);
    delete blocks[key];
    persist();
    speak("dig");
  }

  function tickOnce() {
    tick += 1;
    tickLine.textContent = "Tick " + tick;
    if (queue) {
      var next = queue;
      queue = null;
      dig(next);
    }
  }

  function onPick(event) {
    if (event.type === "pointerdown") {
      dragging = true;
      lastX = event.clientX;
      lastY = event.clientY;
    }
    pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
    pointer.y = -(event.clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    var hits = raycaster.intersectObjects(Object.keys(blocks).map(function (id) { return blocks[id]; }));
    if (hits[0] && hits[0].object.userData.key) queue = hits[0].object.userData.key;
  }

  renderer.domElement.addEventListener("pointerdown", onPick);
  renderer.domElement.addEventListener("click", onPick);
  window.addEventListener("pointerup", function () { dragging = false; });
  window.addEventListener("pointermove", function (event) {
    if (!dragging) return;
    yaw -= (event.clientX - lastX) * 0.005;
    pitch = Math.max(-0.2, Math.min(0.6, pitch - (event.clientY - lastY) * 0.003));
    lastX = event.clientX;
    lastY = event.clientY;
  });

  document.getElementById("dig").addEventListener("click", function () {
    var ids = Object.keys(blocks);
    if (ids.length) queue = ids[0];
  });

  setInterval(tickOnce, TICK_MS);

  function frame() {
    var t = clock.getElapsedTime();
    player.position.lerp(goal, 0.08);
    var behind = new THREE.Vector3(
      player.position.x - Math.sin(yaw) * 3.4,
      player.position.y + 1.7 + pitch,
      player.position.z + Math.cos(yaw) * 3.4
    );
    camera.position.lerp(behind, 0.08);
    camera.lookAt(player.position.x, player.position.y + 0.8, player.position.z - 1.2);
    ghost.position.set(
      player.position.x + 0.7,
      player.position.y + 1.2 + Math.sin(t * 2) * 0.12,
      player.position.z - 0.15
    );
    document.body.dataset.playerX = player.position.x.toFixed(3);
    document.body.dataset.ghostX = ghost.position.x.toFixed(3);
    document.body.dataset.camZ = camera.position.z.toFixed(3);
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }
  frame();
})();
