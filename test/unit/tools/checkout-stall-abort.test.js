/**
 * EVERY WORKFLOW THAT CHECKS OUT ABORTS A STALLED FETCH.
 *
 * actions/checkout's `git fetch --depth=1` sometimes stalls on GitHub's side for about ten minutes
 * with no byte sent, and nothing aborts it: integration shard 1/5 ejected #4580 (run 52115741486)
 * and #4589 (run 52166239366) at its 25-minute cap on 2026-12-27. It most likely also crawls: unit
 * shard 1/2 ejected #4594 (run 52279369378) after 20 minutes on 2026-12-28, with a 1 KB/s limit set. Git
 * aborts a transfer that stays under GIT_HTTP_LOW_SPEED_LIMIT bytes/s for GIT_HTTP_LOW_SPEED_TIME
 * seconds, and checkout runs the fetch inside its RetryHelper (3 tries, 10-20 s apart), so a stall
 * or a crawl costs about 75 s instead of the job's cap. A healthy fetch ends in 15-20 s, before the
 * 60 s window (engineering/gotchas/ci.md, "A checkout sits in Fetching the repository for ten
 * minutes"; owner's calls 2026-12-27 and 2026-12-28).
 *
 * The values sit in each workflow's top-level `env:`. A new workflow with a checkout and no block,
 * a loosened top-level value, or a job or step `env:` that overrides either key fails here.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readdirSync, readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const YAML = require('yaml');

/** Every workflow as [file name, text]. */
function workflows() {
  const dir = resolve(__dirname, '../../../.github/workflows');
  return readdirSync(dir)
    .filter((f) => f.endsWith('.yml'))
    .map((f) => [f, readFileSync(resolve(dir, f), 'utf8')]);
}

const WANT = { GIT_HTTP_LOW_SPEED_LIMIT: 1000000, GIT_HTTP_LOW_SPEED_TIME: 60 };

/** The problems with one workflow's text: [] when it has no checkout or carries both values. */
function stallAbortProblems(name, text) {
  const doc = YAML.parse(text) || {};
  const jobs = Object.entries(doc.jobs || {});
  const checksOut = jobs.some(([, job]) =>
    (job.steps || []).some((step) => /^actions\/checkout@/.test(String(step.uses || ''))),
  );
  if (!checksOut) return [];
  const env = doc.env || {};
  const problems = Object.entries(WANT)
    .filter(([key, value]) => env[key] !== value)
    .map(([key, value]) => `${name}: top-level env ${key} is ${env[key] ?? 'unset'}, want ${value}`);
  // A job or step env wins over the top level, so any override that differs switches the abort off there.
  for (const [jobId, job] of jobs) {
    const scopes = [[`job ${jobId}`, job.env], ...(job.steps || []).map((step, i) => [`job ${jobId} step ${i + 1}`, step.env])];
    for (const [where, scoped] of scopes) {
      for (const [key, value] of Object.entries(WANT)) {
        if (scoped && typeof scoped === 'object' && key in scoped && scoped[key] !== value) {
          problems.push(`${name}: ${where} env sets ${key} to ${scoped[key]}, want ${value} or no override`);
        }
      }
    }
  }
  return problems;
}

test('every workflow with a checkout sets the stall abort at the top level', () => {
  const all = workflows();
  assert.deepEqual(all.flatMap(([name, text]) => stallAbortProblems(name, text)), []);
  // Guard against a vacuous pass: the walk must have seen the checkouts.
  const withCheckout = all.filter(([, text]) => text.includes('actions/checkout@'));
  assert.ok(withCheckout.length >= 40, `saw ${withCheckout.length} workflows with a checkout`);
});

test('a checkout with no block, a loosened value, or a step-only block fails', () => {
  const job = 'jobs:\n  a:\n    runs-on: ubuntu-24.04\n    steps:\n      - uses: actions/checkout@v4\n';
  assert.equal(stallAbortProblems('none.yml', job).length, 2);
  assert.deepEqual(
    stallAbortProblems('loose.yml', `env:\n  GIT_HTTP_LOW_SPEED_LIMIT: 1000000\n  GIT_HTTP_LOW_SPEED_TIME: 600\n${job}`),
    ['loose.yml: top-level env GIT_HTTP_LOW_SPEED_TIME is 600, want 60'],
  );
  // The 1 KB/s limit caught a stall but not a crawl (#4594, run 52279369378): it now fails.
  assert.deepEqual(
    stallAbortProblems('kb.yml', `env:\n  GIT_HTTP_LOW_SPEED_LIMIT: 1000\n  GIT_HTTP_LOW_SPEED_TIME: 60\n${job}`),
    ['kb.yml: top-level env GIT_HTTP_LOW_SPEED_LIMIT is 1000, want 1000000'],
  );
  const stepOnly = `${job}        env:\n          GIT_HTTP_LOW_SPEED_LIMIT: 1000000\n          GIT_HTTP_LOW_SPEED_TIME: 60\n`;
  assert.equal(stallAbortProblems('step.yml', stepOnly).length, 2);
});

test('a job or step env that overrides either key fails; one that repeats the value passes', () => {
  const top = 'env:\n  GIT_HTTP_LOW_SPEED_LIMIT: 1000000\n  GIT_HTTP_LOW_SPEED_TIME: 60\n';
  const jobOff = `${top}jobs:\n  a:\n    env:\n      GIT_HTTP_LOW_SPEED_TIME: 0\n    steps:\n      - uses: actions/checkout@v4\n`;
  assert.deepEqual(stallAbortProblems('job.yml', jobOff), [
    'job.yml: job a env sets GIT_HTTP_LOW_SPEED_TIME to 0, want 60 or no override',
  ]);
  const stepOff = `${top}jobs:\n  a:\n    steps:\n      - uses: actions/checkout@v4\n        env:\n          GIT_HTTP_LOW_SPEED_LIMIT: 1\n`;
  assert.deepEqual(stallAbortProblems('step.yml', stepOff), [
    'step.yml: job a step 1 env sets GIT_HTTP_LOW_SPEED_LIMIT to 1, want 1000000 or no override',
  ]);
  const same = `${top}jobs:\n  a:\n    env:\n      GIT_HTTP_LOW_SPEED_TIME: 60\n    steps:\n      - uses: actions/checkout@v4\n`;
  assert.deepEqual(stallAbortProblems('same.yml', same), []);
});

test('a workflow with no checkout needs no block, and a full block passes', () => {
  assert.deepEqual(stallAbortProblems('x.yml', 'jobs:\n  a:\n    steps:\n      - run: echo hi\n'), []);
  const ok = 'env:\n  GIT_HTTP_LOW_SPEED_LIMIT: 1000000\n  GIT_HTTP_LOW_SPEED_TIME: 60\njobs:\n  a:\n    steps:\n      - uses: actions/checkout@v4\n';
  assert.deepEqual(stallAbortProblems('ok.yml', ok), []);
});
