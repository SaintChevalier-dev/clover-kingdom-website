/* Cave command room, pure logic (2026-12-16). No three.js, no DOM, no network.
   The homeroom reaches this room the way the other rooms are reached: Sage walks you, and the
   entry in the homeroom is a platform. base/cave-command.js draws the room and the panel.
   test/cave-command.test.js runs this file under node.

   This branch is the room and the seat panel only. Seats stay idle. Assign task stays disabled.
   Nothing here calls an agent, sends a task, or holds a key.

   Artist seat, later: these paths are empty on purpose. Do not download models or images for them.
   The room is primitives and canvas light until those files exist.
   base/assets/cave/rock-wall.glb
   base/assets/cave/monitor-wall.glb
   base/assets/cave/command-desk.glb
   base/assets/cave/workstation.glb
   base/assets/cave/si-seated.glb
   base/assets/cave/cable-run.glb
   base/assets/cave/entry-platform.glb
*/
export const ASSET_SLOTS = Object.freeze([
  "base/assets/cave/rock-wall.glb",
  "base/assets/cave/monitor-wall.glb",
  "base/assets/cave/command-desk.glb",
  "base/assets/cave/workstation.glb",
  "base/assets/cave/si-seated.glb",
  "base/assets/cave/cable-run.glb",
  "base/assets/cave/entry-platform.glb"
]);

export const ROOM_ID = "cave";
export const ROOM_NAME = "Cave command room";
/* far from the hall (origin) and from the Outside Realm (z = -3000), inside one scene */
export const CAVE_ORIGIN = Object.freeze({ x: 3000, y: 0, z: 0 });
/* walkable half-size of the cave floor, metres, local to CAVE_ORIGIN */
export const CAVE_HALF = Object.freeze({ x: 5.35, z: 4.05 });
/* wall angle of the homeroom platform (three.js cylinder: x = r sin th, z = r cos th).
   Sits in the free arc between the Universe portal (0.96) and the content shelf (about 1.72). */
export const HALL_ENTRY_TH = 1.47;

export const ROOM_LIST = Object.freeze([
  Object.freeze({ id: "hall", name: "Homeroom", entry: "hall" }),
  Object.freeze({ id: ROOM_ID, name: ROOM_NAME, entry: "platform" })
]);

function seat(id, seatName, screenText) {
  return Object.freeze({ id: id, seatName: seatName, status: "idle", screenText: screenText });
}

/* id, seat name, status, screen text. Status stays idle until a later branch connects an agent. */
export const WORKSTATIONS = Object.freeze([
  seat("seat-sage", "Sage", "idle"),
  seat("seat-knight", "Knight", "idle"),
  seat("seat-healer", "HEALER", "idle"),
  seat("seat-tek", "TEK", "idle")
]);

export function roomList() {
  return ROOM_LIST.map((r) => ({ id: r.id, name: r.name, entry: r.entry }));
}

export function roomFromRealm(realm) {
  return realm === "cave" || realm === "outside" ? realm : "hall";
}

export function workstationById(id) {
  return WORKSTATIONS.find((s) => s.id === id) || null;
}

/* What the seat panel shows. Text only. Assign task cannot be turned on from this scaffold. */
export function workstationPanel(seatRow) {
  if (!seatRow || typeof seatRow.id !== "string" || !seatRow.id) return null;
  const known = workstationById(seatRow.id);
  const seatName = String((known && known.seatName) || seatRow.seatName || seatRow.id).slice(0, 40);
  const screenText = String((known && known.screenText) || seatRow.screenText || "idle").slice(0, 80);
  return {
    id: known ? known.id : String(seatRow.id).slice(0, 40),
    seatName: seatName,
    status: "idle",
    screenText: screenText || "idle",
    assignLabel: "Assign task",
    assignDisabled: true,
    assignNote: "Not connected yet",
    connected: false
  };
}

export function clampCave(x, z, origin) {
  const o = origin || CAVE_ORIGIN;
  const lx = Math.max(-CAVE_HALF.x, Math.min(CAVE_HALF.x, x - o.x));
  const lz = Math.max(-CAVE_HALF.z, Math.min(CAVE_HALF.z, z - o.z));
  return [o.x + lx, o.z + lz];
}

export function hallEntryFoot(radius) {
  const r = typeof radius === "number" ? radius : 4.15;
  return { x: r * Math.sin(HALL_ENTRY_TH), z: r * Math.cos(HALL_ENTRY_TH) };
}

export function nearEntry(x, z, entry, reach) {
  if (!entry) return false;
  const dist = Math.hypot(x - entry.x, z - entry.z);
  return dist <= (reach == null ? 0.9 : reach);
}

const CAVE_RE = /\bcave command(?: room)?\b|\bthe cave\b|\bcommand room\b|\bcommand cent(?:er|re)\b/i;
const HALL_RE = /\bhomeroom\b|\bhome room\b|\bthe hall\b|\bback inside\b/i;
const GO_RE = /\b(take me|bring me|walk me|lead me|guide me|go(?: back)? to|head to|enter|step into|show me)\b/i;
const LIST_RE = /^(?:(?:please |sage |hey |ok |okay )?(?:show(?: me)? |list )?(?:the )?rooms\b|room list\b|what rooms\b|where can (?:we|i) go\b)/i;

function lastAt(q, re) {
  const g = new RegExp(re.source, "gi");
  let m, at = -1;
  while ((m = g.exec(q))) at = m.index;
  return at;
}

function listedRooms() {
  return roomList().map((r) => ({ id: r.id, name: r.name }));
}

/* Talking to Sage. via is always "sage". move is true only for homeroom <-> cave. */
export function sageTravel(current, text) {
  const q = String(text || "").replace(/\s+/g, " ").trim();
  const here = roomFromRealm(current);
  if (!q || q.length > 180) return null;
  const list = LIST_RE.test(q);
  const caveAt = lastAt(q, CAVE_RE);
  const hallAt = lastAt(q, HALL_RE);
  const exactCave = /^(?:please |sage )?(?:the )?(?:cave command room|the cave|cave)$/i.test(q);
  const exactHall = /^(?:please |sage )?(?:the )?(?:homeroom|home room|hall)$/i.test(q);
  const go = GO_RE.test(q);
  let target = null;
  if (caveAt >= 0 && hallAt >= 0) target = caveAt > hallAt ? "cave" : "hall";
  else if (caveAt >= 0) target = "cave";
  else if (hallAt >= 0) target = "hall";
  else if (exactCave) target = "cave";
  else if (exactHall) target = "hall";
  if (target && !(go || exactCave || exactHall)) target = null;
  if (!target && !list) return null;

  if (target === "cave") {
    if (here === "cave") {
      return { via: "sage", room: "cave", entry: "platform", move: false, list: false, held: "already_there", rooms: null, line: "You're already in the cave command room. The seats are idle, and Assign task is not connected yet." };
    }
    if (here !== "hall") {
      return { via: "sage", room: here, entry: "platform", move: false, list: false, held: "from_homeroom", rooms: null, line: "The cave command room opens from the platform in the homeroom. I'll walk you there once you're back in the homeroom." };
    }
    return { via: "sage", room: "cave", entry: "platform", move: true, list: false, held: "", rooms: null, line: "The platform in the homeroom is the way down. I'll take you to the cave command room." };
  }
  if (target === "hall") {
    if (here === "hall") {
      return { via: "sage", room: "hall", entry: "platform", move: false, list: false, held: "already_there", rooms: null, line: "You're already in the homeroom. The platform on the wall opens the cave command room." };
    }
    if (here !== "cave") {
      return { via: "sage", room: here, entry: "", move: false, list: false, held: "from_homeroom", rooms: null, line: "I can walk you back to the homeroom from the cave command room. The other rooms keep their own doors." };
    }
    return { via: "sage", room: "hall", entry: "platform", move: true, list: false, held: "", rooms: null, line: "Back to the homeroom." };
  }
  const names = ROOM_LIST.map((r) => r.name).join(", and ");
  return { via: "sage", room: here === "cave" ? "cave" : "hall", entry: "", move: false, list: true, held: "", rooms: listedRooms(), line: "Rooms I can walk with you: " + names + ". Say take me to the cave command room, or step on the platform in the homeroom." };
}
