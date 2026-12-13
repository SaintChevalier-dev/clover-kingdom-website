/* Appends one sanitized { id, target: "github", title, ts } entry per new commit on main to base/assets/intel-feed.json.
   Run by .github/workflows/intel-feed.yml. Reads the commit range from `git log --reverse <BEFORE>..<AFTER>` (or the last commit when BEFORE is
   all zeros, e.g. the first push). Skips: its own feed commits, [skip ci] commits, commits made by a bot. Never commits: prints whether anything changed. */
import { execFileSync } from "node:child_process";
import fs from "node:fs";

const FEED = "base/assets/intel-feed.json";
const CAP = 50;
const BOT = /github-actions\[bot\]|\[bot\]$/i;
/* security-fix titles stay out of the public feed (Knight review 2026-12-13) */
export const SECURITY_TITLE = /\[security\]|\bKnight (?:amber|ambers|attack|[A-Z]\d|:)|\bKnight's\b|revocation|revoke|attack|ban follows|\bexploit|\bvuln/i;
const FEED_MARK = /\[intel-feed\]|\[skip ci\]|\[ci skip\]|\[skip actions\]|\[actions skip\]/i;

/* same rules as base/sage-intel.js sanitize() (the browser cleans again anyway) */
export function sanitize(raw) {
  let t = String(raw == null ? "" : raw).split(/\r?\n/)[0];
  t = t.replace(/https?:\/\/\S+/gi, " ");
  t = t.replace(/\b[A-Za-z]:[\\/][^\s"']*/g, " ");
  t = t.replace(/(^|\s)(~|\.{1,2})?\/(?:[\w.\-]+\/)+[\w.\-]*/g, " ");
  t = t.replace(/\\\\[^\s]+/g, " ");
  t = t.replace(/[\w.+\-]+@[\w\-]+(?:\.[\w\-]+)+/g, " ");
  t = t.replace(/\b(?:[A-Fa-f0-9]{24,}|[A-Za-z0-9_\-]{28,})\b/g, " ");
  t = t.replace(/(?:co-authored-by|signed-off-by)\s*:.*/i, " ");
  t = t.replace(/[^\w .,:;!?'"()&+#\/\-]/g, " ");
  t = t.replace(/\s+/g, " ").trim();
  t = t.replace(/\s+(for|by|of|to|in|with|from|at|on|and)$/i, "");
  if (t.length > 56) t = t.slice(0, 55).replace(/\s+\S*$/, "") + "…";
  return t;
}

function git(...args) { return execFileSync("git", args, { encoding: "utf8" }); }

function commitsInRange(before, after) {
  if (before && !/^0+$/.test(before)) { try { git("cat-file", "-e", before + "^{commit}"); } catch (e) { before = ""; } } /* force-pushed or unknown before: use the last commit */
  const zero = !before || /^0+$/.test(before);
  const out = zero ? git("log", "-1", "--format=%H%x1f%an%x1f%aI%x1f%s%x1e", after) : git("log", "--reverse", "--no-merges", "--format=%H%x1f%an%x1f%aI%x1f%s%x1e", `${before}..${after}`);
  return out.split("\x1e").map((s) => s.trim()).filter(Boolean).map((r) => { const [sha, author, ts, subject] = r.split("\x1f"); return { sha, author, ts, subject }; });
}

function main() {
  const before = process.env.BEFORE || "", after = process.env.AFTER || "HEAD";
  const feed = JSON.parse(fs.readFileSync(FEED, "utf8"));
  if (!Array.isArray(feed.entries)) feed.entries = [];
  const have = new Set(feed.entries.map((e) => e && e.id));
  let added = 0;
  for (const c of commitsInRange(before, after)) {
    if (FEED_MARK.test(c.subject || "")) continue;      /* its own feed commits and [skip ci] */
    if (BOT.test(c.author || "")) continue;
    if (SECURITY_TITLE.test(c.subject || "")) continue; /* never publish security-fix titles */              /* bots, including github-actions[bot] */
    const title = sanitize(c.subject);
    if (!title) continue;
    const id = "commit-" + c.sha.slice(0, 12);
    if (have.has(id)) continue;
    feed.entries.push({ id, target: "github", title, ts: c.ts });
    have.add(id); added++;
  }
  if (added) {
    feed.entries = feed.entries.slice(-CAP);
    fs.writeFileSync(FEED, JSON.stringify(feed, null, 2) + "\n");
  }
  console.log(`added=${added} total=${feed.entries.length}`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `added=${added}\n`);

}
const isMain = process.argv[1] && import.meta.url === new URL("file://" + process.argv[1]).href;
if (isMain) main();
