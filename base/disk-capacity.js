/* Paragon bookshelf disk capacity (draft 2026-12-22, on top of main 4ac6915).
   Reuses the reading rules from open PR #14 (base/disk-capacity.js on cursor/webverse-homeroom-shelves-a08f, Dec 16):
   a percentage is accepted only from a live Paragon volume reading, i.e. source "paragon-volume" plus totalBytes and usedBytes.
   This module never reads a local filesystem. A sandbox df, a bare percent, or no source at all is not a reading.
   Dec 18 (GCKI delta/TEK_TRIBE_LOCAL_FIRST_FILE_MEMORY_SWARM_AND_COMPARISON_2026-12-18.md): live autodetect, no static values,
   no operator-supplied numbers. So the page only shows a percent that arrived in a feed file.
   Saint Chevalier 2026-12-24 3:03-3:04 AM CT: the shelf bars never hide and there is no 30-minute rule. Like a gas station sign, the bars
   stay at the last valid Paragon reading, however old, and change only when a newer valid reading arrives.
   Saint Chevalier 2026-12-22 10:10 AM CT: "the lower the better. and the higher it gets its bad". Colour runs green (low) through
   yellow and amber to red (near full); 80% used is the warning level (delta/E_DISK_CAPACITY_STATUS_2026-12-22.md) and is red. */

export const DISK_LETTERS = Object.freeze(["C", "D", "E"]);
export const UNAVAILABLE_REASON = "paragon_volume_not_readable";
export const LIVE_SOURCE = "paragon-volume";
/* The live feed: the auth Worker route that serves what Paragon last posted (draft 2026-12-22). It replaces the earlier
   draft's same-origin file /base/assets/paragon-disk-capacity.json, which is dropped. */
export const FEED_URL = "https://auth.cloverkingdom.net/api/paragon-capacity";
export const WARN_PERCENT = 80;

export function unavailableDisk(letter) {
  return { disk: letter, available: false, reason: UNAVAILABLE_REASON, percent: null, usedBytes: null, totalBytes: null, source: null };
}

export function unavailableCapacity() {
  const disks = {};
  for (const letter of DISK_LETTERS) disks[letter] = unavailableDisk(letter);
  return { source: null, disks };
}

/* Reading time of a row or payload, in ms, or null when there is none or it cannot be read. Age never decides whether a
   reading is shown (Dec 24 2026); the time is only used so an older reading cannot overwrite a newer one already showing. */
export function readingTime(row, payload) {
  const stamp = (row && row.readAt) || (payload && payload.readAt);
  if (stamp === undefined || stamp === null || stamp === "") return null;
  const t = typeof stamp === "number" ? stamp : Date.parse(String(stamp));
  return Number.isFinite(t) ? t : null;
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

/* Missing payload, or any volume that is not a live Paragon reading (source paragon-volume, valid bytes), stays unavailable.
   A reading's age does not matter: an old reading is still the last reading. Percent is computed here.
   Each accepted disk carries readAtMs (its reading time, or null). now is kept for callers and is not used. */
export function capacityFrom(payload, now = Date.now()) {
  const view = unavailableCapacity();
  const list = payload && Array.isArray(payload.volumes) ? payload.volumes : [];
  for (const row of list) {
    const ok = acceptVolume(row);
    if (ok) { ok.readAtMs = readingTime(row, payload); view.disks[ok.disk] = ok; }
  }
  view.source = DISK_LETTERS.some((d) => view.disks[d].available) ? LIVE_SOURCE : null;
  return view;
}

/* Gas station sign rule (Saint Chevalier 2026-12-24 3:04 AM CT): keep what is showing unless a newer valid reading arrives.
   For each disk: a valid incoming reading replaces the shown one, unless both carry times and the incoming one is older.
   A disk missing from the incoming payload (failed, empty, refused or partial re-read) keeps the reading already showing. */
export function mergeLastReading(prev, next) {
  const view = unavailableCapacity();
  for (const letter of DISK_LETTERS) {
    const p = prev && prev.disks ? prev.disks[letter] : null;
    const n = next && next.disks ? next.disks[letter] : null;
    const pOk = !!(p && p.available === true), nOk = !!(n && n.available === true);
    let pick = null;
    if (nOk && pOk) {
      const pt = typeof p.readAtMs === "number" ? p.readAtMs : null, nt = typeof n.readAtMs === "number" ? n.readAtMs : null;
      pick = pt !== null && nt !== null && nt < pt ? p : n;
    } else if (nOk) pick = n;
    else if (pOk) pick = p;
    if (pick) view.disks[letter] = pick;
  }
  view.source = DISK_LETTERS.some((d) => view.disks[d].available) ? LIVE_SOURCE : null;
  return view;
}

/* "57.9" or "58" (whole numbers drop the .0) */
export function percentText(percent) {
  const shown = Math.round(Math.max(0, Math.min(100, percent)) * 10) / 10;
  return Number.isInteger(shown) ? String(shown) : shown.toFixed(1);
}

/* Dec 23 2026 2:49 AM CT: the LEFT Paragon shelf stands for C and D combined ("C&D"), the RIGHT shelf is E on its own.
   Combined by capacity: (usedC + usedD) / (totalC + totalD). Shown only when both C and D have a live reading;
   otherwise the left tag stays the plain "C&D". The individual C, D and E readings stay in view.disks. */
export const CD_LABEL = "C&D";
export function combinedCD(view) {
  const c = view && view.disks && view.disks.C, d = view && view.disks && view.disks.D;
  if (!c || !d || c.available !== true || d.available !== true) return unavailableDisk(CD_LABEL);
  const used = c.usedBytes + d.usedBytes, total = c.totalBytes + d.totalBytes;
  if (!(total > 0)) return unavailableDisk(CD_LABEL);
  return { disk: CD_LABEL, available: true, reason: null, percent: Math.round((used / total) * 1000) / 10, usedBytes: used, totalBytes: total, source: LIVE_SOURCE };
}

/* Text on a Paragon disk tag: "D 57.9%" with a reading, just "D" without one (today's live look). */
export function tagLabel(letter, reading) {
  if (!reading || reading.available !== true || typeof reading.percent !== "number" || !Number.isFinite(reading.percent)) return String(letter);
  return String(letter) + " " + percentText(reading.percent) + "%";
}

/* Hue in degrees: 125 green at 0%, 60 yellow at 50%, 30 amber at 70%, 0 red from 80% up. */
export function usageHue(percent) {
  const p = Math.max(0, Math.min(100, percent));
  if (p >= WARN_PERCENT) return 0;
  if (p <= 50) return 125 - (125 - 60) * (p / 50);
  if (p <= 70) return 60 - (60 - 30) * ((p - 50) / 20);
  return 30 - 30 * ((p - 70) / 10);
}

export function usageLevel(percent) {
  if (percent >= WARN_PERCENT) return "bad";
  if (percent >= 50) return "watch";
  return "good";
}

/* Tag colours for a reading: a tinted brass-style plate (top, middle, bottom) and dark engraved text.
   Without a reading, null: the tag keeps its plain brass look. */
export function tagColors(reading) {
  if (!reading || reading.available !== true || typeof reading.percent !== "number" || !Number.isFinite(reading.percent)) return null;
  const h = usageHue(reading.percent).toFixed(1);
  return {
    level: usageLevel(reading.percent),
    top: "hsl(" + h + ", 62%, 62%)",
    mid: "hsl(" + h + ", 64%, 48%)",
    bottom: "hsl(" + h + ", 66%, 34%)",
    edge: "hsl(" + h + ", 70%, 78%)",
    text: "#140d04"
  };
}

/* Dec 23 2026 3:06 AM CT: the percentages leave the placards and move to bars on the shelves. The left (combined C and D)
   bookshelf tracks C and D separately: one bar for C, one for D. The right shelf has one bar for E. No combined percent.
   Fill length = percent used. Lower is better: hue 125 (green) at 0% slides evenly to 0 (red) at 100% (full). */
export const BAR_DISKS = Object.freeze({ d: ["C", "D"], e: ["E"] });
export function barHue(percent) {
  const p = Math.max(0, Math.min(100, percent));
  return 125 * (1 - p / 100);
}
export function barColor(percent) {
  return "hsl(" + barHue(percent).toFixed(1) + ", 78%, 46%)";
}
/* "C 70.5%" for one disk; null when that disk has no valid live reading yet (its bar has nothing to show). */
export function barText(letter, reading) {
  if (!reading || reading.available !== true || typeof reading.percent !== "number" || !Number.isFinite(reading.percent)) return null;
  return String(letter) + " " + percentText(reading.percent) + "%";
}
/* Bars for one Paragon case id ("d" or "e"): [{ disk, text, percent, color, fill }] */
export function barsFor(caseId, view) {
  const disks = BAR_DISKS[caseId] || [];
  const out = [];
  for (const disk of disks) {
    const reading = view && view.disks ? view.disks[disk] : null;
    const text = barText(disk, reading);
    if (text === null) continue;
    out.push({ disk, text, percent: reading.percent, color: barColor(reading.percent), fill: Math.max(0, Math.min(1, reading.percent / 100)) });
  }
  return out;
}
/* Placard text: letters only, never a percent. */
export function placardText(caseId, label) {
  return caseId === "d" ? "C & D" : String(label);
}
