/**
 * No cache step written in ci.yml saves from the merge queue.
 *
 * Why: GitHub scopes a cache to the ref that saved it, and a merge-queue run's ref is a throwaway
 * `gh-readonly-queue/...` branch that no later run can read. On 2026-11-30 those entries held 2.65 GB of the
 * repository's 10 GB limit (puppeteer 1.38 GB, setup-node's npm cache 1.27 GB), and GitHub evicts the least
 * recently used entries past the limit, so they pushed out entries `main` and PRs do read (#3656, the cache
 * table). The owner approved the fix on 2026-11-30 (D): in the queue, puppeteer restores only and npm caching is
 * off. npm ci timed the same there with and without its cache (44-73 s on a hit, 48-63 s on a miss): the time
 * is the `prepare` build.
 *
 * Not covered: the shared `apt-cached` and `playwright-browsers` actions still use actions/cache, so a queue job's near-miss
 * after a runner-image bump can save under the queue ref. On 2026-11-30 that held 0 bytes; followups.d 3656-p3 tracks it.
 *
 * The contract, for every job that can run in the merge queue (its `if:` does not pin it to pull requests):
 * - an `actions/cache@` step (which saves at job end) runs only off the queue (`if:` names `!= 'merge_group'`);
 *   `actions/cache/restore@` is fine anywhere;
 * - `actions/setup-node` caches only off the queue: no `cache:` input, or one that names `merge_group`.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const YAML = require('yaml');

const CI = path.resolve(__dirname, '..', '..', '..', '.github', 'workflows', 'ci.yml');

// Steps allowed to save in the queue, each with its reason.
const SANCTIONED = new Map([
  // A fixed key: saved once on a ref that a later run reads, then every run hits and nothing saves again.
  ['docs-build:~/.cache/setup-chrome', 'static key setup-chrome-<os>-stable-v1: saves once, then only restores'],
]);

/** A job can run in the merge queue unless its `if:` pins it to pull requests. */
const inQueue = (job) => !/github\.event_name\s*==\s*'pull_request'/.test(String(job.if ?? ''));

/** Problems with the workflow, empty when no queue job saves a cache. */
function check(doc) {
  const problems = [];
  for (const [id, job] of Object.entries(doc.jobs ?? {})) {
    if (!inQueue(job)) continue;
    for (const step of job.steps ?? []) {
      const uses = String(step.uses ?? '');
      const offQueue = /!=\s*'merge_group'/.test(String(step.if ?? ''));
      if (/^actions\/cache@/.test(uses) && !offQueue && !SANCTIONED.has(`${id}:${step.with?.path}`)) {
        problems.push(`${id}: "${step.name ?? uses}" saves a cache in the merge queue; use actions/cache/restore there`);
      }
      if (/^actions\/setup-node@/.test(uses) && step.with?.cache && !/merge_group/.test(String(step.with.cache))) {
        problems.push(`${id}: setup-node caches npm in the merge queue (cache: ${step.with.cache})`);
      }
    }
  }
  return problems;
}

const load = () => YAML.parse(fs.readFileSync(CI, 'utf8'));

test('no cache step written in ci.yml saves from the merge queue', () => {
  assert.deepEqual(check(load()), []);
});

test('failing arms: each way back to a queue save is caught', () => {
  const mutate = (fn) => {
    const doc = load();
    fn(doc.jobs);
    return check(doc);
  };
  const step = (job, re) => job.steps.find((s) => re.test(String(s.uses ?? '')) || re.test(String(s.name ?? '')));
  // A queue-only job's puppeteer step goes back to actions/cache.
  assert.notDeepEqual(mutate((j) => { step(j.integration, /cache\/restore/).uses = 'actions/cache@v4'; }), []);
  // setup-node's npm cache comes back unconditionally.
  assert.notDeepEqual(mutate((j) => { step(j.lint, /setup-node/).with.cache = 'npm'; }), []);
  // ...or in a queue-only job.
  assert.notDeepEqual(mutate((j) => { step(j['unit-node24'], /setup-node/).with.cache = 'npm'; }), []);
  // The PR-only guard on player-webkit's saving step goes.
  assert.notDeepEqual(mutate((j) => { delete step(j['player-webkit'], /\(pull request\)/).if; }), []);
  // A new job with a saving cache.
  assert.notDeepEqual(mutate((j) => { j.extra = { 'runs-on': 'ubuntu-24.04', steps: [{ uses: 'actions/cache@v4', with: { path: '~/x', key: 'k' } }] }; }), []);
  // A PR-only job may still save: golden-diff keeps actions/cache.
  assert.deepEqual(mutate(() => {}), []);
});
