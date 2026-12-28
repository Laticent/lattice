// A SPARSE CHECKOUT puts only the listed paths on disk, and it has two ways to fail that every
// full-tree test misses (engineering/gotchas/ci.md, "A sparse checkout").
//
// 1. A file the job reads is not in the list. A tool that loads a sibling the list does not carry
//    dies with MODULE_NOT_FOUND in CI while `npm test` stays green (stop-merges.yml, after #4552).
// 2. The checkout itself stalls with no retry. actions/checkout v4 fetches a sparse checkout with
//    `--filter=blob:none` inside its RetryHelper, then `git checkout` fetches the listed files'
//    contents lazily, OUTSIDE that retry. Under GIT_HTTP_LOW_SPEED_* a stall there fails the step
//    in 60 s. So every sparse checkout is `id:` + `continue-on-error: true`, and the step right
//    after it is the same checkout again, gated on the first one's failure.
//
// This file reads every job with a sparse checkout and checks both: the retry pair's shape, and
// that every path the job's steps read (`node <file>`, `uses: ./<dir>`, a github-script
// `${process.env.GITHUB_WORKSPACE}/<file>` or `readFileSync('<file>')`, and what those files load
// in turn) lies inside the list. Then it copies the list into an empty folder and imports every
// listed tool that guards its main.
const fs = require('node:fs');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { pathToFileURL } = require('node:url');
const { execFileSync } = require('node:child_process');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const YAML = require('yaml');

const ROOT = path.join(__dirname, '..', '..', '..');
const WORKFLOWS = path.join(ROOT, '.github', 'workflows');

const isCheckout = (step) => /^actions\/checkout@/.test(step?.uses || '');
const sparseOf = (step) => step?.with?.['sparse-checkout'];

/** A checkout's sparse list as repo paths, and whether it is cone mode (the default). PURE. */
function sparseSpec(step) {
  const raw = sparseOf(step);
  if (!raw) return null;
  const list = String(raw)
    .split('\n')
    .map((l) => l.trim().replace(/^\/+|\/+$/g, ''))
    .filter(Boolean);
  return { list, cone: step.with['sparse-checkout-cone-mode'] !== false };
}

/**
 * Is a repo path on disk after this sparse checkout? PURE.
 * Cone mode: everything under a listed folder, plus the files directly in each of its parent
 * folders (the root included). Non-cone: the listed path itself, or anything under it.
 */
function covers(spec, file) {
  const p = file.replace(/^\.\//, '');
  if (spec.list.some((d) => p === d || p.startsWith(`${d}/`))) return true;
  if (!spec.cone) return false;
  const dir = path.posix.dirname(p);
  return spec.list.some((d) => dir === '.' || d === dir || d.startsWith(`${dir}/`));
}

/**
 * A sparse checkout's retry problem, or null when the pair is right. PURE.
 * `steps[i]` is the sparse checkout; the next step must be the identical checkout, run only when
 * this one failed, and not itself allowed to fail (so a second stall fails the job by name).
 */
function retryProblem(steps, i) {
  const first = steps[i];
  if (!first.id) return 'has no `id:`, so no retry can read its outcome';
  if (first['continue-on-error'] !== true) return 'is not `continue-on-error: true`, so a stall fails the job before the retry runs';
  const retry = steps[i + 1];
  if (!isCheckout(retry)) return 'is not followed by its retry (the same checkout step again)';
  if (retry.uses !== first.uses) return `retry uses ${retry.uses}, not ${first.uses}`;
  if (JSON.stringify(retry.with) !== JSON.stringify(first.with)) return 'retry has a different `with:` than the first attempt';
  // Exactly the failure test, after the first attempt's own `if:` when it has one: a substring
  // match let `… == 'failure' || true` (always runs) and `… && false` (never runs) through.
  const want = `steps.${first.id}.outcome == 'failure'`;
  const sp = (x) => String(x || '').replace(/\s+/g, ' ').trim();
  const cond = sp(retry.if);
  if (!cond.includes(want)) return `retry's \`if:\` does not read \`${want}\``;
  if (first.if && !cond.includes(sp(first.if))) return "retry's `if:` drops the first attempt's own condition";
  if (cond !== (first.if ? `${sp(first.if)} && ${want}` : want)) return `retry's \`if:\` must be exactly \`${first.if ? `${sp(first.if)} && ` : ''}${want}\``;
  if (retry['continue-on-error']) return 'retry is continue-on-error, so a second stall would pass silently';
  return null;
}

/** The repo paths a job's steps read directly. PURE. */
function jobReads(steps) {
  const out = new Set();
  for (const s of steps) {
    if (/^\.\//.test(s.uses || '')) out.add(`${s.uses.replace(/^\.\//, '').replace(/\/$/, '')}/action.yml`);
    for (const m of String(s.run || '').matchAll(/(?:^|[\s;&|(])node\s+(?:--[\w-]+\s+)*["']?(?:\$GITHUB_WORKSPACE\/|\$\{GITHUB_WORKSPACE\}\/)?([\w./-]+\.(?:m?js|cjs))/gm)) out.add(m[1]);
    const script = String(s.with?.script || '');
    for (const m of script.matchAll(/\$\{process\.env\.GITHUB_WORKSPACE\}\/([\w./-]+)/g)) out.add(m[1]);
    for (const m of script.matchAll(/readFileSync\(\s*['"`]([\w./-]+)['"`]/g)) out.add(m[1]);
  }
  return [...out].map((p) => p.replace(/^\.\//, ''));
}

/** The repo files a JS file loads or reads by literal path: relative imports, and `path.join(ROOT, '…')`. */
function fileReads(rel) {
  const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  const dir = path.posix.dirname(rel);
  const out = new Set();
  const rels = [
    ...src.matchAll(/\brequire\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g),
    ...src.matchAll(/\bfrom\s+['"](\.{1,2}\/[^'"]+)['"]/g),
    ...src.matchAll(/\bimport\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g),
    ...src.matchAll(/^\s*import\s+['"](\.{1,2}\/[^'"]+)['"]/gm),
  ];
  for (const m of rels) out.add(path.posix.normalize(`${dir}/${m[1]}`));
  // `path.join(ROOT, 'a', 'b/c.json')`: ROOT is the repo root in every tool here (asserted below by
  // the files existing); `path.join(__dirname, '…')` is relative to the file.
  // Two linear passes, not one nested quantifier (CodeQL js/redos): take the argument list, then
  // tokenize it. A quoted literal may hold a comma; any bare token (a variable) makes the call dynamic,
  // so it is skipped. A literal holding a parenthesis ends the list early; no tracked file has one.
  for (const m of src.matchAll(/path\.(?:join|resolve)\(\s*(ROOT|REPO|__dirname)\s*,([^()]*)\)/g)) {
    const tokens = [...m[2].matchAll(/(['"])([^'"]*)\1|[^\s,'"]+/g)];
    const parts = tokens.map((t) => (t[1] && t[2] ? t[2] : undefined));
    if (!parts.length || parts.includes(undefined)) continue;
    out.add(path.posix.normalize(m[1] === '__dirname' ? path.posix.join(dir, ...parts) : path.posix.join(...parts)));
  }
  const resolved = [];
  for (const p of out) {
    const hit = [p, `${p}.js`, `${p}.mjs`, `${p}.cjs`, `${p}/index.js`].find((c) => fs.existsSync(path.join(ROOT, c)) && fs.statSync(path.join(ROOT, c)).isFile());
    if (hit) resolved.push(hit);
  }
  return resolved;
}

/** Everything a job reads, following JS files transitively. */
function closure(steps) {
  const seen = new Set();
  const queue = jobReads(steps);
  while (queue.length) {
    const p = queue.shift();
    if (seen.has(p)) continue;
    seen.add(p);
    if (/\.(m?js|cjs)$/.test(p) && fs.existsSync(path.join(ROOT, p))) queue.push(...fileReads(p));
  }
  return [...seen];
}

/** Every sparse checkout in the repo's workflows: { id, steps, index, spec }. */
function sparseCheckouts() {
  const out = [];
  for (const wf of fs.readdirSync(WORKFLOWS).filter((f) => /\.ya?ml$/.test(f))) {
    const doc = YAML.parse(fs.readFileSync(path.join(WORKFLOWS, wf), 'utf8'));
    for (const [job, spec] of Object.entries(doc?.jobs || {})) {
      const steps = spec.steps || [];
      steps.forEach((s, i) => {
        if (!isCheckout(s) || !sparseOf(s)) return;
        // The retry itself is the second half of a pair, checked through the first.
        if (/\.outcome\s*==\s*'failure'/.test(String(s.if || '')) && isCheckout(steps[i - 1]) && sparseOf(steps[i - 1])) return;
        out.push({ id: `${wf}::${job}`, steps, index: i, spec: sparseSpec(s) });
      });
    }
  }
  return out;
}

const guardsMain = (src) => /import\.meta\.url === `file:\/\/\$\{process\.argv\[1\]\}`|require\.main === module/.test(src);

test('the sparse-list reader reads one-line, block and non-cone lists', () => {
  assert.deepEqual(sparseSpec({ uses: 'actions/checkout@v4', with: { 'sparse-checkout': 'tools/a.mjs' } }), { list: ['tools/a.mjs'], cone: true });
  assert.deepEqual(sparseSpec({ uses: 'actions/checkout@v4', with: { 'sparse-checkout': 'tools/a.mjs\ntools/b.mjs\n', 'sparse-checkout-cone-mode': false } }), {
    list: ['tools/a.mjs', 'tools/b.mjs'],
    cone: false,
  });
});

test('cone mode covers a folder, its subtree and the files of its parents; non-cone only what it names', () => {
  const cone = { list: ['.github/scripts'], cone: true };
  assert.ok(covers(cone, '.github/scripts/triage.js'));
  assert.ok(covers(cone, '.github/labels.json'), 'a file directly in a parent folder');
  assert.ok(covers(cone, 'package.json'), 'a root file');
  assert.ok(!covers(cone, '.github/workflows/ci.yml'), 'a sibling folder');
  assert.ok(!covers(cone, 'tools/x.js'));
  const exact = { list: ['tools/a.mjs'], cone: false };
  assert.ok(covers(exact, 'tools/a.mjs'));
  assert.ok(!covers(exact, 'tools/b.mjs'));
  assert.ok(!covers(exact, 'package.json'), 'non-cone carries no root files');
});

test('the retry check fails on each wrong shape (failing arms)', () => {
  const co = (extra = {}) => ({ uses: 'actions/checkout@v4', with: { 'sparse-checkout': 'tools' }, ...extra });
  const retry = (extra = {}) => co({ if: "steps.checkout.outcome == 'failure'", ...extra });
  const first = co({ id: 'checkout', 'continue-on-error': true });
  assert.equal(retryProblem([first, retry()], 0), null);
  assert.match(retryProblem([co(), retry()], 0), /no `id:`/);
  assert.match(retryProblem([co({ id: 'checkout' }), retry()], 0), /continue-on-error/);
  assert.match(retryProblem([first, { run: 'true' }], 0), /not followed by its retry/);
  assert.match(retryProblem([first, retry({ with: { 'sparse-checkout': '.github' } })], 0), /different `with:`/);
  assert.match(retryProblem([first, co()], 0), /does not read/);
  assert.match(retryProblem([first, retry({ 'continue-on-error': true })], 0), /second stall/);
  const gated = co({ id: 'checkout', 'continue-on-error': true, if: "github.event_name == 'merge_group'" });
  assert.match(retryProblem([gated, retry()], 0), /drops the first attempt's own condition/);
  assert.equal(retryProblem([gated, retry({ if: "github.event_name == 'merge_group' && steps.checkout.outcome == 'failure'" })], 0), null);
  assert.match(retryProblem([first, retry({ if: "steps.checkout.outcome == 'failure' || true" })], 0), /must be exactly/);
  assert.match(retryProblem([first, retry({ if: "steps.checkout.outcome == 'failure' && false" })], 0), /must be exactly/);
});

test('the read scan finds node entries, local actions and github-script reads', () => {
  const reads = jobReads([
    { uses: './.github/actions/apt-cached' },
    { run: 'set -e\nnode tools/a.mjs --x "$Y"\nif node "$GITHUB_WORKSPACE/tools/b.js"; then :; fi' },
    { with: { script: `require(\`\${process.env.GITHUB_WORKSPACE}/.github/scripts/c.js\`);\nfs.readFileSync('.github/labels.json')` } },
  ]);
  assert.deepEqual(reads.sort(), ['.github/actions/apt-cached/action.yml', '.github/labels.json', '.github/scripts/c.js', 'tools/a.mjs', 'tools/b.js']);
});

test('every sparse checkout is retried by an identical step gated on its failure', () => {
  const all = sparseCheckouts();
  for (const { id, steps, index } of all) {
    const problem = retryProblem(steps, index);
    assert.equal(problem, null, `${id}: the sparse checkout ${problem}`);
  }
  // Anti-vacuity: the gate every pull request waits on, and one nightly in the alarm family.
  assert.ok(all.some((c) => c.id === 'ci.yml::changes'), 'ci.yml::changes is found');
  assert.ok(all.some((c) => c.id === 'fit-nightly.yml::fit-report'), 'fit-nightly.yml::fit-report is found');
  assert.ok(all.length >= 15, `only ${all.length} sparse checkouts found — has the reader stopped matching?`);
});

test('every path a sparse job reads is inside its sparse list, and exists', () => {
  let checked = 0;
  for (const { id, steps, spec } of sparseCheckouts()) {
    for (const p of closure(steps)) {
      assert.ok(fs.existsSync(path.join(ROOT, p)), `${id}: reads ${p}, which is not in the tree`);
      assert.ok(covers(spec, p), `${id}: reads ${p}, outside its sparse list [${spec.list.join(', ')}]${spec.cone ? '' : ' (non-cone)'}`);
      checked++;
    }
  }
  assert.ok(checked >= 15, `only ${checked} reads checked — has the scan stopped matching?`);
});

test('the read check fails on a job that reads a file outside its list (failing arm)', () => {
  const spec = { list: ['.github/scripts'], cone: true };
  const reads = closure([{ run: 'node tools/sync-labels.js' }]);
  assert.ok(reads.includes('tools/sync-labels.js'));
  assert.ok(reads.includes('.github/labels.json'), 'follows path.join(ROOT, …) inside the tool');
  assert.ok(!covers(spec, 'tools/sync-labels.js'));
  const modelGuard = closure([{ run: 'node tools/check-model-ids.mjs --md x.md' }]);
  for (const f of ['docs/src/lib/models-config.js', 'docs/src/lib/provider-errors.js', 'docs/src/lib/models.config.json']) {
    assert.ok(modelGuard.includes(f), `follows a dynamic import or a ROOT read to ${f}`);
  }
});

test('every tool a sparse checkout runs loads with only the listed files', async () => {
  const tracked = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
  const checked = [];
  for (const { id, steps, spec } of sparseCheckouts()) {
    const entries = jobReads(steps).filter((p) => /\.m?js$/.test(p) && fs.existsSync(path.join(ROOT, p)) && guardsMain(fs.readFileSync(path.join(ROOT, p), 'utf8')));
    if (!entries.length) continue;
    const dir = fs.mkdtempSync(path.join(tmpdir(), 'sparse-'));
    for (const f of tracked.filter((t) => covers(spec, t) && fs.existsSync(path.join(ROOT, t)))) {
      fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
      fs.copyFileSync(path.join(ROOT, f), path.join(dir, f));
    }
    for (const f of entries) {
      await assert.doesNotReject(import(pathToFileURL(path.join(dir, f)).href), `${id}: ${f} must load with only [${spec.list.join(', ')}]`);
      checked.push(`${id}:${f}`);
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
  assert.ok(checked.includes('stop-merges.yml::stop:tools/stop-merges.mjs'), `stop-merges.yml is covered (checked: ${checked.join(', ')})`);
  assert.ok(checked.includes('ci-stale-sweep.yml::sweep:tools/ci-stale-sweep.mjs'), 'ci-stale-sweep.yml is covered');
});
