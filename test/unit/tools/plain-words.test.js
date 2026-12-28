'use strict';
// Plain words on the 🚦 and ❓ cards (tools/plain-words.js; owner, 2026-12-01, event c09dafb9).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const YAML = require('yaml');
const { plainWordsErrors, validatePlainWords } = require('../../../tools/plain-words');
const { renderCard } = require('../../../tools/agent-card');
const { loadPlainWords, loadDesks, loadProject } = require('../../../tools/fleet-meta');

const LIST = loadPlainWords();
const example = (name) => YAML.parse(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'engineering', 'card-examples', `${name}.yml`), 'utf8'));
const check = (text) => plainWordsErrors({ why: text }, LIST);

test('every word on the shared list is refused, with the field and what to say instead', () => {
  for (const { term, say } of LIST.words) {
    const errors = check(`the PR is ${term} now`);
    assert.equal(errors.length, 1, `${term}: ${errors.join('; ')}`);
    assert.ok(errors[0].startsWith('why: '), errors[0]);
    assert.ok(errors[0].includes(`"${term}"`) && errors[0].includes(say), errors[0]);
  }
});

test('a listed word matches whole words in any case, never inside another word', () => {
  assert.equal(check('Baton held').length, 1);
  assert.equal(check('waits, parked   at\ngate').length, 1, 'a phrase spans any whitespace, and is one problem, not also "parked"');
  for (const fine of ['harm', 'armchair', 'the farm', 'defense', 'seamless', 'disarmament']) assert.deepEqual(check(fine), [], fine);
});

test('the live shorthand from real cards is refused (cards posted 2026-11-30 to 12-01)', () => {
  const live = ['late-render arm: main 3/3 red, head 3/3 green', 'D5 holds; see C1 and C2', 'the CC session', 'make only printed CALLS'];
  for (const text of live) assert.ok(check(text).length >= 1, text);
});

test('a short code passes only when the card explains it once', () => {
  for (const text of ['waits on Q6', 'waits on Q6.', 'P5a. Then the rest']) {
    assert.match(check(text).join('\n'), /is a short code the card never explains/, text);
  }
  // A dot before a letter is a file name, not the end of a sentence.
  assert.deepEqual(check('see H2.md'), []);
  for (const explained of ['Q6 (the rename sweep) waits', 'Q6: the rename sweep', 'Q6 — the rename sweep', 'the rename sweep (Q6)', 'Q6 = the rename sweep']) {
    assert.deepEqual(check(explained), [], explained);
  }
  // Explained in one field counts for every other field of the same card.
  assert.deepEqual(plainWordsErrors({ what: 'P5a (the CSS readers)', why: 'P5a needs it' }, LIST), []);
});

test('names are not words: code spans, links, PR numbers, shas, paths and env names pass', () => {
  for (const name of ['`D5` in the log', '`the baton`', 'see https://example.com/baton', 'see https://example.com/D5/BAD', '#3572 and #3713', 'head b437bbb', 'docs/route-budget.d/README.md', 'needs GITHUB_TOKEN', 'node --test x.js']) {
    assert.deepEqual(check(name), [], name);
  }
});

test('capitals: an acronym on the list passes, anything else is refused', () => {
  assert.deepEqual(check('CI green; JSON and CSS; PRs; UNVERIFIED on iOS; 2.65 GB back'), []);
  assert.match(check('checker x2 CLEAN').join('\n'), /"CLEAN" is in capitals and not on engineering\/fleet\/plain-words\.json/);
  assert.match(check('the TLA').join('\n'), /"TLA"/);
});

test('a possessive does not hide a listed word, with a straight or a curly apostrophe', () => {
  for (const text of ["the baton's holder", 'the baton’s holder', "the arm's result"]) assert.ok(check(text).length >= 1, text);
});

test('everyday capitals from real cards pass: file names, git words and the house dialect', () => {
  assert.deepEqual(check('SVGs and PNGs; US English; CRLF to LF at EOL; HEAD moved; README.md and README'), []);
});

test('one problem is reported once, however often it appears', () => {
  assert.equal(plainWordsErrors({ a: 'baton', b: 'the baton again', c: 'D9 and D9' }, LIST).length, 2);
});

test('the growth and fence that npm run card reads from git are not checked', () => {
  const card = { why: 'plain', growth: { kind: 'TLA' }, fence: { paths: [{ path: 'x', why: 'fenced seam baseline' }] } };
  assert.deepEqual(plainWordsErrors(card, LIST), []);
});

const OPTS = { desks: loadDesks(), ...loadProject(), plainWords: LIST };
const preMerge = (over = {}) => ({
  card: 'pre-merge',
  pr: 1,
  title: 'a title',
  pick: { verdict: 'merge', why: 'it is ready' },
  confidence: { level: 'very high', limited_by: 'nothing', graded_by: 'checker agent' },
  raise_it: 'a second reader',
  raised: 'none',
  first_grade: 'very high',
  code_review: 'checker agent',
  change: { what: 'w', why: 'y', how: 'h' },
  proof: { ran: 'unit tests at a3c07a9', read_by: 'one checker', not_run: 'nothing', gaps: 'none' },
  risk: { if_wrong: 'x', revert: 'one commit', left_behind: 'none' },
  browsers: 'no browser surface: a test card',
  ...over,
});

test('npm run card refuses a 🚦 or ❓ card with shorthand, and leaves the other cards alone', () => {
  assert.equal(renderCard(preMerge(), OPTS).ok, true, renderCard(preMerge(), OPTS).errors.join('; '));
  const r = renderCard(preMerge({ pick: { verdict: 'merge', why: 'parked at gate since noon' } }), OPTS);
  assert.equal(r.ok, false);
  assert.equal(r.text, '', 'nothing to post');
  assert.match(r.errors.join('\n'), /pick\.why: "parked at gate" is shorthand/);
  const decision = example('decision');
  decision.decisions[0].question = 'Who takes the baton?';
  assert.match(renderCard(decision, OPTS).errors.join('\n'), /decisions\[0\]\.question: "baton" is shorthand/);
  const standup = example('standup');
  standup.state = 'merged; the baton is free';
  assert.equal(renderCard(standup, OPTS).ok, true, 'a standup is not checked');
});

test('without the list, a 🚦 card is refused (fail closed), never posted unchecked', () => {
  const { plainWords, ...rest } = OPTS;
  assert.match(renderCard(preMerge(), rest).errors.join('\n'), /no plain-words list was passed in/);
});

test('the list file is checked as it loads', () => {
  assert.throws(() => validatePlainWords({ words: [] }), /"words" must be a non-empty list/);
  assert.throws(() => validatePlainWords({ words: [{ term: 'x' }], acronyms: [], codes: [] }), /must say what to write instead/);
  assert.throws(() => validatePlainWords({ words: [{ term: 'x', say: 'y' }], acronyms: 'CI', codes: [] }), /"acronyms" must be a list/);
  // Every listed acronym and code is itself plain capitals, so the check can match it.
  for (const a of [...LIST.acronyms, ...LIST.codes]) assert.match(a, /^[A-Z0-9]+s?$/, a);
});

test('a missing or broken list file fails with one plain line naming the file, not a stack trace', () => {
  const os = require('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plain-words-'));
  const missing = path.join(dir, 'gone.json');
  assert.throws(() => loadPlainWords(missing), (err) => err.message.startsWith(`${missing}: the plain-words list cannot be read (ENOENT)`));
  const broken = path.join(dir, 'broken.json');
  fs.writeFileSync(broken, '{ "words": [');
  assert.throws(() => loadPlainWords(broken), (err) => err.message.startsWith(`${broken}: the plain-words list is not valid JSON`));
  fs.rmSync(dir, { recursive: true, force: true });
});
