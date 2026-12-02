// Crack checks on the owner's cards: a plan row's PR state matches GitHub, and parts add up to their total.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const YAML = require('yaml');
const { renderCard } = require('../../../tools/agent-card');
const { loadDesks, loadProject } = require('../../../tools/fleet-meta');
const { countErrorsIn } = require('../../../tools/count-check');
const { prStates } = require('../../../tools/lib/pr-states');

const OPTS = { desks: loadDesks(), ...loadProject() };
const plan = () => YAML.parse(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'engineering', 'card-examples', 'plan.yml'), 'utf8'));

test('a plan row that claims a PR state is checked against GitHub (the stale S4 row on #3581)', () => {
  const card = plan();
  card.slices[3] = { ...card.slices[3], number: 3581, state: 'open' };
  // GitHub says merged: the row is stale and the card is refused.
  const stale = renderCard(card, { ...OPTS, prStates: { 3581: 'merged' } });
  assert.equal(stale.ok, false);
  assert.match(stale.errors.join('\n'), /slices\[3\]: says #3581 is open, but GitHub says merged/);
  // Unreadable: fail closed.
  assert.match(renderCard(card, OPTS).errors.join('\n'), /could not read #3581 from GitHub/);
  // Matching: posted, and the row names the real PR.
  const ok = renderCard(card, { ...OPTS, prStates: { 3581: 'open' } });
  assert.equal(ok.ok, true, ok.errors.join('\n'));
  assert.match(ok.text, /PR 1 · #3581 open/);
  // A state with no number is a schema error; a number with no state claims nothing and needs no read.
  const noNumber = plan();
  noNumber.slices[0].state = 'open';
  assert.equal(renderCard(noNumber, OPTS).ok, false);
  const noState = plan();
  noState.slices[0].number = 12;
  assert.equal(renderCard(noState, OPTS).ok, true);
});

test('npm run card reads each claimed state from GitHub once, merged before closed, and skips what fails', () => {
  const calls = [];
  const exec = (args) => {
    calls.push(args[1]);
    if (args[1].endsWith('/3581')) return { status: 0, stdout: 'closed\ttrue\n' };
    if (args[1].endsWith('/3600')) return { status: 0, stdout: 'closed\tfalse\n' };
    return { status: 1, stdout: '' };
  };
  const card = plan();
  card.slices[0] = { ...card.slices[0], number: 3581, state: 'merged' };
  card.slices[1] = { ...card.slices[1], number: 3581, state: 'merged' };
  card.slices[2] = { ...card.slices[2], number: 3600, state: 'closed' };
  card.slices[3] = { ...card.slices[3], number: 9999, state: 'open' };
  card.slices[4] = { ...card.slices[4], number: 3700 };
  assert.deepEqual(prStates(card, 'https://github.com/Laticent/lattice', exec), { 3581: 'merged', 3600: 'closed', 9999: { error: 'gh exited 1' } });
  // Why it failed reaches the refusal; a malformed plan reaches the schema, not a crash.
  assert.match(renderCard(card, { ...OPTS, prStates: { 3581: 'merged', 3600: 'closed', 9999: { error: 'HTTP 404' } } }).errors.join('\n'), /could not read #9999 from GitHub \(HTTP 404\)/);
  assert.deepEqual(prStates({ card: 'plan', slices: { a: 1 } }, 'https://github.com/x/y', exec), {});
  assert.deepEqual(calls, ['repos/Laticent/lattice/pulls/3581', 'repos/Laticent/lattice/pulls/3600', 'repos/Laticent/lattice/pulls/9999']);
});

test('parts that miss their total are refused (the #3572 card: 143 + 45 written as 162)', () => {
  for (const text of ['162 tests: 143 unit, 45 integration', '143 + 45 = 162', '12 files: 3 docs, 4 code, and 6 tests', '1,500 rows: 1,200 old, 200 new']) {
    assert.equal(countErrorsIn(text).length, 1, text);
  }
  const card = YAML.parse(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'engineering', 'card-examples', 'pre-merge.yml'), 'utf8'));
  card.proof.ran = '162 tests: 143 unit, 45 integration';
  assert.match(renderCard(card, OPTS).errors.join('\n'), /the parts add up to 188, not 162; if they overlap, write "of the 162, …"/);
});

test('totals that add up, and phrases that are not a breakdown, pass', () => {
  for (const text of [
    '188 tests: 143 unit, 45 integration',
    '143 + 45 = 188',
    '1,200 + 300 = 1,500',
    'of the 162, 45 were integration tests',
    'ran 11/11 new, 143/143 card suites',
    'checkpoint 05:07: 3 docs, 4 code',
    '10 files: 3 docs, the rest code',
    '5 PRs: 2 merged, 3 open. Next: 4 left',
    'v1.2 + 3 = 4',
    '3 checks: 50% faster, 2 new',
    '4 PRs: 2 merged, 1 open, 1 closed (see #12, 34 files)',
    '10 tests: 6 unit (4 new, 2 old), 4 integration',
    'ran 2 suites: 143 unit, 45 integration',
    '3 PRs: 1 merged, 2 open, 3 checks: 1 green, 2 red',
    '+12 lines: 3 added, 4 removed',
  ]) {
    assert.deepEqual(countErrorsIn(text), [], text);
  }
});
