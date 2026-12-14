/**
 * LICENSING.md names every package under the license its own package.json declares.
 *
 * LICENSING.md is the map readers get from the README, the FAQ and the release zip: which
 * `@laticent` package is Apache-2.0 and which is AGPL-3.0-only. Each package's `license` field is
 * the authority, and the map drifted from it: `@laticent/cartiglio` shipped as Apache-2.0 while the
 * map's Apache table left it out and said "14 libraries" (found 2026-12-14 checking the FAQ). This
 * test reads both, so a package added or relicensed without the map fails here.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const MAP = fs.readFileSync(path.join(ROOT, 'LICENSING.md'), 'utf8');

// Every package folder that holds a published-shape `@laticent` package.json.
function laticentPackages() {
  const out = [];
  for (const parent of ['packages', path.join('docs', 'src', 'lib')]) {
    const dir = path.join(ROOT, parent);
    for (const name of fs.readdirSync(dir)) {
      const file = path.join(dir, name, 'package.json');
      if (!fs.existsSync(file)) continue;
      const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (typeof pkg.name === 'string' && pkg.name.startsWith('@laticent/')) {
        out.push({ name: pkg.name, license: pkg.license, folder: `${path.posix.join(...parent.split(path.sep), name)}/` });
      }
    }
  }
  return out;
}

// The text of one `## ` section of the map, from its heading to the next.
function section(prefix) {
  const start = MAP.indexOf(`\n## ${prefix}`);
  assert.ok(start >= 0, `LICENSING.md has a "## ${prefix}" section`);
  const next = MAP.indexOf('\n## ', start + 1);
  return MAP.slice(start, next < 0 ? undefined : next);
}

const APACHE = section('Apache-2.0');
const AGPL = section('AGPL-3.0-only');
// The Apache table's rows: | `@laticent/x` | `folder/` |
const apacheRows = [...APACHE.matchAll(/^\|\s*`(@laticent\/[^`]+)`\s*\|\s*`([^`]+)`\s*\|/gm)].map((m) => ({ name: m[1], folder: m[2] }));

test('every Apache-2.0 package is a row of the Apache table, at its own folder', () => {
  const missing = laticentPackages()
    .filter((p) => p.license === 'Apache-2.0')
    .filter((p) => !apacheRows.some((r) => r.name === p.name && r.folder === p.folder))
    .map((p) => `${p.name} (${p.folder})`);
  assert.deepEqual(missing, [], 'add each to the Apache-2.0 table in LICENSING.md');
});

test('every row of the Apache table is a package whose package.json says Apache-2.0', () => {
  const pkgs = laticentPackages();
  const wrong = apacheRows
    .filter((r) => pkgs.find((p) => p.name === r.name)?.license !== 'Apache-2.0')
    .map((r) => `${r.name}: package.json says ${pkgs.find((p) => p.name === r.name)?.license ?? 'no such package'}`);
  assert.deepEqual(wrong, []);
});

test('every AGPL-3.0-only package is named in the AGPL section', () => {
  const missing = laticentPackages()
    .filter((p) => p.license === 'AGPL-3.0-only')
    .filter((p) => !AGPL.includes(`\`${p.name}\``))
    .map((p) => p.name);
  assert.deepEqual(missing, [], 'name each in the AGPL-3.0-only section of LICENSING.md');
});

test('the Apache section states the count its table holds', () => {
  const stated = APACHE.match(/These (\d+) libraries/);
  assert.ok(stated, 'the Apache section says "These N libraries"');
  assert.equal(Number(stated[1]), apacheRows.length);
});
