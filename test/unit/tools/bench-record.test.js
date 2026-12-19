'use strict';
// The run record behind the public bench numbers (test/benchmark/bench-record.mjs): the percentile method, and
// the machine and condition blocks the Requirements page prints (NFR-PERF-003).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const load = () => import(pathToFileURL(path.join(__dirname, '../../benchmark/bench-record.mjs')).href);

test('the p95 is nearest-rank: a value that was measured, at rank ceil(0.95 n)', async () => {
  const { percentileNearestRank, PERCENTILE_METHOD } = await load();
  assert.equal(PERCENTILE_METHOD, 'nearest-rank');
  const twenty = Array.from({ length: 20 }, (_, i) => 20 - i); // 20..1, unsorted on purpose
  // An interpolating method reads 19.05 here; nearest-rank reads the 19th smallest, 19.
  assert.equal(percentileNearestRank(twenty, 95), 19);
  assert.equal(percentileNearestRank(twenty, 50), 10);
  assert.equal(percentileNearestRank(twenty, 100), 20);
  const forty = Array.from({ length: 40 }, (_, i) => (i + 1) * 1.5);
  assert.equal(percentileNearestRank(forty, 95), 57); // rank 38
  assert.deepEqual(twenty.slice(0, 2), [20, 19], 'the input is not sorted in place');
  // A fractional rank tells ceil from round and floor: 0.9 × 7 = 6.3, so nearest-rank takes the 7th value.
  assert.equal(percentileNearestRank([1, 2, 3, 4, 5, 6, 7], 90), 7);
  assert.equal(percentileNearestRank([5, 1, 4, 2, 3], 30), 2); // rank 1.5 → 2nd value
});

test('a percentile of nothing, or outside (0, 100], throws rather than printing a number', async () => {
  const { percentileNearestRank } = await load();
  assert.throws(() => percentileNearestRank([], 95), /no samples/);
  assert.throws(() => percentileNearestRank([1, 2], 0), /outside/);
  assert.throws(() => percentileNearestRank([1, 2], 101), /outside/);
});

test('the machine block has exactly its six keys and carries no hostname, user, path or session', async () => {
  const { machineRecord } = await load();
  const osm = {
    cpus: () => [{ model: ' Intel(R) Xeon(R) Processor @ 2.10GHz ' }, {}, {}, {}],
    availableParallelism: () => 4,
    totalmem: () => 16 * 2 ** 30,
    type: () => 'Linux',
    release: () => '6.18.44',
    hostname: () => 'secret-host',
    userInfo: () => ({ username: 'secret-user', homedir: '/home/secret-user' }),
  };
  const env = { CLAUDE_CODE_REMOTE: 'true', CLAUDE_CODE_REMOTE_SESSION_ID: 'cse_secret', HOME: '/home/secret-user' };
  const m = machineRecord({ osm, env, node: '22.23.5' });
  assert.deepEqual(Object.keys(m), ['cpu', 'cores', 'ramGb', 'os', 'node', 'runner']);
  assert.equal(m.cpu, 'Intel(R) Xeon(R) Processor @ 2.10GHz');
  assert.equal(m.cores, 4);
  assert.equal(m.ramGb, 16);
  assert.equal(m.node, 'v22.23.5');
  assert.equal(m.runner, 'Claude Code cloud sandbox');
  assert.doesNotMatch(JSON.stringify(m), /secret/);
});

test('the runner type reads the environment: GitHub Actions, the cloud sandbox, or a local machine', async () => {
  const { runnerType } = await load();
  assert.equal(runnerType({ GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted' }), 'GitHub Actions runner (github-hosted)');
  assert.equal(runnerType({ CLAUDE_CODE_REMOTE: 'true' }), 'Claude Code cloud sandbox');
  assert.equal(runnerType({}), 'local machine');
});

test('the CPU quota reads cgroup v2 cpu.max: a limit, "none" when it says max, "unknown" with no file', async () => {
  const { cpuQuota } = await load();
  assert.equal(cpuQuota(() => ''), 'unknown');
  assert.equal(cpuQuota(() => 'max 100000\n'), 'none');
  assert.equal(cpuQuota(() => '200000 100000\n'), '2 CPUs');
  assert.equal(cpuQuota(() => '150000 100000'), '1.5 CPUs');
});

test('the condition block records the date, the probe, the load before and after, the quota and the samples', async () => {
  const { conditionRecord } = await load();
  const c = conditionRecord({ calibrationMs: 3.1234567, loadBefore: 0.5, loadAfter: 1.25, samples: 40, date: new Date('2026-12-19T03:00:00Z'), quota: 'none' });
  assert.deepEqual(c, { date: '2026-12-19', calibrationMs: 3.123, loadBefore: 0.5, loadAfter: 1.25, cpuQuota: 'none', samplesPerRow: 40 });
});
