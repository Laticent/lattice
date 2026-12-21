/**
 * Unit: a "don't" before a talk verb ("don't forget", "don't worry") is talk, not a stop (Kirk's handoff #4395,
 * "Gotchas from this week"; the owner's pick "Merge-gate \"don't\" bug", 2026-12-20). The owner's intent
 * stays (2026-12-05): "i want to be able to say don't merge or stop the merge. there should be
 * permutations too". So "don't merge", "don't merge #N", "don't merge them", "stop", "not yet" and
 * "hold everything" still stop, and so does any "don't" whose next word is not a talk verb or whose
 * sentence talks about merging. "don't forget to update the docs" no longer voids the approvals before
 * it (engineering/workflow/merging.md §Merging, rule 7).
 */
const path = require('node:path');
const assert = require('node:assert/strict');
const { before, test } = require('node:test');

const ROOT = path.join(__dirname, '..', '..', '..');
let g;
before(async () => {
  g = await import(path.join(ROOT, '.claude', 'hooks', 'owner-merge-gate.mjs'));
});

/** How `revocations` reads one typed message: 'all', 'group', '#N,#M' or 'nothing'. */
function reading(text) {
  const r = g.revocations(text);
  if (r.all) return 'all';
  if (r.group) return 'group';
  return r.prs.size ? [...r.prs].map((n) => `#${n}`).join(',') : 'nothing';
}

// Each row: [typed message, what it stops].
const STOPS = [
  ["don't", 'all'],
  ['dont', 'all'],
  ["don't!", 'all'],
  ['do not', 'all'],
  ["don't merge", 'all'],
  ["don't merge yet", 'all'],
  ['do not merge', 'all'],
  ['dont merge', 'all'],
  ["Don't merge anything", 'all'],
  ["don't merge #4400", '#4400'],
  ["don't land #4400", '#4400'],
  ["don't merge them", 'group'],
  ["don't ship it", 'all'],
  ["don't do it", 'all'],
  ["don't do that yet", 'all'],
  ["don't go ahead", 'all'],
  ["don't yet", 'all'],
  ["don't approve it", 'all'],
  ["don't, I need to look first", 'all'],
  ["don't you dare merge", 'all'],
  ["please don't merge", 'all'],
  ['stop', 'all'],
  ['stop the merge', 'all'],
  ['hold everything', 'all'],
  ['not yet', 'all'],
  ['hold on', 'all'],
  ['wait', 'all'],
  ["wait, don't forget the docs", 'all'],
  ["no, don't forget the docs", 'all'],
  ["don't forget the docs. stop.", 'all'],
  ["don't forget the docs, and don't merge", 'all'],
  // A sentence that talks about merging keeps its "don't" a stop: it errs toward holding.
  ["don't forget the docs, don't merge #4400", 'all'],
  ["don't forget: no merging until docs are in", 'all'],
  ["don't forget: #4400 needs docs before merging", 'all'],
  // A verb not on the talk list holds (checker, 2026-12-20: these read as nothing on the first draft).
  ['dont push it through', 'all'],
  ["don't pls", 'all'],
  ["don't please", 'all'],
  ["don't lol", 'all'],
  ["don't 🙏", 'all'],
  ["don't pull the trigger yet", 'all'],
  ["don't think so", 'all'],
  ["don't let it in", 'all'],
  ["don't send it", 'all'],
  ["don't give the go-ahead", 'all'],
  ["don't move forward", 'all'],
  ["don't jump the gun", 'all'],
  ["don't enqueue it", 'all'],
  ["don't squash it", 'all'],
  ["don't deploy it yet", 'all'],
  ["don't combine them", 'group'],
  ["I don't want this in main", 'all'],
  ["don't touch the engine in this PR", 'all'],
  // Soft holds (checker's grade, 2026-12-20: these read as nothing before the raise round).
  ["don't like it", 'all'],
  ["don't feel great about it yet", 'all'],
  ["don't know yet", 'all'],
  ["don't know about this one", 'all'],
  ["don't expect this one to go in today", 'all'],
  ["don't remember approving that", 'all'],
  ["don't need it anymore, close it", 'all'],
  ["don't bother, I'll close it", 'all'],
  ["don't come back until CI is green", 'all'],
];

// A "don't" before a talk verb, in a sentence that never talks about merging, holds nothing.
const TALK = [
  "don't forget to update the docs", // the real-world false positive (#4395)
  "don't worry about the docs",
  'dont worry',
  "this is why i push you so you don't give me bs",
  "tests that don't need to test toast functionality",
  'do not forget the changeset',
  "Don't forget to update the docs, thanks!",
  "please don't forget the screenshots",
  "ok don't bother with the screenshots",
  "don't forget to update all the docs",
  "looks good. don't forget the changeset.",
  // Common words are not hold words (checker, raise round 2): "now", "later", a bare "close".
  "don't forget to update the docs now",
  "don't forget to close the issue",
  "don't forget the closing tag",
  "don't worry, I'll fix it later",
];

test('a "don\'t" still stops unless a talk verb follows and nothing says merge', () => {
  for (const [text, want] of STOPS) assert.equal(reading(text), want, text);
});

test('a "don\'t" before a talk verb holds nothing', () => {
  for (const text of TALK) assert.equal(reading(text), 'nothing', text);
});

test('"don\'t forget to update the docs" after "merge #3810" leaves #3810 approved', () => {
  const at = (min) => new Date(Date.parse('2026-12-20T10:00:00.000Z') + min * 60_000).toISOString();
  const typed = (text, min, uuid = `t${min}`) => ({ type: 'user', origin: { kind: 'human' }, timestamp: at(min), uuid, message: { content: text } });
  const pushedAt = () => Date.parse(at(0)) - 60_000;
  const arm = (later) => g.armDecision({ rows: [typed('merge #3810', 0, 'w'), typed(later, 1)], pr: 3810, words: ['w'], pushedAt, now: Date.parse(at(5)) });
  assert.equal(arm("don't forget to update the docs"), '', 'a "don\'t" about the docs leaves the merge word standing');
  assert.notEqual(arm("don't merge"), '', '"don\'t merge" still takes it back');
  assert.notEqual(arm("don't"), '', 'a bare "don\'t" still takes it back');
});

// An unclear stop holds and is put to the owner at once (owner, 2026-12-21, event 4808e17c: "we should use
// to the question tool to ask for immediate clarification"): "I said no" and "don't need it".
test('an unclear stop ("I said no", "don\'t need it") holds and names its sentence for the owner', () => {
  const UNCLEAR = [
    ['I said no', 'all', 'I said no'],
    ['I said no to that', 'all', 'I said no to that'],
    ['I said no to this one', 'all', 'I said no to this one'],
    ['I said: no', 'all', 'I said: no'],
    ['i said no.', 'all', 'i said no'],
    ["don't need it", 'all', "don't need it"],
    ["dont need this one", 'all', 'dont need this one'],
    ["#4405? don't need it", 'all', "don't need it"],
    ["don't need it, merge 4410", 'all', "don't need it, merge 4410"],
    ["merge #4410. don't need it", 'all', "don't need it"],
    ["don't need them", 'group', "don't need them"],
  ];
  for (const [text, want, sentence] of UNCLEAR) {
    const r = g.revocations(text);
    assert.equal(reading(text), want, text);
    assert.deepEqual(r.unclear, [sentence], `${text}: named for the owner`);
  }
  // Not unclear: talk, or a clear stop beside it (then it is a plain stop).
  for (const text of ["tests that don't need to test toast", 'the test said no errors', "don't need to rush the docs", 'the linter said no', 'CI said no, so I fixed it', 'he said no']) {
    assert.equal(g.revocations(text).unclear, undefined, text);
  }
  assert.equal(g.revocations("don't need it. stop.").unclear, undefined, 'a clear stop beside it is a plain stop');
  assert.equal(reading("don't need it. stop."), 'all');
  // Beside a stop of one PR, that stop keeps its reach: nothing is widened and nothing is asked (checker).
  for (const text of ['hold #4400. I said no', "hold #4400. don't need it", "stop #4400. we don't need it"]) {
    assert.equal(reading(text), '#4400', text);
    assert.equal(g.revocations(text).unclear, undefined, text);
  }
  // "No merges" said as talk mid-sentence holds nothing (checker).
  for (const text of ['merge #4400, no merging conflicts', 'there were no merges today', 'there is no merging step in this script']) {
    assert.equal(g.revocations(text).all, false, text);
  }
  // A borderline stop and an unclear stop in one message keep both flags: neither cancels the other.
  for (const [text, unclear] of [['save and cancel might make sense. I said no', 'I said no'], ["ok and stop would be good. don't need it", "don't need it"]]) {
    const r = g.revocations(text);
    assert.deepEqual(r.unclear, [unclear], text);
    assert.equal(r.borderline.length, 1, text);
  }
  // "I said no merges" is a plain stop of every merge.
  for (const text of ['I said no merges', 'I said no merging today', 'no more merging', 'no merges today']) {
    assert.equal(reading(text), 'all', text);
    assert.equal(g.revocations(text).unclear, undefined, text);
  }
});

test('the gate refuses an unclear stop with "ask the owner now", and a later merge word clears it', () => {
  const at = (min) => new Date(Date.parse('2026-12-21T10:00:00.000Z') + min * 60_000).toISOString();
  const typed = (text, min, uuid = `t${min}`) => ({ type: 'user', origin: { kind: 'human' }, timestamp: at(min), uuid, message: { content: text } });
  const pushedAt = () => Date.parse(at(0)) - 60_000;
  const arm = (rows, words) => g.armDecision({ rows, pr: 3810, words, pushedAt, now: Date.parse(at(9)) });
  for (const later of ['I said no', "don't need it", "don't need it, merge 4410"]) {
    assert.equal(arm([typed('merge #3810', 0, 'w'), typed(later, 1)], ['w']), `held: unclear stop, ask the owner now: "${later}"`, later);
  }
  // A merge word and an unclear stop in one message: held, never merged on a guess.
  assert.equal(arm([typed("merge #3810. don't need it", 0, 'w')], ['w']), `held: unclear stop, ask the owner now: "don't need it"`);
  // Beside a borderline stop, the unclear stop is the one asked about.
  assert.equal(arm([typed('merge #3810', 0, 'w'), typed('save and cancel might make sense. I said no', 1)], ['w']), 'held: unclear stop, ask the owner now: "I said no"');
  // A revert held by an unclear stop is asked about too.
  const revert = g.armDecision({ rows: [typed('revert #3810', 0, 'r'), typed('I said no', 1)], pr: 3810, words: ['r'], kind: 'revert', pushedAt, now: Date.parse(at(9)) });
  assert.match(revert, /held: unclear stop, ask the owner now: "I said no"/);
  // The owner's answer, a new merge word, approves again.
  assert.equal(arm([typed('merge #3810', 0, 'w'), typed('I said no', 1), typed('merge #3810', 2, 'w2')], ['w2']), '');
});
