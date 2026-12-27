/**
 * A child that fails must say why (tools/lib/spawn-exit.js).
 *
 * PR #4580's CI run 52112508547 failed in `npm ci` with `[build-calco-lib] failed: tsc declaration emit failed` and
 * no TypeScript error under it: tsc died by a signal or never started, and the message dropped `r.signal` and
 * `r.error`. These tests run a fake tsc that kills itself and a node that cannot start, through the real
 * `emitDeclarations` and `runStep`, and require the message to name the signal or the start error.
 * The failing arm is the old message, `tsc declaration emit failed` with nothing after it.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { emitDeclarations } = require('../../../tools/lib/build-workspace-lib.js');
const { runStep } = require('../../../tools/build.js');
const { describeExit } = require('../../../tools/lib/spawn-exit.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spawn-exit-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const fake = (name, body) => {
  const p = path.join(dir, name);
  fs.writeFileSync(p, body);
  return p;
};
const SELF_KILL = fake('tsc-sigkill.js', "process.kill(process.pid, 'SIGKILL');\n");
const EXIT_2 = fake('tsc-exit2.js', 'process.exit(2);\n');

const failure = (fn) => {
  try {
    fn();
  } catch (e) {
    return e.message;
  }
  assert.fail('expected emitDeclarations to throw');
};

// ci-skip: a Windows process has no POSIX signals; every Linux unit shard runs this test.
test('a tsc killed by a signal names the signal and the free memory', { skip: process.platform === 'win32' && 'no POSIX signals on Windows' }, () => {
  const msg = failure(() => emitDeclarations([], { tsc: SELF_KILL }));
  assert.notEqual(msg, 'tsc declaration emit failed');
  assert.match(msg, /^tsc declaration emit failed: killed by SIGKILL \(free memory now \d+\.\d of \d+\.\d GB\)$/);
});

test('a tsc that cannot start names the start error', () => {
  const msg = failure(() => emitDeclarations([], { node: path.join(dir, 'no-such-node'), tsc: EXIT_2 }));
  assert.match(msg, /^tsc declaration emit failed: did not start: ENOENT \(.+\)$/);
});

test('a tsc that exits non-zero names its exit code', () => {
  assert.equal(failure(() => emitDeclarations([], { tsc: EXIT_2 })), 'tsc declaration emit failed: exit 2');
});

// ci-skip: a Windows process has no POSIX signals; every Linux unit shard runs this test.
test('a build step killed by a signal says so in its output', { skip: process.platform === 'win32' && 'no POSIX signals on Windows' }, async () => {
  const res = await runStep({ label: 'fake', script: SELF_KILL }, false, { background: true });
  assert.equal(res.ok, false);
  assert.match(res.out, /\[.*tsc-sigkill\.js\] killed by SIGKILL \(free memory now/);
});

test('describeExit reads each shape of a spawn result', () => {
  const mem = { freemem: () => 2 * 1024 ** 3, totalmem: () => 16 * 1024 ** 3 };
  assert.equal(describeExit({ status: 1, signal: null }, mem), 'exit 1');
  assert.equal(describeExit({ status: null, signal: 'SIGKILL' }, mem), 'killed by SIGKILL (free memory now 2.0 of 16.0 GB)');
  // spawnSync's own timeout: the child started, then spawnSync killed it. Not "did not start".
  const timedOut = Object.assign(new Error('spawnSync node ETIMEDOUT'), { code: 'ETIMEDOUT' });
  assert.equal(describeExit({ status: null, signal: 'SIGTERM', error: timedOut }, mem), 'killed by SIGTERM (ETIMEDOUT; free memory now 2.0 of 16.0 GB)');
  const error = Object.assign(new Error('spawnSync node EAGAIN'), { code: 'EAGAIN' });
  assert.equal(describeExit({ status: null, signal: null, error }, mem), 'did not start: EAGAIN (spawnSync node EAGAIN)');
});

test('a tsc killed by spawnSync itself is reported as killed, not as never started', () => {
  const SLEEP = fake('tsc-sleep.js', 'setTimeout(() => {}, 60000);\n');
  const r = require('node:child_process').spawnSync(process.execPath, [SLEEP], { timeout: 300 });
  assert.match(describeExit(r), /^killed by SIGTERM \(ETIMEDOUT; free memory now /);
});

// Foreground steps print on stderr (their buffered output is never shown), so capture it.
async function foreground(script) {
  const lines = [];
  const write = process.stderr.write;
  process.stderr.write = (chunk, ...rest) => {
    lines.push(String(chunk));
    return write.call(process.stderr, chunk, ...rest);
  };
  try {
    return { res: await runStep({ label: 'fake', script }, false), err: lines.join('') };
  } finally {
    process.stderr.write = write;
  }
}

// ci-skip: a Windows process has no POSIX signals; every Linux unit shard runs this test.
test('a foreground build step killed by a signal says so on stderr', { skip: process.platform === 'win32' && 'no POSIX signals on Windows' }, async () => {
  const { res, err } = await foreground(SELF_KILL);
  assert.equal(res.ok, false);
  assert.match(err, /\[.*tsc-sigkill\.js\] killed by SIGKILL \(free memory now /);
});
