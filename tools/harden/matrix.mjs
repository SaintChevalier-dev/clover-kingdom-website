#!/usr/bin/env node
// HARDEN matrix runner (2026-12-23). Runs the site and login-worker suites with the TAP reporter, then checks
// every matrix row against the passing test names. Fails closed: any failing test, or an automated row with no
// passing evidence, exits 1. Hand rows are printed as OPEN. Usage: node tools/harden/matrix.mjs [repoRoot]
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const root = process.argv[2] || join(here, "..", "..");
const matrix = JSON.parse(readFileSync(join(here, "matrix.json"), "utf8"));
function suite(cwd) {
  const files = readdirSync(join(cwd, "test")).filter((f) => f.endsWith(".test.js")).map((f) => join("test", f));
  const r = spawnSync(process.execPath, ["--test", "--test-reporter=tap", ...files], { cwd, encoding: "utf8", maxBuffer: 64 << 20 });
  const out = [];
  for (const line of (r.stdout || "").split("\n")) {
    const m = line.match(/^\s*(not ok|ok) \d+ - (.*?)(\s+#\s*(SKIP|TODO).*)?$/);
    if (m && !/^\s{4,}/.test(line)) out.push({ ok: m[1] === "ok" && !m[3], name: m[2] });
  }
  return out;
}
const tests = [...suite(root), ...suite(join(root, "workers", "ckw-auth"))];
const failing = tests.filter((t) => !t.ok);
let bad = failing.length > 0;
console.log("HARDEN matrix " + matrix.version + ": " + tests.length + " tests, " + (tests.length - failing.length) + " pass, " + failing.length + " fail");
for (const t of failing) console.log("FAIL test: " + t.name);
for (const row of matrix.rows) {
  if (row.hand) { console.log("OPEN  " + row.id + " (hand): " + row.hand); continue; }
  const res = row.evidence.map((e) => new RegExp(e, "i"));
  const hits = tests.filter((t) => res.some((re) => re.test(t.name)));
  const pass = hits.filter((t) => t.ok).length, fail = hits.length - pass;
  if (fail > 0 || pass === 0) { bad = true; console.log("FAIL  " + row.id + ": " + (pass === 0 ? "no passing evidence" : fail + " matching test(s) failing")); }
  else console.log("PASS  " + row.id + ": " + pass + " passing test(s)");
}
console.log(bad ? "HARDEN matrix: FAIL (fail closed)" : "HARDEN matrix: PASS");
process.exit(bad ? 1 : 0);
