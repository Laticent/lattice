/**
 * Unit: tools/build.js — a build step that never exits fails the build, named, instead of hanging it.
 *
 * Merge-queue run 51949338421 lost a shard to `npm run build` hanging until the job's 30-minute cap, with no log and
 * nothing naming the step. Each case runs fake steps that never exit (each leaves a grandchild that never exits)
 * through `runStep` under a short deadline, and checks that the run exits 1, names the step, prints what a background
 * step had printed so far, and kills every running step with the processes under it.
 *
 * The child runs under `runNode`, which fails it as hung if it sits idle for 10 s: without the deadline the fake step
 * never ends, so the test fails instead of hanging. Each grandchild holds its step's output pipe, so `runNode`
 * resolves only once every grandchild is dead too: one that outlived the kill fails the run as hung, with no wait in
 * the test. The deadline is 4 s: the fake step needs well under 1 s to print, start its grandchild and write its pid.
 */

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { runNode } = require('../../helpers/spawn-progress.js');

const HARNESS = path.join(__dirname, '..', '..', 'fixtures', 'build-deadline', 'run-step.js');

/** Whether `pid` is gone: no such process, or a zombie no longer running anything. */
function isGone(pid) {
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat.slice(stat.lastIndexOf(')') + 2)[0] === 'Z';
  } catch {
    try { process.kill(pid, 0); return false; } catch { return true; }
  }
}

async function runHung(mode, { steps = 1, heartbeat = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'build-deadline-'));
  const pidFiles = Array.from({ length: steps }, (_, i) => path.join(dir, `grandchild-${i}.pid`));
  try {
    const env = { ...process.env, FEYBON_BUILD_STEP_DEADLINE_S: '4', FEYBON_BUILD_HEARTBEAT_S: '0.5' };
    const r = await runNode(HARNESS, [mode, ...pidFiles, ...(heartbeat ? ['heartbeat'] : [])], { env });
    const grandchildren = pidFiles.map((f) => (fs.existsSync(f) ? Number(fs.readFileSync(f, 'utf8')) : null));
    return { ...r, grandchildren };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function assertTreeKilled(r) {
  for (const pid of r.grandchildren) {
    assert.ok(pid, 'the fake step never wrote its grandchild pid: it was killed before it started');
    assert.ok(isGone(pid), `the step's grandchild ${pid} outlived the kill`);
  }
}

describe('build step deadline', { concurrency: true }, () => {
  test('a hung background step fails the build, named, with its buffered output', async () => {
    const r = await runHung('background');
    assert.equal(r.status, 1, r.stderr);
    assert.doesNotMatch(r.stdout, /settled/);
    assert.match(r.stderr, /build aborted: step "hung step" \(background\) ran past its 4 s deadline/);
    assert.match(r.stderr, /Its output so far:\n[\s\S]*hang-step: started\n[\s\S]*hang-step: waiting forever\n/);
    assertTreeKilled(r);
  });

  test('a hung foreground step fails the build, named', async () => {
    const r = await runHung('foreground');
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stdout, /hang-step: started/, 'a foreground step inherits stdout');
    assert.match(r.stderr, /build aborted: step "hung step" ran past its 4 s deadline/);
    assertTreeKilled(r);
  });

  test('the first step past its deadline kills every other running step too', async () => {
    const r = await runHung('both', { steps: 2 });
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stderr.match(/build aborted:/g).length, 1, 'one report, then exit');
    assert.match(r.stderr, /build aborted: step "hung (background|foreground) step"[^\n]*\n[\s\S]*Also killed, still running: hung (background|foreground) step\./);
    assertTreeKilled(r);
  });

  test('a background step that exits 0 while a child holds its output pipe passes, with its output', async () => {
    const r = await runHung('leaky');
    try {
      assert.equal(r.status, 0, r.stderr);
      assert.doesNotMatch(r.stderr, /build aborted/);
      const results = JSON.parse(r.stdout.match(/^settled (.*)$/m)[1]);
      assert.deepEqual(results, [{ ok: true, out: 'leaky-step: done\n' }]);
    } finally {
      for (const pid of r.grandchildren) if (pid) try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ }
    }
  });

  test('the heartbeat names a step that is still running', async () => {
    const r = await runHung('background', { heartbeat: true });
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stderr, /build: still running: hung step \(background\), \d+ s/);
  });
});
