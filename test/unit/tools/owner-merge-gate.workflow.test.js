/**
 * Unit: .claude/hooks/owner-merge-gate.mjs, Workflow 1.0 (owner, 2026-12-06):
 * Since the owner's word is checked by `armDecision` (owner, 2026-12-06, event 50bf219e: "merges go
 * through arm-batch, which checks my \"merge #N\" words, and the text-scanning merge guard is retired"),
 * these tests drive `armDecision` with the events the command center names. The tests that read Bash
 * command text (a write dressed as a read, a shell-supplied method, an escaped quote, `gh pr -R`) went
 * with the scanner.
 *   - a delayed or maybe merge word ("later", "maybe", "jk", "the merge #N") approves nothing, while an
 *     explanation in the same message ("it fixes the broken export") still approves;
 *   - `revert #N` approves `node tools/revert.mjs N --arm --word <event>`, and only as a plain command;
 *   - `afk` is a standing "merge all very high": a PR arms through arm-batch when its newest 🚦 card passes
 *     tools/merge-eligible.mjs's card rules and names the current head.
 */
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..');
let g;
let me;
before(async () => {
  g = await import(path.join(ROOT, '.claude', 'hooks', 'owner-merge-gate.mjs'));
  me = await import(path.join(ROOT, 'tools', 'merge-eligible.mjs'));
});

const T0 = '2026-12-06T10:00:00.000Z';
const at = (iso) => Date.parse(iso);
let seq = 0;
const typed = (text, timestamp = T0) => ({ type: 'user', uuid: `e${++seq}`, origin: { kind: 'human' }, timestamp, message: { content: text } });
const relayed = (text, timestamp = T0) => ({ type: 'user', uuid: `r${++seq}`, timestamp, message: { content: text } });
/**
 * What arm-batch (kind 'merge') or revert.mjs (kind 'revert') decides for `prs` when the command center
 * names every event in `rows` as `--word`: '' when every PR may arm, else each refusal, joined.
 */
const decideArm = (prs, rows, pushedAt, newestCard, now, kind = 'merge') =>
  prs
    .map((pr) => g.armDecision({ rows, pr, words: rows.map((r) => r.uuid).filter(Boolean), kind, pushedAt, newestCard, now }))
    .filter(Boolean)
    .join('; ');
const pushedBefore = () => at(T0) - 3_600_000;
const NOW = at(T0) + 600_000;
const HEAD = 'abcdef1234567890abcdef1234567890abcdef12';

test('a delayed or maybe merge word approves nothing; an explanation still approves', () => {
  for (const t of [
    'merge #3811 later', 'merge #3811 tomorrow', 'merge #3811 next week', 'merge #3811 maybe', 'maybe merge #3811',
    'probably merge #3811', 'i would merge #3811', "i'd merge #3811 but ci is red", 'we could merge #3811',
    'merge #3811 jk', 'merge #3811 hmm', 'the merge #3811 failed', 'the merge #3811 broke main', 'the bot said merge #3811',
  ]) assert.deepEqual([...g.namedPrs(t)], [], t);
  for (const [t, want] of [
    ['merge #3811', [3811]], ['ok merge #3811 now', [3811]], ['merge #3811 its fine', [3811]],
    ['merge #3811 but not #3823', [3811]], ['merge #3811 not #3823', [3811]], ['merge #3811 except #3823', [3811]],
    ['merge #3811, no need to wait for codeql', [3811]], ['merge #3811, it fixes the broken export', [3811]],
    ['I think it is fine, merge #3811', [3811]], ['we should merge #3811', [3811]], ['you said it is ready, merge #3811', [3811]],
    ['merge #3811 - fixes the failed nightly', [3811]], ['merge #3811 now, the other one later', [3811]],
  ]) assert.deepEqual([...g.namedPrs(t)], want, t);
});

test('revert #N approves only its revert tool run, only as a plain command', () => {
  const ok = (t) => decideArm([3790], [typed(t)], pushedBefore, () => null, NOW, 'revert') === '';
  for (const t of ['revert #3790', 'please revert #3790', 'revert #3790, the export is broken', 'revert 3790 - nightly fails', 'revert #3790 now']) assert.equal(ok(t), true, t);
  for (const t of ['merge #3790', "don't revert #3790", 'revert #3790 later', 'revert #3790?', 'revert #3790 is not needed', 'revert #3790 was a mistake', 'the revert #3790 broke main', 'revert #3790 seems risky']) assert.equal(ok(t), false, t);
  assert.equal(decideArm([3790], [relayed('revert #3790')], pushedBefore, () => null, NOW, 'revert') === '', false, 'agent events never approve');
  assert.match(decideArm([3790], [typed('revert #3790')], pushedBefore, () => null, NOW), /does not approve #3790/, 'revert is not merge');
  assert.equal(g.approvedAt([typed('merge all')], 3790, 'revert'), null, 'group words never revert');
});

/** A 🚦 card body as `npm run card` writes it. */
const cardBody = (pr, { level = 'VERY HIGH', pick = 'MERGE · fine', graded = 'checker agent', head = HEAD } = {}) =>
  `\`\`\`\n🚦 Pre-merge — #${pr} Title\nreply: merge | hold\nBOTTOM LINE\n  pick\n    ${pick}\n  confidence\n    ${level} · limited by: x\n  graded by\n    ${graded}\nPROOF\n  head\n    ${head.slice(0, 7)}\n\`\`\``;
const comment = (body, extra = {}) => ({ body, author: 'saden1', createdAt: T0, updatedAt: T0, ...extra });
const facts = (comments, extra = {}) => () => ({ bot: false, head: HEAD, comments, ...extra });

test("afk's card rule matches tools/merge-eligible.mjs card for card", () => {
  const cases = [
    [comment(cardBody(3811))],
    [comment(cardBody(3811, { level: 'HIGH' }))],
    [comment(cardBody(3811, { pick: 'HOLD · taste call' }))],
    [comment(cardBody(3811, { graded: 'self' }))],
    [comment(cardBody(3811, { head: '1234567aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }))],
    [comment(cardBody(3811), { author: 'someone-else' })],
    [comment(cardBody(3811), { updatedAt: '2026-12-06T11:00:00.000Z' })],
    [comment(cardBody(3823))],
    [comment(cardBody(3811)), comment(cardBody(3811, { level: 'MEDIUM' }))],
    [comment(`lgtm\n🚦 Pre-merge\nconfidence\n    VERY HIGH`)],
    [],
  ];
  for (const comments of cases) {
    const ours = g.afkCardReason({ bot: false, head: HEAD, comments }, 3811) === '';
    const theirs = !me.reasons({ pr: 3811, headSha: HEAD, comments, files: [] }).some((r) => /card/.test(r));
    assert.equal(ours, theirs, JSON.stringify(comments.map((c) => c.body.slice(0, 40))));
  }
  assert.equal(g.afkCardReason({ bot: false, head: HEAD, comments: cases[0] }, 3811), '');
});

test('afk arms VERY HIGH PRs graded on their current head, and names every PR it does not cover', () => {
  const rows = [typed('afk', '2026-12-06T09:00:00.000Z')];
  const cards = { 3811: [comment(cardBody(3811))], 3812: [comment(cardBody(3812, { level: 'HIGH' }))], 3813: [] };
  const byPr = (_repo, pr) => ({ bot: false, head: HEAD, comments: cards[pr] || [] });
  assert.equal(decideArm([3811], rows, pushedBefore, byPr, NOW), '');
  const why = decideArm([3811, 3812, 3813], rows, pushedBefore, byPr, NOW);
  assert.match(why, /3812's newest card is not VERY HIGH/);
  assert.match(why, /3813 has no 🚦 card/);
  assert.doesNotMatch(why, /3811/);
  assert.match(decideArm([3811], rows, pushedBefore, facts(cards[3811], { bot: true }), NOW), /bot/);
  assert.match(decideArm([3811], rows, pushedBefore, () => { throw new Error('502'); }, NOW), /could not say/);
  // A word on an old head does not block afk on a regraded new one.
  const stale = [typed('merge #3811', '2026-12-06T08:00:00.000Z'), ...rows];
  assert.equal(decideArm([3811], stale, () => at('2026-12-06T08:30:00.000Z'), byPr, NOW), '');
  // Without afk, the same stale word refuses as before.
  assert.match(decideArm([3811], [stale[0]], () => at('2026-12-06T08:30:00.000Z'), byPr, NOW), /pushed after/);
});

test('afk starts only on its own typed word, and ends on back, any full stop or 12 hours', () => {
  const on = (rows, now = NOW) => g.afkSince(rows, now) !== null;
  for (const t of ['afk', 'going afk', "I'm afk now", 'ok, afk.', 'i am going afk... merge very high stuff']) assert.equal(on([typed(t)]), true, t);
  for (const t of ['not afk', 'afk?', 'are you afk', "i'll be afk tomorrow", 'the afk mode was jank', '`afk`', 'afk. hold everything.', 'stop all merges. afk', 'afk\nback']) {
    assert.equal(on([typed(t)]), false, t);
  }
  assert.equal(on([relayed('afk')]), false, 'agent events never start it');
  const later = (t) => typed(t, '2026-12-06T10:05:00.000Z');
  for (const t of ['back', "I'm back, what did I miss?", 'back from lunch', 'stop', 'hold everything']) assert.equal(on([typed('afk'), later(t)]), false, t);
  assert.equal(on([typed('afk'), later('stop #3811')]), true, 'a named stop does not end it');
  assert.equal(on([typed('afk')], at(T0) + 12 * 3_600_000 + 1), false, 'it lapses after 12 hours');
});

test('a named or group stop holds against afk until a new merge word, even when typed before afk', () => {
  const byPr = (_repo, pr) => ({ bot: false, head: HEAD, comments: [comment(cardBody(pr))] });
  const stopThenAfk = [typed('stop #3811', '2026-12-06T08:30:00.000Z'), typed('afk', '2026-12-06T09:00:00.000Z')];
  assert.match(decideArm([3811], stopThenAfk, pushedBefore, byPr, NOW), /stopped/);
  assert.equal(decideArm([3812], stopThenAfk, pushedBefore, byPr, NOW), '', 'other PRs still merge');
  assert.equal(decideArm([3811], [...stopThenAfk, typed('merge #3811', '2026-12-06T09:30:00.000Z')], pushedBefore, byPr, NOW), '');
  // "hold them" after a merge question stops that question's PRs under afk too.
  const q = { type: 'assistant', timestamp: '2026-12-06T09:10:00.000Z', message: { content: [{ type: 'tool_use', name: 'AskUserQuestion', id: 'q1', input: { questions: [{ question: 'Which PRs should merge?', options: [{ label: 'merge #3811 x, VERY HIGH', description: '#3811 · card VERY HIGH' }, { label: 'None yet', description: 'x' }] }] } }] } };
  const answered = { type: 'user', timestamp: '2026-12-06T09:15:00.000Z', toolUseResult: { answers: { 'Which PRs should merge?': 'None yet' } }, message: { content: [{ type: 'tool_result', tool_use_id: 'q1' }] } };
  const rows = [typed('afk', '2026-12-06T09:00:00.000Z'), q, answered, typed('hold them', '2026-12-06T09:20:00.000Z')];
  assert.match(decideArm([3811], rows, pushedBefore, byPr, NOW), /stopped/);
});

test('afk does not cover a PR the owner did not open', () => {
  const rows = [typed('afk', '2026-12-06T09:00:00.000Z')];
  const other = (_repo, pr) => ({ bot: false, author: 'someone', head: HEAD, comments: [comment(cardBody(pr))] });
  assert.match(decideArm([3811], rows, pushedBefore, other, NOW), /not the owner's account/);
});

test('afk never merges what CLAUDE.md keeps for the owner, and merge-eligible refuses each of those too (card grader F1)', () => {
  const rows = [typed('afk', '2026-12-06T09:00:00.000Z')];
  const withFiles = (files, extra = {}) => (_repo, pr) => ({ bot: false, author: 'saden1', head: HEAD, comments: [comment(cardBody(pr))], files, ...extra });
  for (const f of ['lib/export/pdf.js', 'lib/fonts/x.woff2', '.github/workflows/ci.yml', '.claude/hooks/owner-merge-gate.mjs', 'lefthook.yml', 'tools/arm-batch.mjs', 'tools/revert.mjs', 'engineering/workflow/merging.md', 'engineering/hard-rules.md', 'lib/core/sanitize-html.js', 'CLAUDE.md']) {
    assert.match(decideArm([3811], rows, pushedBefore, withFiles([{ filename: f }]), NOW), /waits for the owner/, f);
  }
  // A rename out of a kept path counts too.
  assert.match(decideArm([3811], rows, pushedBefore, withFiles([{ filename: 'tools/x.mjs', previous_filename: 'tools/revert.mjs' }]), NOW), /waits for the owner/);
  assert.match(decideArm([3811], rows, pushedBefore, withFiles([{ filename: 'lib/a.js' }], { filesIncomplete: true }), NOW), /cannot check/);
  assert.equal(decideArm([3811], rows, pushedBefore, withFiles([{ filename: 'lib/core/deck-model.js' }, { filename: 'test/unit/x.test.js' }]), NOW), '', 'ordinary work merges');
  // Visual surfaces and dependencies wait for the owner (owner, 2026-12-06, ❓ on #3867: "Hold them for me").
  for (const f of ['lib/layouts/inventory/actors/actors.css', 'palettes/cuoio/cuoio.css', 'lib/plugins/chart-family/kinds/bar/bar.transform.js', 'package.json', 'docs/package-lock.json', 'docs/public/hero.PNG']) {
    assert.match(decideArm([3811], rows, pushedBefore, withFiles([{ filename: f }]), NOW), new RegExp(f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), f);
  }
  // Never looser than the retired safe-to-undo flow on these paths, except the files that list did not name.
  for (const f of ['palettes/cuoio/cuoio.css', 'package.json', 'lib/layouts/a/a.css', 'lib/export/pdf.js', 'lib/cli/x.js', 'lib/fonts/a.woff2', 'tools/arm-batch.mjs', 'tools/merge-question.mjs', 'engineering/workflow/merging.md', 'engineering/hard-rules.md', 'engineering/owner-profile.md', 'engineering/roles/command-center.md', 'lib/core/sanitize-html.js']) {
    assert.ok(me.NEVER_PATHS.some((re) => re.test(f)), `merge-eligible keeps ${f} too`);
  }
});

test('the visual-surface rule names lib folders that exist, so a JS file in a layout waits for the owner', () => {
  // A `.css` file is caught by the CSS rule whatever the folder list says; a transform is not. This is the case
  // that went unguarded when the layouts folder was renamed and the alternation kept the old name.
  const f = 'lib/layouts/statement/big-number/big-number.transform.js';
  assert.ok(me.NEVER_PATHS.some((re) => re.test(f)), `merge-eligible keeps ${f}`);
  assert.ok(g.AFK_NEVER.some((re) => re.test(f)), `the owner merge gate keeps ${f}`);
  // Every folder a visual-surface alternation names is a real lib/ folder: a rename cannot leave a dead name behind.
  const fs = require('node:fs');
  for (const [who, list] of [['merge-eligible', me.NEVER_PATHS], ['owner-merge-gate', g.AFK_NEVER]]) {
    const visual = list.find((re) => re.source.startsWith('^lib\\/(') && re.source.includes('base|plugins'));
    assert.ok(visual, `${who} has the visual-surface lib rule`);
    for (const name of visual.source.match(/\(([^)]*)\)/)[1].split('|')) {
      assert.ok(fs.existsSync(path.join(ROOT, 'lib', name)), `${who}: lib/${name}/ does not exist`);
    }
  }
});

test('a pick answer keeps main\'s split for merge words (card grader F2)', () => {
  const q = { type: 'assistant', timestamp: T0, message: { content: [{ type: 'tool_use', name: 'AskUserQuestion', id: 'p1', input: { questions: [] } }] } };
  const ans = (a) => ({ type: 'user', timestamp: T0, toolUseResult: { answers: { x: a } }, message: { content: [{ type: 'tool_result', tool_use_id: 'p1' }] } });
  assert.equal(g.approvedAt([q, ans(`merge #3811 if green, revert #3812 merge #3813`)], 3813), null);
  assert.notEqual(g.approvedAt([q, ans('merge #3811')], 3811), null);
  assert.notEqual(g.approvedAt([q, ans('revert #3812')], 3812, 'revert'), null);
});


// ── The trio's findings on the port (red team, inversion, checker, 2026-12-07) ─────────────────
test('afk: "hold them" with no merge question stops it; a timestamp tie never swaps the afk event', () => {
  const byPr = (_repo, pr) => ({ bot: false, author: 'saden1', head: HEAD, comments: [comment(cardBody(pr))] });
  const afk = typed('afk', '2026-12-06T09:00:00.000Z');
  assert.match(decideArm([3811], [afk, typed('hold them', '2026-12-06T09:10:00.000Z')], pushedBefore, byPr, NOW), /stopped/);
  // Two typed rows at the same millisecond: the afk event is the one that said afk.
  const tie = [afk, typed('thanks', '2026-12-06T09:00:00.000Z')];
  assert.equal(g.afkEvent(tie, NOW), afk.uuid);
  assert.equal(g.armDecision({ rows: tie, pr: 3811, words: [afk.uuid], pushedAt: pushedBefore, newestCard: byPr, now: NOW }), '');
});

test('a refusal names the events that would work now, the latest afk included', () => {
  const first = typed('afk', '2026-12-06T08:00:00.000Z');
  const word = typed('merge #3812', '2026-12-06T08:30:00.000Z');
  const latest = typed('afk', '2026-12-06T09:00:00.000Z');
  const why = g.armDecision({ rows: [first, word, latest], pr: 3812, words: ['nope'], pushedAt: pushedBefore, now: NOW });
  assert.match(why, new RegExp(`approve|merge #3812 now: ${word.uuid}`));
  assert.match(why, new RegExp(`the afk that holds now: ${latest.uuid}`));
  assert.deepEqual(g.wordsFor([first, word, latest], 3812, NOW), { merge: [word.uuid], afk: latest.uuid });
});

test('the words cover this repository only', () => {
  const rows = [typed('merge #3811')];
  const words = [rows[0].uuid];
  assert.equal(g.armDecision({ rows, repo: 'Laticent/lattice', pr: 3811, words, pushedAt: pushedBefore, now: NOW }), '');
  assert.match(g.armDecision({ rows, repo: 'evil/x', pr: 3811, words, pushedAt: pushedBefore, now: NOW }), /Laticent\/lattice only/);
  const mcp = { tool_name: 'mcp__github__merge_pull_request', tool_input: { owner: 'evil', repo: 'x', pullNumber: 3811 } };
  assert.match(g.decide(mcp, rows, pushedBefore, () => null, NOW), /Laticent\/lattice only/);
});

test('Bash: a subagent never arms, and the rollout guard reads ordinary spellings of an arm run', () => {
  const bash = (command, extra = {}) => ({ tool_name: 'Bash', tool_input: { command }, ...extra });
  const runs = [
    'node tools/arm-batch.mjs 3811 --arm',
    'timeout 60 node tools/arm-batch.mjs 3811 --arm',
    '(cd /x && node tools/arm-batch.mjs 3811 --arm)',
    'node tools/arm-batch.mjs 3811 --arm>log',
    'node --no-warnings tools/revert.mjs 3811 --arm',
    'FOO=1 node tools/revert.mjs 3811 --arm',
    '/usr/bin/node "$CLAUDE_PROJECT_DIR/tools/arm-batch.mjs" 3811 --arm',
  ];
  for (const c of runs) {
    assert.ok(g.armRun(c), c);
    assert.match(g.decide(bash(c), [], pushedBefore), /predates the word check/, c);
    assert.match(g.decide(bash(`${c} --word e1`, { agent_id: 'a1' }), [], pushedBefore), /subagent/, c);
    assert.equal(g.decide(bash(`${c} --word e1`), [], pushedBefore), '', c);
  }
  for (const c of [
    "git commit -m 'node tools/arm-batch.mjs 3811 --arm'",
    'gh pr comment 3811 --body "run node tools/revert.mjs 3811 --arm"',
    'grep -n -- --arm tools/arm-batch.mjs',
    'node tools/arm-batch.mjs 3811 3812 --json',
  ]) {
    assert.equal(g.armRun(c), null, c);
    assert.equal(g.decide(bash(c, { agent_id: 'a1' }), [], pushedBefore), '', c);
  }
});
