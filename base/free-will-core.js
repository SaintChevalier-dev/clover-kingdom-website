/* Sage may speak on a homeroom trigger, or stay silent. The choice is local to this tab.
   Even counts speak. Odd counts stay silent. Nothing is stored. */

export const LINES = Object.freeze({
  "universe-click": "The UNIVERSE is open. Kingdom intel comes first, then the search, and only in this session.",
  "universe-search": "I noticed that search. It stays in this session.",
  "item": "That site is outside the Kingdom. The choice from here is yours.",
  "purchase": "I can research this with you. I stop before Pay."
});

export function choose(trigger, seen) {
  const prior = seen && typeof seen === "object" ? (seen[trigger] || 0) : 0;
  const n = prior >>> 0;
  const known = Object.prototype.hasOwnProperty.call(LINES, trigger);
  const speak = known && n % 2 === 0;
  return { speak, line: speak ? LINES[trigger] : null, seen: n + 1 };
}
