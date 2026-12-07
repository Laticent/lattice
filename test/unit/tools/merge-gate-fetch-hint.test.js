/**
 * Unit: when the merge gate cannot read itself from origin/main, its refusal names a fetch that
 * clears the refusal in any clone (owner, 2026-12-07: "yes to both").
 *
 * `git fetch origin main` updates only FETCH_HEAD in a clone whose refspec covers just its own
 * branch (#3957), so the old hint never moved origin/main and the session stayed refused. This test
 * runs both gate commands from .claude/settings.json against such a clone, checks they refuse, runs
 * the fetch the message names, and checks the gate file can then be read from origin/main.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { scratchRepo } = require('../../helpers/scratch-git.js');

const ROOT = path.join(__dirname, '..', '..', '..');
const GATE = '.claude/hooks/owner-merge-gate.mjs';

const gateCommands = () =>
  Object.values(JSON.parse(fs.readFileSync(path.join(ROOT, '.claude', 'settings.json'), 'utf8')).hooks)
    .flat()
    .flatMap((m) => m.hooks || [])
    .map((h) => h.command || '')
    .filter((c) => c.includes('could not read the gate from origin/main'));

/** An upstream whose main holds the gate file, and a clone that fetches only `feat`. */
function narrowClone(t) {
  const up = scratchRepo('gate-hint-up-', { t });
  fs.mkdirSync(path.join(up.dir, '.claude', 'hooks'), { recursive: true });
  fs.writeFileSync(path.join(up.dir, GATE), 'export {};\n');
  up.git('add', '-A');
  up.git('commit', '-q', '-m', 'gate');
  up.git('branch', 'feat');
  const cl = scratchRepo('gate-hint-clone-', { t, init: false });
  cl.git('clone', '-q', '--single-branch', '--branch', 'feat', up.dir, '.');
  return cl;
}

test('both gate commands are found', () => {
  assert.equal(gateCommands().length, 2);
});

for (const [i, command] of gateCommands().entries()) {
  test(`gate command ${i + 1}: its refusal names a fetch that clears it in a narrow clone`, (t) => {
    const cl = narrowClone(t);
    assert.notEqual(cl.run('rev-parse', '--verify', '-q', 'refs/remotes/origin/main').status, 0, 'no origin/main yet');
    const r = spawnSync('bash', ['-c', command], {
      cwd: cl.dir,
      env: { ...cl.env, CLAUDE_PROJECT_DIR: cl.dir },
      // An arm the gate must read under any of its filters (the #3892 hook reads only arm-batch and revert).
      input: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'node tools/arm-batch.mjs 1 --arm --word x' } }),
      encoding: 'utf8',
    });
    assert.equal(r.status, 2, `it refuses: ${r.stderr}`);
    const hint = /\((git fetch [^)]+)\)/.exec(r.stderr);
    assert.ok(hint, `the refusal names a fetch: ${r.stderr}`);
    const [, ...args] = hint[1].split(/\s+/);
    cl.git(...args);
    assert.equal(cl.run('show', `refs/remotes/origin/main:${GATE}`).status, 0, `after "${hint[1]}" the gate can be read`);
  });
}
