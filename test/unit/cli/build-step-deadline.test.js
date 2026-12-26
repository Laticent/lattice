/**
 * Unit: tools/build.js — a build step that never exits fails the build, named, instead of hanging it.
 *
 * Merge-queue run 51949338421 lost a shard to `npm run build` hanging until the job's 30-minute cap, with no log and
 * nothing naming the step. Each case runs fake steps that never exit (each leaves a grandchild that never exits)
 * through `runStep` under a short deadline, and checks that the run exits 1, names the step, prints what a background
 * step had printed so far, and kills every running step with the processes under it.
 *
 * The child runs under `runNode`, which fails it as hung if it sits idle for 30 s: without the deadline the fake step
 * never ends, so the test fails instead of hanging. Each hung step and its grandchild hold the write end of a FIFO the
 * test reads, and the test waits for its end-of-file: the kernel closes it only when both processes are dead. A check
 * of the grandchild's pid read it too early once (merge-queue run 51972913315: SIGKILL lands when the kernel next
 * schedules the process, after the harness had exited), and a pid can be reused under load; end-of-file is neither.
 * A tree the kill missed never closes its FIFO, so the test fails on its timeout. The deadline is 8 s: the fake step
 * opens its FIFO first thing, well inside that even on a loaded runner.
 */

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { describe, test } = require('node:test');
const { runNode } = require('../../helpers/spawn-progress.js');

const HARNESS = path.join(__dirname, '..', '..', 'fixtures', 'build-deadline', 'run-step.js');

/** A FIFO at `file`, and a promise that resolves once every process that opened its write end has closed it: for a
 *  hung step's FIFO, once the step and its grandchild are both dead (hang-step.js never closes it). The read end is
 *  non-blocking (a socket, which can be destroyed; a blocking read in the thread pool cannot), so it would see
 *  end-of-file before the step opens the FIFO: this end holds a write end of its own until the step's first byte. */
function deathSignal(file) {
  const made = spawnSync('mkfifo', [file]);
  assert.equal(made.status, 0, `mkfifo failed: ${made.stderr}`);
  const { O_RDONLY, O_WRONLY, O_NONBLOCK } = fs.constants;
  const reader = new net.Socket({ fd: fs.openSync(file, O_RDONLY | O_NONBLOCK), readable: true, writable: false });
  let keeper = fs.openSync(file, O_WRONLY | O_NONBLOCK);
  const letGo = () => {
    if (keeper !== null) fs.closeSync(keeper);
    keeper = null;
  };
  const done = new Promise((resolve, reject) => {
    reader.once('data', letGo);
    reader.on('end', resolve);
    reader.on('error', reject);
  });
  return { release: () => { letGo(); reader.destroy(); }, done };
}

async function runHung(t, mode, { steps = 1, heartbeat = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'build-deadline-'));
  const files = Array.from({ length: steps }, (_, i) => path.join(dir, mode === 'leaky' ? `holder-${i}.pid` : `step-${i}.fifo`));
  const dead = mode === 'leaky' ? [] : files.map(deathSignal);
  // When the test times out (a tree the kill missed), stop reading, so the open FIFOs cannot keep this process alive.
  const release = () => { for (const d of dead) d.release(); };
  t.signal.addEventListener('abort', release, { once: true });
  try {
    const env = { ...process.env, FEYBON_BUILD_STEP_DEADLINE_S: '8', FEYBON_BUILD_HEARTBEAT_S: '0.5' };
    // The harness sits idle until the 8 s deadline, so runNode's idle check waits longer than that.
    const r = await runNode(HARNESS, [mode, ...files, ...(heartbeat ? ['heartbeat'] : [])], { env, stallMs: 30_000 });
    // Every step's tree is dead: each FIFO reached end-of-file. A tree the kill missed never closes its FIFO, and the
    // test fails on its timeout instead.
    await Promise.all(dead.map((d) => d.done));
    const holders = mode === 'leaky' ? files.map((f) => (fs.existsSync(f) ? Number(fs.readFileSync(f, 'utf8')) : null)) : [];
    return { ...r, holders };
  } finally {
    t.signal.removeEventListener('abort', release);
    if (mode !== 'leaky') release();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe('build step deadline', { concurrency: true }, () => {
  test('a hung background step fails the build, named, with its buffered output', { timeout: 60_000 }, async (t) => {
    const r = await runHung(t, 'background');
    assert.equal(r.status, 1, r.stderr);
    assert.doesNotMatch(r.stdout, /settled/);
    assert.match(r.stderr, /build aborted: step "hung step" \(background\) ran past its 8 s deadline/);
    assert.match(r.stderr, /Its output so far:\n[\s\S]*hang-step: started\n[\s\S]*hang-step: waiting forever\n/);
  });

  test('a hung foreground step fails the build, named', { timeout: 60_000 }, async (t) => {
    const r = await runHung(t, 'foreground');
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stdout, /hang-step: started/, 'a foreground step inherits stdout');
    assert.match(r.stderr, /build aborted: step "hung step" ran past its 8 s deadline/);
  });

  test('the first step past its deadline kills every other running step too', { timeout: 60_000 }, async (t) => {
    const r = await runHung(t, 'both', { steps: 2 });
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stderr.match(/build aborted:/g).length, 1, 'one report, then exit');
    assert.match(r.stderr, /build aborted: step "hung (background|foreground) step"[^\n]*\n[\s\S]*Also killed, still running: hung (background|foreground) step\./);
  });

  test('a background step that exits 0 while a child holds its output pipe passes, with its output', { timeout: 60_000 }, async (t) => {
    const r = await runHung(t, 'leaky');
    try {
      assert.equal(r.status, 0, r.stderr);
      assert.doesNotMatch(r.stderr, /build aborted/);
      const results = JSON.parse(r.stdout.match(/^settled (.*)$/m)[1]);
      assert.deepEqual(results, [{ ok: true, out: 'leaky-step: done\n' }]);
    } finally {
      for (const pid of r.holders) if (pid) try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ }
    }
  });

  test('the heartbeat names a step that is still running', { timeout: 60_000 }, async (t) => {
    const r = await runHung(t, 'background', { heartbeat: true });
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stderr, /build: still running: hung step \(background\), \d+ s/);
  });
});
