// tools/checkout-time.mjs: the nightly checkout-time tracker (checkout-time-nightly.yml).
// Every arm below has its failing twin: a healthy day that must stay quiet next to a slow or
// stalling one that must flag, so a verdict that always says "clean" (or always "regressed") fails.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { spawnSync } = require('node:child_process');

const TOOL = path.join(__dirname, '..', '..', '..', 'tools', 'checkout-time.mjs');
const load = () => import(TOOL);

const T0 = Date.parse('2026-12-27T12:00:00Z');
const step = (number, secs, extra = {}) => ({
  name: 'Run actions/checkout@v4',
  number,
  conclusion: 'success',
  started_at: new Date(T0).toISOString(),
  completed_at: new Date(T0 + secs * 1000).toISOString(),
  ...extra,
});
const job = (id, steps) => ({ id, name: `job-${id}`, html_url: `https://example.test/job/${id}`, steps });
const healthy = (n, secs = 16) => Array.from({ length: n }, () => ({ seconds: secs, retried: false, stalled: false, job: 'j', url: 'u' }));

test('a healthy day is clean; a slow one regresses on p95 (failing arm on a seeded slow set)', async () => {
  const { summarize } = await load();
  const clean = summarize(healthy(100));
  assert.equal(clean.verdict, 'clean');
  assert.equal(clean.median, 16);
  assert.equal(clean.p95, 16);
  // 6 of 100 steps at 90 s put p95 past the 40 s limit.
  const slow = summarize([...healthy(94), ...healthy(6, 90)]);
  assert.equal(slow.verdict, 'regressed');
  assert.equal(slow.p95, 90);
  assert.match(slow.reasons.join(' '), /p95 90 s is over 40 s/);
  // 4 at 90 s stay under p95 and do not flag on time alone.
  assert.equal(summarize([...healthy(96), ...healthy(4, 90)]).verdict, 'clean');
});

test('stalls regress past the limit, not at it', async () => {
  const { summarize, STALL_LIMIT } = await load();
  const stall = { seconds: 75, retried: false, stalled: true, job: 'j', url: 'u' };
  assert.equal(summarize([...healthy(100), ...Array(STALL_LIMIT).fill(stall)]).verdict, 'clean');
  const many = summarize([...healthy(100), ...Array(STALL_LIMIT + 1).fill(stall)]);
  assert.equal(many.verdict, 'regressed');
  assert.match(many.reasons.join(' '), /stalls is over/);
});

test('too few steps is no verdict, never clean', async () => {
  const { summarize, FLOOR } = await load();
  assert.equal(summarize(healthy(FLOOR - 1)).verdict, 'unmeasured');
  assert.equal(summarize([]).verdict, 'unmeasured');
  assert.equal(summarize(healthy(FLOOR)).verdict, 'clean');
});

test('a long checkout is a stall only when its log shows the abort, or past the hang limit', async () => {
  const { checkoutSteps } = await load();
  const abort = () => 'error: RPC failed; curl 28 Operation too slow\nWaiting 14 seconds before trying again';
  // release-publish fetches the whole history: 120 s with a clean log is slow, not stalled.
  assert.equal(checkoutSteps(job(1, [step(2, 120)]), () => 'Fetching the repository').at(0).stalled, false);
  assert.equal(checkoutSteps(job(1, [step(2, 120)]), abort).at(0).stalled, true);
  assert.equal(checkoutSteps(job(1, [step(2, 660)]), () => '').at(0).stalled, true, 'a 10-minute hang with no abort');
  let reads = 0;
  checkoutSteps(job(1, [step(2, 16)]), () => {
    reads++;
    return '';
  });
  assert.equal(reads, 0, 'a healthy step costs no log read');
});

test('a retry pair counts as one stall when the log shows the failed lazy fetch; two checkouts do not', async () => {
  const { checkoutSteps } = await load();
  const pair = job(2, [step(2, 1), step(3, 1), { name: 'Post Run actions/checkout@v4', number: 9, conclusion: 'success', started_at: 'x', completed_at: 'x' }]);
  const lazy = () => 'fatal: could not fetch 63e47c91e6e1d67e3fd13462aea3b380e8c49499 from promisor remote';
  const got = checkoutSteps(pair, lazy);
  assert.equal(got.length, 2, 'the post step is not a checkout');
  assert.deepEqual(
    got.map((s) => [s.retried, s.stalled]),
    [
      [true, true],
      [false, false],
    ],
  );
  // skillspector-nightly checks out two repositories back to back: same step names, clean log.
  assert.ok(checkoutSteps(pair, () => 'HEAD is now at abc').every((s) => !s.stalled));
  // A skipped retry (the healthy pair) is not a step.
  assert.equal(checkoutSteps(job(3, [step(2, 2), step(3, 0, { conclusion: 'skipped' })]), lazy).length, 1);
});

test('spread samples evenly, first and last included', async () => {
  const { spread } = await load();
  assert.deepEqual(spread([1, 2, 3], 5), [1, 2, 3]);
  assert.deepEqual(spread([0, 1, 2, 3, 4, 5, 6, 7, 8], 3), [0, 4, 8]);
});

test('collect drops skipped runs, samples the rest and reads each picked run once', async () => {
  const { collect } = await load();
  const runs = Array.from({ length: 250 }, (_, i) => ({ id: i, conclusion: i % 5 === 0 ? 'skipped' : 'success' }));
  const calls = [];
  const api = (endpoint) => {
    calls.push(endpoint);
    const page = Number(/[?&]page=(\d+)/.exec(endpoint)?.[1]);
    if (endpoint.includes('/actions/runs?')) return { workflow_runs: runs.slice((page - 1) * 100, page * 100) };
    return { jobs: [job(1, [step(2, 16)])] };
  };
  const got = collect({ repo: 'o/r', hours: 24, sample: 50, api, logOf: () => '', now: T0 });
  assert.equal(got.of, 200, 'the 50 skipped runs are dropped');
  assert.equal(got.runs, 50);
  assert.equal(got.steps.length, 50);
  assert.equal(calls.filter((c) => c.includes('/jobs?')).length, 50);
  assert.ok(calls[0].includes('created=%3E%3D2026-12-26T12:00:00Z'), calls[0]);
  assert.ok(!calls.some((c) => c.includes('/runs/0/jobs')), 'a skipped run costs no job call');
});

test('the CLI prints checked and verdict and exits by verdict (fixture)', () => {
  const dir = fs.mkdtempSync(path.join(tmpdir(), 'checkout-time-'));
  const run = (steps, ...args) => {
    const f = path.join(dir, 'steps.json');
    fs.writeFileSync(f, JSON.stringify(steps));
    return spawnSync(process.execPath, [TOOL, '--fixture', f, '--md', path.join(dir, 'r.md'), ...args], { encoding: 'utf8' });
  };
  const clean = run(healthy(40));
  assert.equal(clean.status, 0, clean.stderr);
  assert.match(clean.stdout, /^checked=40$/m);
  assert.match(clean.stdout, /^verdict=clean$/m);
  const slow = run(healthy(40), '--p95', '10');
  assert.equal(slow.status, 1, 'a tighter limit on the same steps regresses: the dry run the nightly offers');
  assert.match(slow.stdout, /^verdict=regressed$/m);
  assert.match(fs.readFileSync(path.join(dir, 'r.md'), 'utf8'), /Checkout time REGRESSED/);
  const none = run(healthy(3));
  assert.equal(none.status, 3);
  assert.match(none.stdout, /^verdict=unmeasured$/m);
  const broken = spawnSync(process.execPath, [TOOL, '--fixture', path.join(dir, 'missing.json')], { encoding: 'utf8' });
  assert.equal(broken.status, 2);
  fs.rmSync(dir, { recursive: true, force: true });
});
