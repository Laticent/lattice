/**
 * Unit: tools/ci-stale-sweep.mjs, the hourly sweep that re-runs stale "head not built" runs (owner,
 * 2026-12-05, #3810). A stub GitHub: no network.
 */
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const YAML = require('yaml');

const ROOT = path.join(__dirname, '..', '..', '..');
let s;
before(async () => {
  s = await import(path.join(ROOT, 'tools', 'ci-stale-sweep.mjs'));
});

const ci = (conclusion, status = 'completed', started_at = '2026-12-05T10:00:00Z') => ({ name: 'ci', app: { slug: 'github-actions' }, status, conclusion, started_at });
const run = (id, conclusion, p = '.github/workflows/ci.yml') => ({ id, path: p, status: 'completed', conclusion });
const jobs = (changes) => [{ name: 'changes', conclusion: changes }, { name: 'ci', conclusion: 'failure' }];

test('re-runs only failed ci.yml runs that built nothing, on a head with a green ci', () => {
  const runs = [run(1, 'failure'), run(2, 'failure'), run(3, 'success'), run(4, 'failure', '.github/workflows/other.yml')];
  const changes = { 1: 'skipped', 2: 'success', 3: 'success', 4: 'skipped' };
  assert.deepEqual(s.staleRuns([ci('failure', 'completed', '2026-12-05T09:00:00Z'), ci('success')], runs, (id) => jobs(changes[id])), [1]);
  // The gate carries the NEWEST completed verdict: a real failure after the green build means nothing is stale.
  assert.deepEqual(s.staleRuns([ci('success', 'completed', '2026-12-05T09:00:00Z'), ci('failure')], runs, (id) => jobs(changes[id])), []);
  // A run re-run MAX_ATTEMPTS times is left alone.
  assert.deepEqual(s.staleRuns([ci('success')], [{ ...run(1, 'failure'), run_attempt: s.MAX_ATTEMPTS }], () => jobs('skipped')), []);
  // No green build: a failure is real until a build passes, so nothing is re-run.
  assert.deepEqual(s.staleRuns([ci('failure')], runs, (id) => jobs(changes[id])), []);
  assert.deepEqual(s.staleRuns([ci(null, 'in_progress')], runs, (id) => jobs(changes[id])), []);
  // Another app's green does not count.
  assert.deepEqual(s.staleRuns([{ ...ci('success'), app: { slug: 'x' } }], runs, (id) => jobs(changes[id])), []);
});

test('sweep: re-runs across open PRs, skips drafts, reports a PR it cannot read, and a dry run writes nothing', () => {
  const posted = [];
  const api = (ep, method = 'GET') => {
    if (method === 'POST') return posted.push(ep), null;
    if (ep.includes('/pulls?')) return [{ number: 10, draft: false, head: { sha: 'a'.repeat(40) } }, { number: 11, draft: true, head: { sha: 'b'.repeat(40) } }, { number: 12, draft: false, head: { sha: 'c'.repeat(40) } }];
    if (ep.includes(`commits/${'c'.repeat(40)}`)) throw new Error('rate limited');
    if (ep.includes('/check-runs')) return { check_runs: [ci('success')] };
    if (ep.includes('/actions/runs?head_sha')) return { workflow_runs: [run(7, 'failure')] };
    if (ep.includes('/jobs')) return { jobs: jobs('skipped') };
    throw new Error(`unexpected ${ep}`);
  };
  const lines = s.sweep({ repo: 'o/r', api });
  assert.deepEqual(posted, ['repos/o/r/actions/runs/7/rerun-failed-jobs']);
  assert.match(lines.join('\n'), /#10 a{7}: re-ran stale run 7/);
  assert.match(lines.join('\n'), /#12: skipped, GitHub could not be read \(rate limited\)/);
  assert.doesNotMatch(lines.join('\n'), /#11/);
  posted.length = 0;
  assert.match(s.sweep({ repo: 'o/r', api, dryRun: true }).join('\n'), /would re-run stale run 7/);
  assert.deepEqual(posted, []);
});

test('the workflow runs hourly, holds actions: write and nothing broader, and never cancels a sweep', () => {
  const wf = YAML.parse(fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'ci-stale-sweep.yml'), 'utf8'));
  assert.match(wf.on.schedule[0].cron, /^\d+ \* \* \* \*$/);
  assert.deepEqual(wf.permissions, { contents: 'read', 'pull-requests': 'read', actions: 'write' });
  assert.equal(wf.concurrency['cancel-in-progress'], false);
  assert.match(wf.jobs.sweep.steps.at(-1).run, /tools\/ci-stale-sweep\.mjs/);
});
