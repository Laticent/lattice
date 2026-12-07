/**
 * Unit: tools/queue-precheck.sh reads the CURRENT main, whatever the clone's fetch refspec.
 *
 * A clone whose `remote.origin.fetch` covers only its own branch (a single-branch clone, or a
 * session that narrowed it) updates FETCH_HEAD on `git fetch origin main`, not origin/main. The
 * check then compared the branch with an old main and said "merges cleanly" over a real conflict
 * (Near-Merge, 2026-12-07). The fetch now names its destination, so origin/main moves.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { scratchRepo } = require('../../helpers/scratch-git.js');

const SCRIPT = path.join(__dirname, '..', '..', '..', 'tools', 'queue-precheck.sh');

/** An upstream with main and feat, and a clone checked out on feat. */
function setup(t) {
  const up = scratchRepo('precheck-up-', { t });
  const write = (dir, f, s) => fs.writeFileSync(path.join(dir, f), s);
  write(up.dir, 'a.txt', 'one\ntwo\nthree\n');
  up.git('add', '-A');
  up.git('commit', '-q', '-m', 'base');
  up.git('checkout', '-q', '-b', 'feat');
  write(up.dir, 'a.txt', 'one\nFEAT\nthree\n');
  up.git('commit', '-q', '-am', 'feature');
  up.git('checkout', '-q', 'main');

  const cl = scratchRepo('precheck-clone-', { t, init: false });
  cl.git('clone', '-q', up.dir, '.');
  cl.git('checkout', '-q', 'feat');
  // main moves upstream AFTER the clone, with a change that conflicts with feat.
  write(up.dir, 'a.txt', 'one\nMAIN\nthree\n');
  up.git('commit', '-q', '-am', 'main moves');
  return cl;
}

const precheck = (cl) => spawnSync('bash', [SCRIPT], { cwd: cl.dir, env: cl.env, encoding: 'utf8' });

test('a clone that fetches only its own branch still checks against the current main', (t) => {
  const cl = setup(t);
  cl.git('config', 'remote.origin.fetch', '+refs/heads/feat:refs/remotes/origin/feat');
  const r = precheck(cl);
  assert.equal(r.status, 1, `expected a conflict, got: ${r.stdout}${r.stderr}`);
  assert.match(r.stdout, /conflicts with origin\/main/);
});

test('a clone with the default refspec reports the same conflict', (t) => {
  const cl = setup(t);
  const r = precheck(cl);
  assert.equal(r.status, 1, `expected a conflict, got: ${r.stdout}${r.stderr}`);
  assert.match(r.stdout, /conflicts with origin\/main/);
  assert.match(r.stdout, /git fetch origin \+refs\/heads\/main:refs\/remotes\/origin\/main/, 'the hint names the fetch that works in any clone');
});
