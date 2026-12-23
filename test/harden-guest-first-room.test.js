'use strict';
// HARDEN 2026-12-23: a Guest never leaves the first Webverse room. Defensive assertion only: runs base/guest-stay.js in a
// sandbox with stand-in login answers (no network, no member data) and checks where the visitor ends up.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'base', 'guest-stay.js');

function run(answer, search) {
  return new Promise((resolve) => {
    const seen = { replaced: null, cleared: false };
    const fetch = () => answer === 'down' ? Promise.reject(new Error('down')) : Promise.resolve({ json: () => Promise.resolve(answer) });
    const ctx = {
      fetch,
      location: { search: search || '', replace: (u) => { seen.replaced = u; } },
      document: { documentElement: { removeAttribute: () => { seen.cleared = true; } } },
    };
    vm.runInNewContext(fs.readFileSync(SRC, 'utf8'), ctx);
    setTimeout(() => resolve(seen), 20);
  });
}

test('harden: Guest stays in the first room (guest-stay sends Guests, unpaid logins and a down login service back to /)', async () => {
  assert.ok(fs.existsSync(SRC), 'base/guest-stay.js must exist');
  assert.equal((await run(null)).replaced, '/');
  assert.equal((await run({ signedIn: false })).replaced, '/');
  assert.equal((await run({ signedIn: true, membershipPaid: false })).replaced, '/');
  assert.equal((await run('down')).replaced, '/');
  assert.equal((await run(null, '?next=/owner/')).replaced, '/', 'a non-billing query string is dropped');
  const paid = await run({ signedIn: true, membershipPaid: true });
  assert.equal(paid.replaced, null); assert.equal(paid.cleared, true);
});

test('harden: every page past the first room loads guest-stay', () => {
  const pages = ['seats', 'offers', 'terms', 'sage', 'privacy', 'look', 'essence', 'owner/penalties', 'owner/insights', 'owner/catalogue', 'tek-tribe/party-painting'];
  const missing = pages.filter((p) => fs.existsSync(path.join(ROOT, p, 'index.html')) && !/guest-stay\.js/.test(fs.readFileSync(path.join(ROOT, p, 'index.html'), 'utf8')));
  assert.deepEqual(missing, []);
});
