/* Homeroom disk shelves (GCKI 2026-12-15): one shelf holds C and D together, the other is E.
   A percentage is accepted only from a live Paragon volume reading: source "paragon-volume" plus totalBytes and usedBytes.
   This module never reads the local filesystem. A sandbox df, a bare percent, or no source at all stays unavailable.
   Recorded status (delta/E_DISK_CAPACITY_STATUS_2026-12-15.md): the kingdom volumes were not mounted on the seat that checked. */

export const HOMEROOM_SHELVES = Object.freeze([
  Object.freeze({ id: "cd", disks: Object.freeze(["C", "D"]) }),
  Object.freeze({ id: "e", disks: Object.freeze(["E"]) }),
]);

export const DISK_LETTERS = Object.freeze(["C", "D", "E"]);
export const UNAVAILABLE_REASON = "paragon_volume_not_readable";
const LIVE_SOURCE = "paragon-volume";

/* Shelving still addresses a disk letter. C and D share the first case. */
export function shelfCaseId(target) {
  const t = String(target || "").toLowerCase();
  if (t === "c" || t === "d" || t === "cd") return "cd";
  if (t === "e") return "e";
  return t;
}

export function unavailableDisk(letter) {
  return { disk: letter, available: false, reason: UNAVAILABLE_REASON, percent: null, usedBytes: null, totalBytes: null, source: null };
}

export function unavailableCapacity() {
  const disks = {};
  for (const letter of DISK_LETTERS) disks[letter] = unavailableDisk(letter);
  return { source: null, disks };
}

/* -> a reading, or null when the row is not a live C, D, or E volume. */
export function acceptVolume(raw) {
  if (!raw || typeof raw !== "object") return null;
  const disk = String(raw.disk || raw.volume || "").replace(/:$/, "").toUpperCase();
  if (!DISK_LETTERS.includes(disk)) return null;
  if (String(raw.source || "") !== LIVE_SOURCE) return null;
  if (raw.sandbox === true) return null;
  const total = Number(raw.totalBytes);
  const used = Number(raw.usedBytes);
  if (!Number.isFinite(total) || !Number.isFinite(used) || total <= 0 || used < 0 || used > total) return null;
  const percent = Math.round((used / total) * 1000) / 10;
  return { disk, available: true, reason: null, percent, usedBytes: used, totalBytes: total, source: LIVE_SOURCE };
}

/* Missing payload, or any volume that is not a live Paragon reading, stays unavailable. Percent is computed here. */
export function capacityFrom(payload) {
  const view = unavailableCapacity();
  const list = payload && Array.isArray(payload.volumes) ? payload.volumes : [];
  for (const row of list) {
    const ok = acceptVolume(row);
    if (ok) view.disks[ok.disk] = ok;
  }
  view.source = DISK_LETTERS.some((d) => view.disks[d].available) ? LIVE_SOURCE : null;
  return view;
}

export function barLabel(reading) {
  const disk = reading && DISK_LETTERS.includes(reading.disk) ? reading.disk : "?";
  if (!reading || reading.available !== true || typeof reading.percent !== "number" || !Number.isFinite(reading.percent)) return disk + " unavailable";
  const shown = Math.round(Math.max(0, Math.min(100, reading.percent)) * 10) / 10;
  return disk + " " + (Number.isInteger(shown) ? String(shown) : shown.toFixed(1)) + "%";
}
