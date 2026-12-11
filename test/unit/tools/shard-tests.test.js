/**
 * Unit: tools/shard-tests.js deals test files into time-balanced shards, and its watchdog stops a hung leg.
 * The plan and the watchdog's judgment are pure; the CLI tests run the tool on fixtures in a temp directory, never on
 * the repo's own tests or weights.
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { plan, parseShard, expand, etimeSeconds, processTree, overLimit } = require('../../../tools/shard-tests.js');

const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
const weights = { a: 100, b: 60, c: 50, d: 40, e: 10, f: 10, g: 5 };

describe('shard-tests plan', () => {
  it('puts every file in exactly one shard', () => {
    const bins = plan(files, weights, 3);
    assert.deepEqual(bins.flatMap((b) => b.files).sort(), [...files].sort());
  });

  it('is deterministic, so every CI leg computes the same plan', () => {
    assert.deepEqual(plan(files, weights, 4), plan([...files].reverse(), weights, 4));
  });

  it('balances by weight, not by count: the heaviest file does not share a shard with the next heaviest', () => {
    const bins = plan(files, weights, 2);
    const heavy = bins.find((b) => b.files.includes('a'));
    assert.ok(!heavy.files.includes('b'));
    assert.ok(Math.max(...bins.map((b) => b.load)) <= 160, JSON.stringify(bins));
  });

  it('never leaves the slowest shard far above the mean on a skewed set', () => {
    const skew = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`f${i}`, i < 4 ? 300 : 20]));
    const bins = plan(Object.keys(skew), skew, 4);
    const mean = bins.reduce((s, b) => s + b.load, 0) / 4;
    assert.ok(Math.max(...bins.map((b) => b.load)) / mean < 1.1);
  });

  it('gives an unweighted file the median weight instead of dropping it', () => {
    const bins = plan(['a', 'new'], { a: 10, b: 30, c: 20 }, 2);
    assert.deepEqual(bins.flatMap((b) => b.files).sort(), ['a', 'new']);
    assert.equal(bins.reduce((s, b) => s + b.load, 0), 10 + 20);
  });

  it('copes with no weights at all', () => {
    assert.deepEqual(plan(['x', 'y'], {}, 2).flatMap((b) => b.files).sort(), ['x', 'y']);
  });

  it('deals into seeded bins, so a caller can fill the same bins group after group', () => {
    // Bin 0 starts 100 heavier: both files go to bin 1 until it catches up, and the returned loads include the seed.
    const bins = plan(['p', 'q'], { p: 60, q: 30 }, 2, [100, 0]);
    assert.deepEqual(bins.map((b) => b.files), [[], ['p', 'q']]);
    assert.deepEqual(bins.map((b) => b.load), [100, 90]);
    // No seed is the old behavior, byte for byte.
    assert.deepEqual(plan(files, weights, 3, []), plan(files, weights, 3));
  });
});

describe('shard-tests parseShard', () => {
  it('reads K/N', () => assert.deepEqual(parseShard('2/4'), { k: 2, n: 4 }));
  it('returns null for no spec', () => assert.equal(parseShard(undefined), null));
  it('rejects K outside 1..N', () => {
    assert.throws(() => parseShard('0/4'));
    assert.throws(() => parseShard('5/4'));
  });
});

describe('shard-tests wiring', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { scripts } = JSON.parse(fs.readFileSync(path.join(__dirname, '../../../package.json'), 'utf8'));
  const globs = (cmd) => [...cmd.matchAll(/'([^']+\*[^']*)'/g)].map((m) => m[1]).sort();

  it('shards exactly the globs test:integration:pr runs, so the two cannot drift', () => {
    const pr = globs(scripts['test:integration:pr']);
    assert.ok(pr.length >= 3);
    assert.deepEqual(globs(scripts['test:integration:shard']), pr);
  });
});

describe('shard-tests CLI guards', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { spawnSync } = require('node:child_process');
  const tool = path.resolve(__dirname, '../../../tools/shard-tests.js');
  // NODE_TEST_CONTEXT marks a process as a child of an outer `node --test`; inherited, it would make
  // the inner run report to the parent instead of exiting non-zero on a red test.
  const cleanEnv = () => { const e = { ...process.env, SHARD: '' }; delete e.NODE_TEST_CONTEXT; return e; };
  // A test that reads the inner run's summary pins its reporter with the tool's own `--reporter tap`. Node's default is
  // not stable: node 22 prints TAP (`# pass 1`) to a pipe, node 23 and later print spec (`ℹ pass 1`) everywhere, so an
  // unpinned `# pass` assertion passed on node 22 and failed on node 24 (unit nightly, run 48600395856).
  const TAP = ['--reporter', 'tap'];
  const run = (cwd, args, env = {}) =>
    spawnSync(process.execPath, [tool, '--weights', 'w.json', ...args], { cwd, encoding: 'utf8', env: { ...cleanEnv(), ...env } });
  const withDir = (fn) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shard-cli-'));
    try {
      fs.writeFileSync(path.join(dir, 'x.test.js'), "require('node:test')('x', () => {});\n");
      return fn(dir);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };

  it('an empty leg runs nothing instead of letting node discover every test under the cwd', () => {
    withDir((dir) => {
      const r = run(dir, [...TAP, 'x.test.js'], { SHARD: '2/2' });
      assert.equal(r.status, 0);
      assert.match(r.stdout, /nothing to run/);
      assert.doesNotMatch(r.stdout, /# tests/);
    });
  });

  it('a malformed SHARD fails loudly instead of silently running everything', () => {
    withDir((dir) => {
      const r = run(dir, ['x.test.js'], { SHARD: 'abc' });
      assert.equal(r.status, 2);
      assert.match(r.stderr, /not K\/N/);
    });
  });

  it('a wildcard in a folder segment lists every folder\'s tests, and --reporter reaches node', () => {
    // The unit suite shards as test/unit/*/*.test.js: one area per folder, so the folder segment is a wildcard.
    withDir((dir) => {
      for (const area of ['a', 'b']) {
        fs.mkdirSync(path.join(dir, area));
        fs.writeFileSync(path.join(dir, area, `${area}.test.js`), `require('node:test')('${area}', () => {});\n`);
      }
      fs.writeFileSync(path.join(dir, 'a', 'not-a-test.js'), '');
      const listed = run(dir, ['--list', '*/*.test.js']);
      assert.equal(listed.status, 0, listed.stderr);
      assert.deepEqual(listed.stdout.trim().split('\n').slice(1), ['a/a.test.js', 'b/b.test.js']);
      const dot = run(dir, ['--reporter', 'dot', '*/*.test.js']);
      assert.equal(dot.status, 0, dot.stderr);
      assert.match(dot.stdout, /^\.\.$/m, 'the dot reporter prints one dot per test');
    });
  });

  it('the unit shards cover every file `npm test` runs: no test sits outside test/unit/<area>/', () => {
    // `npm test` globs test/unit/**/*.test.js; the CI shards (`npm run test:unit:shard`) glob test/unit/*/*.test.js. A
    // test one folder deeper, or at test/unit/ itself, would run locally and be skipped by CI without a word.
    const root = path.join(__dirname, '..', '..', '..');
    const all = [];
    const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (e.name.endsWith('.test.js')) all.push(path.relative(root, f).split(path.sep).join('/')); } };
    walk(path.join(root, 'test', 'unit'));
    const cwd = process.cwd();
    process.chdir(root);
    try { assert.deepEqual(expand(['test/unit/*/*.test.js']).sort(), all.sort()); } finally { process.chdir(cwd); }
  });

  it('a glob whose folder does not exist stops the run instead of dropping its tests', () => {
    withDir((dir) => {
      // One good glob beside a renamed folder: the good one alone must not let the leg go green.
      assert.throws(() => expand([path.join(dir, '*.test.js'), path.join(dir, 'gone', '*.test.js')]), { code: 'ENOENT' });
      assert.notEqual(run(dir, ['*.test.js', 'gone/*.test.js']).status, 0);
    });
  });

  it('a named folder that is now a file stops the run; under a wildcard it is no match', () => {
    withDir((dir) => {
      const abs = dir.split(path.sep).join('/');
      fs.writeFileSync(path.join(dir, 'b'), ''); // a plain file where a folder `b` was named
      assert.throws(() => expand([`${abs}/*.test.js`, `${abs}/b/*.test.js`]), { code: 'ENOTDIR' });
      // `*/lit/*` over a plain file `b` and a folder `c` with no `lit`: neither is an error.
      fs.mkdirSync(path.join(dir, 'c'));
      fs.mkdirSync(path.join(dir, 'd', 'lit'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'd', 'lit', 'z.test.js'), '');
      assert.deepEqual(expand([`${abs}/*/lit/*.test.js`]), [`${abs}/d/lit/z.test.js`]);
    });
  });

  it('an absolute glob expands like a relative one', () => {
    withDir((dir) => {
      fs.mkdirSync(path.join(dir, 'sub'));
      fs.writeFileSync(path.join(dir, 'sub', 'y.test.js'), '');
      const abs = dir.split(path.sep).join('/');
      assert.deepEqual(expand([`${abs}/*.test.js`]), [`${abs}/x.test.js`]);
      assert.deepEqual(expand([`${abs}/*/*.test.js`]), [`${abs}/sub/y.test.js`]);
    });
  });

  it('a red test makes the leg exit non-zero', () => {
    withDir((dir) => {
      fs.writeFileSync(path.join(dir, 'bad.test.js'), "require('node:test')('bad', () => { throw new Error('x'); });\n");
      assert.notEqual(run(dir, ['bad.test.js']).status, 0);
    });
  });

  // A test file that freezes held unit shard 2 silent for 16 minutes until the job cap cancelled it, naming nothing
  // (run 47700526578). `Atomics.wait` blocks the file's thread the way that freeze did: no CPU, no timer of its own.
  // The watchdog has to notice from outside, name the file and stop it. The spawn's own deadline is only the hang
  // guard for this test: a watchdog that fails to fire turns into a red test, not a stuck suite.
  it('--idle-timeout fails a silent leg, naming the test file still running, and leaves nothing running', () => {
    withDir((dir) => {
      // A name of its own, so a second run of this suite on the same machine is not mistaken for a leftover.
      const frozen = `frozen-${process.pid}-${path.basename(dir)}.test.js`;
      fs.writeFileSync(path.join(dir, frozen), "require('node:test')('freezes', () => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0); });\n");
      const r = spawnSync(process.execPath, [tool, '--weights', 'w.json', '--idle-timeout', '2', 'x.test.js', frozen],
        { cwd: dir, encoding: 'utf8', env: cleanEnv(), timeout: 60_000 });
      assert.equal(r.signal, null, 'the watchdog never fired: the hang guard killed the leg');
      assert.equal(r.status, 1);
      assert.match(r.stderr, /no test output for 2 s/);
      assert.match(r.stderr, /pid \d+, \d+ s: /);
      assert.ok(r.stderr.includes(frozen), `the report names the file still running:\n${r.stderr}`);
      // `node --test` starts each file by its relative name, so the frozen one shows in `ps` ending in that name.
      const left = spawnSync('ps', ['-A', '-o', 'args='], { encoding: 'utf8' }).stdout.split('\n').filter((l) => l.trim().endsWith(frozen));
      assert.deepEqual(left, [], 'the frozen file was left running');
    });
  });

  // The other way a leg goes silent: whoever reads this process stopped reading (the log pipe), while the tests keep
  // talking. The test floods more than a pipe holds and goes on printing, and nobody reads stdout: the watchdog must
  // fire on the undelivered output (not on silence: the runner is never quiet here), name the file and exit 1.
  it('--idle-timeout fires when the reader stops reading, naming the file still running', async () => {
    const { spawn } = require('node:child_process');
    // Its own directory: `withDir` is synchronous, and would delete the tree while this leg still runs.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shard-cli-'));
    const flood = `flood-${process.pid}-${path.basename(dir)}.test.js`;
    fs.writeFileSync(path.join(dir, flood), "require('node:test')('floods, and keeps talking', () => new Promise(() => { process.stdout.write('x'.repeat(4 << 20)); setInterval(() => process.stdout.write('.'), 100); }));\n");
    try {
      // stdout is a pipe nobody reads; stderr is read, as a runner reads a step's log.
      const leg = spawn(process.execPath, [tool, '--weights', 'w.json', '--idle-timeout', '2', flood],
        { cwd: dir, env: cleanEnv(), stdio: ['ignore', 'pipe', 'pipe'] });
      leg.stdout.pause();
      let stderr = '';
      leg.stderr.on('data', (d) => { stderr += d; });
      const guard = setTimeout(() => leg.kill('SIGKILL'), 60_000);
      const [code, signal] = await new Promise((resolve) => leg.on('close', (c, s) => resolve([c, s])));
      clearTimeout(guard);
      assert.equal(signal, null, 'the watchdog never fired: the hang guard killed the leg');
      assert.equal(code, 1);
      assert.match(stderr, /could not be delivered for 2 s: whoever reads this process stopped reading/);
      assert.ok(stderr.includes(flood), `the report names the file still running:\n${stderr}`);
      const left = spawnSync('ps', ['-A', '-o', 'args='], { encoding: 'utf8' }).stdout.split('\n').filter((l) => l.trim().endsWith(flood));
      assert.deepEqual(left, [], 'the file was left running');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  // The watchdog passes the runner's output through this process, so a reader that is merely slow must still get every
  // byte: a red test's failure, at the end of a long run, is the line a log must not lose. The reader here waits a
  // second before reading anything, long after the pipe is full.
  it('--idle-timeout passes every byte through to a slow reader, a red test\'s failure included', async () => {
    const { spawn } = require('node:child_process');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shard-cli-'));
    // 100 tests of 20,000 `~` each. Nothing else in the output carries a `~` (a letter would not do: the random temp
    // directory name appears in the red test's stack trace), so the count is exact.
    fs.writeFileSync(path.join(dir, 'noisy.test.js'), "const { test } = require('node:test');\nfor (let i = 0; i < 100; i++) test('noisy ' + i, () => { console.log('~'.repeat(20000)); });\ntest('red', () => { throw new Error('DIAGNOSTIC-MARKER'); });\n");
    try {
      const leg = spawn(process.execPath, [tool, '--weights', 'w.json', ...TAP, '--idle-timeout', '30', 'noisy.test.js'],
        { cwd: dir, env: cleanEnv(), stdio: ['ignore', 'pipe', 'pipe'] });
      leg.stdout.pause();
      const chunks = [];
      setTimeout(() => { leg.stdout.on('data', (d) => chunks.push(d)); leg.stdout.resume(); }, 1000);
      const guard = setTimeout(() => leg.kill('SIGKILL'), 60_000);
      const code = await new Promise((resolve) => leg.on('close', resolve));
      clearTimeout(guard);
      const out = Buffer.concat(chunks).toString();
      assert.equal(code, 1, 'the red test fails the leg');
      assert.equal(out.split('~').length - 1, 100 * 20000, 'every byte of the noisy tests arrived');
      assert.match(out, /DIAGNOSTIC-MARKER/, 'the failure reached the reader');
      assert.match(out, /# fail 1/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  // The silence check fires only after --idle-timeout, so a file that hangs late in a long leg, while other files are
  // still printing, used to run to the job cap. A file's own limit (max(FLOOR, F x its weight)) fires wherever it
  // hangs. The talking file sorts first, so `node --test` reports its output live while the frozen one hangs beside it
  // (on one CPU they run one after the other, and the limit still fires 2 s into the frozen file, far inside 30 s).
  it('--file-timeout names a file past its own limit while other files keep printing', () => {
    withDir((dir) => {
      const frozen = `z-frozen-${process.pid}-${path.basename(dir)}.test.js`;
      fs.writeFileSync(path.join(dir, 'talk.test.js'), "require('node:test')('talks for 8 s', () => new Promise((done) => { const t = setInterval(() => process.stdout.write('.'), 100); setTimeout(() => { clearInterval(t); done(); }, 8000); }));\n");
      fs.writeFileSync(path.join(dir, frozen), "require('node:test')('freezes', () => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0); });\n");
      fs.writeFileSync(path.join(dir, 'w.json'), JSON.stringify({ 'talk.test.js': 100, [frozen]: 0.1 }));
      const r = spawnSync(process.execPath, [tool, '--weights', 'w.json', '--idle-timeout', '30', '--file-timeout', '6,2,10', 'talk.test.js', frozen],
        { cwd: dir, encoding: 'utf8', env: cleanEnv(), timeout: 60_000 });
      assert.equal(r.signal, null, 'neither check fired: the hang guard killed the leg');
      assert.equal(r.status, 1);
      assert.ok(r.stderr.includes(`${frozen} has run`) && r.stderr.includes('past its limit of 2 s'), `the report names the file past its limit:\n${r.stderr}`);
      assert.doesNotMatch(r.stderr, /no test output for/, 'the silence check fired instead: the limit did not');
      const left = spawnSync('ps', ['-A', '-o', 'args='], { encoding: 'utf8' }).stdout.split('\n').filter((l) => l.trim().endsWith(frozen));
      assert.deepEqual(left, [], 'the frozen file was left running');
    });
  });

  it('--file-timeout leaves a file inside its limit alone, and refuses to run without the silence check', () => {
    withDir((dir) => {
      fs.writeFileSync(path.join(dir, 'w.json'), JSON.stringify({ 'x.test.js': 0.1 }));
      const ok = spawnSync(process.execPath, [tool, '--weights', 'w.json', '--idle-timeout', '30', '--file-timeout', '6,30,30', 'x.test.js'],
        { cwd: dir, encoding: 'utf8', env: cleanEnv(), timeout: 60_000 });
      assert.equal(ok.status, 0, ok.stderr);
      assert.equal(run(dir, ['--file-timeout', '6,30,30', 'x.test.js']).status, 2, 'a per-file limit with no backstop is refused');
      assert.equal(run(dir, ['--idle-timeout', '30', '--file-timeout', '6,30', 'x.test.js']).status, 2, 'two numbers are refused');
    });
  });

  // Run 48079610029 killed unit shard 3/4 with no test failing: this file's own fixture, `node tools/shard-tests.js …
  // x.test.js`, a grandchild of the runner, was judged a test file. A test's subprocess is not a test file: only the
  // runner's direct children running a planned file are. The inner process outlives its would-be 1 s limit by 2 s, the
  // window in which a watchdog that judged grandchildren fired.
  it('--file-timeout never judges a test\'s own *.test.js subprocess as a test file', () => {
    withDir((dir) => {
      fs.writeFileSync(path.join(dir, 'outer.test.js'), "const { spawnSync } = require('node:child_process');\n"
        + "require('node:test')('spawns a nested *.test.js', () => {\n"
        + "  const r = spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, 3000)', 'inner.test.js']);\n"
        + "  if (r.status !== 0) throw new Error('the nested process was killed: ' + r.signal);\n"
        + "});\n");
      fs.writeFileSync(path.join(dir, 'w.json'), JSON.stringify({ 'outer.test.js': 10 }));
      const r = spawnSync(process.execPath, [tool, '--weights', 'w.json', ...TAP, '--idle-timeout', '30', '--file-timeout', '6,1,1', 'outer.test.js'],
        { cwd: dir, encoding: 'utf8', env: cleanEnv(), timeout: 60_000 });
      assert.doesNotMatch(r.stderr, /past its limit/, 'the nested process was judged a test file');
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /# pass 1/);
    });
  });

  it('--idle-timeout lets a leg that keeps printing run to its own result', () => {
    withDir((dir) => {
      const r = spawnSync(process.execPath, [tool, '--weights', 'w.json', ...TAP, '--idle-timeout', '30', 'x.test.js'],
        { cwd: dir, encoding: 'utf8', env: cleanEnv(), timeout: 60_000 });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /# pass 1/, 'the test output passes through unchanged');
      assert.doesNotMatch(r.stderr, /no test output/);
    });
  });
});

describe('shard-tests watchdog: what counts as a test file past its limit', () => {
  const limitOf = () => 180;
  const node = '/usr/bin/node';

  it('reads every `[[dd-]hh:]mm:ss` etime, and anything else as unknown (NaN)', () => {
    assert.equal(etimeSeconds('00:07'), 7);
    assert.equal(etimeSeconds('05:00'), 300);
    assert.equal(etimeSeconds('01:02:03'), 3723);
    assert.equal(etimeSeconds('2-01:02:03'), 2 * 86400 + 3723);
    for (const odd of ['', '-', '?', '12', '1:2:3:4', 'a:b', '1-', '-00:07', '00:07x']) {
      assert.ok(Number.isNaN(etimeSeconds(odd)), `"${odd}" read as ${etimeSeconds(odd)}`);
    }
  });

  // procps-ng 4.0.4 computes a process's age as `boot_tics - start_time` in unsigned 64-bit, so a process born after
  // `ps` read the clock wraps to this row: a well-formed etime of 38109073018720 s (run 48079610029). No process under
  // the runner can be older than the runner, so the age is unknown, and an unknown age is never a kill.
  it('takes an age older than the runner itself, or an unreadable one, as unknown, and never as past the limit', () => {
    const ps = [
      '100 1 00:30 node --test a.test.js b.test.js',
      `101 100 441077234-00:18:40 ${node} a.test.js`,
      `102 100 ? ${node} b.test.js`,
    ].join('\n');
    const rows = processTree(ps, 100, 31);
    assert.deepEqual(rows.map((p) => p.pid), [101, 102]);
    assert.ok(rows.every((p) => Number.isNaN(p.secs)), JSON.stringify(rows));
    assert.deepEqual(overLimit(rows, 100, ['a.test.js', 'b.test.js'], limitOf), []);
  });

  it('judges only the runner\'s direct children running a planned file, and still catches one past its limit', () => {
    const ps = [
      `101 100 03:01 ${node} a.test.js`, // planned, direct, past 180 s
      `102 100 02:00 ${node} b.test.js`, // planned, direct, inside its limit
      `103 102 03:30 ${node} /repo/tools/shard-tests.js --weights w.json x.test.js`, // a test's own subprocess
      `104 100 03:30 ${node} helper.test.js`, // direct, but not a file of this shard
    ].join('\n');
    const over = overLimit(processTree(ps, 100, 600), 100, ['a.test.js', 'b.test.js'], limitOf);
    assert.deepEqual(over.map((p) => p.pid), [101]);
  });
});
