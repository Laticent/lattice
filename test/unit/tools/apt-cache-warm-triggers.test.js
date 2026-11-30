/**
 * apt-cache-warm.yml warms on every merge to main, not only on GitHub's best-effort schedule.
 *
 * Why: the `23,53 * * * *` schedule fired 5 times in two days on 2026-11-29 and 11-30, not ~96, so `main`'s
 * apt and Playwright entries went 9 hours unwarmed while the caches sat at GitHub's 10 GB limit, which
 * evicts the least recently used (engineering/gotchas/ci.md). The owner approved a push trigger on 2026-11-30.
 *
 * The contract: `push` on `main` with no `paths` filter, the schedule kept as a backstop, and one concurrency
 * group per ref that never cancels a run in flight (a burst of merges collapses into one run plus one pending,
 * and a cancelled warm run could leave an entry half saved).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const YAML = require('yaml');

const FILE = path.resolve(__dirname, '..', '..', '..', '.github', 'workflows', 'apt-cache-warm.yml');

/** Problems with the warmer's triggers, empty when they hold the contract. */
function check(doc) {
  const on = doc.on ?? doc[true] ?? {};
  const problems = [];
  const push = on.push;
  if (!push || !(push.branches ?? []).includes('main')) problems.push('push must trigger on main');
  if (push && (push.paths || push['paths-ignore'])) problems.push('push may not filter by path: every merge warms');
  if (!(on.schedule ?? []).some((s) => typeof s.cron === 'string')) problems.push('the schedule must stay as a backstop');
  const c = doc.concurrency ?? {};
  if (!String(c.group ?? '').includes('github.ref')) problems.push('the concurrency group must be per ref');
  if (c['cancel-in-progress'] !== false) problems.push('cancel-in-progress must be false');
  return problems;
}

const load = () => YAML.parse(fs.readFileSync(FILE, 'utf8'));

test('apt-cache-warm.yml warms on every push to main, with the schedule as a backstop', () => {
  assert.deepEqual(check(load()), []);
});

test('failing arms: each broken shape is caught', () => {
  const mutate = (fn) => {
    const doc = load();
    fn(doc.on ?? doc[true], doc);
    return check(doc);
  };
  assert.notDeepEqual(mutate((on) => { on.push.paths = ['docs/package-lock.json']; }), [], 'a path filter');
  assert.notDeepEqual(mutate((on) => { delete on.push; }), [], 'no push trigger');
  assert.notDeepEqual(mutate((on) => { on.push.branches = ['release']; }), [], 'push off main');
  assert.notDeepEqual(mutate((on) => { delete on.schedule; }), [], 'no schedule');
  assert.notDeepEqual(mutate((_, doc) => { doc.concurrency['cancel-in-progress'] = true; }), [], 'cancels in flight');
  assert.notDeepEqual(mutate((_, doc) => { doc.concurrency.group = 'apt-cache-warm'; }), [], 'one group for all refs');
});
