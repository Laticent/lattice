/**
 * Unit: .claude/hooks/owner-merge-gate.mjs, Workflow 1.0 (owner, 2026-12-06):
 *   - nothing dresses a write as a read (the read exemption was tried and dropped: card grader, 2026-12-06);
 *   - a delayed or maybe merge word ("later", "maybe", "jk", "the merge #N") approves nothing, while an
 *     explanation in the same message ("it fixes the broken export") still approves;
 *   - `revert #N` approves `node tools/revert.mjs N --arm`, and only as a plain command;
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

const M = 'mer' + 'ge';
const T0 = '2026-12-06T10:00:00.000Z';
const at = (iso) => Date.parse(iso);
const typed = (text, timestamp = T0) => ({ type: 'user', origin: { kind: 'human' }, timestamp, message: { content: text } });
const relayed = (text, timestamp = T0) => ({ type: 'user', timestamp, message: { content: text } });
const bash = (command) => ({ tool_name: 'Bash', tool_input: { command } });
const arm = (...n) => bash(`node tools/arm-batch.mjs ${n.join(' ')} --arm`);
const revert = (n) => bash(`node tools/revert.mjs ${n} --arm`);
const pushedBefore = () => at(T0) - 3_600_000;
const NOW = at(T0) + 600_000;
const HEAD = 'abcdef1234567890abcdef1234567890abcdef12';

test('nothing dresses a write as a read (red team and checker, 2026-12-06)', () => {
  for (const c of [
    `gh api -X GET search/issues -f q=x ; gh api -X PUT repos/o/r/pulls/5/${M}`,
    `gh api -X GET -X PUT repos/o/r/pulls/5/${M}`,
    `gh api -X GET repos/o/r/pulls/5/${M} -f 'q=a;b' -X PUT`,
    `gh api -X GET repos/o/r/pulls/5/${M} -f "q=a&b" --method PUT`,
    `curl -T body.json https://api.github.com/repos/o/r/pulls/5/${M} # -X GET`,
    `curl -T body.json -H "-X GET" https://api.github.com/repos/o/r/pulls/5/${M}`,
    `curl -X GET https://api.github.com/zen --next -T body.json https://api.github.com/repos/o/r/pulls/5/${M}`,
    `gh api -X PUT -f "commit_title=a;-X GET" repos/o/r/pulls/5/${M}`,
  ]) assert.deepEqual(g.bashMerges(c)?.prs, [5], c);
  // A path the shell builds is unreadable, however a GET is dressed around it.
  for (const c of [
    `gh api -X GET -f a=$(gh api -X PUT repos/o/r/pulls/7/${M}) x`,
    `gh api -X $X repos/o/r/pulls/5/${M}`,
    `curl -T b https://api.github.com/repos/o/r/pulls/$N/${M} # -X GET`,
    `curl -T b -H "-X GET" https://api.github.com/repos/o/r/pulls/$N/${M}`,
  ]) assert.deepEqual(g.bashMerges(c)?.prs, [], c);
});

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
  assert.deepEqual(g.bashMerges('node tools/revert.mjs 3790 --arm'), { prs: [], repo: 'Laticent/lattice', reverts: [3790] });
  assert.equal(g.bashMerges('node tools/revert.mjs 3790'), null, 'opening the PR without arming is not a merge');
  for (const c of ['node tools/revert.mjs $N --arm', 'node tools/rev*.mjs 3811 --arm', 'node tools/re?ert.mjs 3811 --arm', 'A=--arm; node tools/revert.mjs 3811 $A', 'node tools/revert.mjs 3811 --arm --repo x/y', 'node tools/revert.mjs 3790 3791 --arm']) {
    assert.deepEqual(g.bashMerges(c)?.prs, [], c);
    assert.equal(g.bashMerges(c)?.reverts, undefined, c);
  }
  const ok = (t) => g.decide(revert(3790), [typed(t)], pushedBefore, () => null, NOW) === '';
  for (const t of ['revert #3790', 'please revert #3790', 'revert #3790, the export is broken', 'revert 3790 - nightly fails', 'revert #3790 now']) assert.equal(ok(t), true, t);
  for (const t of ['merge #3790', "don't revert #3790", 'revert #3790 later', 'revert #3790?', 'revert #3790 is not needed', 'revert #3790 was a mistake', 'the revert #3790 broke main', 'revert #3790 seems risky']) assert.equal(ok(t), false, t);
  assert.equal(g.decide(revert(3790), [relayed('revert #3790')], pushedBefore, () => null, NOW) === '', false, 'agent events never approve');
  assert.match(g.decide(arm(3790), [typed('revert #3790')], pushedBefore, () => null, NOW), /merge #3790/, 'revert is not merge');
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
  assert.equal(g.decide(arm(3811), rows, pushedBefore, byPr, NOW), '');
  const why = g.decide(arm(3811, 3812, 3813), rows, pushedBefore, byPr, NOW);
  assert.match(why, /3812's newest card is not VERY HIGH/);
  assert.match(why, /3813 has no 🚦 card/);
  assert.doesNotMatch(why, /3811/);
  assert.match(g.decide(arm(3811), rows, pushedBefore, facts(cards[3811], { bot: true }), NOW), /bot/);
  assert.match(g.decide(arm(3811), rows, pushedBefore, () => { throw new Error('502'); }, NOW), /could not say/);
  // afk arms through the queue only.
  for (const c of [`gh pr ${M} 3811 --admin --squash`, `gh api -X PUT repos/o/r/pulls/3811/${M}`]) {
    assert.match(g.decide(bash(c), rows, pushedBefore, byPr, NOW), /arm-batch/, c);
  }
  assert.equal(g.decide(bash('gh api -X PUT repos/o/r/pulls/3811/ccr/auto_merge -f merge_method=squash'), rows, pushedBefore, byPr, NOW), '');
  // A word on an old head does not block afk on a regraded new one.
  const stale = [typed('merge #3811', '2026-12-06T08:00:00.000Z'), ...rows];
  assert.equal(g.decide(arm(3811), stale, () => at('2026-12-06T08:30:00.000Z'), byPr, NOW), '');
  // Without afk, the same stale word refuses as before.
  assert.match(g.decide(arm(3811), [stale[0]], () => at('2026-12-06T08:30:00.000Z'), byPr, NOW), /pushed after/);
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
  assert.match(g.decide(arm(3811), stopThenAfk, pushedBefore, byPr, NOW), /stopped/);
  assert.equal(g.decide(arm(3812), stopThenAfk, pushedBefore, byPr, NOW), '', 'other PRs still merge');
  assert.equal(g.decide(arm(3811), [...stopThenAfk, typed('merge #3811', '2026-12-06T09:30:00.000Z')], pushedBefore, byPr, NOW), '');
  // "hold them" after a merge question stops that question's PRs under afk too.
  const q = { type: 'assistant', timestamp: '2026-12-06T09:10:00.000Z', message: { content: [{ type: 'tool_use', name: 'AskUserQuestion', id: 'q1', input: { questions: [{ question: 'Which PRs should merge?', options: [{ label: 'merge #3811 x, VERY HIGH', description: '#3811 · card VERY HIGH' }, { label: 'None yet', description: 'x' }] }] } }] } };
  const answered = { type: 'user', timestamp: '2026-12-06T09:15:00.000Z', toolUseResult: { answers: { 'Which PRs should merge?': 'None yet' } }, message: { content: [{ type: 'tool_result', tool_use_id: 'q1' }] } };
  const rows = [typed('afk', '2026-12-06T09:00:00.000Z'), q, answered, typed('hold them', '2026-12-06T09:20:00.000Z')];
  assert.match(g.decide(arm(3811), rows, pushedBefore, byPr, NOW), /stopped/);
});

test('a method the shell supplies is never read as GET (card grader, 2026-12-06)', () => {
  for (const c of [
    `A=-X; B=PUT; gh api -X GET repos/o/r/pulls/1234/${M} $A $B`,
    `gh api -X GET repos/o/r/pulls/1234/${M} $(echo -X; echo PUT)`,
    `gh api -X GET repos/o/r/pulls/1234/${M} -f "q=$X"`,
  ]) assert.deepEqual(g.bashMerges(c)?.prs, [], c);
});

test('afk refuses a direct merge however the command is dressed, and a PR the owner did not open', () => {
  const rows = [typed('afk', '2026-12-06T09:00:00.000Z')];
  const byPr = (_repo, pr) => ({ bot: false, author: 'saden1', head: HEAD, comments: [comment(cardBody(pr))] });
  for (const c of [`gh api -X PUT repos/o/r/pulls/3811/ccr/${M} -f note=auto_merge`, `echo auto_merge; gh api -X PUT repos/o/r/pulls/3811/ccr/${M}`]) {
    assert.match(g.decide(bash(c), rows, pushedBefore, byPr, NOW), /arm-batch/, c);
  }
  const other = (_repo, pr) => ({ bot: false, author: 'someone', head: HEAD, comments: [comment(cardBody(pr))] });
  assert.match(g.decide(arm(3811), rows, pushedBefore, other, NOW), /not the owner's account/);
});

test('an escaped quote never hides an expansion (card grader, round 2, 2026-12-06)', () => {
  for (const c of [
    `N=1234; echo \\' ; gh api -X PUT repos/o/r/pulls/$N/${M} ; echo \\'`,
    `V=PUT; echo \\' ; gh api -X $V repos/o/r/pulls/1234/${M} ; echo \\'`,
    `N=1234; echo \\' ; gh api -X PUT repos/o/r/pulls/$N/ccr/auto_merge ; echo \\'`,
  ]) assert.deepEqual(g.bashMerges(c)?.prs, [], c);
});

test('afk never merges what CLAUDE.md keeps for the owner, and merge-eligible refuses each of those too (card grader F1)', () => {
  const rows = [typed('afk', '2026-12-06T09:00:00.000Z')];
  const withFiles = (files, extra = {}) => (_repo, pr) => ({ bot: false, author: 'saden1', head: HEAD, comments: [comment(cardBody(pr))], files, ...extra });
  for (const f of ['lib/export/pdf.js', 'lib/fonts/x.woff2', '.github/workflows/ci.yml', '.claude/hooks/owner-merge-gate.mjs', 'lefthook.yml', 'tools/arm-batch.mjs', 'tools/revert.mjs', 'engineering/workflow/merging.md', 'engineering/hard-rules.md', 'lib/core/sanitize-html.js', 'CLAUDE.md']) {
    assert.match(g.decide(arm(3811), rows, pushedBefore, withFiles([{ filename: f }]), NOW), /waits for the owner/, f);
  }
  // A rename out of a kept path counts too.
  assert.match(g.decide(arm(3811), rows, pushedBefore, withFiles([{ filename: 'tools/x.mjs', previous_filename: 'tools/revert.mjs' }]), NOW), /waits for the owner/);
  assert.match(g.decide(arm(3811), rows, pushedBefore, withFiles([{ filename: 'lib/a.js' }], { filesIncomplete: true }), NOW), /cannot check/);
  assert.equal(g.decide(arm(3811), rows, pushedBefore, withFiles([{ filename: 'lib/core/deck-model.js' }, { filename: 'test/unit/x.test.js' }]), NOW), '', 'ordinary work merges');
  // Visual surfaces and dependencies wait for the owner (owner, 2026-12-06, ❓ on #3867: "Hold them for me").
  for (const f of ['lib/components/inventory/actors/actors.css', 'themes/cuoio/cuoio.css', 'lib/plugins/chart-family/kinds/bar/bar.transform.js', 'package.json', 'docs/package-lock.json', 'docs/public/hero.PNG']) {
    assert.match(g.decide(arm(3811), rows, pushedBefore, withFiles([{ filename: f }]), NOW), new RegExp(f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), f);
  }
  // Never looser than the retired safe-to-undo flow on these paths, except the files that list did not name.
  for (const f of ['themes/cuoio/cuoio.css', 'package.json', 'lib/components/a/a.css', 'lib/export/pdf.js', 'lib/cli/x.js', 'lib/fonts/a.woff2', 'tools/arm-batch.mjs', 'tools/merge-question.mjs', 'engineering/workflow/merging.md', 'engineering/hard-rules.md', 'engineering/owner-profile.md', 'engineering/roles/command-center.md', 'lib/core/sanitize-html.js']) {
    assert.ok(me.NEVER_PATHS.some((re) => re.test(f)), `merge-eligible keeps ${f} too`);
  }
});

test('a pick answer keeps main\'s split for merge words, and gh pr -R is a merge (card grader F2, F4)', () => {
  const q = { type: 'assistant', timestamp: T0, message: { content: [{ type: 'tool_use', name: 'AskUserQuestion', id: 'p1', input: { questions: [] } }] } };
  const ans = (a) => ({ type: 'user', timestamp: T0, toolUseResult: { answers: { x: a } }, message: { content: [{ type: 'tool_result', tool_use_id: 'p1' }] } });
  assert.equal(g.approvedAt([q, ans(`merge #3811 if green, revert #3812 merge #3813`)], 3813), null);
  assert.notEqual(g.approvedAt([q, ans('merge #3811')], 3811), null);
  assert.notEqual(g.approvedAt([q, ans('revert #3812')], 3812, 'revert'), null);
  for (const c of [`gh pr -R o/r ${M} 3811`, `gh -R o/r pr ${M} 3811`, `gh pr --repo o/r ${M} 3811 --squash`]) assert.deepEqual(g.bashMerges(c)?.prs, [3811], c);
});

test('an attached or repeated -R is still a merge, and names the repository gh merges in (card grader on da707c5, D1)', () => {
  // Each of these passed the gate on da707c5: bashMerges returned null, so no owner word was needed.
  for (const c of [`gh pr -RLaticent/lattice ${M} 3811`, `gh -RLaticent/lattice pr ${M} 3811`, `gh pr -R o/r -R o/r ${M} 3811`, `gh -R o/r pr -R o/r ${M} 3811`]) {
    assert.ok(g.bashMerges(c), c);
  }
  assert.deepEqual(g.bashMerges(`gh pr -RLaticent/lattice ${M} 3811`), { prs: [3811], repo: 'Laticent/lattice' });
  // The merge lands in the repository the flag names, so the approval is read for that one.
  assert.equal(g.bashMerges(`gh pr -R other/repo ${M} 3811`).repo, 'other/repo');
  assert.equal(g.bashMerges(`gh pr --repo=other/repo ${M} 3811`).repo, 'other/repo');
  // Two different repositories in one command: which one gh uses depends on flag order, so it is unreadable.
  assert.deepEqual(g.bashMerges(`gh -R a/b pr -R c/d ${M} 3811`), { prs: [], repo: 'a/b' });  // A redirect after revert.mjs is not an argument (D3).
  assert.deepEqual(g.bashMerges(`node tools/revert.mjs 3811 --${'arm'} 2>&1`)?.reverts, [3811]);
});
