/**
 * Unit: the SessionStart hook never rewrites package-lock.json (owner, 2026-12-07: "yes to both").
 *
 * Its root `npm install` must pass --no-save. Without it, an npm that writes lockfiles differently
 * (10.9.9 drops the `libc` fields) rewrites package-lock.json in every cloud session: the tree
 * starts dirty and the Stop hook asks the session to commit it. The docs/ install already passes
 * --no-save for the same reason.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..');

test('every npm install the SessionStart hook runs passes --no-save', () => {
  const lines = fs
    .readFileSync(path.join(ROOT, '.claude', 'hooks', 'session-start.sh'), 'utf8')
    .split('\n')
    // A command line runs npm install; a quoted label such as cant_build "'npm install'" does not.
    .filter((l) => !/^\s*#/.test(l) && /\bnpm install\s+-/.test(l));
  assert.ok(lines.length >= 2, 'it installs the root and docs/');
  for (const l of lines) assert.match(l, /--no-save/, `this install can rewrite a lockfile: ${l.trim()}`);
});
