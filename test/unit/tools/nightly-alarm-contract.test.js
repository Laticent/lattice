/**
 * THE NIGHTLY ALARM CONTRACT.
 *
 * Six workflows watch `main` overnight and, by a contract this repo states
 * twice (`integration-nightly.yml`, `overflow-nightly.yml`), stay GREEN when
 * they find something — they file a rolling tracking issue instead. Run color
 * therefore carries no information about these checks: twelve consecutive
 * `integration-nightly` runs reported success while the tier was failing, and
 * that is the contract working as designed. THE ISSUE IS THE ONLY SIGNAL,
 * which puts the whole weight of the nightly tier on it being true.
 *
 * It was not. Until 2026-09-01 five of the six could open a rolling issue and
 * none could act on a recovery. An alarm that only ever fires is not an alarm:
 * after its first firing — likelier a harness failure than a real regression —
 * the thread reads as "the flaky nightly", and a genuine regression months
 * later arrives as a comment nobody reopens.
 *
 * WHY A TEST AND NOT A REVIEW NOTE. Every rule below is a shape somebody
 * already got wrong, and every one of them fails SILENTLY: the workflow is
 * valid YAML, the run is green, and the damage is a thread closed on a night
 * nothing was measured. Nothing else in the tree can see that.
 *
 * AN EARLIER VERSION OF THIS FILE WAS ITSELF THE PROBLEM IT DESCRIBES, and
 * the corrections are why three of these assertions look the way they do:
 *
 *  · Its lookup comparison read the raw shell text, which contains the
 *    VARIABLE `$MARKER` rather than its value — so the two sides were equal by
 *    construction for every job in the family and the assertion could not fail.
 *    Pointing a job's stand-down at a SIBLING'S marker passed. The markers are
 *    now RESOLVED from their assignments before anything is compared.
 *  · Its outcome check asked only that `outcome == 'success'` appeared
 *    SOMEWHERE in the `if:`. Reducing integration's six-arm guard to one arm
 *    passed. It now requires that every step whose OUTPUT the condition reads
 *    also has its OUTCOME guarded — the pairing is the rule, not the presence
 *    of the words.
 *  · Its `!= 'true'` ban matched one exact spelling, so removing a space
 *    evaded it. The condition is normalized first.
 *
 * WHAT IT DELIBERATELY DOES NOT ASSERT is nothing: the CLOSE/COMMENT posture
 * of every job is pinned below, because that judgment is the one most likely
 * to be got wrong quietly — and was.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const YAML = require('yaml');
const { spawnSync } = require('node:child_process');

const REPO = path.join(__dirname, '..', '..', '..');
const WF_DIR = path.join(REPO, '.github', 'workflows');

/**
 * A stand-down may CLOSE its thread only when a green night is real evidence
 * the condition cleared. That is true only of a check scored against the
 * commit in front of it. It is NOT true of a check scored against a COMMITTED
 * BASELINE, because blessing the baseline turns the check green without fixing
 * anything, and the run cannot tell the two apart — the re-bless would BE the
 * trigger. It is not true of a DIFFERENTIAL check either: a head-vs-base-24h
 * comparison comes back clean on night 2 because the base carries the
 * regression too.
 *
 * Both lists are exhaustive over the family and are checked for staleness in
 * both directions, so a new alarm cannot join without someone deciding which
 * it is.
 */
const CLOSES = {
  'preview-e2e-nightly.yml::e2e':
    'absolute — the gallery paints on this commit or it does not; there is no baseline to bless',
  'model-guard-nightly.yml::check':
    'absolute — the committed models.config.json against each provider\'s live list tonight; there ' +
    'is no baseline to bless, and moving a gone id into `retired` IS the fix',
  'modulepreload-coverage-nightly.yml::check':
    'absolute — islands under docs/src/pages/ against the ENTRIES list, both in the tree, and ' +
    'adding the missing entry IS the fix rather than a bless',
  'page-count-canary.yml::check':
    'absolute — the live pages, the pinned beacon file and the report host against this checkout, and each ' +
    'site\'s counts in the last 72 hours measured live; there is no baseline to bless, and shipping the loader, ' +
    'a new pin or fixing the site or token at Cloudflare IS the fix',
  'perf-nightly.yml::engine-perf':
    'differential, and closes NARROWLY because of it — only a thread whose body says the ' +
    'previous firing was a HARNESS failure (NOTHING WAS COMPARED). A false alarm is settled ' +
    'by one clean measurement; a real regression is not, and that one stays open. The body ' +
    'is the discriminator — read from the LATEST firing (the last comment, falling back to the ' +
    'body only for a thread with none), never the create-time body, which describes the FIRST ' +
    'firing forever. Its sibling `watch` job emits no such marker, which is why ' +
    'that one may not close at all',
};

/**
 * A CLOSER MUST PROVE IT MEASURED SOMETHING, and this names the output that
 * carries the count.
 *
 * `uncovered=false` / `failed=false` is each check's evidence of health — and it
 * is equally what a run that examined NOTHING produces. That is not theoretical
 * for either job here: exactly one page in the tree hydrates a `client:only`
 * island, the coverage scan is top-level-only by design, and `src/pages/studio/`
 * already exists, so moving that one page is an ordinary refactor that empties
 * the corpus and reports zero-of-zero as health.
 *
 * A job that only COMMENTS does not need this — a wrong comment is noise, a
 * wrong close destroys the thread. `perf-nightly.yml::engine-perf` is the one
 * closer with no entry, because it does not close unconditionally: it closes
 * inside a `case` on the latest firing, and the arm below holds it to that.
 */
const MEASUREMENT_FLOOR = {
  'preview-e2e-nightly.yml::e2e': { step: 'e2e', output: 'cases' },
  'modulepreload-coverage-nightly.yml::check': { step: 'check', output: 'islands' },
  'model-guard-nightly.yml::check': { step: 'check', output: 'checked' },
  'page-count-canary.yml::check': { step: 'check', output: 'checked' },
};

const COMMENTS_ONLY = {
  'live-check.yml::live':
    'a live site — one green run proves only that moment, and a CDN can still hold a stale page; a person closes',
  'integration-nightly.yml::nightly':
    'baseline-scored — test/oracle/family-*.json, test/oracle/player-contrast.json and the ' +
    'committed golden PDFs, each with its own bless script',
  'overflow-nightly.yml::overflow':
    'baseline-scored — the tool calls itself a RATCHET against committed per-deck clip counts, ' +
    'and overflow:bless raises the floor',
  'fit-nightly.yml::fit-report':
    'baseline-scored — a ratchet against committed per-layout clip, unreadable and lost counts in ' +
    'test/fit/baseline.json, and --bless raises the floor',
  // The suite runs in `e2e` legs (eight from 2026-10-29, twelve from 2026-12-04, sixteen from 2026-12-23, twenty from 2026-12-30); `e2e-report` joins them and owns the issue.
  'studio-e2e-nightly.yml::e2e-report':
    'baseline-scored — visual.spec.ts asserts toHaveScreenshot against committed snapshots; ' +
    'CI also retries once, so a flaky pass reads as green',
  'studio-e2e-nightly.yml::e2e-ai':
    'a live model, so one passing night is weaker evidence than it looks',
  'studio-e2e-nightly.yml::security':
    'absolute per run, but a sandbox leak can be intermittent, so one clean night (no retries) ' +
    'does not prove it gone',
  'studio-e2e-nightly.yml::firefox-webrtc':
    'absolute per run, but the cause it guards is the runner\'s network, which can pass one night ' +
    'and fail the next on the same image',
  'studio-e2e-nightly.yml::player-parity':
    'absolute per run, but the gap it guards depends on the deck: the 27 corpus decks matching tonight ' +
    'do not prove a new runtime stamp is absent from a deck outside it',
  'webkit-baselines-nightly.yml::audit':
    'absolute per run, but its tolerance lives in the workflow and the tool, and widening it ' +
    'turns a night green without moving a label — the same shape as a re-bless',
  'skillspector-nightly.yml::scan':
    'baseline-scored — .github/skillspector-baseline.yaml excuses reviewed findings, and adding a ' +
    'rule there turns a night green without changing a skill',
  'perf-nightly.yml::watch':
    'differential — head against a base ~24h old, and it emits no harness-failure marker to ' +
    'discriminate on',
  'checkout-time-nightly.yml::check':
    'limit-scored — the p95 and stall limits are committed in tools/checkout-time.mjs, and raising ' +
    'one turns a night green without making a checkout faster, the same shape as a re-bless',
};

/**
 * AGGREGATE ALERTS. A job that reads other jobs' `needs.*.result` rather than a
 * measuring step's outputs, so the stand-down arms (outputs paired with
 * outcomes, a measurement floor) have nothing to bind to. It is not scanned by
 * `alarmJobs()`; the arm "an aggregate alert" below pins what applies to it.
 * Each entry carries why it never closes its thread.
 */
const AGGREGATE_ALERTS = {
  'platform-suites.yml::alert':
    'it reports that a suite on another OS failed; one green night on one OS is not proof the ' +
    'platform gap is gone, so a person closes the issue',
};

/**
 * Shell comment lines, stripped. These workflows document the bugs they fixed
 * BY QUOTING THEM — `perf-nightly.yml` spells out the `--search "in:title …"`
 * form in prose precisely to say never to use it. A naive substring scan reads
 * the warning as the offense and fails the file carrying the fix.
 */
const code = (run) =>
  String(run || '')
    .split('\n')
    .filter((l) => !l.trim().startsWith('#'))
    .join('\n');

const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();

/**
 * The parts of an `if:` joined by `&&` at the top level, outside any parentheses. A guard has to be
 * one of these to bind: `a || github.ref == 'refs/heads/main'` mentions the guard and binds nothing,
 * and a text match passed it (#3269's card checker turned the fit filing step's `&&` into `||` and
 * this file stayed green).
 */
function topLevelConjuncts(cond) {
  const parts = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < cond.length; i++) {
    const ch = cond[i];
    if (ch === "'") {
      // A string literal: skip it whole, so a '(' or '||' inside one cannot hide or fake a real one.
      // GitHub escapes a quote inside a literal by doubling it.
      for (i++; i < cond.length; i++) {
        if (cond[i] === "'" && cond[i + 1] === "'") i++;
        else if (cond[i] === "'") break;
      }
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (depth === 0 && cond.startsWith('||', i)) return null;
    else if (depth === 0 && cond.startsWith('&&', i)) {
      parts.push(cond.slice(from, i).trim());
      from = i + 2;
      i++;
    }
  }
  parts.push(cond.slice(from).trim());
  return parts;
}
const MAIN_ONLY = "github.ref == 'refs/heads/main'";
/**
 * True only when the guard is one top-level `&&` part and nothing ORs around it. A top-level `||`
 * anywhere unbinds it, because `&&` binds tighter: `guard && x || y` is `(guard && x) || y`, which
 * files from a branch whenever `y` holds (the card checker's second-round mutation). An `if:` may be
 * written inside `${{ … }}`; that wrapper is stripped first.
 */
function bindsMainOnly(cond) {
  let c = norm(cond);
  const wrapped = /^\$\{\{([\s\S]*)\}\}$/.exec(c);
  if (wrapped) c = wrapped[1].trim();
  const parts = topLevelConjuncts(c);
  return !!parts && parts.some(isMainOnly);
}
function isMainOnly(part) {
  let p = part.trim();
  while (/^\(.*\)$/.test(p) && topLevelConjuncts(p.slice(1, -1)) !== null && balanced(p.slice(1, -1))) p = p.slice(1, -1).trim();
  const compact = p.replace(/\s+/g, '');
  const [lhs, rhs] = MAIN_ONLY.replace(/\s+/g, '').split('==');
  return compact === `${lhs}==${rhs}` || compact === `${rhs}==${lhs}`;
}
function balanced(s) {
  let d = 0;
  for (const ch of s) {
    if (ch === '(') d++;
    else if (ch === ')' && --d < 0) return false;
  }
  return d === 0;
}

/** A step that WRITES to an issue: opens, comments on, edits, closes or reopens one, through `gh` or the REST API. */
const ISSUE_WRITE = /\bgh issue (create|comment|edit|close|reopen)\b|\bgh api\b[^\n]*\/issues\b[^\n]*(-X|--method)\s*(POST|PATCH)|\bgh api\b[^\n]*(-X|--method)\s*(POST|PATCH)[^\n]*\/issues\b/;

/**
 * EVERY issue-writing step in a scheduled workflow, not only the jobs alarmJobs() finds by their
 * `gh issue create`. The main-only arm walks this wider set, so a new nightly that files through
 * `gh issue comment` or `gh api … /issues` is held to the guard too (#3269's maker-checker added a
 * probe nightly that posted through `gh api -X POST …/issues` and the suite stayed green).
 */
/** Scheduled jobs that write through the issues API but never to a ROLLING issue, each with why. */
const NOT_A_ROLLING_ISSUE = {
  'golden-bless.yml::bless':
    'it edits the verdict comment on its own bless PR (PRs are issues to the API); it never writes to a rolling alarm',
};

function issueWriters() {
  const out = [];
  for (const file of fs.readdirSync(WF_DIR).filter((f) => f.endsWith('.yml'))) {
    const doc = YAML.parse(fs.readFileSync(path.join(WF_DIR, file), 'utf8'));
    if (!doc?.on?.schedule) continue;
    for (const [job, spec] of Object.entries(doc.jobs || {})) {
      if (`${file}::${job}` in AGGREGATE_ALERTS || `${file}::${job}` in NOT_A_ROLLING_ISSUE) continue;
      for (const step of spec.steps || []) {
        if (ISSUE_WRITE.test(code(step.run))) out.push({ id: `${file}::${job}::${step.name || '(unnamed)'}`, step });
      }
    }
  }
  return out;
}

/**
 * A SPARSE CHECKOUT AND ITS RETRY. Every sparse checkout is `continue-on-error: true` and is
 * followed by the identical checkout, run only on its failure (sparse-checkout-tools.test.js,
 * engineering/gotchas/ci.md "A sparse checkout"). The first attempt's death cannot read as a
 * measured green: either the retry checks out and the job measures as normal, or the retry
 * fails, the job fails, and the measuring step never runs, which the stand-down's outcome guard
 * on that step already reads. Only that exact shape is exempt from the guard below.
 */
function retriedCheckout(steps, i) {
  const first = steps[i];
  const retry = steps[i + 1];
  const isCo = (s) => /^actions\/checkout@/.test(s?.uses || '');
  return (
    isCo(first) &&
    isCo(retry) &&
    retry.uses === first.uses &&
    JSON.stringify(retry.with) === JSON.stringify(first.with) &&
    // Exactly the failure test (after the first attempt's own `if:`, if any): `|| true` or `&& false` is not a retry.
    norm(retry.if) === (first.if ? `${norm(first.if)} && ` : '') + `steps.${first.id}.outcome == 'failure'` &&
    retry['continue-on-error'] !== true
  );
}

/** Every SCHEDULED job that files a rolling issue. */
function alarmJobs() {
  const out = [];
  for (const file of fs.readdirSync(WF_DIR).filter((f) => f.endsWith('.yml'))) {
    const doc = YAML.parse(fs.readFileSync(path.join(WF_DIR, file), 'utf8'));
    // Scoped to the NIGHTLY family on purpose. A one-shot dispatch workflow
    // that files an issue is not a rolling alarm, and demanding a stand-down of
    // it would redden `npm test` for an unrelated change.
    if (!doc?.on?.schedule) continue;
    for (const [job, spec] of Object.entries(doc.jobs || {})) {
      const steps = spec.steps || [];
      const filing = steps.find((s) => code(s.run).includes('gh issue create'));
      if (!filing) continue;
      if (`${file}::${job}` in AGGREGATE_ALERTS) continue;
      const standDown = steps.find((s) => /Stand down|Report .* on the rolling issue/.test(s.name || ''));
      out.push({ file, job, id: `${file}::${job}`, filing, standDown, steps });
    }
  }
  return out;
}

/** `MARKER='[x]'` / `TITLE='x'` assignments in a step, as a name→value map. */
function shellVars(step) {
  const vars = {};
  for (const m of code(step?.run).matchAll(/^\s*(MARKER|TITLE)='([^']*)'/gm)) vars[m[1]] = m[2];
  return vars;
}

/**
 * The `gh issue list …` lookup a step uses, whitespace-normalized AND WITH ITS
 * MARKER/TITLE RESOLVED. Resolving is the whole point: unresolved, every job in
 * the family shares one string and comparing them proves nothing.
 */
function lookup(step) {
  const m = code(step?.run).match(/ISSUE=\$\(gh issue list[\s\S]*?\)\n/);
  if (!m) return null;
  let text = norm(m[0]);
  for (const [k, v] of Object.entries(shellVars(step))) text = text.split(`$${k}`).join(v);
  return text;
}

/** The title the filing step would create, resolved. */
function createdTitle(step) {
  const m = code(step?.run).match(/--title "([^"]*)"/);
  if (!m) return null;
  let t = m[1];
  for (const [k, v] of Object.entries(shellVars(step))) t = t.split(`$${k}`).join(v);
  return t;
}

/**
 * EVERY `run:` BLOCK IN THE FAMILY MUST PARSE AS SHELL.
 *
 * This is the arm that was missing, and its absence shipped four broken steps.
 * A find/replace that rewrote these stand-downs from closing to commenting
 * escaped three quotes wrong — `."` became `.\"`, `echo ""` became `echo \""` —
 * and every other gate stayed green: the YAML is valid, `npm run lint` does not
 * read shell inside a string, `build:check` has no opinion, and the assertions
 * below all passed because they read the `if:` condition and grep the run text
 * for `gh issue close` without ever asking whether the script RUNS.
 *
 * BASH PARSES LAZILY, which is what makes this so quiet. `MARKER=…`, the issue
 * lookup and the `[ -n … ] || exit 0` early-exit all execute fine; the `{ … }`
 * group then fails to parse and bash aborts. So on a night with NO open thread
 * the early exit fires first and the step passes — and the break only surfaces
 * on the one night the step exists for: an open alarm and a green tier.
 *
 * Checked over every run block in every workflow, not just the stand-downs: the
 * defect was in a step this file already covered, so covering only what it
 * already knew about would have missed it.
 */
function shellParses(run) {
  const r = spawnSync('bash', ['-n'], { input: String(run), encoding: 'utf8' });
  return { ok: r.status === 0, err: (r.stderr || '').trim().split('\n')[0] };
}

test('every workflow run block is valid shell', () => {
  const offenders = [];
  let checked = 0;
  for (const file of fs.readdirSync(WF_DIR).filter((f) => f.endsWith('.yml'))) {
    const doc = YAML.parse(fs.readFileSync(path.join(WF_DIR, file), 'utf8'));
    for (const [job, spec] of Object.entries(doc?.jobs || {})) {
      for (const step of spec.steps || []) {
        if (!step.run) continue;
        checked++;
        const { ok, err } = shellParses(step.run);
        if (!ok) offenders.push(`${file} / ${job} / ${step.name || '(unnamed)'}: ${err}`);
      }
    }
  }
  // Anti-vacuity: a YAML shape change that stopped finding `run:` blocks would
  // otherwise pass this silently.
  assert.ok(checked >= 50, `expected >=50 run blocks across the workflows, found ${checked}`);
  assert.deepEqual(offenders, [], `unparseable shell in ${offenders.length} run block(s)`);
});

test('nightly alarm contract', async (t) => {
  const jobs = alarmJobs();

  await t.test('the alarm family is found at all', () => {
    // Anti-vacuity: every assertion below iterates `jobs`, so an empty list
    // would pass all of them silently — the exact failure this file is about.
    assert.ok(jobs.length >= 7, `expected >=7 scheduled issue-filing jobs, found ${jobs.length}`);
    const files = new Set(jobs.map((j) => j.file));
    for (const f of [
      'perf-nightly.yml', 'preview-e2e-nightly.yml', 'integration-nightly.yml',
      'modulepreload-coverage-nightly.yml', 'overflow-nightly.yml', 'studio-e2e-nightly.yml', 'fit-nightly.yml',
    ]) {
      assert.ok(files.has(f), `${f} no longer files a rolling issue — did it move or get renamed?`);
    }
  });

  await t.test('an aggregate alert is always()-guarded, bot-scoped, and never closes', () => {
    for (const id of Object.keys(AGGREGATE_ALERTS)) {
      const [file, job] = id.split('::');
      const doc = YAML.parse(fs.readFileSync(path.join(WF_DIR, file), 'utf8'));
      const spec = doc.jobs?.[job];
      assert.ok(spec, `${id} is listed in AGGREGATE_ALERTS but no longer exists — drop it`);
      assert.match(norm(spec.if), /always\(\)/, `${id}: the alert job lacks always(), so a failed needs mutes it`);
      assert.ok(spec.needs?.length >= 1, `${id}: reads no needs.* result`);
      const run = (spec.steps || []).map((s) => code(s.run)).join('\n');
      assert.ok(run.includes('gh issue create'), `${id}: files nothing`);
      assert.ok(!run.includes('gh issue close'), `${id}: closes a thread, but ${AGGREGATE_ALERTS[id]}`);
      assert.ok(!run.includes('--search "in:title'), `${id}: uses the tokenizing in:title search`);
      assert.match(run, /\.author\.login == \\"app\/github-actions\\"/, `${id}: lookup is not scoped to the bot author`);
    }
  });

  await t.test('every filing job can also act on a recovery', () => {
    for (const { id, standDown } of jobs) {
      assert.ok(standDown, `${id} files a rolling issue but can never act on a recovery`);
    }
  });

  await t.test('every job is classified as closing or commenting, and neither list is stale', () => {
    const classified = new Set([...Object.keys(CLOSES), ...Object.keys(COMMENTS_ONLY)]);
    for (const { id } of jobs) {
      assert.ok(
        classified.has(id),
        `${id} is a nightly alarm with no posture — decide whether a green night is evidence ` +
          'enough to CLOSE its thread, and say why in CLOSES or COMMENTS_ONLY',
      );
    }
    const live = new Set(jobs.map((j) => j.id));
    for (const id of classified) {
      assert.ok(live.has(id), `${id} is classified but is no longer a nightly alarm — drop it`);
    }
    for (const id of Object.keys(CLOSES)) {
      assert.ok(!COMMENTS_ONLY[id], `${id} is in both lists`);
    }
  });

  await t.test('a job closes its thread only if it is classified as able to', () => {
    // The one the first cut got wrong: four baseline-scored jobs closed on a
    // measured green, so the first night any of them fired would have been the
    // night after a bless — reporting a lowered bar as a recovery.
    for (const { id, standDown } of jobs) {
      if (!standDown) continue;
      const closes = code(standDown.run).includes('gh issue close');
      if (CLOSES[id]) {
        assert.ok(closes, `${id} is classified as able to close, but never closes — ${CLOSES[id]}`);
      } else {
        assert.ok(
          !closes,
          `${id} closes its thread, but a green night there is not evidence the condition ` +
            `cleared: ${COMMENTS_ONLY[id]}`,
        );
      }
    }
  });

  await t.test("a stand-down runs on always(), so a failing sibling step can't mute it", () => {
    // GitHub applies an implicit `success()` to any `if:` with no status
    // function, and these jobs deliberately let steps fail.
    for (const { id, standDown } of jobs) {
      if (!standDown) continue;
      assert.match(norm(standDown.if), /always\(\)/, `${id}: stand-down lacks always()`);
    }
  });

  await t.test("a FILING step runs on always() too — the half this contract kept missing", () => {
    // The stand-down arm above has existed for a while; this one has not, and the gap is
    // measurable. `perf-nightly.yml` alone has now had the SAME bug fixed by hand four separate
    // times, each fix a one-line `always() &&` on a filing step, each found by a human reading
    // the file rather than by this contract. The mute is silent by construction: GitHub applies
    // an implicit `success()` to any `if:` carrying no status function, so a filing step whose
    // job had ANY earlier step fail is skipped — including the artifact upload that runs AFTER
    // the verdict is already recorded in an output. A measured regression then files nothing,
    // which is this family's cardinal sin and is invisible in a green-looking run.
    //
    // Pinning it here makes the fifth instance impossible to land. Before this arm, deleting
    // `always() &&` from any filing step in the family passed the whole suite, lint, and
    // check-ownership.
    for (const { id, filing } of jobs) {
      if (!filing) continue;
      assert.match(norm(filing.if), /always\(\)/, `${id}: filing step lacks always()`);
    }
  });

  await t.test('a filing step writes to the rolling issue only from main, as its stand-down already does', () => {
    // These issues track `main`. A `workflow_dispatch` on a branch, which is how a fix to a
    // nightly gets proven, used to file through the unguarded steps, and the comment said
    // `main@<branch sha>`. On 2026-11-15 branch dispatches posted that way to the fit (#2989),
    // overflow (#2060) and integration (#1845) issues. A branch run still writes its report to
    // the job summary and artifacts. The guard must be a top-level `&&` part of the condition,
    // or it binds nothing. The aggregate alerts (AGGREGATE_ALERTS) are out of scope on purpose:
    // platform-suites alerts on manual runs by design and names the ref in what it files.
    const writers = issueWriters();
    assert.ok(writers.length >= jobs.length, `found ${writers.length} issue-writing steps for ${jobs.length} alarm jobs`);
    for (const { id, step } of writers) {
      assert.ok(bindsMainOnly(step.if), `${id}: this step can write to an issue from a branch dispatch`);
    }
  });

  await t.test('every step whose OUTPUT a stand-down reads has its OUTCOME guarded too', () => {
    // The pairing is the rule. An output is empty in every state where nothing
    // was measured — a cancellation, a step timeout, an earlier step that died
    // — so an output read without its outcome guard treats NOT MEASURED as
    // health. Checking that the words appear somewhere is not enough: it
    // accepted a six-arm guard reduced to one arm.
    for (const { id, standDown } of jobs) {
      if (!standDown) continue;
      const cond = norm(standDown.if);
      const read = new Set([...cond.matchAll(/steps\.([\w-]+)\.outputs\./g)].map((m) => m[1]));
      assert.ok(read.size > 0, `${id}: stand-down reads no step output at all — what is it keying on?`);
      for (const stepId of read) {
        assert.ok(
          new RegExp(`steps\\.${stepId}\\.outcome\\s*==\\s*'success'`).test(cond),
          `${id}: reads steps.${stepId}.outputs.* without guarding steps.${stepId}.outcome — ` +
            'an unmeasured night reads as green',
        );
      }
    }
  });

  await t.test('a stand-down weighs every arm the filing step weighs', () => {
    // Filing ORs its arms — ANY one red files. Standing down has to AND the
    // SAME arms, because any one still red means the condition has not cleared.
    // Checking only that each arm read is also outcome-guarded is not enough: it
    // is satisfied by a six-arm guard reduced to one, which is a stand-down that
    // reports the whole tier green on the strength of its first arm. Measured —
    // that mutation passed every other assertion in this file.
    const outputsRead = (cond) =>
      new Set([...norm(cond).matchAll(/steps\.([\w-]+)\.outputs\./g)].map((m) => m[1]));
    for (const { id, filing, standDown } of jobs) {
      if (!standDown) continue;
      const want = [...outputsRead(filing.if)].sort();
      const got = [...outputsRead(standDown.if)].sort();
      assert.ok(want.length > 0, `${id}: the filing step reads no step output — what does it key on?`);
      assert.deepEqual(
        got,
        want,
        `${id}: the filing step weighs [${want}] but the stand-down weighs [${got}] — ` +
          'an arm nobody re-checks is an arm that can stay red through a "recovery"',
      );
    }
  });

  await t.test("no stand-down compares an output with != 'true'", () => {
    // True for the empty string. Normalized first: the earlier spelling-exact
    // ban was evaded by deleting a space.
    for (const { id, standDown } of jobs) {
      if (!standDown) continue;
      assert.ok(
        !/!=\s*'true'/.test(norm(standDown.if)),
        `${id}: uses != 'true', which is satisfied by the empty output of a job that never ran`,
      );
    }
  });

  await t.test('no lookup uses the tokenizing in:title search', () => {
    // GitHub tokenizes `--search "in:title [preview-e2e]"` on the brackets and
    // the hyphen, so it matches human-authored issues and `.[0]` takes one.
    for (const { id, filing, standDown } of jobs) {
      for (const [what, step] of [['filing', filing], ['stand-down', standDown]]) {
        if (!step) continue;
        assert.ok(
          !code(step.run).includes('--search "in:title'),
          `${id}: ${what} step uses the tokenizing in:title search`,
        );
      }
    }
  });

  await t.test('the filing and stand-down steps of a job look up the SAME issue', () => {
    // Compared with markers RESOLVED. Unresolved, the two strings are identical
    // for every job in the family whatever the markers are, and pointing one
    // job's stand-down at a sibling's thread passes.
    for (const { id, filing, standDown } of jobs) {
      if (!standDown) continue;
      const a = lookup(filing);
      const b = lookup(standDown);
      assert.ok(a, `${id}: could not find the filing step's issue lookup`);
      assert.ok(b, `${id}: could not find the stand-down's issue lookup`);
      assert.ok(!a.includes('$MARKER') && !a.includes('$TITLE'), `${id}: filing marker unresolved`);
      assert.equal(b, a, `${id}: the two steps search for DIFFERENT issues`);
    }
  });

  await t.test('the issue a job CREATES is one its own lookup would find', () => {
    // A marker that does not prefix the title is a stand-down that silently
    // never finds anything, and a filing step that opens a fresh duplicate
    // every night.
    for (const { id, filing } of jobs) {
      const title = createdTitle(filing);
      const q = lookup(filing);
      assert.ok(title, `${id}: filing step creates no --title`);
      const prefix = q.match(/startswith\(\\?"([^"\\]*)/);
      const exact = q.match(/\.title == \\?"([^"\\]*)/);
      if (prefix) {
        assert.ok(title.startsWith(prefix[1]), `${id}: creates "${title}", which "${prefix[1]}" never matches`);
      } else if (exact) {
        assert.equal(title, exact[1], `${id}: creates a title its own exact lookup would miss`);
      } else {
        assert.fail(`${id}: lookup matches on neither a prefix nor an exact title`);
      }
    }
  });

  await t.test('a stand-down never acts silently — it comments, naming the run', () => {
    for (const { id, standDown } of jobs) {
      if (!standDown) continue;
      const run = code(standDown.run);
      assert.ok(run.includes('gh issue comment'), `${id}: stand-down acts without commenting`);
      assert.ok(run.includes('actions/runs/'), `${id}: comment names no run, so its evidence can't be checked`);
    }
  });

  await t.test('a retried sparse checkout is exempt from the outcome guard, and only an exact retry is (failing arms)', () => {
    const co = (extra = {}) => ({ uses: 'actions/checkout@v4', with: { 'sparse-checkout': 'tools' }, ...extra });
    const first = co({ id: 'checkout', 'continue-on-error': true });
    const retry = co({ if: "steps.checkout.outcome == 'failure'" });
    assert.equal(retriedCheckout([first, retry], 0), true);
    assert.equal(retriedCheckout([first, { run: 'true' }], 0), false, 'no retry after it: still guarded');
    assert.equal(retriedCheckout([first, co({ if: "steps.checkout.outcome == 'failure'", with: { 'sparse-checkout': '.github' } })], 0), false, 'a retry of a different checkout');
    assert.equal(retriedCheckout([first, co()], 0), false, 'a retry that runs every time');
    assert.equal(retriedCheckout([first, co({ if: "steps.checkout.outcome == 'failure' || true" })], 0), false, 'a retry that always runs');
    assert.equal(retriedCheckout([first, co({ if: "steps.checkout.outcome == 'failure' && false" })], 0), false, 'a retry that never runs');
    assert.equal(retriedCheckout([first, co({ if: "steps.checkout.outcome == 'failure'", 'continue-on-error': true })], 0), false, 'a retry that may itself fail quietly');
    assert.equal(retriedCheckout([{ ...first, uses: undefined, run: 'probe' }, retry], 0), false, 'only a checkout');
  });

  await t.test('every step that may fail quietly is outcome-guarded by the stand-down', () => {
    // The arm above pairs an outcome guard to every step whose OUTPUT the
    // condition reads. That is not the whole rule, and the gap was real: in
    // `perf-nightly::watch`, `basecollect` is `continue-on-error: true` and is
    // referenced by OUTCOME ALONE, so deleting the single clause that separates
    // "the site is green" from "nothing was compared" passed the whole suite.
    //
    // `continue-on-error` is the precise marker for "this step may die and the
    // job carries on", which is exactly the state an output cannot describe:
    // the comparator writes `regressed=false` when it had no base to compare
    // against, and a stand-down that cannot see the death reads it as health.
    // SCOPED TO STEPS THAT RUN BEFORE THE MEASUREMENT. A continue-on-error step
    // that runs AFTER the measuring step cannot corrupt it — `preview-e2e`'s
    // `shots` publishes screenshots once the verdict is already in, and demanding
    // a guard for it would be noise. What matters is a step whose death changes
    // what the measurement MEANS, and running first is the mechanical test for
    // that: `basecollect` feeds `compare`, so its death turns "no regression"
    // into "nothing to compare against".
    let checked = 0;
    for (const { id, standDown, steps } of jobs) {
      if (!standDown) continue;
      const cond = norm(standDown.if);
      const measured = new Set([...cond.matchAll(/steps\.([\w-]+)\.outputs\./g)].map((m) => m[1]));
      const lastMeasured = Math.max(...steps.map((st, i) => (measured.has(st.id) ? i : -1)));
      for (const [i, step] of steps.entries()) {
        if (step['continue-on-error'] !== true || !step.id) continue;
        if (i > lastMeasured) continue; // runs after the verdict — cannot corrupt it
        if (retriedCheckout(steps, i)) continue; // its retry fails the job instead (below)
        checked++;
        assert.ok(
          new RegExp(`steps\\.${step.id}\\.outcome\\s*==\\s*'success'`).test(cond),
          `${id}: step '${step.id}' is continue-on-error and feeds the measurement, so it can die ` +
            'without reddening the job — but the stand-down never checks its outcome, and a green ' +
            'nothing then reads as a green site',
        );
      }
    }
    // Anti-vacuity: if the family stops marking its feeding steps
    // continue-on-error, this arm must fail loudly rather than pass on nothing.
    assert.ok(checked >= 1, 'no continue-on-error feeding step was checked — has the family changed shape?');
  });

  await t.test('a lookup identifies its thread by AUTHOR, not just by a title anyone can type', () => {
    // A title prefix is not an identity. Anyone who can file an issue picks the
    // title, so a lookup keyed on the title alone selects a squatted thread —
    // and these steps CLOSE what they select, stamping it "measured green".
    // Filtering on the filing identity is the fix: an outsider cannot author as
    // the bot.
    //
    // THE SPELLING IS MEASURED, NOT REASONED — and both earlier guesses were wrong.
    // `gh issue list --json author` reports `app/github-actions`. REST reports
    // `github-actions[bot]`; GraphQL's Bot.login is `github-actions`; gh's own
    // projection is a THIRD form, and no amount of reading settles which one a
    // runner sees. It was established by printing the raw object on a real runner
    // (run 33520347578). Shipping the guessed pair made all 16 lookups match
    // nothing, and the filing step created duplicate issue #2000 instead of
    // appending to the open thread it was looking at.
    //
    // Getting this wrong is ASYMMETRIC, which is why it is pinned rather than left
    // to review. A filing step that cannot find its thread duplicates nightly —
    // loud. A STAND-DOWN that cannot find its thread hits `[ -n … ] || exit 0` and
    // exits ZERO — silently dead forever, which is the exact disease this whole
    // change exists to cure.
    //
    // The other two spellings stay as exact alternates in case gh changes its
    // projection. Matching is EXACT, never startswith/endswith: `evil-github-actions`
    // is a registrable name and a prefix test would admit it.
    for (const { id, filing, standDown } of jobs) {
      for (const [what, step] of [['filing', filing], ['stand-down', standDown]]) {
        if (!step) continue;
        const lk = lookup(step);
        if (!lk) continue;
        assert.match(
          lk, /\.author\.login\s*==\s*\\?"app\/github-actions\\?"/,
          `${id}: the ${what} lookup does not accept 'app/github-actions' — the spelling gh ` +
            'ACTUALLY reports (measured, run 33520347578). Without it the lookup matches nothing: ' +
            'the filing step duplicates nightly and the stand-down goes silently dead',
        );
        const authorPart = lk.slice(lk.indexOf('.author'));
        assert.ok(
          !/startswith\(|endswith\(/.test(authorPart),
          `${id}: the ${what} lookup matches its author by prefix/suffix — 'evil-github-actions' ` +
            'is registrable, so the comparison must be exact',
        );
      }
    }
  });

  await t.test('a stand-down acts only on main, so a branch dispatch cannot close the real thread', () => {
    // Every one of these workflows is `workflow_dispatch`-able and none pins a
    // ref, so `--ref <branch>` runs the BRANCH's file against the BRANCH's code.
    // Without this guard, neutering a check on a throwaway branch and dispatching
    // closes the live alarm on main and records "Recovered … on `main@<sha>`" for
    // a sha that was never on main. The guard is also what makes that `main@`
    // literal true rather than a hardcoded lie.
    //
    // It is on the STAND-DOWN, not the whole job: dispatching from a branch must
    // still be able to RUN the checks. Filing from a branch is loud and
    // recoverable (a duplicate issue); closing is not.
    for (const { id, standDown } of jobs) {
      if (!standDown) continue;
      assert.ok(
        bindsMainOnly(standDown.if),
        `${id}: the stand-down can act on a dispatch from any branch — it can close the real ` +
          'thread on evidence gathered somewhere else entirely',
      );
    }
  });

  await t.test('a closer proves it measured something before it closes', () => {
    for (const key of Object.keys(MEASUREMENT_FLOOR)) {
      assert.ok(key in CLOSES, `MEASUREMENT_FLOOR names ${key}, which is not a closing job — stale entry`);
    }
    let floors = 0;
    for (const { id, standDown } of jobs) {
      if (!standDown || !(id in CLOSES)) continue;
      const cond = norm(standDown.if);
      const floor = MEASUREMENT_FLOOR[id];
      if (floor) {
        floors++;
        assert.match(
          cond,
          new RegExp(`steps\\.${floor.step}\\.outputs\\.${floor.output}\\s*!=\\s*'0'`),
          `${id} closes its thread but does not require steps.${floor.step}.outputs.${floor.output} != '0' — ` +
            'a run that measured nothing reports the same health as a run that measured everything',
        );
      } else {
        // The escape hatch is narrow ON PURPOSE: a closer with no count floor
        // must not close unconditionally. `case`/`esac` is how the one such job
        // discriminates on the latest firing before closing.
        assert.match(
          code(standDown.run),
          /case\s+"?\$/,
          `${id} closes with neither a measurement floor in MEASUREMENT_FLOOR nor a discriminator — ` +
            'it will close on any green night, including one that measured nothing',
        );
      }
    }
    assert.ok(floors >= 2, `expected >=2 closers with a measurement floor, found ${floors}`);
  });

  await t.test('the count a closer gates on is actually EMITTED by the script it runs', () => {
    // The floor is a two-party contract and the gate above only checked the
    // consumer. Delete the `console.log(`islands=…`)` from the script and every
    // other arm stays green: the workflow's grep finds nothing, `${ISLANDS:-0}`
    // makes it 0, and the stand-down then declines FOREVER. That fails safe on
    // the close, but silent-forever is the disease this file exists to catch, so
    // the producer is pinned to the consumer here.
    const docsPkg = JSON.parse(fs.readFileSync(path.join(REPO, 'docs/package.json'), 'utf8'));
    let pinned = 0;
    for (const [id, floor] of Object.entries(MEASUREMENT_FLOOR)) {
      const job = jobs.find((j) => j.id === id);
      assert.ok(job, `MEASUREMENT_FLOOR names ${id}, which is not an alarm job any more`);
      const producer = job.steps.find((st) => st.id === floor.step);
      assert.ok(producer, `${id}: no step with id '${floor.step}'`);
      const run = code(producer.run);
      // consumer: the step must actually parse the line into the output it gates on
      assert.match(
        run, new RegExp(`\\^${floor.output}=`),
        `${id}: step '${floor.step}' never greps for a '${floor.output}=' line`,
      );
      // producer: the script it runs — `node tools/<x>.mjs` directly, or a docs npm script — must emit that line
      let file;
      const direct = run.match(/\bnode (tools\/[\w.-]+\.mjs)/);
      if (direct) file = direct[1];
      else {
        const m = run.match(/npm run ([\w:-]+)/);
        assert.ok(m, `${id}: step '${floor.step}' runs no npm script and no node tools/*.mjs — cannot locate the producer`);
        const cmd = docsPkg.scripts?.[m[1]];
        assert.ok(cmd, `${id}: docs/package.json has no script '${m[1]}'`);
        const rel = cmd.match(/(scripts\/[\w.-]+\.mjs)/);
        assert.ok(rel, `${id}: cannot resolve a script file from '${cmd}'`);
        file = `docs/${rel[1]}`;
      }
      const src = fs.readFileSync(path.join(REPO, file), 'utf8');
      assert.ok(
        src.includes(`${floor.output}=\${`),
        `${file} no longer emits a \`${floor.output}=\` line, but ${id} gates its CLOSE on ` +
          'parsing one — the parse silently yields 0 and the stand-down is dead forever',
      );
      pinned++;
    }
    assert.ok(pinned >= 2, `expected >=2 producer/consumer pairs pinned, found ${pinned}`);
  });

  await t.test('the narrow closer discriminates on the LATEST firing, not the issue body', () => {
    // The body is written once by `gh issue create`; every firing after the first
    // is a comment. Discriminating on the body therefore reads the thread's FIRST
    // firing forever, and closes a thread whose latest firing was a real, unfixed
    // regression. No adversary needed — a harness-failure night, then a regression,
    // then one clean night does it.
    const narrow = jobs.find((j) => j.id === 'perf-nightly.yml::engine-perf');
    assert.ok(narrow?.standDown, 'perf-nightly.yml::engine-perf lost its stand-down');
    const run = code(narrow.standDown.run);
    assert.match(
      run, /--json body,comments/,
      'the narrow closer no longer reads comments — it is back to discriminating on the create-time body',
    );
    assert.match(
      run, /\.comments \| map\(\.body\) \| last/,
      'the narrow closer does not take the LAST comment as the latest firing',
    );
    assert.doesNotMatch(
      run, /case\s+"\$BODY"/,
      'the narrow closer still switches on $BODY — the create-time body is not the latest firing',
    );
  });

  await t.test('a Playwright stand-down proves tests actually RAN', () => {
    // `ai-mastro.spec.ts` opens with `test.skip(!LIVE_KEY, …)`: with the
    // secret unset Playwright skips every test, prints "N skipped" and EXITS 0.
    // Outcome and output both read green while nothing was tested.
    const pw = jobs.filter((j) => j.file === 'studio-e2e-nightly.yml');
    assert.equal(pw.length, 5, 'expected the five studio-e2e jobs');
    for (const { id, standDown } of pw) {
      // The GUARD specifically — `! grep -qE …` — not merely the pattern
      // somewhere in the step. The step greps twice (once to gate, once for the
      // count), and accepting either copy passed a mutation that weakened the
      // gate and left the cosmetic one intact.
      assert.match(
        code(standDown.run),
        /!\s*grep -qE '\[1-9\]\[0-9\]\* passed'/,
        `${id}: would act on a run that skipped every test`,
      );
    }
  });

  await t.test('the marker grep actually matches its own arms\' failure lines', () => {
    // #1529 IS WHAT THIS ARM IS FOR. A filing step greps the report for failure
    // MARKERS and leads the issue with them, because a bare `tail` drops the one
    // explanatory line behind a noisier gate's table. So a gate whose failure
    // shape is not in the pattern is INVISIBLE in the issue — and the issue is
    // the only signal this family has. `check-family-tiers`' probe half reports
    // per-row rather than per-marker, no pattern matched it, and for fifteen
    // nights the rolling issue carried a bare `1 FAILURES` with the line that
    // explains it dropped.
    //
    // Nothing in the tree could see that. The sibling assertions above are about
    // the `if:` expressions, which the workflow parser can read; this one is
    // about whether a REGEX matches TEXT ANOTHER FILE PRINTS, and the two files
    // have no reference to each other in either direction. Wiring an arm and
    // forgetting its marker is therefore a silent, repeatable mistake — it was
    // nearly repeated when `chartfit` was wired: `check-chart-fit.js` has THREE
    // failure headlines printed by three separate branches, and only the first
    // is obvious from reading the gate's name.
    //
    // SCOPE IS ONE JOB, DELIBERATELY. Only `integration-nightly.yml::nightly` is
    // pinned, because every sample below was CAPTURED from a real run of the tool
    // that prints it (or, for a defensive branch no input reaches, lifted from the
    // source literal — marked `from-source`). Guessing samples for the other five
    // alarms from reading their tools would pin what this test's author imagined
    // they print, which is the failure mode dressed as its own fix. Extending the
    // map is how another alarm joins; an entry naming a job that no longer exists
    // fails below.
    //
    // The grep runs through `grep -E` rather than a JS `RegExp`: the pattern is
    // POSIX ERE in production, and the two dialects disagree.
    const MARKER_SAMPLES = {
      'integration-nightly.yml::nightly': {
        // Each line must be matched, and every string in `needles` must still occur
        // in `source`. Without that tripwire a tool could reword its output while
        // this test kept passing on a stale hard-coded sample — the same defect one
        // level up. The needles cover BOTH halves the pattern keys on, which a first
        // cut got wrong: pinning only the counted noun (`clip(s) across`) leaves a
        // renamed PREFIX invisible, and the alternates require the literal
        // `check-chart-fit: ` before the count. Plain substrings, never the source's
        // template text, so the tripwire does not itself contain `${`.
        matches: [
          { line: 'check-chart-fit: 2 clip(s) across 1 size(s):',
            source: 'tools/check-chart-fit.js', needles: ['check-chart-fit: ', 'clip(s) across'],
            how: 'real run, roadmap.styles.css reverted to 4c9075c' },
          { line: 'check-chart-fit: 1 STALE sanction(s) — the clip no longer occurs:',
            source: 'tools/check-chart-fit.js', needles: ['check-chart-fit: ', 'STALE sanction(s)'],
            how: 'real run, a bogus SANCTIONED_CLIPS entry' },
          { line: 'check-chart-fit: 3 re-derived outer inset(s) across 3 size(s):',
            source: 'tools/check-chart-fit.js', needles: ['check-chart-fit: ', 're-derived outer inset(s) across'],
            how: 'from-source — the template, instantiated' },
          { line: 'check-chart-fit: no Chromium (set CHROME_PATH) — nothing was verified.',
            source: 'tools/check-chart-fit.js', needles: ['check-chart-fit: no Chromium (set CHROME_PATH)'],
            how: 'from-source — exit 2, no browser' },
          { line: '✗ 1 geometry disagreement(s) — a slide measured differently depending on the window:',
            source: 'tools/check-geometry-parity.js', needles: ['geometry disagreement(s)'],
            how: 'real run, a deck path that does not resolve' },
          { line: '✗ geometry parity measured ZERO slides — the selectors found no sections.',
            source: 'tools/check-geometry-parity.js', needles: ['geometry parity measured ZERO slides'],
            how: 'from-source — a defensive branch no input reached' },
          { line: '✗ no Chrome found — set CHROME_PATH (the SessionStart hook exports it).',
            source: 'tools/check-geometry-parity.js', needles: ['no Chrome found'],
            how: 'from-source — exit 2, no browser' },
          // THE CATCH-ALLS, and the ones the first cut of this arm missed. Both tools
          // end in a `.catch` that prints and exits 2, and for a step driving a browser
          // through several emulator renders that is the LIKELIEST failure — a dead
          // subprocess, a missing sidecar, a navigation timeout — not a finding. Matching
          // every finding headline and no error headline files an issue whose marker
          // block is a section header over nothing.
          { line: 'check-chart-fit: Error: emulator produced no HTML sidecar for landscape',
            source: 'tools/check-chart-fit.js', needles: ['check-chart-fit: ', 'err?.stack'],
            how: 'from-source — the top-level .catch, exit 2' },
          { line: 'check-chart-fit: fixture not found: /repo/test/fixtures/chart-fit.md',
            source: 'tools/check-chart-fit.js', needles: ['check-chart-fit: fixture not found:'],
            how: 'from-source — a setup failure, exit 2' },
          { line: 'geometry-parity error: Navigation timeout of 120000 ms exceeded',
            source: 'tools/check-geometry-parity.js', needles: ['geometry-parity error:'],
            how: 'from-source — the top-level .catch, exit 2' },
        ],
        // A pattern loose enough to match a GREEN line reports health as a
        // finding. Both captured from real green runs on main@f43364b.
        rejects: [
          'check-chart-fit: 83 chart slide(s) fit their stage, 86 body/stage pair(s) inset once, ' +
            'and 33 SVG(s) fit their viewBox, across 3 size(s) [landscape, portrait, square] ' +
            '— 84 overflow:visible SVG(s) not viewBox-checked.',
          '✓ geometry parity — 52 slides measure identically on every surface ' +
            '(including transform-scaled sections).',
        ],
      },
    };

    const live = new Set(jobs.map((j) => j.id));
    for (const id of Object.keys(MARKER_SAMPLES)) {
      assert.ok(live.has(id), `${id} has marker samples but is no longer an alarm job — drop the entry`);
    }

    for (const [id, spec] of Object.entries(MARKER_SAMPLES)) {
      const { file, job, filing } = jobs.find((j) => j.id === id);

      // EVERY marker grep in the JOB, not just the filing step's. A job reports the
      // same markers twice — once into `$GITHUB_STEP_SUMMARY`, once into the issue
      // body — and the two are separate copies of one pattern. Reading only the
      // filing step would certify the issue body while the run summary quietly
      // showed `(no failure markers)`, which is this arm's own defect one level up.
      // The issue body is the copy that matters (#1529's damage was to the rolling
      // issue), but a reader who opens the run first sees the summary, so both are
      // pinned and both must be the SAME pattern — a divergence means someone wired
      // an arm into one and forgot the other.
      const doc = YAML.parse(fs.readFileSync(path.join(WF_DIR, file), 'utf8'));
      const patterns = [];
      for (const step of doc.jobs[job].steps || []) {
        const mm = code(step.run).match(/grep -E '([^']*)'/);
        if (mm) patterns.push(mm[1]);
      }
      assert.ok(
        patterns.length >= 2,
        `${id}: expected a marker grep in BOTH the job summary and the issue body, found ` +
          `${patterns.length} — did one of them lose its \`grep -E\`?`,
      );
      assert.equal(
        new Set(patterns).size,
        1,
        `${id}: its ${patterns.length} marker greps are NOT the same pattern. One of them ` +
          'will show findings the other drops.',
      );
      const fm = code(filing.run).match(/grep -E '([^']*)'/);
      assert.ok(fm, `${id}: the filing step has no \`grep -E '…'\` marker pattern`);
      const pattern = fm[1];
      assert.equal(pattern, patterns[0], `${id}: the filing step's pattern is not the job's`);

      const matches = (line) =>
        spawnSync('grep', ['-E', pattern], { input: `${line}\n`, encoding: 'utf8' }).status === 0;

      for (const s of spec.matches) {
        const src = fs.readFileSync(path.join(REPO, s.source), 'utf8');
        for (const needle of s.needles) {
          assert.ok(
            src.includes(needle),
            `${id}: ${s.source} no longer contains "${needle}" — re-capture the sample AND ` +
              'check the grep still matches whatever it prints now',
          );
        }
        assert.ok(
          matches(s.line),
          `${id}: the marker grep does not match a real failure line (${s.how}):\n  ${s.line}\n` +
            'That arm can fail and the rolling issue will show a bare section header with no ' +
            'reason under it — #1529, again.',
        );
      }
      for (const line of spec.rejects) {
        assert.ok(
          !matches(line),
          `${id}: the marker grep matches a GREEN line, so the issue would lead with health ` +
            `as if it were a finding:\n  ${line}`,
        );
      }
    }
  });
});
