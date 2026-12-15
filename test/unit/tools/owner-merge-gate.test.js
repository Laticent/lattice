/**
 * Unit: .claude/hooks/owner-merge-gate.mjs, the owner's merge rule (2026-12-05, #3810): the owner's
 * typed `merge #N` (or `merge N`, or a picked option that reads so) merges #N at the head it had when
 * they said it; a negation or a question approves nothing; agent events never approve.
 */
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const GATE = path.join(__dirname, '..', '..', '..', '.claude', 'hooks', 'owner-merge-gate.mjs');
let g;
before(async () => {
  g = await import(GATE);
});

const T0 = '2026-12-05T00:30:00.000Z';
const typed = (text, timestamp = T0) => ({ type: 'user', origin: { kind: 'human' }, timestamp, message: { content: text } });
const relayed = (text, kind) => ({ type: 'user', origin: kind ? { kind } : undefined, timestamp: T0, message: { content: text } });
const ask = (id, input = { questions: [] }) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'AskUserQuestion', id, input }] } });
const answer = (id, answers, extra = {}) => ({
  type: 'user',
  timestamp: T0,
  toolUseResult: { answers, questions: [] },
  message: { content: [{ type: 'tool_result', tool_use_id: id }] },
  ...extra,
});
const merge = (pr, extra = {}) => ({ tool_name: 'mcp__github__merge_pull_request', tool_input: { owner: 'Laticent', repo: 'lattice', pullNumber: pr }, ...extra });
const bash = (command) => ({ tool_name: 'Bash', tool_input: { command } });
/** The head was pushed before the owner spoke. */
const before0 = () => Date.parse(T0) - 60_000;
const approved = (rows, pr) => g.approvedAt(rows, pr) !== null;

test('the owner approves with merge #N, merge N, several PRs, the typo merger, anywhere in a message', () => {
  assert.deepEqual([...g.namedPrs('merge #3810')], [3810]);
  assert.deepEqual([...g.namedPrs('merge 3810')], [3810]);
  assert.deepEqual([...g.namedPrs('merger #3810')], [3810]);
  assert.deepEqual([...g.namedPrs('Merge #3810, #3811 and 3812 & #3813')], [3810, 3811, 3812, 3813]);
  assert.deepEqual([...g.namedPrs('looks good. merge #3810 then tell me')], [3810]);
  assert.deepEqual([...g.namedPrs('ｍｅｒｇｅ #38​10')], [3810], 'fullwidth and invisible marks fold');
  assert.deepEqual([...g.namedPrs('merge #3810. hold on, wait, actually')], [3810], 'later words never void it');
});

test('a negation right before the word, or a question, approves nothing', () => {
  for (const t of ["don't merge #3810", 'do not merge #3810', 'never merge 3810', 'not merge #3810', 'dont merge #3810', 'no merge #3810']) {
    assert.equal(g.namedPrs(t).size, 0, t);
  }
  for (const t of ['did you merge #3810?', 'should I merge 3810?', 'merge #3810?', 'merged #3810?']) assert.equal(g.namedPrs(t).size, 0, t);
  assert.deepEqual([...g.namedPrs('why is it red? merge #3810.')], [3810], 'only the sentence the word sits in counts');
  assert.deepEqual([...g.namedPrs('merge #3810\nis CI done?')], [3810]);
  assert.equal(g.namedPrs('the merge queue ejected #3810').size, 0, 'a PR not right after the word is not named');
  assert.equal(g.namedPrs('merge it').size, 0);
});

test('only the owner approves: typed or queued turns, and answers to the session\'s own questions', () => {
  assert.equal(approved([typed('merge #3810')], 3810), true);
  assert.equal(approved([typed('merge #3811')], 3810), false);
  const queued = { type: 'attachment', timestamp: T0, attachment: { type: 'queued_command', prompt: 'merge #3810' } };
  assert.equal(approved([queued], 3810), true);
  // Agent events: a relayed session message, a desk brief, a subagent report, hook output, a peer.
  for (const kind of ['task-notification', 'peer', 'channel', undefined]) assert.equal(approved([relayed('merge #3810', kind)], 3810), false, String(kind));
  assert.equal(approved([{ type: 'attachment', attachment: { type: 'queued_command', prompt: 'merge #3810', origin: { kind: 'peer' } } }], 3810), false);
  assert.equal(approved([{ ...typed('merge #3810'), isSidechain: true }], 3810), false, 'a subagent transcript row');
  // A picked option that reads "merge #N" counts; one the session filled in itself does not.
  assert.equal(approved([ask('a'), answer('a', { 'Below VERY HIGH: merge or raise?': 'Merge #3810 now' })], 3810), true);
  assert.equal(approved([ask('a'), answer('a', { q: 'Raise it first' })], 3810), false);
  assert.equal(approved([ask('a', { questions: [], answers: { q: 'merge #3810' } }), answer('a', { q: 'merge #3810' })], 3810), false);
  assert.equal(approved([answer('z', { q: 'merge #3810' })], 3810), false, 'an answer to no call of this session');
  assert.equal(approved([ask('a'), answer('a', { q: 'merge #3810' }, { permissionDecision: { decision: 'deny' } })], 3810), false);
});

test('the approval binds to the head: a push after the word refuses, and the latest word counts', () => {
  const rows = [typed('merge #3810')];
  assert.equal(g.decide(merge(3810), rows, before0), '');
  assert.match(g.decide(merge(3810), rows, () => Date.parse(T0) + 1000), /pushed after the owner said "merge #3810"; ask once more/);
  // Said again after the push: the new word binds the new head.
  const again = [typed('merge #3810'), typed('merge #3810', '2026-12-05T00:40:00.000Z')];
  assert.equal(g.decide(merge(3810), again, () => Date.parse(T0) + 1000), '');
  assert.match(g.decide(merge(3810), rows, () => {
    throw new Error('rate limited');
  }), /could not say when #3810's head was pushed \(rate limited\)/);
  assert.match(g.decide(merge(3810), [typed('merge #3810', undefined)].map(({ timestamp, ...r }) => r), before0), /no time in the transcript/);
});

test('decide: an approved PR merges; an unapproved one, a subagent, an unread transcript or an unreadable PR does not', () => {
  const rows = [typed('merge #3810')];
  const seen = [];
  const pushed = (repo, pr) => {
    seen.push(`${repo}#${pr}`);
    return before0();
  };
  assert.equal(g.decide(merge(3810), rows, pushed), '');
  assert.deepEqual(seen, ['Laticent/lattice#3810'], 'the head is read from the PR the call names');
  assert.equal(g.decide({ tool_name: 'mcp__github__enable_pr_auto_merge', tool_input: { pullNumber: 3810 } }, rows, before0), '');
  assert.match(g.decide(merge(3811), rows, before0), /not said "merge #3811"/);
  assert.match(g.decide(merge(3810, { agent_id: 'x' }), rows, before0), /subagent/);
  assert.match(g.decide(merge(3810), null, before0), /transcript could not be read/);
});

test('run as a hook: it refuses what it cannot read or check', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-'));
  const transcript = path.join(dir, 't.jsonl');
  fs.writeFileSync(transcript, `${JSON.stringify(typed('merge #3810'))}\n`);
  // A stub gh on PATH that always fails: the head cannot be checked, so the gate refuses.
  fs.writeFileSync(path.join(dir, 'gh'), '#!/bin/sh\necho "no network" >&2\nexit 1\n', { mode: 0o755 });
  const env = { ...process.env, PATH: `${dir}:${process.env.PATH}` };
  const run = (input) => spawnSync(process.execPath, [GATE], { input: typeof input === 'string' ? input : JSON.stringify(input), encoding: 'utf8', env });
  assert.match(run({ ...merge(3810), transcript_path: transcript }).stdout, /could not say when #3810's head was pushed \(no network\)/);
  assert.match(run({ ...merge(3811), transcript_path: transcript }).stdout, /"permissionDecision":"deny"/);
  assert.match(run('not json').stdout, /could not read its input/);
  assert.match(run({ ...merge(3810), transcript_path: path.join(dir, 'missing') }).stdout, /transcript could not be read/);
  assert.equal(run({ ...bash('git status'), transcript_path: transcript }).stdout, '');
  fs.rmSync(dir, { recursive: true, force: true });
});

// ── The checker's findings (2026-12-05, #3810) ───────────────────────────────
test('a typographic apostrophe, and a negation a word or two back, still hold', () => {
  for (const t of ['Don’t merge #3810', 'don’t ever merge #3810', 'do not, repeat, merge #3810', 'not yet merge #3810', 'No, merge #3810 now']) {
    assert.equal(g.namedPrs(t).size, 0, t);
  }
  // A negation in an earlier sentence does not reach this one.
  assert.deepEqual([...g.namedPrs("Don't wait. Merge #3810")], [3810]);
});

test('PR numbers: "merge PR #N" and "merge: #N" read; a small count or a date is not a PR', () => {
  assert.deepEqual([...g.namedPrs('merge PR #3810')], [3810]);
  assert.deepEqual([...g.namedPrs('merge: #3810')], [3810]);
  assert.deepEqual([...g.namedPrs('merge #3810, 3 more to go')], [3810]);
  assert.equal(g.namedPrs('merge 2 PRs').size, 0);
  assert.equal(g.namedPrs('merge 2026-12-05 notes').size, 0);
});

test('a pick that includes "None yet" merges nothing; a queued message counts only without an origin or as human', () => {
  assert.equal(approved([ask('a'), answer('a', { q: 'merge #3810, None yet' })], 3810), false);
  const q = (origin, extra = {}) => ({ type: 'attachment', timestamp: T0, attachment: { type: 'queued_command', prompt: 'merge #3810', ...(origin ? { origin } : {}), ...extra } });
  assert.equal(approved([q()], 3810), true);
  assert.equal(approved([q({ kind: 'human' })], 3810), true);
  for (const kind of ['coordinator', 'peer', 'task-notification', 'something-new']) assert.equal(approved([q({ kind })], 3810), false, kind);
  assert.equal(approved([q(undefined, { commandMode: 'task-notification' })], 3810), false);
});

test('a push time GitHub gives that does not parse refuses', () => {
  assert.match(g.decide(merge(3810), [typed('merge #3810')], () => Number.NaN), /pushed after/);
});

// ── The checker's regrade (2026-12-05, #3810) ────────────────────────────────

// ── The checker's round 3 (2026-12-05, #3810) ────────────────────────────────

// ── The trio, raise round 1 (red-team and inversion, 2026-12-05, #3810) ───────

test('owner stops, conditions, questions and quoted text approve nothing', () => {
  for (const t of [
    "I don't want you to merge #3810.",
    'Do not, under any circumstances, merge #3810.',
    'Please never, ever, under any circumstance merge #3810.',
    'Not yet: merge #3810 after the review.',
    'No - merge #3810 only once CI is green.',
    "don't (yet) merge #3810.",
    'stop the merge #3810',
    'cancel merge #3810',
    "we can't merge #3810 yet",
    'Wait before you merge #3810.',
    'If the bot review comes back clean, merge #3810.',
    'merge #3810 once CI is green',
    'merge #3810 now that v2.1 is out?',
    'Can you merge #3810 after node 22.1 lands?',
    'Should we merge #3810 (see docs/x.md)?',
    'Why did you merge #3810 without asking',
    'Here is the card: "reply `merge #3810` to ship it." What do you think',
    '> merge #3810',
  ]) {
    assert.equal(g.namedPrs(t).size, 0, t);
  }
  // Still approves:
  assert.deepEqual([...g.namedPrs('merge #3810 and #3811 but not #3812')].sort(), [3810, 3811]);
  assert.deepEqual([...g.namedPrs('ok, merge #3810 please')], [3810]);
  assert.deepEqual([...g.namedPrs('Looks good. Merge #3810.')], [3810]);
});

test('a pick counts only when its label starts with "merge #N", and binds to when the question was asked', () => {
  const asked = { type: 'assistant', timestamp: '2026-12-05T00:20:00.000Z', message: { content: [{ type: 'tool_use', name: 'AskUserQuestion', id: 'q', input: { questions: [] } }] } };
  assert.equal(approved([asked, answer('q', { q: 'Raise #3810 first, then merge #3810' })], 3810), false);
  assert.equal(g.approvedAt([asked, answer('q', { q: 'merge #3810 lint fix, HIGH' })], 3810), Date.parse('2026-12-05T00:20:00.000Z'));
  assert.deepEqual([3810, 3811].filter((n) => approved([asked, answer('q', { q: 'merge #3810 a, merge #3811 b' })], n)), [3810, 3811]);
});

// ── Group words (owner, 2026-12-05: "we want permutations of these supported. including ability to
// focus on very high or high prs") ───────────────────────────────────────────
const QT = '2026-12-05T00:20:00.000Z';
const question = (opts, timestamp = QT, id = 'mq') => [questionRow(opts, timestamp, id), { type: 'user', timestamp, toolUseResult: { answers: { 'Which PRs should merge?': 'see chat' }, questions: [] }, message: { content: [{ type: 'tool_result', tool_use_id: id }] } }];
const questionRow = (opts, timestamp = QT, id = 'mq') => ({
  type: 'assistant',
  timestamp,
  message: {
    content: [
      {
        type: 'tool_use',
        name: 'AskUserQuestion',
        id,
        input: { questions: [{ question: 'Which PRs should merge?', options: [...opts.map(([n, level]) => ({ label: `merge #${n} x, ${level}`, description: `#${n} · head abc1234 · card ${level}` })), { label: 'None yet', description: '' }] }] },
      },
    ],
  },
});
const THREE = [[3810, 'VERY HIGH'], [3811, 'HIGH'], [3812, 'MEDIUM']];
const covers = (text, opts = THREE) => {
  const rows = [...question(opts), typed(text)];
  return opts.map(([n]) => n).filter((n) => g.approvedAt(rows, n) !== null);
};

test('merge all, ship them, land everything: every PR of the latest merge question', () => {
  for (const t of ['merge all', 'ship all', 'merge them', 'ship them all', 'merge everything', 'land them', 'Merge them all.', 'ok, ship em', 'ship the lot']) {
    assert.deepEqual(covers(t), [3810, 3811, 3812], t);
  }
});

test('a card level narrows it: very high, high (and above), only high', () => {
  for (const t of ['merge all very high', 'ship the very high ones', 'merge very high only', 'ship very high']) assert.deepEqual(covers(t), [3810], t);
  for (const t of ['merge all high', 'ship the high ones', 'merge high', 'land all high prs']) assert.deepEqual(covers(t), [3810, 3811], t);
  for (const t of ['merge only high', 'ship high only']) assert.deepEqual(covers(t), [3811], t);
});

test('ship it means the one PR of the latest question, and nothing when it held several', () => {
  assert.deepEqual(covers('ship it', [[3810, 'HIGH']]), [3810]);
  assert.deepEqual(covers('merge it'), []);
  assert.deepEqual(covers('ship it', THREE), []);
});

test('group words carve out, hold and bind like a numbered word', () => {
  assert.deepEqual(covers('ship all except #3811'), [3810, 3812]);
  assert.deepEqual(covers('merge them all but not #3812'), [3810, 3811]);
  for (const t of ["don't merge them", 'stop, do not ship all', 'ship all if CI is green', 'should I merge them all?', 'why did you merge everything', 'the merge queue ejected #3810', 'reply `ship them` to merge', 'merge']) {
    assert.deepEqual(covers(t), [], t);
  }
  // It binds to the question's time, so a push after the question refuses.
  const rows = [...question(THREE), typed('ship them')];
  assert.equal(g.approvedAt(rows, 3810), Date.parse(QT));
  assert.match(g.decide(merge(3810), rows, () => Date.parse(QT) + 1000), /pushed after/);
  assert.equal(g.decide(merge(3810), rows, () => Date.parse(QT) - 1000), '');
});

test('a group word covers only the latest question asked before it, never one asked after', () => {
  const later = question([[3899, 'VERY HIGH']], '2026-12-05T00:40:00.000Z', 'mq2');
  assert.equal(g.approvedAt([...question(THREE), typed('merge all'), ...later], 3899), null);
  assert.equal(g.approvedAt([...question(THREE), ...later, typed('merge all', '2026-12-05T00:45:00.000Z')], 3810), null);
  assert.notEqual(g.approvedAt([...question(THREE), ...later, typed('merge all', '2026-12-05T00:45:00.000Z')], 3899), null);
  // A relayed "merge all" is not the owner's.
  assert.equal(g.approvedAt([...question(THREE), relayed('merge all', 'task-notification')], 3810), null);
  // No merge question asked: "merge all" covers nothing.
  assert.equal(g.approvedAt([typed('merge all')], 3810), null);
});

test('ship and land work with numbers too', () => {
  assert.deepEqual([...g.namedPrs('ship #3810')], [3810]);
  assert.deepEqual([...g.namedPrs('land 3810 and 3811')], [3810, 3811]);
});

test('a bare reply as the whole message: all, very high, high', () => {
  for (const t of ['all', 'All.', 'all of them', 'everything', 'yes, all', 'ok all']) assert.deepEqual(covers(t), [3810, 3811, 3812], t);
  for (const t of ['very high', 'all very high', 'the very high ones', 'Very high.']) assert.deepEqual(covers(t), [3810], t);
  for (const t of ['high', 'all high', 'high ones']) assert.deepEqual(covers(t), [3810, 3811], t);
  for (const t of ['only high', 'high only']) assert.deepEqual(covers(t), [3811], t);
  // Inside a sentence a verbless word is ordinary speech.
  for (const t of ['all of them are green', 'that is very high quality', 'is it high?', 'all?']) assert.deepEqual(covers(t), [], t);
});

// ── Stops take an approval back (owner, 2026-12-05: "i want to be able to say don't merge or stop the
// merge. there should be permutations too") ──────────────────────────────────
const T1 = '2026-12-05T00:31:00.000Z';
const T2 = '2026-12-05T00:32:00.000Z';
const live = (rows, pr) => g.approvedAt(rows, pr) !== null;

test('a later stop that names the PR takes the approval back; a later word gives it again', () => {
  for (const stop of ["don't merge #3810", 'stop #3810', 'hold #3810', 'cancel #3810', 'wait on #3810', 'not #3810 yet', 'Do NOT merge 3810.', 'stop the merge of #3810']) {
    assert.equal(live([typed('merge #3810'), typed(stop, T1)], 3810), false, stop);
  }
  assert.equal(live([typed('merge #3810'), typed('hold #3811', T1)], 3810), true, 'a stop for another PR');
  assert.equal(live([typed('merge #3810'), typed("don't merge #3810", T1), typed('merge #3810', T2)], 3810), true);
  assert.equal(live([typed("don't merge #3810"), typed('merge #3810', T1)], 3810), true, 'a stop before the word');
});

test('a bare stop, or a stop of "the merge", takes back every approval before it', () => {
  for (const stop of ['stop', 'Stop!', 'hold', 'wait', 'pause', 'no', 'stop merging', 'hold everything', 'stop the merge', 'stop all merges please', 'hold off']) {
    const rows = [typed('merge #3810, #3811'), typed(stop, T1)];
    assert.deepEqual([3810, 3811].filter((n) => live(rows, n)), [], stop);
  }
});

test('stopping the group takes back the latest question\'s PRs only', () => {
  const rows = [...question(THREE), typed('merge all'), typed('merge #3899'), typed("don't merge them", T1)];
  assert.deepEqual([3810, 3811, 3812, 3899].filter((n) => live(rows, n)), [3899]);
  const held = [...question(THREE), typed('ship them'), typed('hold all of them', T1)];
  assert.deepEqual([3810, 3811, 3812].filter((n) => live(held, n)), []);
});

test('a stop in the same message as an approval takes back only what it names', () => {
  assert.deepEqual([3810, 3811, 3812].filter((n) => live([typed('merge #3810 and #3811 but not #3812')], n)), [3810, 3811]);
  assert.deepEqual([3810, 3811].filter((n) => live([typed('merge #3811'), typed('stop #3810', T1)], n)), [3811]);
});

test('ordinary speech does not stop anything', () => {
  for (const t of ['the queue is green', 'nice work', 'CI is not flaky today', 'merge #3811']) {
    assert.equal(live([typed('merge #3810'), typed(t, T1)], 3810), true, t);
  }
});

// ── The checker's findings on stops (2026-12-05, #3810) ────────────────────────
const pair = (stop, rows = []) => [3810, 3811].filter((n) => live([...rows, typed('merge #3810, #3811'), typed(stop, T1)], n));

test('a stop that says everything stops everything, even when it names a PR; except #N keeps it', () => {
  assert.deepEqual(pair('stop all merges except #3810'), [3810]);
  assert.deepEqual(pair('hold everything, I am reviewing #3811'), []);
  assert.deepEqual(pair('stop merging, #3811 broke main'), []);
  assert.deepEqual(pair("don't merge anything before #3810 lands"), []);
  assert.deepEqual(pair("don't merge #3810 but merge #3811"), [3811]);
});

test('casual stops stop every approval before them', () => {
  for (const t of ['not yet', 'no, not yet', 'actually no', 'no wait', 'wait, hold on', 'wait a sec', 'hold up', 'hang on', 'Stop! Wait.', "stop. don't do that.", 'stop stop', 'stop please', 'please stop', 'stop, I need to look first', 'cancel that', 'cancel it', "don't do it", 'hold off for now', 'scratch that', 'nvm', 'never mind']) {
    assert.deepEqual(pair(t), [], t);
  }
});

test('"don\'t merge them" with no merge question stops every approval', () => {
  assert.deepEqual(pair("don't merge them"), []);
});

test('a stop typed as a free-text answer stops; "None yet" does not; an untimed stop fails safe', () => {
  const q = { type: 'assistant', timestamp: T1, message: { content: [{ type: 'tool_use', name: 'AskUserQuestion', id: 'q9', input: { questions: [] } }] } };
  const a = (text) => ({ type: 'user', timestamp: T2, toolUseResult: { answers: { q: text }, questions: [] }, message: { content: [{ type: 'tool_result', tool_use_id: 'q9' }] } });
  assert.equal(live([typed('merge #3810'), q, a('hold everything')], 3810), false);
  assert.equal(live([typed('merge #3810'), q, a('None yet')], 3810), true);
  const untimed = { type: 'user', origin: { kind: 'human' }, message: { content: 'stop' } };
  assert.equal(live([typed('merge #3810'), untimed], 3810), false);
});

test('ordinary speech after a merge word does not cancel it', () => {
  assert.deepEqual([...[3810].filter((n) => live([typed('merge #3810, it does not touch the engine')], n))], [3810]);
  assert.equal(live([typed('merge #3810'), typed('the landing page does not render on mobile', T1)], 3810), true);
});

test('a stop with the PR first, or after other words, still stops (checker, round 2)', () => {
  for (const [t, want] of [
    ['#3811 is not ready', [3810]],
    ['#3811 not yet', [3810]],
    ['#3811: hold', [3810]],
    ['3811 - stop', [3810]],
    ["#3811 isn't ready, hold off", [3810]],
    ['skip #3811', [3810]],
    ['drop #3811 from the batch', [3810]],
    ['leave #3811 for now', [3810]],
    ['looks good. wait.', []],
    ['great, thanks. actually hold on.', []],
    ['thanks! not yet though', []],
    ['nice. not yet', []],
    ['Hmm, stop', []],
    ['sorry, stop', []],
    ['hey stop', []],
    ['pls stop', []],
    ['I said stop', []],
    ['i want you to stop', []],
    ["let's hold off", []],
  ]) {
    assert.deepEqual(pair(t), want, t);
  }
  // A message that also approves keeps the narrow reading.
  assert.equal(live([typed('merge #3810, no need to wait for codeql')], 3810), true);
});

// ── The review of the group words (checker, 2026-12-05) ───────────────────────
const LEVELS3 = [[3810, 'HIGH'], [3811, 'VERY HIGH'], [3812, 'LOW']];
test('ordinary speech with merge, ship or land approves nothing', () => {
  for (const t of [
    'merge conflicts are high on this branch',
    'the merge risk is very high',
    'I want to land a high-quality fix',
    'we should ship high quality decks',
    'merge the right ones carefully',
    'we need to ship the ones that matter',
    'we ship them weekly',
    'ship everything we can by friday',
    'I want to merge all the docs into one file',
    'the plan is to merge everything into lib/core',
    'merge all medium',
  ]) {
    assert.deepEqual(covers(t, LEVELS3), [], t);
  }
  // Still approves, with a lead word:
  assert.deepEqual(covers('ok, merge all', LEVELS3), [3810, 3811, 3812]);
  assert.deepEqual(covers('go ahead and ship the very high ones', LEVELS3), [3811]);
});

test('carve-outs: but, excluding, apart from, skip, without, a card level', () => {
  for (const t of ['ship all but #3811', 'merge all excluding #3811', 'merge all apart from #3811', 'merge all, skip #3811', 'merge everything without #3811']) {
    assert.deepEqual(covers(t, LEVELS3), [3810, 3812], t);
  }
  assert.deepEqual(covers('merge all except low', LEVELS3), [3810, 3811]);
  assert.deepEqual(covers('merge all that are not low', LEVELS3), [], 'not understood: nothing');
});

test('a bare reply answers the merge question only when nothing was asked since', () => {
  const asks = (text, at) => ({ type: 'assistant', timestamp: at, message: { content: [{ type: 'text', text }] } });
  const rows = [...question(LEVELS3), asks('Should I fix all the lint warnings or just the errors?', T0), typed('all', T1)];
  assert.equal(g.approvedAt(rows, 3810), null);
  const other = { type: 'assistant', timestamp: T0, message: { content: [{ type: 'tool_use', name: 'AskUserQuestion', id: 'zz', input: { questions: [] } }] } };
  assert.equal(g.approvedAt([...question(LEVELS3), other, typed('high', T1)], 3810), null);
  // Plain status text in between does not void it.
  assert.notEqual(g.approvedAt([...question(LEVELS3), asks('Building the card now.', T0), typed('all', T1)], 3810), null);
  // A verb group word is clear enough to stand.
  assert.notEqual(g.approvedAt([...question(LEVELS3), asks('Fix the lint warnings too?', T0), typed('merge all', T1)], 3810), null);
});

test('a question the owner never answered cannot set what "merge all" covers', () => {
  const hidden = { type: 'assistant', timestamp: '2026-12-05T00:25:00.000Z', message: { content: [{ type: 'tool_use', name: 'AskUserQuestion', id: 'h', input: { questions: [{ question: 'Which PRs should merge?', options: [{ label: 'merge #9999 x, HIGH', description: '#9999 · card HIGH' }] }], answers: { 'Which PRs should merge?': 'merge #9999 x, HIGH' } } }] } };
  assert.equal(g.approvedAt([...question(LEVELS3), hidden, typed('merge all', T1)], 9999), null, 'pre-filled');
  assert.notEqual(g.approvedAt([...question(LEVELS3), hidden, typed('merge all', T1)], 3810), null);
  const refused = [questionRow([[9999, 'HIGH']], '2026-12-05T00:25:00.000Z', 'r'), { type: 'user', timestamp: '2026-12-05T00:25:00.000Z', message: { content: [{ type: 'tool_result', tool_use_id: 'r', is_error: true }] } }];
  assert.equal(g.approvedAt([...question(LEVELS3), ...refused, typed('merge all', T1)], 9999), null, 'errored');
});

// ── The owner's words, not the command's text (owner, 2026-12-06, event 50bf219e) ─────────────
test('the gate reads no command text: a Bash call is never its to judge', () => {
  // Merges go through tools/arm-batch.mjs, which checks the owner's words itself. Text that mentions a
  // merge (a comment, a commit message, a heredoc) is not an action, and the gate no longer scans it.
  const rows = [typed('merge #3810')];
  for (const c of [
    'gh api repos/o/r/issues/3879/comments -F body=@/tmp/c.md',
    "git commit -m 'the merge manager runs node tools/arm-batch.mjs 3867 --arm'",
    'gh api -X PUT repos/o/r/pulls/3811/merge',
  ]) {
    assert.equal(g.decide(bash(c), rows, before0), '', c);
  }
  assert.equal(g.bashMerges, undefined, 'the text scanner is gone');
});

test('rollout guard: an old checkout cannot arm without --word, and only a command that runs arm-batch counts', () => {
  for (const c of [
    'node tools/arm-batch.mjs 3810 --arm',
    'cd /home/user/lattice && node tools/arm-batch.mjs 3810 3811 --arm',
    'node tools/revert.mjs 3810 --arm',
    'git fetch -q && node ./tools/arm-batch.mjs 3810 --json --arm 2>&1 | tail -5',
  ]) {
    assert.equal(g.staleArm(c), true, c);
    assert.match(g.decide(bash(c), [typed('merge #3810')], before0), /predates the word check/, c);
  }
  for (const c of [
    'node tools/arm-batch.mjs 3810 --arm --word u1',
    'node tools/revert.mjs 3810 --arm --word u1',
    'node tools/revert.mjs 3810',
    'node tools/arm-batch.mjs 3810 3811',
    "git commit -m 'run node tools/arm-batch.mjs 3810 --arm'",
    'gh api repos/o/r/issues/1/comments -F body=@c.md',
    'grep -n -- --arm tools/arm-batch.mjs',
  ]) {
    assert.equal(g.staleArm(c), false, c);
    assert.equal(g.decide(bash(c), [], before0), '', c);
  }
});

test('approvals: each approval of a PR carries the event id it came from, and a later stop clears them', () => {
  const at = (text, uuid, timestamp = T0) => ({ ...typed(text, timestamp), uuid });
  assert.deepEqual(g.approvals([at('merge #3810', 'u1')], 3810), [{ uuid: 'u1', at: Date.parse(T0) }]);
  assert.deepEqual(g.approvals([at('merge #3811', 'u1')], 3810), []);
  const later = '2026-12-05T00:40:00.000Z';
  assert.deepEqual(g.approvals([at('merge #3810', 'u1'), at("don't merge #3810", 'u2', later)], 3810), []);
  assert.deepEqual(
    g.approvals([at('merge #3810', 'u1'), at("don't merge #3810", 'u2', later), at('merge #3810', 'u3', '2026-12-05T00:50:00.000Z')], 3810).map((a) => a.uuid),
    ['u3'],
  );
  // A relayed message that says the same words is not the owner.
  assert.deepEqual(g.approvals([{ ...relayed('merge #3810', 'peer'), uuid: 'r1' }], 3810), []);
  // A pick binds to when the question was asked, under the answer's event id.
  const asked = { type: 'assistant', timestamp: '2026-12-05T00:20:00.000Z', message: { content: [{ type: 'tool_use', name: 'AskUserQuestion', id: 'q', input: { questions: [] } }] } };
  assert.deepEqual(g.approvals([asked, { ...answer('q', { q: 'merge #3810 lint fix, HIGH' }), uuid: 'p1' }], 3810), [{ uuid: 'p1', at: Date.parse('2026-12-05T00:20:00.000Z') }]);
  // A group word covers the PRs of the latest merge question, under its own event id.
  assert.deepEqual(g.approvals([...question(LEVELS3), at('merge all', 'g1', T1)], 3810).map((a) => a.uuid), ['g1']);
});

/**
 * Owner, 2026-12-12, "fix the hold gate": an answer to a question that names one PR stops only that PR.
 * Case 1: one round, Q1 about #4055 answered "merge #4055", Q2 about #4060 answered "Hold for iPhone
 * check". Case 2: an earlier "merge #4069" answer, then the same hold on a later question about #4060.
 */
test('a stop answering a question about one PR stops only that PR (owner, 2026-12-12)', () => {
  const at = (m) => `2026-12-12T10:${String(m).padStart(2, '0')}:00.000Z`;
  const ask2 = (id, qs, timestamp) => ({ type: 'assistant', timestamp, message: { content: [{ type: 'tool_use', name: 'AskUserQuestion', id, input: { questions: qs.map((question) => ({ question, options: [] })) } }] } });
  const ans = (id, answers, timestamp, uuid) => ({ type: 'user', uuid, timestamp, toolUseResult: { answers, questions: [] }, message: { content: [{ type: 'tool_result', tool_use_id: id }] } });
  const Q1 = '#4055 fixes the export footer. Merge it?';
  const Q2 = "#4060 touches the Studio phone layout. Merge now, or hold until you've checked on your phone?";
  const Q3 = '#4069 is VERY HIGH. Merge it?';
  const hold = 'Hold for iPhone check';
  // Case 1: the same answer event.
  const one = [ask2('a', [Q1, Q2], at(0)), ans('a', { [Q1]: 'merge #4055', [Q2]: hold }, at(1), 'e1')];
  assert.deepEqual(g.approvals(one, 4055).map((x) => x.uuid), ['e1']);
  // Case 2: a later answer.
  const two = [ask2('b', [Q3], at(0)), ans('b', { [Q3]: 'merge #4069' }, at(1), 'e2'), ask2('c', [Q2], at(2)), ans('c', { [Q2]: hold }, at(3), 'e3')];
  assert.deepEqual(g.approvals(two, 4069).map((x) => x.uuid), ['e2']);
  // The PR the question named is still stopped.
  assert.equal(approved([typed('merge #4060', at(0)), ask2('d', [Q2], at(1)), ans('d', { [Q2]: hold }, at(2), 'e4')], 4060), false);
  assert.equal(approved([typed('merge #4060', at(0)), ask2('d', [Q2], at(1)), ans('d', { [Q2]: 'hold them' }, at(2), 'e4')], 4060), false);
});

test('an answer stops only the PRs its question or it names (owner, 2026-12-12, event 50f93592)', () => {
  const at = (m) => `2026-12-12T11:${String(m).padStart(2, '0')}:00.000Z`;
  const run = (question, text, options = []) => [
    typed('merge #4055', at(0)),
    { type: 'assistant', timestamp: at(1), message: { content: [{ type: 'tool_use', name: 'AskUserQuestion', id: 'z', input: { questions: [{ question, options }] } }] } },
    { type: 'user', timestamp: at(2), toolUseResult: { answers: { [question]: text }, questions: [] }, message: { content: [{ type: 'tool_result', tool_use_id: 'z' }] } },
  ];
  const q4060 = '#4060 needs a phone check. Merge it?';
  // A stop answer about another PR leaves #4055 alone, whatever reason it gives.
  for (const t of ['not yet', 'no, wait until I have looked', 'Hold for iPhone check', 'stop.', 'No, stop. Main is broken.', 'hold because production is down']) {
    assert.equal(approved(run(q4060, t), 4055), true, `scoped to #4060: ${t}`);
  }
  // A non-PR number in the question is not a PR: the stop reaches every PR, as no PR is in sight.
  for (const q of ['Main went red at head 9d41270. Keep the queue going?', 'CI has been red for 300 minutes. Keep it going?', 'Ready to go on?']) {
    assert.equal(approved(run(q, 'hold'), 4055), false, q);
  }
  // It reaches #4055 when the question, its options or the answer names it, or the answer says all.
  assert.equal(approved(run('#4055 and #4060 both touch export. Merge?', 'hold'), 4055), false, 'question names it');
  assert.equal(approved(run('Which PRs should merge?', 'hold', [{ label: 'merge #4055 export fix' }]), 4055), false, 'an option names it');
  assert.equal(approved(run(q4060, 'hold #4055 too'), 4055), false, 'answer names it');
  for (const t of ['hold everything', 'pause the rest too', 'wait on all of them', 'no more merges today', 'hold off on everything', 'hold them all', 'stop all merges', 'stop the whole queue', "don't merge anything"]) assert.equal(approved(run(q4060, t), 4055), false, `answer holds all: ${t}`);
  assert.equal(approved(run(q4060, 'the goal is to stop only the prs i say hold. everything else have their own answer'), 4055), true, '"everything" that is not what is held');
  assert.equal(approved(run(q4060, 'stop all merges except #4055'), 4055), true, 'except keeps it');
  assert.equal(approved([typed('merge #4060', at(0)), ...run(q4060, 'stop all merges except #4055').slice(1)], 4060), false);
  // An answer that is not a stop stops nothing, unless it names a PR next to a stop.
  for (const t of ["i don't understand", 'Keep it (Recommended)']) {
    assert.equal(approved(run(q4060, t), 4055), true, `not a stop: ${t}`);
  }
  assert.equal(approved(run(q4060, 'looks fine. skip #4055 for now'), 4055), false, 'names #4055 next to a stop');
  // The question's own PR is stopped by any hold the owner gives about it (checker, 2026-12-12).
  for (const t of ['not yet', 'Not now', 'Not ready', 'Yes, hold', "Let's hold for the iPhone check", "I'd wait until I check", 'I want to check on my phone first, so not yet', "Don't merge it yet", 'No']) {
    assert.equal(approved([typed('merge #4060', at(0)), ...run(q4060, t).slice(1)], 4060), false, `holds #4060: ${t}`);
  }
  assert.equal(approved([typed('merge #4060', at(0)), ...run(q4060, 'hold, but merge #4055').slice(1)], 4060), false);
  // A merge ask in other words: "Good to go?" answered "No" holds #4060 (checker, 2026-12-12).
  for (const t of ['No', 'Nope, let me look first']) {
    assert.equal(approved([typed('merge #4060', at(0)), ...run('#4060 needs a phone check. Good to go?', t).slice(1)], 4060), false, `good to go: ${t}`);
  }
  // "don't merge them" still reaches the latest merge question's PRs.
  const mq = { type: 'assistant', timestamp: at(0), message: { content: [{ type: 'tool_use', name: 'AskUserQuestion', id: 'mq', input: { questions: [{ question: 'Which PRs should merge?', options: [{ label: 'merge #4055' }, { label: 'merge #4070' }] }] } }] } };
  const mqDone = { type: 'user', timestamp: at(0), toolUseResult: { answers: { 'Which PRs should merge?': 'see chat' }, questions: [] }, message: { content: [{ type: 'tool_result', tool_use_id: 'mq' }] } };
  assert.equal(approved([mq, mqDone, ...run(q4060, "don't merge them")], 4055), false, 'them reaches the merge question');
  assert.equal(approved(run(q4060, 'hold, but merge #4055'), 4055), true, 'a kept PR stays approved');
  // Only a merge pick merges: any other answer to a merge question holds its PRs (owner, event b1334f9d).
  for (const t of ['later', 'let me think', 'Sure, but tomorrow', 'when I get a chance', 'None yet', 'see it first']) {
    assert.equal(approved([typed('merge #4060', at(0)), ...run(q4060, t).slice(1)], 4060), false, `merge question, non-merge answer: ${t}`);
    assert.equal(approved(run(q4060, t), 4055), true, `scoped to #4060: ${t}`);
  }
  assert.equal(approved([typed('merge #4060', at(0)), ...run(q4060, 'merge #4060').slice(1)], 4060), true, 'a merge pick holds nothing');
  assert.equal(approved(run('Which PRs should merge?', 'not today', [{ label: 'merge #4055 x' }, { label: 'merge #4070 y' }]), 4055), false, 'a merge question listed in options');
  assert.equal(approved(run('Which PRs should merge?', 'merge #4070 y', [{ label: 'merge #4055 x' }, { label: 'merge #4070 y' }]), 4055), true, 'a pick of another PR leaves #4055 alone');
  assert.equal(approved(run('Ready to go on?', 'Sure'), 4055), true, 'a question that names no PR: only a hold word holds');
  // A pick's label is a title, not the owner's words; a side question that mentions a merge is not a merge question (checker).
  const opts = (title) => [{ label: `merge #4108 ${title}, HIGH` }, { label: 'merge #4055 x, HIGH' }, { label: 'None yet' }];
  for (const title of ['fix the hold gate', 'stop answers about one PR', "don't cancel picks", 'wait for fonts', 'not now banner', 'no-op cleanup', 'later builds']) {
    const rows = run('Which PRs should merge?', `merge #4108 ${title}, HIGH`, opts(title));
    assert.equal(approved(rows, 4108), true, `picked: ${title}`);
  }
  const P = 'Merge #4114, the release setup?';
  const S = '#4114: keep ipc.localhost? Dropping it after the merge breaks Windows saving.';
  const round = [
    { type: 'assistant', timestamp: at(1), message: { content: [{ type: 'tool_use', name: 'AskUserQuestion', id: 'r', input: { questions: [{ question: P, options: [{ label: 'merge #4114 release, MEDIUM' }] }, { question: S, options: [] }] } }] } },
    { type: 'user', uuid: 'rr', timestamp: at(2), toolUseResult: { answers: { [P]: 'merge #4114 release, MEDIUM', [S]: 'Keep it' }, questions: [] }, message: { content: [{ type: 'tool_result', tool_use_id: 'r' }] } },
  ];
  assert.equal(approved(round, 4114), true, 'a side question that mentions a merge');
  // Typed text that reads "merge #N" with a condition, hedge or "?" is not a pick: it approves nothing and holds #4060.
  const Q = 'Merge #4060, the phone layout?';
  const qopts = [{ label: 'merge #4060 phone layout, HIGH' }, { label: 'None yet' }];
  for (const t of ['merge #4060 once CI is green', 'merge #4060 later', 'merge #4060 maybe', 'merge #4060 jk', 'merge #4060?', 'merge #4060 if the phone check passes', 'merge #4060 after I check on my phone']) {
    assert.equal(approved(run(Q, t, qopts), 4060), false, `typed: ${t}`);
    assert.equal(approved([typed('merge #4060', at(0)), ...run(Q, t, qopts).slice(1)], 4060), false, `holds: ${t}`);
  }
  assert.equal(approved(run(Q, 'merge #4060', qopts), 4060), true, 'typed merge #4060 alone approves (rule 1)');
  assert.equal(approved(run(Q, 'merge #4060 phone layout, HIGH', qopts), 4060), true, 'the exact label is a pick');
  // A PR the answer approves is never held by it; a label followed by typed text is still a pick (checker).
  // Typed text beside a pick that holds or hedges about the question voids the pick (card grader).
  for (const t of ['merge #4060 phone layout, HIGH, after #4055', 'merge #4060 phone layout, HIGH, not before #4055 lands', 'merge #4060 phone layout, HIGH, once #4055 merges', 'merge #4060 phone layout, HIGH, after CI', 'merge #4060 phone layout, HIGH, wait for the iPhone check', 'merge #4060 phone layout, HIGH, but not yet', 'merge #4060 phone layout, HIGH, jk']) {
    assert.equal(approved(run(Q, t, qopts), 4060), false, `void pick: ${t}`);
    assert.equal(approved([typed('merge #4060', at(0)), ...run(Q, t, qopts).slice(1)], 4060), false, `holds: ${t}`);
  }
  assert.equal(approved(run(Q, 'merge #4060 phone layout, HIGH, thanks', qopts), 4060), true, 'plain typed text beside a pick');
  for (const t of ['merge #4060, hold #4055', 'merge #4060 phone layout, HIGH, hold #4055', 'merge #4060 phone layout, HIGH, wait on #4055']) {
    const rows = [typed('merge #4055', at(0)), ...run(Q, t, qopts).slice(1)];
    assert.equal(approved(rows, 4060), true, `approves #4060: ${t}`);
    assert.equal(approved(rows, 4055), false, `holds #4055: ${t}`);
  }
  assert.equal(approved(run('#4060: keep ipc.localhost?', 'later'), 4055), true, 'not a merge question');
  // A deferral holds the question's PR (card grader, 2026-12-12, on the real "Need to see them first").
  for (const t of ['Need to see them first', 'let me check on my phone', 'after I look at the renders']) {
    assert.equal(approved([typed('merge #4060', at(0)), ...run(q4060, t).slice(1)], 4060), false, `defers #4060: ${t}`);
    assert.equal(approved(run(q4060, t), 4055), true, `scoped to #4060: ${t}`);
  }
  // "No" or "don't" to a question that is not about a merge, and "don't know", hold nothing.
  const side = '#4060: keep ipc.localhost in the policy? Dropping it breaks Windows saving.';
  for (const t of ['No, drop it', 'Nope, drop it', "Don't know", 'No idea', "Don't drop it"]) {
    assert.equal(approved([typed('merge #4060', at(0)), ...run(side, t).slice(1)], 4060), true, `side question: ${t}`);
  }
});

test('the real 2026-12-12 answer row arms #4055 and still holds #4060 (armDecision, as arm-batch calls it)', () => {
  const { rows } = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'fixtures', 'merge-gate-hold-answer-4055.json'), 'utf8'));
  const word = '9257c90d-c7b9-4c97-9bf4-f414dad99749';
  const pushedAt = () => Date.parse('2026-12-12T11:00:00.000Z');
  assert.equal(g.armDecision({ rows, pr: 4055, words: [word], pushedAt }), '');
  assert.notEqual(g.armDecision({ rows, pr: 4060, words: [word], pushedAt }), '');
});

test('the real 2026-12-12 free-text answers leave the owner\'s merge #4114 in the same round standing', () => {
  const { rows } = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'fixtures', 'merge-gate-free-text-answers-4114.json'), 'utf8'));
  const word = '50f93592-dab8-46d4-86ae-525535e2807a';
  assert.equal(g.armDecision({ rows, pr: 4114, words: [word], pushedAt: () => Date.parse('2026-12-12T14:00:00.000Z') }), '');
});

test('a hold answer about one PR keeps afk on and stops that PR under afk; a hold of everything ends afk', () => {
  const at = (m) => `2026-12-12T12:${String(m).padStart(2, '0')}:00.000Z`;
  const q = '#4060 needs a phone check. Merge it?';
  const rows = (text) => [
    typed('afk', at(0)),
    { type: 'assistant', timestamp: at(1), message: { content: [{ type: 'tool_use', name: 'AskUserQuestion', id: 'k', input: { questions: [{ question: q, options: [] }] } }] } },
    { type: 'user', timestamp: at(2), toolUseResult: { answers: { [q]: text }, questions: [] }, message: { content: [{ type: 'tool_result', tool_use_id: 'k' }] } },
  ];
  const now = Date.parse(at(10));
  assert.notEqual(g.afkSince(rows('Hold for iPhone check'), now), null);
  assert.match(g.afkRefusal('Laticent/lattice', 4060, rows('Hold for iPhone check'), () => ({ comments: [] })), /stopped by the owner/);
  assert.doesNotMatch(g.afkRefusal('Laticent/lattice', 4055, rows('Hold for iPhone check'), () => ({ comments: [] })), /stopped by the owner/);
  assert.equal(g.afkSince(rows('hold everything'), now), null);
});

test('the real "Need to see them first" answer holds the #4083 its question names', () => {
  const { rows } = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'fixtures', 'merge-gate-free-text-answers-4114.json'), 'utf8'));
  const q = rows[1].toolUseResult.questions.find((x) => x.header === '#4083');
  assert.deepEqual([...g.answerStop(q, rows[1].toolUseResult.answers[q.question]).prs], [4083]);
});

test('a stray "#" in a typed merge list is a typo, not the end of the list (real, 2026-12-12)', () => {
  const { rows } = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'fixtures', 'merge-gate-stray-hash-4116.json'), 'utf8'));
  const word = '20191204-9093-4280-b7cb-91696f78fb27';
  const pushedAt = () => Date.parse('2026-12-12T19:00:00.000Z');
  for (const pr of [4083, 4115, 4116, 4108]) assert.equal(g.armDecision({ rows, pr, words: [word], pushedAt }), '', `#${pr}`);
  assert.deepEqual([...g.namedPrs('merge # #4083')], [4083]);
  assert.deepEqual([...g.namedPrs('revert #4083 # #4116', g.REVERT_WORD)], [4083, 4116]);
  for (const t of ["don't merge # #4083", 'the merge # #4083 failed', 'merge #4083 # #4116?']) assert.equal(g.namedPrs(t).size, 0, t);
  assert.deepEqual([...g.namedPrs('merge #4083 # 120 files changed')], [4083], 'a stray # never makes a count a PR');
  for (const t of ['merge #4083\n## 4116 notes', 'merge #4083\n# 4116 broke main', 'merge #4083\n4116 broke main']) assert.deepEqual([...g.namedPrs(t)], [4083], `a line break ends the list: ${JSON.stringify(t)}`);
});

test('talk about a stop word is not a stop; a real stop still is (gap 5, owner pick A, 2026-12-14)', () => {
  // Before pick A this design note silently revoked the owner's words for #4151 and #4158. Now it is
  // borderline: it still holds, but names itself so the owner is asked (owner, 2026-12-14).
  const note = 'in the library save and cancel might make sense, in other places apply makes sense (chat)...';
  assert.equal(live([typed('merge #3810'), typed(note, T1)], 3810), false, note);
  assert.equal(g.revocations(note).borderline.length, 1, 'the note is put to the owner');
  assert.equal(live([typed('merge #3810'), typed('the button should say cancel or apply', T1)], 3810), true);
  for (const t of ['cancel', 'cancel that', 'hold on', 'please hold', 'I think we should stop', 'we need to pause', 'cancel the merges', 'hey stop', 'put a hold on it', 'a stop for now', 'say stop', 'I think cancel might be best', 'honestly a pause would be good', 'hmm, hold would be safer for now', 'i guess we wait or not', 'let us hold or skip it']) {
    assert.equal(live([typed('merge #3810'), typed(t, T1)], 3810), false, t);
  }
});

test('a borderline stop holds and names the sentence for the owner; a clear stop or talk does not (owner, 2026-12-14)', () => {
  // The failing arm: before the three-way split these were either talk (merged anyway) or a plain stop.
  for (const t of ['ok and stop would be good', 'yes and wait might be smart', 'or wait could you', 'I would say stop would be best', 'pr looks good and stop could be smart', 'merge later and hold might be best', 'honestly I say wait might be wise', 'ship nothing and wait could help']) {
    const r = g.revocations(t);
    assert.equal(r.all, true, `${t}: holds like a stop`);
    assert.deepEqual(r.borderline, [t], `${t}: named for the owner`);
  }
  assert.equal(g.revocations('ok and stop would be good. stop.').borderline, undefined, 'a clear stop beside it is a plain stop');
  assert.equal(g.revocations('the button should say cancel or apply').all, false, 'talk: say X or Y');
  assert.equal(g.revocations('the stop button is ugly').all, false, 'talk: a named button');
  const row = (text, timestamp, uuid) => ({ ...typed(text, timestamp), uuid });
  const rows = [row('merge #3810', T0, 'w1'), row('ok and stop would be good', T1, 'b1')];
  const why = g.armDecision({ rows, pr: 3810, words: ['w1'], pushedAt: () => Date.parse(T0) - 1 });
  assert.equal(why, 'held: borderline stop word, ask the owner: "ok and stop would be good"');
  assert.equal(g.borderlineHold([row('merge #3810', T0, 'w1'), row('stop', T1, 's1')], 3810), '', 'a clear stop is not borderline');
});
