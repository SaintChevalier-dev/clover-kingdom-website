/* ESSENCE RULES: every number that decides how much Essence an action is worth lives in this one file.
   Saint Chevalier's rules (2026-12-13): everyone earns at the same rate, measured by real contribution; grinding one subject without
   building, creating, partying or automating earns less and less, while specialists who keep producing are not capped;
   no farming, scamming or cheating; Guests keep nothing; bought boosts never count toward Family rank (no boosts exist yet).
   APPROVED: Saint Chevalier accepted these defaults on 2026-12-13 at 9:00 PM CT ("lets finish everything"). Change them here and nowhere else.
   This file is copied byte for byte to /base/essence-config.js (a test fails if the two differ), so the Guest preview on the
   page uses the very same numbers as the server. The server is the only place Essence is ever decided for a Member. */
export const ESSENCE_CONFIG = Object.freeze({
  version: "essence-rules-2026-12-13-v1",
  /* Essence is kept in hundredths so a decayed question can be worth a fraction. The page shows whole Essence (floor). */
  unit: 100,
  /* A real question: 4+ words, 20+ characters, at least 3 different words, mostly letters, not one word repeated over and over. */
  ask: { value: 100, minChars: 20, minWords: 4, minDistinct: 3, minContent: 2, maxRepeatShare: 0.5, maxWordLen: 30, lookChars: 600 },
  /* A teach-back: the visitor teaches Sage something in their own words. Worth double, a few a day. */
  teach: { value: 200, minChars: 60, minWords: 12, perDay: 5 },
  /* Exploring a new area of the Kingdom: once per area per account, ever. */
  explore: { value: 100, areas: ["table", "research", "web", "intel", "door", "study"] },
  /* Server-side brakes. */
  dailyCap: 4000,                 /* 40 Essence a day from talking and exploring (UTC day) */
  minGapMs: 8000,                 /* at least 8 seconds between two paid questions */
  burst: { windowMs: 600000, max: 8 }, /* at most 8 paid questions in any 10 minutes */
  /* Repeats: two questions share this much of their content words (0 to 1) or more and the second earns nothing. */
  nearDuplicate: 0.6,
  /* Diminishing returns on one subject in one day. After "after" paid questions on the same subject, each is worth pct percent.
     Lifted for the day once the Member has produced something that day (a saved Round Table scroll with 3+ turns, or a finished quest). */
  topicDecay: [{ after: 5, pct: 50 }, { after: 8, pct: 25 }, { after: 12, pct: 10 }],
  producedLiftsDecay: true,
  /* Memory the server keeps per Member to enforce the above (hashes only, never the words they typed). */
  remember: { sketches: 30, sketchSize: 12, ids: 40 },
  /* Subjects (words only decide the bucket; nothing is stored but the bucket's count for the day). */
  topics: [
    ["membership", "\\b(?:member\\w*|join\\w*|price\\w*|pay\\w*|checkout|subscription|billing|cancel\\w*|refund\\w*|trial|coupon)\\b"],
    ["essence", "\\b(?:essence|ess|points|vessel|earn\\w*|rank\\w*|family)\\b"],
    ["archetypes", "\\b(?:archetypes?|si|seats?|sage|healer|knight|wizard|painter|bots?|valhalla)\\b"],
    ["kingdom", "\\b(?:kingdom|webverse|discord|guests?|round table|scrolls?|quests?|calendar|guild)\\b"],
    ["tek", "\\b(?:tek|stacks?|build\\w*|code|apps?|cloudflare|workers?|tools?|models?|agents?|prompts?|automat\\w*)\\b"]
  ]
});
