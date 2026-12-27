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
  const abort = () => '##[group]Run actions/checkout@v4\nerror: RPC failed; curl 28 Operation too slow\nWaiting 14 seconds before trying again';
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
  const lazy = () =>
    '##[group]Run actions/checkout@v4\nfatal: could not fetch 63e47c91e6e1d67e3fd13462aea3b380e8c49499 from promisor remote\n##[group]Run actions/checkout@v4\nHEAD is now at abc';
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

test('collect reads the window hour by hour past the API cap, drops skipped runs and samples the rest', async () => {
  const { collect, LIST_CAP } = await load();
  // 24 hours of 60 runs each (1,440 in all, past the cap of one query); every 5th is skipped.
  const hourOf = (endpoint) => {
    const m = /created=([^.&]+)\.\./.exec(endpoint);
    return m ? Math.round((Date.parse(m[1]) - (T0 - 24 * 3600_000)) / 3600_000) : -1;
  };
  const calls = [];
  const api = (endpoint) => {
    calls.push(endpoint);
    if (endpoint.includes('/actions/runs?')) {
      const page = Number(/[?&]page=(\d+)/.exec(endpoint)[1]);
      const h = hourOf(endpoint);
      const all = Array.from({ length: 60 }, (_, i) => ({ id: h * 100 + i, conclusion: i % 5 === 0 ? 'skipped' : 'success' }));
      return { workflow_runs: all.slice((page - 1) * 100, page * 100) };
    }
    return { jobs: [job(1, [step(2, 16)])] };
  };
  const got = collect({ repo: 'o/r', hours: 24, sample: 50, api, logOf: () => '', now: T0 });
  const lists = calls.filter((c) => c.includes('/actions/runs?'));
  assert.equal(lists.length, 24, 'one list call per hour');
  assert.ok(lists[0].includes('created=2026-12-26T12:00:00Z..2026-12-26T12:59:59Z'), lists[0]);
  assert.ok(lists[23].includes('..2026-12-27T11:59:59Z'), lists[23]);
  assert.equal(got.of, 24 * 48, 'every hour read, skipped runs dropped');
  assert.ok(24 * 60 > LIST_CAP, 'the stub day is bigger than one capped query, so a single query would lose hours');
  assert.equal(got.runs, 50);
  assert.deepEqual(got.capped, []);
  // The sample spans the day: its first and last runs come from the first and last hours.
  const jobReads = calls.filter((c) => c.includes('/jobs?')).map((c) => Number(/runs\/(\d+)\/jobs/.exec(c)[1]));
  assert.ok(jobReads[0] < 100 && jobReads.at(-1) >= 2300, `sample spans the day: ${jobReads[0]}..${jobReads.at(-1)}`);
  assert.ok(!jobReads.some((id) => id % 100 % 5 === 0), 'a skipped run costs no job call');
});

test('an hour that hits the cap is reported, and a failed job read is skipped and counted', async () => {
  const { collect } = await load();
  let reads = 0;
  const api = (endpoint) => {
    if (endpoint.includes('/actions/runs?')) {
      // The newest hour is full on every page: the cap, so it is named as partly read.
      const full = endpoint.includes('..2026-12-27T11:59:59Z');
      return { workflow_runs: Array.from({ length: full ? 100 : 40 }, (_, i) => ({ id: i, conclusion: 'success' })) };
    }
    reads++;
    if (reads === 2) throw new Error('HTTP 502');
    return { jobs: [job(1, [step(2, 16)])] };
  };
  const got = collect({ repo: 'o/r', hours: 2, sample: 5, api, logOf: () => '', now: T0 });
  assert.deepEqual(got.capped, ['2026-12-27T11:00:00Z']);
  assert.equal(got.unread, 1);
  assert.equal(got.runs, 4);
  assert.equal(got.steps.length, 4);
});

test('a stall line counts only inside the checkout step it belongs to', async () => {
  const { checkoutSteps, checkoutSections } = await load();
  const log = [
    '2026-12-27T10:00:00Z ##[group]Run actions/checkout@v4',
    '2026-12-27T10:00:01Z Fetching the repository',
    '2026-12-27T10:01:30Z ##[endgroup]',
    '2026-12-27T10:01:31Z ##[group]Run npm ci',
    '2026-12-27T10:02:00Z Waiting 12 seconds before trying again',
  ].join('\n');
  assert.equal(checkoutSections(log).length, 1);
  // release-publish's long full-history fetch, with another step's retry line later in the job.
  assert.equal(checkoutSteps(job(1, [step(2, 90)]), () => log).at(0).stalled, false);
  const stalledLog = log.replace('Fetching the repository', 'error: RPC failed; curl 28 Operation too slow');
  assert.equal(checkoutSteps(job(1, [step(2, 90)]), () => stalledLog).at(0).stalled, true);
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
