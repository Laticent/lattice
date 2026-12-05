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
const merge = (pr, extra = {}) => ({ tool_name: 'mcp__github__merge_pull_request', tool_input: { owner: 'o', repo: 'r', pullNumber: pr }, ...extra });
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

test('Bash: a merge or arm write names its PRs; reads and other commands pass untouched', () => {
  assert.deepEqual(g.bashMerges('node tools/arm-batch.mjs 3810 3811 --arm'), { prs: [3810, 3811], repo: 'Laticent/lattice' });
  assert.deepEqual(g.bashMerges('node tools/arm-batch.mjs 3810 --repo a/b --arm'), { prs: [3810], repo: 'a/b' });
  assert.deepEqual(g.bashMerges('gh api -X PUT repos/o/r/pulls/3810/ccr/auto_merge -f merge_method=squash'), { prs: [3810], repo: 'o/r' });
  assert.deepEqual(g.bashMerges('gh api -X PUT repos/o/r/pulls/3810/merge'), { prs: [3810], repo: 'o/r' });
  assert.deepEqual(g.bashMerges('gh api -X PUT repos/o/r/pulls/$N/merge').prs, []);
  assert.equal(g.bashMerges('gh api repos/o/r/pulls/3810 --jq .auto_merge'), null);
  assert.equal(g.bashMerges('node tools/arm-batch.mjs 3810 3811'), null);
  assert.equal(g.bashMerges('npm run merge:order'), null);
});

test('decide: an approved PR merges; an unapproved one, a subagent, an unread transcript or an unreadable PR does not', () => {
  const rows = [typed('merge #3810')];
  const seen = [];
  const pushed = (repo, pr) => {
    seen.push(`${repo}#${pr}`);
    return before0();
  };
  assert.equal(g.decide(merge(3810), rows, pushed), '');
  assert.deepEqual(seen, ['o/r#3810'], 'the head is read from the PR the call names');
  assert.equal(g.decide({ tool_name: 'mcp__github__enable_pr_auto_merge', tool_input: { pullNumber: 3810 } }, rows, before0), '');
  assert.match(g.decide(merge(3811), rows, before0), /not said "merge #3811"/);
  assert.match(g.decide(merge(3810, { agent_id: 'x' }), rows, before0), /subagent/);
  assert.match(g.decide(merge(3810), null, before0), /transcript could not be read/);
  assert.equal(g.decide(bash('node tools/arm-batch.mjs 3810 --arm'), rows, before0), '');
  assert.match(g.decide(bash('node tools/arm-batch.mjs 3810 3811 --arm'), rows, before0), /#3811/);
  assert.match(g.decide(bash('gh api -X PUT repos/o/r/pulls/$N/merge'), rows, before0), /cannot read/);
  assert.equal(g.decide(bash('git status'), null, before0), '', 'a command that merges nothing needs no transcript');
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

test('Bash: every arm and every merge write in a command counts, however arm-batch is spelled', () => {
  for (const c of ['cd tools && node arm-batch.mjs 3810 --arm', 'node tools/./arm-batch.mjs 3810 --arm', 'node tools//arm-batch.mjs 3810 --arm', 'node tools/arm-batch.mjs 3810 --ar""m']) {
    assert.deepEqual(g.bashMerges(c).prs, [3810], c);
  }
  assert.deepEqual(g.bashMerges('gh api -X PUT repos/o/r/pulls/3811/merge -f x=1 && node tools/arm-batch.mjs 3810 --arm').prs.sort(), [3810, 3811]);
  assert.equal(g.bashMerges('node tools/arm-batch.mjs 3810 --arm --repo a/b').repo, 'a/b');
  assert.deepEqual(g.bashMerges('gh api -X PUT repos/{owner}/{repo}/pulls/3810/merge').prs, [3810]);
  assert.deepEqual(g.bashMerges('gh api -X PUT repos/o/r/pulls/3810/ccr/auto%5Fmerge').prs, [3810], 'a %xx escape is decoded');
});

test('Bash: a merge path spelled through an expansion is refused, never passed', () => {
  for (const c of ["gh api -X PUT repos/o/r/pulls/3810/ccr/auto$'\\x5f'merge", 'gh api -X PUT repos/o/r/pulls/3810/ccr/${V}merge', 'gh api -X PUT repos/o/r/pulls/3810/ccr/{auto_,}merge']) {
    assert.deepEqual(g.bashMerges(c).prs, [], c);
    assert.match(g.decide(bash(c), [typed('merge #3810')], before0), /cannot read/, c);
  }
  assert.equal(g.bashMerges('gh api -X POST repos/o/r/pulls/3810/ccr/review_threads'), null, 'an ordinary ccr call is not a merge');
});

test('a push time GitHub gives that does not parse refuses', () => {
  assert.match(g.decide(merge(3810), [typed('merge #3810')], () => Number.NaN), /pushed after/);
});

// ── The checker's regrade (2026-12-05, #3810) ────────────────────────────────
test('Bash: any expansion in a GitHub API write near a PR, merge or ccr path refuses', () => {
  for (const c of [
    'gh api -X PUT repos/o/r/pulls/`cat n`/merge',
    'M=merge; gh api -X PUT repos/o/r/pulls/3811/$M',
    'P=pulls; gh api -X PUT repos/o/r/$P/3811/merge',
    "gh api -X PUT repos/o/r/pu$'l'ls/3811/merge",
  ]) {
    assert.deepEqual(g.bashMerges(c)?.prs, [], c);
  }
  // Not a merge: a comment write with a variable, a push with -f, a read.
  assert.equal(g.bashMerges('gh api repos/o/r/issues/3810/comments -F body=@$S/answer.md'), null);
  assert.equal(g.bashMerges('git push -f origin $BRANCH'), null);
  // A read with an expansion is not write-shaped, so it passes (inversion, 2026-12-05).
  assert.equal(g.bashMerges('gh api repos/o/r/pulls/$N'), null);
});

test('Bash: an arm-batch call the shell would expand is unreadable, however it is spelled', () => {
  for (const c of [
    'node tools/arm-batch.mjs 3810 $(cat list) --arm',
    'cat list | xargs node tools/arm-batch.mjs 3810 --arm',
    "node tools/arm-batch.mjs 3810 --ar$'m'",
    "node tools/arm-b$'a'tch.mjs 3810 --arm",
    'node tools/arm-b*.mjs 3810 --arm',
    'node tools/arm-batch.mjs 3810 --arm --evil',
  ]) {
    assert.deepEqual(g.bashMerges(c)?.prs, [], c);
  }
  assert.equal(g.bashMerges('node tools/arm-batch.mjs 3806 3791'), null, 'a plan without --arm arms nothing');
  assert.deepEqual(g.bashMerges('node tools/arm-batch.mjs 3810 --json --arm').prs, [3810]);
});

// ── The checker's round 3 (2026-12-05, #3810) ────────────────────────────────
test('Bash: an expansion in the method, the binary or the arm-batch name is unreadable', () => {
  for (const c of [
    'M=PUT; gh api -X $M repos/o/r/pulls/3811/merge',
    "gh api -X $'PUT' repos/o/r/pulls/3811/merge",
    'gh api --method "$(echo PUT)" repos/o/r/pulls/3811/merge',
    '$(which gh) api -X PUT repos/o/r/pulls/3811/merge',
    'GH=gh; $GH api -X PUT repos/o/r/pulls/3811/merge',
    "node tools/a$'r'm-batch.mjs 3810 --arm",
    'node tools/ar?-batch.mjs 3810 --arm',
    'node tools/[a]rm-batch.mjs 3810 --arm',
  ]) {
    assert.deepEqual(g.bashMerges(c)?.prs, [], c);
  }
});

test('Bash: a redirect after an arm is not an argument', () => {
  assert.deepEqual(g.bashMerges('node tools/arm-batch.mjs 3810 --arm 2>&1 | tail -5').prs, [3810]);
  assert.deepEqual(g.bashMerges('node tools/arm-batch.mjs 3810 --arm > out.txt').prs, [3810]);
  assert.equal(g.bashMerges('git merge $BRANCH'), null);
});

// ── The trio, raise round 1 (red-team and inversion, 2026-12-05, #3810) ───────
test('the command center\'s own merge question and ordinary reads are not refused', () => {
  const reads = [
    'node tools/merge-question.mjs \'[{"number":3810,"head":"c7c86fa","level":"HIGH"}]\'',
    "gh api repos/o/r/pulls/3810 --jq '{sha: .head.sha}'",
    'gh api "repos/o/r/pulls?state=open" --jq \'[.[]|select(.auto_merge)]\'',
    "node tools/arm-batch.mjs 3810 3811 --json | jq '.arm[]'",
    'node --test test/unit/tools/merge-*.test.js',
    'grep -n x tools/arm-batch*.mjs',
  ];
  for (const c of reads) assert.equal(g.bashMerges(c), null, c);
});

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

test('Bash: other write spellings, dot segments and line continuations', () => {
  const nl = '\\\n';
  assert.deepEqual(g.bashMerges('gh api -X=PUT repos/o/r/pulls/3810/merge').prs, [3810]);
  assert.deepEqual(g.bashMerges('curl -sXPUT -H x https://api.github.com/repos/o/r/pulls/3810/merge').prs, [3810]);
  assert.deepEqual(g.bashMerges('curl --upload-file /dev/null https://api.github.com/repos/o/r/pulls/3810/merge').prs, [3810]);
  assert.deepEqual(g.bashMerges('curl -X PUT https://api.github.com/repos/o/r/pulls/3811/merge/../../3810/merge').prs, []);
  assert.deepEqual(g.bashMerges(`gh api -X PUT repos/o/r/pulls/3810/me${nl}rge`).prs, [3810]);
  assert.deepEqual(g.bashMerges(`node tools/arm-batch.mjs 3811 --arm ${nl}3810`).prs.sort(), [3810, 3811]);
  assert.deepEqual(g.bashMerges('node tools/arm-?atch.mjs 3810 --arm').prs, []);
});

// ── Group words (owner, 2026-12-05: "we want permutations of these supported. including ability to
// focus on very high or high prs") ───────────────────────────────────────────
const QT = '2026-12-05T00:20:00.000Z';
const question = (opts, timestamp = QT, id = 'mq') => ({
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
  const rows = [question(opts), typed(text)];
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
  const rows = [question(THREE), typed('ship them')];
  assert.equal(g.approvedAt(rows, 3810), Date.parse(QT));
  assert.match(g.decide(merge(3810), rows, () => Date.parse(QT) + 1000), /pushed after/);
  assert.equal(g.decide(merge(3810), rows, () => Date.parse(QT) - 1000), '');
});

test('a group word covers only the latest question asked before it, never one asked after', () => {
  const later = question([[3899, 'VERY HIGH']], '2026-12-05T00:40:00.000Z', 'mq2');
  assert.equal(g.approvedAt([question(THREE), typed('merge all'), later], 3899), null);
  assert.equal(g.approvedAt([question(THREE), later, typed('merge all', '2026-12-05T00:45:00.000Z')], 3810), null);
  assert.notEqual(g.approvedAt([question(THREE), later, typed('merge all', '2026-12-05T00:45:00.000Z')], 3899), null);
  // A relayed "merge all" is not the owner's.
  assert.equal(g.approvedAt([question(THREE), relayed('merge all', 'task-notification')], 3810), null);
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
