/**
 * Build on a signal, not on every push (`.github/workflows/ci.yml`, plan #3656 slice 8).
 *
 * The workflow's own expressions are evaluated here, against the event payloads GitHub sends, by a small
 * evaluator for the subset they use (==, !=, &&, ||, !, parentheses, contains, startsWith, fromJSON, format,
 * with GitHub's case-blind string comparison). So the test reads what the YAML says, not a copy of it.
 *
 * What it pins: which events build (non-draft open/reopen, ready_for_review, the `ci:run` label, a push to a
 * bot branch) and which do not (a plain push, any draft event, an unrelated label); that `changes`, `lint` and
 * `unit` carry the same signal; that an unsignalled run never shares a concurrency group with a build, so a
 * push never cancels one; and that the label is consumed by a job that holds `pull-requests: write` alone.
 * The gate's verdict on an unsignalled head is pinned in ci-gate-cancelled-tier.test.js.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const YAML = require('yaml');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const ci = YAML.parse(fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8'));

/** Tokens of a GitHub Actions expression. */
function tokenize(src) {
  const out = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === "'") {
      let j = i + 1;
      let v = '';
      for (;;) {
        if (j >= src.length) throw new Error(`unterminated string in ${src}`);
        if (src[j] === "'" && src[j + 1] === "'") { v += "'"; j += 2; continue; }
        if (src[j] === "'") break;
        v += src[j++];
      }
      out.push({ t: 'str', v });
      i = j + 1;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (['==', '!=', '&&', '||'].includes(two)) { out.push({ t: 'op', v: two }); i += 2; continue; }
    if ('!(),'.includes(c)) { out.push({ t: 'op', v: c }); i++; continue; }
    const m = /^[A-Za-z_][\w-]*(\.[\w*-]+)*/.exec(src.slice(i));
    if (!m) throw new Error(`cannot read ${src.slice(i)}`);
    out.push({ t: 'id', v: m[0] });
    i += m[0].length;
  }
  return out;
}

const lower = (v) => (typeof v === 'string' ? v.toLowerCase() : v);
const truthy = (v) => !(v === null || v === undefined || v === false || v === '' || v === 0);
const FUNCS = {
  contains: (a, b) => (Array.isArray(a) ? a.some((x) => lower(x) === lower(b)) : String(a ?? '').toLowerCase().includes(String(b ?? '').toLowerCase())),
  startsWith: (a, b) => String(a ?? '').toLowerCase().startsWith(String(b ?? '').toLowerCase()),
  fromJSON: (a) => JSON.parse(a),
  format: (f, ...args) => f.replace(/\{(\d+)\}/g, (_m, n) => String(args[Number(n)])),
};

/** Evaluate `src` against `ctx` (an object of contexts). Unknown properties read as null, as in Actions. */
function evaluate(src, ctx) {
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p];
  const eat = (v) => {
    if (!toks[p] || toks[p].v !== v) throw new Error(`expected ${v} in ${src}`);
    p++;
  };
  const resolve = (id) => {
    const parts = id.split('.');
    // `labels.*.name`: a property filter over an array.
    let cur = [ctx];
    let star = false;
    for (const part of parts) {
      if (part === '*') { star = true; cur = cur.flatMap((x) => (Array.isArray(x) ? x : [])); continue; }
      cur = cur.map((x) => (x == null ? null : x[part]));
    }
    return star ? cur.filter((x) => x != null) : cur[0] ?? null;
  };
  function primary() {
    const t = peek();
    if (t.v === '(') { eat('('); const v = or(); eat(')'); return v; }
    if (t.v === '!') { eat('!'); return !truthy(primary()); }
    if (t.t === 'str') { p++; return t.v; }
    if (t.t === 'id') {
      p++;
      if (peek()?.v === '(') {
        eat('(');
        const args = [];
        if (peek().v !== ')') { args.push(or()); while (peek().v === ',') { eat(','); args.push(or()); } }
        eat(')');
        if (!FUNCS[t.v]) throw new Error(`unknown function ${t.v}`);
        return FUNCS[t.v](...args);
      }
      if (t.v === 'true') return true;
      if (t.v === 'false') return false;
      return resolve(t.v);
    }
    throw new Error(`unexpected ${t.v} in ${src}`);
  }
  function cmp() {
    let l = primary();
    while (peek() && (peek().v === '==' || peek().v === '!=')) {
      const op = toks[p++].v;
      const r = primary();
      const eq = lower(l ?? null) === lower(r ?? null);
      l = op === '==' ? eq : !eq;
    }
    return l;
  }
  function and() { let l = cmp(); while (peek()?.v === '&&') { p++; const r = cmp(); l = truthy(l) ? r : l; } return l; }
  function or() { let l = and(); while (peek()?.v === '||') { p++; const r = and(); l = truthy(l) ? l : r; } return l; }
  const v = or();
  if (p !== toks.length) throw new Error(`trailing tokens in ${src}`);
  return v;
}

/** `${{ … }}` → the inner expression; a job `if:` is the expression itself. */
const inner = (s) => (/^\$\{\{([\s\S]*)\}\}$/.exec(String(s).trim())?.[1] ?? String(s)).trim();
/** Interpolate every `${{ … }}` in a template string. */
const interpolate = (s, ctx) => String(s).replace(/\$\{\{([\s\S]*?)\}\}/g, (_m, e) => String(evaluate(e, ctx)));

/** The contexts for one event. */
function event({ name = 'pull_request', action = 'synchronize', draft = false, label = null, labels = [], headRef = 'claude/work', runId = '7' } = {}) {
  return {
    github: {
      event_name: name,
      ref: name === 'merge_group' ? 'refs/heads/gh-readonly-queue/main/pr-1-abc' : 'refs/pull/1/merge',
      head_ref: name === 'merge_group' ? '' : headRef,
      run_id: runId,
      event: name === 'merge_group' ? {} : { action, label: label ? { name: label } : undefined, pull_request: { draft, number: 1, labels: labels.map((n) => ({ name: n })) } },
    },
  };
}

const SIGNAL = ci.jobs.changes.if;
const builds = (e) => truthy(evaluate(SIGNAL, event(e)));

test('changes, lint and unit carry the same build signal', () => {
  assert.equal(ci.jobs.lint.if, SIGNAL);
  assert.equal(ci.jobs.unit.if, SIGNAL);
  assert.equal(ci.jobs.unit.needs, undefined, 'unit must never wait on changes');
});

test('the signals that build', () => {
  assert.ok(builds({ name: 'merge_group' }), 'the merge queue always builds');
  for (const action of ['opened', 'reopened', 'ready_for_review']) assert.ok(builds({ action }), action);
  assert.ok(builds({ action: 'labeled', label: 'ci:run' }), 'the ci:run label');
  assert.ok(builds({ action: 'labeled', label: 'CI:Run' }), 'GitHub compares strings case-blind');
  for (const headRef of ['dependabot/npm_and_yarn/x-1.2.3', 'chore/backlog-sync', 'chore/golden-bless', 'release/2026-11-30']) {
    assert.ok(builds({ action: 'synchronize', headRef }), `a push to the bot branch ${headRef}`);
  }
});

test('the events that do not build', () => {
  assert.ok(!builds({ action: 'synchronize' }), 'a plain push');
  assert.ok(!builds({ action: 'labeled', label: 'area:infra' }), 'an unrelated label');
  assert.ok(!builds({ action: 'labeled', label: 'ci:run', labels: [] , headRef: 'claude/x', draft: true }), 'ci:run on a draft');
  for (const action of ['opened', 'reopened', 'synchronize']) assert.ok(!builds({ action, draft: true }), `a draft ${action}`);
  assert.ok(!builds({ action: 'synchronize', headRef: 'chore/backlog-sync-2' }), 'a near-miss of a bot branch name');
  assert.ok(!builds({ action: 'synchronize', draft: true, headRef: 'dependabot/x' }), 'a draft bot push');
});

test('the trigger keeps synchronize, so a push gets a failing check rather than none, and adds labeled', () => {
  // Dropping synchronize would stall Dependabot, the backlog mirror and the nightly bless, which update by pushing.
  const types = ci.on.pull_request.types;
  for (const t of ['opened', 'synchronize', 'reopened', 'ready_for_review', 'labeled']) assert.ok(types.includes(t), t);
});

test('an unsignalled run never shares a concurrency group with a build, so a push never cancels one', () => {
  const group = (e) => interpolate(ci.concurrency.group, event(e));
  const signalled = group({ action: 'labeled', label: 'ci:run' });
  assert.equal(signalled, 'ci-refs/pull/1/merge');
  assert.equal(group({ action: 'ready_for_review' }), signalled);
  assert.equal(group({ action: 'synchronize', headRef: 'dependabot/x' }), signalled, 'a bot push supersedes an older bot build, as before');
  for (const e of [{ action: 'synchronize' }, { action: 'labeled', label: 'area:infra' }, { action: 'synchronize', draft: true }]) {
    const g = group({ ...e, runId: '99' });
    assert.notEqual(g, signalled, JSON.stringify(e));
    assert.match(g, /-unsignalled-99$/);
  }
  assert.equal(group({ name: 'merge_group' }), 'ci-refs/heads/gh-readonly-queue/main/pr-1-abc');
});

test('every build signal agrees with the concurrency split', () => {
  // The two expressions are written separately; any event one calls signalled the other must too.
  const cases = [];
  for (const action of ['opened', 'reopened', 'ready_for_review', 'synchronize', 'labeled']) {
    for (const draft of [false, true]) {
      for (const label of [null, 'ci:run', 'area:infra']) {
        for (const labels of [[], ['ci:run'], ['area:infra']]) {
          for (const headRef of ['claude/work', 'dependabot/x', 'chore/golden-bless']) cases.push({ action, draft, label, labels, headRef });
        }
      }
    }
  }
  for (const e of cases) {
    const own = /-unsignalled-/.test(interpolate(ci.concurrency.group, event(e)));
    assert.equal(own, !builds(e), JSON.stringify(e));
  }
});

test('the ci:run label is consumed by a one-step job that alone holds pull-requests: write', () => {
  const job = ci.jobs['ci-run-label'];
  assert.deepEqual(job.permissions, { 'pull-requests': 'write' });
  assert.equal(job.steps.length, 1);
  assert.match(job.steps[0].run, /gh api -X DELETE "repos\/\$\{\{ github\.repository \}\}\/issues\/\$\{\{ github\.event\.pull_request\.number \}\}\/labels\/ci:run"/);
  assert.ok(!ci.jobs.ci.needs.includes('ci-run-label'), 'a failed removal changes no verdict');
  const consumes = (e, changes) => truthy(evaluate(job.if, { ...event(e), needs: { changes: { result: changes } } }));
  assert.ok(consumes({ action: 'labeled', label: 'ci:run', labels: ['ci:run'] }, 'success'));
  assert.ok(consumes({ action: 'ready_for_review', labels: ['ci:run', 'area:infra'] }, 'success'), 'a label set on a draft is spent by the ready build');
  assert.ok(!consumes({ action: 'synchronize', labels: ['area:infra'] }, 'skipped'), 'an unsignalled run does not spend a label');
  assert.ok(consumes({ action: 'synchronize', labels: ['ci:run'] }, 'success'), 'a push that carries ci:run builds, so it spends it (#3926)');
  assert.ok(!consumes({ action: 'labeled', label: 'area:infra', labels: ['area:infra'] }, 'success'));
  assert.ok(!consumes({ name: 'merge_group' }, 'success'));
  for (const [name, j] of Object.entries(ci.jobs)) {
    if (name === 'ci-run-label' || name === 'ci' || name === 'golden-diff') continue;
    assert.notEqual(j.permissions?.['pull-requests'], 'write', `${name}: pull-requests: write belongs to ci-run-label, ci and golden-diff only`);
  }
});

test('the label exists in the taxonomy', () => {
  const labels = JSON.parse(fs.readFileSync(path.join(ROOT, '.github', 'labels.json'), 'utf8'));
  assert.ok(labels.some((l) => l.name === 'ci:run'));
});

test('a second signal on the same head queues behind the build in flight instead of cancelling it', () => {
  // Checker on #3659: `gh pr create --label ci:run` raises `opened` then `labeled` on one head; cancelling the
  // first build would leave a red `ci` (a tier canceled on the current head) and a failure webhook.
  const cancels = (e) => truthy(evaluate(inner(ci.concurrency['cancel-in-progress']), event(e)));
  assert.ok(!cancels({ action: 'labeled', label: 'ci:run' }));
  assert.ok(!cancels({ action: 'ready_for_review' }));
  assert.ok(cancels({ action: 'synchronize', headRef: 'dependabot/x' }), 'a bot push supersedes the older bot build');
  assert.ok(cancels({ action: 'opened' }));
});

test('a push that already carries the ci:run label builds: the label raced the push (#3916, #3926)', () => {
  // #3926, 2026-12-07: ci:run added at 01:38:06, a few seconds after a push GitHub had not yet registered.
  // The labeled run built the OLD head (01:38:09), the push's own run (01:38:11) carried the label but was
  // unsignalled, and the label was spent at 01:38:36: the new head was never built until someone re-added it.
  assert.ok(builds({ action: 'synchronize', labels: ['ci:run'] }), 'a push that carries ci:run');
  assert.ok(builds({ action: 'synchronize', labels: ['area:infra', 'CI:Run'] }), 'case-blind, among other labels');
  assert.ok(!builds({ action: 'synchronize', labels: ['area:infra'] }), 'a plain push still builds nothing');
  assert.ok(!builds({ action: 'synchronize', labels: ['ci:run'], draft: true }), 'never on a draft');
  // It is a build, so it shares the signalled group and supersedes the stale labeled run on the old head.
  const group = (e) => interpolate(ci.concurrency.group, event(e));
  assert.equal(group({ action: 'synchronize', labels: ['ci:run'] }), 'ci-refs/pull/1/merge');
  // And it spends the label, like any signalled build.
  const job = ci.jobs['ci-run-label'];
  assert.ok(truthy(evaluate(job.if, { ...event({ action: 'synchronize', labels: ['ci:run'] }), needs: { changes: { result: 'success' } } })));
});
