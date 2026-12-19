// tools/lib/proof-plan.js and its use in `npm run card`: the proof plan a PR body carries, written
// before the code (engineering/workflow/pre-merge-card.md §Proof plan first).
const { interactionErrors, interactionRequired, INTERACTION_REQUIRED_FROM, parsePlan, planErrors, planExpects, planRequired, readPrBody, PLAN_REQUIRED_FROM } = require('../../../tools/lib/proof-plan');
const { renderCard } = require('../../../tools/agent-card');
const { loadPlainWords } = require('../../../tools/fleet-meta');
const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const YAML = require('yaml');

const ROOT = path.join(__dirname, '..', '..', '..');
const CARD = path.join(ROOT, 'tools', 'card.js');
const EXAMPLE = path.join(ROOT, 'engineering', 'card-examples', 'pre-merge.yml');

// `npm run card` reads the diff's kinds of work from the branch AND the uncommitted tree
// (tools/evidence-plan.js changedFiles), so run from this checkout it answers for whatever a pre-commit
// hook has staged: a merge of main spans several kinds and owes interaction claims this fixture lacks.
// The CLI runs from a clean worktree at HEAD instead, so the test passes or fails on the code alone (#32).
const clean = {};
before(() => {
  clean.dir = mkdtempSync(path.join(tmpdir(), 'proof-plan-wt-'));
  clean.root = path.join(clean.dir, 'wt');
  const r = spawnSync('git', ['-C', ROOT, 'worktree', 'add', '--quiet', '--detach', clean.root, 'HEAD'], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git worktree add failed: ${r.stderr}`);
  // The worktree has no install of its own: it borrows this checkout's (ESM ignores NODE_PATH).
  symlinkSync(path.join(ROOT, 'node_modules'), path.join(clean.root, 'node_modules'), 'dir');
  clean.card = path.join(clean.root, 'tools', 'card.js');
  clean.env = process.env;
});
after(() => {
  spawnSync('git', ['-C', ROOT, 'worktree', 'remove', '--force', clean.root]);
  rmSync(clean.dir, { recursive: true, force: true });
});

const BODY = `Lead sentence.

## Proof plan

| # | Claim | Surface | Ceiling |
|---|---|---|---|
| 1 | The card lays out at 38 columns | unit | VERY HIGH |
| 2 | It reads well on a phone | iPhone | HIGH |

Plan reviewed by: checker (low effort), before the code.

## What changed

| 9 | not a plan row | unit | LOW |
`;

test('parsePlan reads the claim rows and the review line, and stops at the next heading', () => {
  const plan = parsePlan(BODY);
  assert.deepEqual(plan.errors, []);
  assert.deepEqual(
    plan.claims.map((c) => [c.n, c.surfaces, c.ceiling]),
    [
      [1, ['unit'], 'very high'],
      [2, ['iphone'], 'high'],
    ],
  );
  assert.match(plan.reviewedBy, /^checker/);
  assert.deepEqual(parsePlan(BODY.replace(/\r?\n/g, '\r\n')).claims.length, 2, 'CRLF bodies read the same');
});

test('parsePlan: no heading is null; an empty table, an unknown surface or level, a repeat or no review line are errors', () => {
  assert.equal(parsePlan('## What changed\n\nstuff'), null);
  assert.equal(parsePlan(''), null);
  const empty = parsePlan('## Proof plan\n\nTBD\n\nPlan reviewed by: checker');
  assert.match(empty.errors.join('\n'), /no claim rows/);
  const bad = parsePlan('## Proof plan\n| 1 | a | smoke test | VERY HIGH |\n| 1 | b | unit | medium-high |\n| 2 | c |  | HIGH |');
  const e = bad.errors.join('\n');
  assert.match(e, /surface "smoke test" is not one of/);
  assert.match(e, /ceiling "medium-high" is not one of/);
  assert.match(e, /claim 1 appears twice/);
  assert.match(e, /claim 2: name the surface/);
  assert.match(e, /Plan reviewed by: checker/);
  assert.match(parsePlan(BODY.replace('checker (low effort)', 'me')).errors.join('\n'), /Plan reviewed by: checker/, 'the maker cannot review its own plan');
});

test('planErrors: every claim answered, device claims carry steps that say how to reply', () => {
  const plan = parsePlan(BODY);
  const ok = [
    { claim: 1, proof: 'unit: 14/14' },
    { claim: 2, steps: 'open the PR on your iPhone; reply "ok 2" or "bad 2: what you saw"' },
  ];
  assert.deepEqual(planErrors(plan, ok), []);
  assert.deepEqual(planErrors(plan, [ok[0], { claim: 2, proof: 'owner iPhone run, event 2b1b0661' }]), [], 'a proof the owner already gave stands');
  assert.match(planErrors(null, ok).join('\n'), /no "## Proof plan"/);
  assert.match(planErrors(plan, [ok[0]]).join('\n'), /skips proof plan claim 2/);
  assert.match(planErrors(plan, [...ok, { claim: 3, proof: 'x' }]).join('\n'), /claim 3 is not in the PR body's proof plan/);
  assert.match(planErrors(plan, [ok[0], { claim: 2 }]).join('\n'), /claim 2 needs iphone, so give the owner's steps/);
  assert.match(planErrors(plan, [ok[0], { claim: 2, steps: 'open it on your iPhone' }]).join('\n'), /must say how to reply/);
  assert.match(planErrors(plan, [{ claim: 1, steps: 'reply ok' }, ok[1]]).join('\n'), /claim 1 is on unit, which the session reaches; give its proof/);
  assert.match(planErrors(plan, []).join('\n'), /list each proof plan claim/);
});

test('readPrBody reads body and creation time through gh, and reports why it could not', () => {
  const calls = [];
  const exec = (args) => {
    calls.push(args);
    return { status: 0, stdout: JSON.stringify({ body: BODY, createdAt: '2026-12-20T00:00:00Z' }) };
  };
  assert.deepEqual(readPrBody('https://github.com/Laticent/lattice', 7, exec), { body: BODY, createdAt: '2026-12-20T00:00:00Z' });
  assert.equal(calls[0][1], 'repos/Laticent/lattice/pulls/7');
  assert.deepEqual(readPrBody('Laticent/lattice', 7, () => ({ status: 1, stderr: 'HTTP 404: Not Found\nmore' })), { error: 'HTTP 404: Not Found' });
  assert.match(readPrBody('Laticent/lattice', 7, () => ({ status: 0, stdout: 'nope' })).error, /not JSON/);
});

test('planRequired: PRs opened before the rule are warned, not refused', () => {
  assert.equal(planRequired('2026-12-18T23:59:59Z'), false);
  assert.equal(planRequired(PLAN_REQUIRED_FROM), true);
  assert.equal(planRequired(undefined), true, 'a body read from a file is always held to the plan');
});

test('card CLI: --body holds the card to the plan, refuses a skipped claim, and passes a full answer', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'proof-plan-'));
  const body = path.join(dir, 'body.md');
  writeFileSync(body, BODY);
  const run = (card, extra = []) => {
    const yml = path.join(dir, 'card.yml');
    writeFileSync(yml, YAML.stringify(card));
    return spawnSync(process.execPath, [clean.card, '--check', '--base', 'HEAD', '--body', body, ...extra, yml], { cwd: clean.root, env: clean.env, encoding: 'utf8' });
  };
  const card = YAML.parse(readFileSync(EXAMPLE, 'utf8'));
  const good = run(card);
  assert.equal(good.status, 0, good.stderr);
  const skipped = run({ ...card, plan: card.plan.slice(0, 1) });
  assert.equal(skipped.status, 1);
  assert.match(skipped.stderr, /skips proof plan claim 2/);
  const typed = run({ ...card, proof_plan: null });
  assert.equal(typed.status, 1);
  assert.match(typed.stderr, /proof_plan: is read from the PR body/);
  writeFileSync(body, 'no plan here');
  const none = run(card);
  assert.equal(none.status, 1);
  assert.match(none.stderr, /no "## Proof plan"/);
});

test('parsePlan reads the plan GitHub shows: not one in a code fence or an HTML comment', () => {
  const fenced = `## How to write one\n\n\`\`\`md\n## Proof plan\n| 1 | example | unit | VERY HIGH |\n\`\`\`\n\n${BODY}`;
  assert.deepEqual(parsePlan(fenced).claims.map((c) => c.surfaces), [['unit'], ['iphone']], 'the real plan, not the fenced example');
  assert.equal(parsePlan(`<!--\n## Proof plan\n| 1 | a | unit | HIGH |\nPlan reviewed by: checker\n-->`), null, 'a plan hidden in a comment is no plan');
});

test('parsePlan: escaped and backticked pipes stay in their cell; emphasis on the ceiling reads', () => {
  const body = '## Proof plan\n| 1 | a \\| b | unit | **HIGH** |\n| 2 | `x|y` works | live | _very high_ |\nPlan reviewed by: checker';
  const plan = parsePlan(body);
  assert.deepEqual(plan.errors, []);
  assert.deepEqual(
    plan.claims.map((c) => [c.claim, c.surfaces, c.ceiling]),
    [
      ['a | b', ['unit'], 'high'],
      ['`x|y` works', ['live'], 'very high'],
    ],
  );
});

test('planExpects: below VERY HIGH with no round, the plan must have foreseen the stop', () => {
  const sessionOnly = parsePlan('## Proof plan\n| 1 | x | unit | VERY HIGH |\nPlan reviewed by: checker');
  assert.equal(planExpects(sessionOnly, 'high'), false);
  assert.equal(planExpects(parsePlan(BODY), 'high'), true, 'an iPhone claim foresees a device stop');
  assert.equal(planExpects(parsePlan('## Proof plan\n| 1 | x | unit | MEDIUM |\nPlan reviewed by: checker'), 'medium'), true, 'a planned ceiling at the level');
});

test('card: an unplanned stop, or a ceiling that only looks like the owner\'s, still owes a raise round', () => {
  const base = () => ({ ...YAML.parse(readFileSync(EXAMPLE, 'utf8')), raised: 'none', first_grade: 'medium', confidence: { level: 'medium', limited_by: 'evidence', graded_by: 'checker agent' } });
  const opts = { plainWords: loadPlainWords() };
  for (const who of ['owner-approved emulation', 'device: emulated iPhone', 'a session']) {
    const c = { ...base(), ceiling: { why: 'w', takes: 't', who } };
    assert.match(renderCard(c, opts).errors.join('\n'), /run the raise loop first/, who);
  }
  const unplanned = { ...base(), ceiling: { why: 'w', takes: 't', who: 'owner' }, proof_plan: parsePlan('## Proof plan\n| 1 | x | unit | VERY HIGH |\n| 2 | y | unit | VERY HIGH |\nPlan reviewed by: checker') };
  unplanned.plan = [
    { claim: 1, proof: 'p' },
    { claim: 2, proof: 'p' },
  ];
  assert.match(renderCard(unplanned, opts).errors.join('\n'), /names no claim that stops at MEDIUM/);
  const planned = { ...base(), ceiling: { why: 'w', takes: 't', who: 'device: iPhone 15' }, proof_plan: parsePlan(BODY) };
  assert.equal(renderCard(planned, opts).ok, true, renderCard(planned, opts).errors.join('; '));
});

test('card: plain words and counts lint what the card prints, not the PR body\'s plan (seen on #4348)', () => {
  const card = { ...YAML.parse(readFileSync(EXAMPLE, 'utf8')), proof_plan: parsePlan(BODY.replace('The card lays out', 'ARCHIVE and STAY: 3 + 4 = 9; the card lays out')) };
  const r = renderCard(card, { plainWords: loadPlainWords() });
  assert.deepEqual(r.errors, []);
  card.change.what = 'ARCHIVE it';
  assert.match(renderCard(card, { plainWords: loadPlainWords() }).errors.join('\n'), /"ARCHIVE" is in capitals/, 'the printed card is still linted');
});

test('card CLI: --check with no GitHub warns that the plan was not checked; a real run refuses', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'proof-plan-'));
  const yml = path.join(dir, 'card.yml');
  writeFileSync(yml, readFileSync(EXAMPLE, 'utf8'));
  // gh that always fails, first on PATH.
  const bin = path.join(dir, 'bin');
  mkdirSync(bin);
  writeFileSync(path.join(bin, 'gh'), '#!/bin/sh\necho "no network" >&2\nexit 1\n', { mode: 0o755 });
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` };
  const checkRun = spawnSync(process.execPath, [CARD, '--check', '--base', 'HEAD', yml], { cwd: ROOT, env, encoding: 'utf8' });
  assert.equal(checkRun.status, 0, checkRun.stderr);
  assert.match(checkRun.stderr, /the proof plan was not checked/);
  const real = spawnSync(process.execPath, [CARD, '--no-growth', '--base', 'HEAD', yml], { cwd: ROOT, env, encoding: 'utf8' });
  assert.equal(real.status, 1);
  assert.match(real.stderr, /could not read PR #2778's body from GitHub \(no network\)/);
});

test('parsePlan: an unclosed or nested-looking comment hides what follows, as GitHub does', () => {
  assert.equal(parsePlan(`<!-- note\n${BODY}`), null, 'an unclosed comment hides the whole plan');
  assert.equal(parsePlan(`<!<!-- -->-- x -->\n${BODY}`).claims.length, 2, 'a comment opener rebuilt after a cut is plain text');
  assert.equal(parsePlan(`<!-- a --> <!-- b -->\n${BODY}`).claims.length, 2);
});

test('interactionErrors: a plan spanning kinds owes an Interaction claim per pair (pre-merge-card.md §Verification profiles)', () => {
  const plan = (rows) => parsePlan(`## Proof plan\n${rows.map((r, i) => `| ${i + 1} | ${r} | unit | VERY HIGH |`).join('\n')}\nPlan reviewed by: checker`);
  assert.deepEqual(interactionErrors(plan(['x']), ['engine']), [], 'one kind owes none');
  assert.deepEqual(interactionErrors(plan(['x']), []), [], 'no kinds read owes none');
  assert.deepEqual(interactionErrors(null, ['engine', 'export']), [], 'no plan: planErrors already refuses it');
  const missingOf = (errors) => (errors.length === 1 ? /missing: (.*?) \(npm run evidence/.exec(errors[0])[1] : errors);
  assert.equal(missingOf(interactionErrors(plan(['x']), ['export', 'engine', 'ci'])), 'export × engine; export × ci; engine × ci', 'one error, every pair');
  // "spacing" holds "ci": a kind named inside the prose does not cover its pair.
  const partial = interactionErrors(plan(['Interaction: engine × export: the PDF keeps the kernel\'s new spacing']), ['export', 'engine', 'ci']);
  assert.equal(missingOf(partial), 'export × ci; engine × ci', 'either order covers the pair');
  // evidence's placeholder, left unedited, or a head with nothing after it, says nothing: it does not count.
  assert.equal(interactionErrors(plan(['Interaction: export × engine: <what the export change does where engine uses it>']), ['export', 'engine']).length, 1);
  assert.equal(interactionErrors(plan(['Interaction: export × engine:']), ['export', 'engine']).length, 1);
  // Bold, and an x for ×, still read.
  assert.deepEqual(interactionErrors(plan(['**Interaction: export x engine:** the PDF keeps the new spacing']), ['export', 'engine']), []);
  // The claim must say "Interaction:" first: naming both kinds in passing is not an interaction claim.
  assert.equal(interactionErrors(plan(['export and engine both pass']), ['export', 'engine']).length, 1);
});

test('interactionRequired: refused from the cutoff on, a warning before it, so no card in flight breaks', () => {
  assert.equal(interactionRequired('2026-12-19T23:59:59Z'), false);
  assert.equal(interactionRequired(INTERACTION_REQUIRED_FROM), true);
  assert.equal(interactionRequired('2027-01-02T00:00:00Z'), true);
  assert.equal(interactionRequired(undefined), true, 'unknown (a --body file): hold the rule');
});

test('card: the kinds row prints from git, and a typed kinds is refused', () => {
  const card = { ...YAML.parse(readFileSync(EXAMPLE, 'utf8')), kinds: ['studio ui', 'engine'] };
  const out = renderCard(card, { plainWords: loadPlainWords() });
  assert.equal(out.ok, true, out.errors.join('; '));
  assert.match(out.text, /^ {2}kinds\n {4}studio ui, engine$/m);
  const dir = mkdtempSync(path.join(tmpdir(), 'card-kinds-'));
  const yml = path.join(dir, 'card.yml');
  writeFileSync(yml, YAML.stringify(card));
  const typed = spawnSync(process.execPath, [CARD, '--check', '--body', yml, yml], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(typed.status, 1);
  assert.match(typed.stderr, /kinds: is read from git by npm run card/);
});
