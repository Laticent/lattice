/**
 * The GitHub release zip carries the license set the npm tarball carries.
 *
 * `release-publish.yml` attaches `lattice-v<version>.zip` (tools/build-release-zip.js) to the
 * GitHub Release. Until this test, the zip shipped `LICENSE` alone: a reader got the bare AGPL
 * without `LICENSE-EXCEPTIONS`, and README §License pointed at files the zip lacked. The engine's
 * own `files` list is the source of truth, so a license file added there must reach the zip too.
 * `LICENSING.md` (which part is under which license) has to be in the zip as well, because the
 * release notes and the README send readers to it.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const { PATHSPECS } = require(path.join(ROOT, 'tools', 'build-release-zip.js'));
const engineFiles = require(path.join(ROOT, 'packages', 'lattice', 'package.json')).files;

const LICENSE_LIKE = /^(LICEN[CS]E|TRADEMARKS|NOTICE)/i;

test('every license file the npm tarball ships is in the release zip', () => {
  const shipped = engineFiles.filter((f) => LICENSE_LIKE.test(f));
  assert.ok(shipped.includes('LICENSE-EXCEPTIONS'), 'the engine tarball lists LICENSE-EXCEPTIONS');
  const missing = shipped.filter((f) => !PATHSPECS.includes(f));
  assert.deepEqual(missing, [], `the release zip leaves out: ${missing.join(', ')}`);
});

test('the release zip carries LICENSING.md, the map of which part is under which license', () => {
  assert.ok(PATHSPECS.includes('LICENSING.md'));
});

test('every root file the release zip names exists, so git archive cannot fail on it', () => {
  for (const spec of PATHSPECS.filter((s) => !s.includes('/'))) {
    assert.ok(fs.existsSync(path.join(ROOT, spec)), `${spec} is missing at the repo root`);
  }
});
