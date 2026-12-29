'use strict';
// HARDEN boundary assertions (2026-12-23). Defensive only: these read our own files and assert the secure
// behavior stays in place. No payloads, no network, no member data.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const RAW_STRIPE = /(buy|checkout)\.stripe\.com/i;

test('harden: Sage reply text files carry no raw Stripe link', () => {
  const files = fs.readdirSync(path.join(ROOT, 'base')).filter((f) => /^sage-.*\.js$/.test(f)).map((f) => 'base/' + f);
  if (fs.existsSync(path.join(ROOT, 'sage'))) {
    for (const f of fs.readdirSync(path.join(ROOT, 'sage'))) if (/\.(js|html)$/.test(f)) files.push('sage/' + f);
  }
  assert.ok(files.length > 5, 'expected Sage text files to scan');
  const hits = files.filter((f) => RAW_STRIPE.test(read(f)));
  assert.deepEqual(hits, [], 'raw Stripe link found in Sage text: ' + hits.join(', '));
});

test('harden: auth worker serves only its custom domain (no workers.dev door)', () => {
  const t = read('workers/ckw-auth/wrangler.toml');
  assert.match(t, /^workers_dev\s*=\s*false\s*$/m);
  const routes = t.match(/^routes\s*=\s*\[(.*)\]\s*$/m);
  assert.ok(routes, 'routes line present');
  assert.equal((routes[1].match(/pattern/g) || []).length, 1, 'exactly one route');
  assert.match(routes[1], /pattern\s*=\s*"auth\.cloverkingdom\.net",\s*custom_domain\s*=\s*true/);
  assert.match(t, /^SITE_ORIGIN\s*=\s*"https:\/\/cloverkingdom\.net"\s*$/m);
  assert.match(t, /^AUTH_ORIGIN\s*=\s*"https:\/\/auth\.cloverkingdom\.net"\s*$/m);
});

test('harden: paid login gate stays on and the auth limiter binding is configured', () => {
  const t = read('workers/ckw-auth/wrangler.toml');
  assert.match(t, /^PAID_LOGIN_GATE\s*=\s*"on"\s*$/m);
  assert.match(t, /name\s*=\s*"AUTH_LIMITER"/);
  const lim = t.match(/limit\s*=\s*(\d+)/);
  assert.ok(lim && Number(lim[1]) > 0 && Number(lim[1]) <= 60, 'limiter has a positive, bounded limit');
});

test('harden: no secret-named value sits in wrangler [vars] (secrets stay Worker secrets)', () => {
  const t = read('workers/ckw-auth/wrangler.toml');
  const vars = (t.split(/^\[vars\]\s*$/m)[1] || '').split(/^\[/m)[0];
  const names = [...vars.matchAll(/^([A-Z][A-Z0-9_]*)\s*=/gm)].map((m) => m[1]);
  assert.ok(names.length > 0);
  const bad = names.filter((n) => /SECRET|TOKEN|PASSWORD|API_KEY|PRIVATE/.test(n));
  assert.deepEqual(bad, []);
  assert.doesNotMatch(t, /\b(sk|rk)_(live|test)_[A-Za-z0-9]{8,}|whsec_[A-Za-z0-9]{8,}/);
});

test('harden: every GitHub workflow pins actions by full commit SHA and declares permissions', () => {
  const dir = path.join(ROOT, '.github', 'workflows');
  const files = fs.readdirSync(dir).filter((f) => /\.ya?ml$/.test(f));
  assert.ok(files.length > 0);
  for (const f of files) {
    const y = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.match(y, /^permissions:/m, f + ' declares permissions');
    for (const m of y.matchAll(/uses:\s*([^\s#]+)/g)) {
      if (m[1].startsWith('./')) continue;
      assert.match(m[1], /@[0-9a-f]{40}$/, f + ' pins ' + m[1] + ' by SHA');
    }
  }
});
