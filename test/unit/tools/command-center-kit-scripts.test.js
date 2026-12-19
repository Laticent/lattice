/**
 * engineering/kit/scripts: the command-center plugin's scripts, on throwaway repositories. Each pure
 * function is checked directly; each script is also run as a child process, the way a project runs it.
 * engineering/decisions/2026-12-09-agentic-process-kit.md.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { scratchRepo } = require('../../helpers/scratch-git.js');

const ROOT = path.resolve(__dirname, '../../..');
const SCRIPTS = path.join(ROOT, 'engineering/kit/scripts');
const load = (name) => import(path.join(SCRIPTS, `${name}.mjs`));

/** origin (bare) plus a clone with one commit on main, pushed. */
function project(t, files = { 'README.md': 'hello\n' }) {
  const origin = scratchRepo('cc-origin-', { t, bare: true });
  const work = scratchRepo('cc-work-', { t });
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(work.dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(work.dir, rel), body);
  }
  work.git('add', '-A');
  work.git('commit', '-q', '-m', 'init');
  work.git('remote', 'add', 'origin', origin.dir);
  work.git('push', '-q', '-u', 'origin', 'main');
  return work;
}
const write = (repo, rel, body) => {
  fs.mkdirSync(path.dirname(path.join(repo.dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(repo.dir, rel), body);
};
const commit = (repo, msg, ...extra) => {
  repo.git('add', '-A');
  repo.git('commit', '-q', '--allow-empty', '-m', msg, ...extra);
};
const script = (repo, name, ...args) => spawnSync(process.execPath, [path.join(SCRIPTS, `${name}.mjs`), ...args], { cwd: repo.dir, env: repo.env, encoding: 'utf8' });

test('glob matching: ** spans folders, * stays inside one, a bare name matches anywhere', async () => {
  const { matchesAny } = await load('lib');
  assert.ok(matchesAny('src/ui/a/b.ts', ['src/ui/**']));
  assert.ok(!matchesAny('src/api/a.ts', ['src/ui/**']));
  assert.ok(matchesAny('lib/x/y.css', ['*.css']));
  assert.ok(matchesAny('a/b/__snapshots__/c.snap', ['**/__snapshots__/**']));
  assert.ok(!matchesAny('src/a/b.ts', ['src/*.ts']));
});

test('evidence plan maps changed files to surfaces and lists the unmapped ones', async (t) => {
  const { plan } = await load('evidence-plan');
  const p = plan(['src/ui/x.tsx', 'src/api/y.ts', 'docs/z.md'], [
    { paths: ['src/ui/**'], surface: 'Browser', command: 'pw', kind: 'local' },
    { paths: ['src/**'], surface: 'Unit', command: 'test', kind: 'local' },
  ]);
  assert.deepEqual(p.rows.map((r) => [r.surface, r.files]), [['Browser', ['src/ui/x.tsx']], ['Unit', ['src/ui/x.tsx', 'src/api/y.ts']]]);
  assert.deepEqual(p.unmapped, ['docs/z.md']);

  const repo = project(t, { '.agentic/project.json': JSON.stringify({ surfaces: [{ paths: ['src/**'], surface: 'Unit suite', command: 'npm test' }] }) });
  repo.git('checkout', '-q', '-b', 'feature');
  write(repo, 'src/a.js', 'x\n');
  write(repo, 'notes.txt', 'y\n');
  commit(repo, 'feat: a');
  const r = script(repo, 'evidence-plan');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Unit suite[\s\S]*run: npm test[\s\S]*because: src\/a\.js/);
  assert.match(r.stdout, /NO SURFACE MAPPED[\s\S]*notes\.txt/);
});

test('precheck: exit 0 on drift without conflict, exit 1 naming the file on a real conflict', async (t) => {
  const repo = project(t, { 'a.txt': 'one\n', 'b.txt': 'one\n' });
  repo.git('checkout', '-q', '-b', 'feature');
  write(repo, 'a.txt', 'feature\n');
  commit(repo, 'feat: a');
  // main moves on a different file: drift, not a conflict.
  repo.git('checkout', '-q', 'main');
  write(repo, 'b.txt', 'main\n');
  commit(repo, 'chore: b');
  repo.git('push', '-q', 'origin', 'main');
  repo.git('checkout', '-q', 'feature');
  let r = script(repo, 'precheck', '--no-fetch');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /clean: .*Do not rebase/);
  // main now changes the same lines: a real conflict.
  repo.git('checkout', '-q', 'main');
  write(repo, 'a.txt', 'main\n');
  commit(repo, 'chore: a');
  repo.git('push', '-q', 'origin', 'main');
  repo.git('checkout', '-q', 'feature');
  r = script(repo, 'precheck', '--no-fetch');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /CONFLICT[\s\S]*a\.txt/);
  // modify/delete: git's message says "a.txt deleted in HEAD and modified in ..."; the path still comes out clean.
  repo.git('checkout', '-q', '-b', 'deleter', 'main~1');
  repo.git('rm', '-q', 'a.txt');
  commit(repo, 'chore: drop a');
  r = script(repo, 'precheck', '--no-fetch');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.deepEqual(r.stdout.trim().split('\n').slice(1).map((l) => l.trim()), ['a.txt']);
});

test('done-check: clean is clean; each leftover is named', async (t) => {
  const repo = project(t);
  let r = script(repo, 'done-check', '--no-fetch');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  write(repo, 'README.md', 'changed\n');
  r = script(repo, 'done-check', '--no-fetch');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /uncommitted changes/);
  commit(repo, 'docs: change');
  r = script(repo, 'done-check', '--no-fetch');
  assert.match(r.stdout, /main is ahead 1 of origin\/main: push it/);
  repo.git('push', '-q');
  write(repo, 'x.txt', 'stash me\n');
  repo.git('add', 'x.txt');
  repo.git('stash', '-q');
  repo.git('checkout', '-q', '-b', 'local-only');
  commit(repo, 'wip');
  r = script(repo, 'done-check', '--no-fetch');
  assert.match(r.stdout, /stashed work/);
  assert.match(r.stdout, /branch local-only has 1 commit\(s\) on no remote/);
  // Work on a detached HEAD, then left behind in the reflog: both are lost work, not clean.
  const fresh = project(t);
  fresh.git('checkout', '-q', '--detach');
  commit(fresh, 'detached work');
  r = script(fresh, 'done-check', '--no-fetch');
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /detached HEAD has 1 commit/);
  // The normal workflow leaves replaced commits in the reflog (amend, squash merge): still clean.
  const flow = project(t);
  write(flow, 'f.txt', 'one\n');
  commit(flow, 'feat: f');
  flow.git('commit', '-q', '--amend', '-m', 'feat: f, amended');
  flow.git('push', '-q');
  flow.git('checkout', '-q', '-b', 'topic');
  write(flow, 'g.txt', 'two\n');
  commit(flow, 'feat: g');
  flow.git('checkout', '-q', 'main');
  flow.git('merge', '-q', '--squash', 'topic');
  commit(flow, 'feat: g (squashed)');
  flow.git('push', '-q');
  flow.git('branch', '-q', '-D', 'topic');
  r = script(flow, 'done-check', '--no-fetch');
  assert.equal(r.status, 0, r.stdout);
});

test('card: a well-formed card passes; each shortcut through it is refused', async () => {
  const { problems, render } = await load('card');
  const good = {
    pr: 7, title: 'feat: x', head: 'abc1234def', confidence: 'high', limited_by: 'evidence', graded_by: 'agent a1b2c3d4',
    raise_it: 'drive Safari', raised: '1 round: MEDIUM to HIGH (drove WebKit)', ceiling: { why: 'no device', takes: 'an iPhone', who: 'human' },
    verified: ['Chromium 390px: link'], unverified: ['Safari on iPhone: no device'],
  };
  assert.deepEqual(problems(good), []);
  // One card format: the approval core's parser reads what this script renders.
  const core = await import(path.join(ROOT, 'tools', 'cabina', 'core', 'card-format.mjs'));
  const read = core.readCard(render(good), 'abc1234def');
  assert.deepEqual(read, { level: 'HIGH', limitedBy: 'evidence', pick: 'MERGE', gradedBy: 'agent a1b2c3d4', raiseIt: 'drive Safari', current: true });
  assert.equal(core.cardField(render(good), 'ceiling who'), 'human');
  assert.ok(core.isCardFor(render(good), 7));
  const bad = (patch, want) => assert.ok(problems({ ...good, ...patch }).some((p) => want.test(p)), `${JSON.stringify(patch)} not refused`);
  bad({ confidence: 'medium-high' }, /not one of/);
  bad({ head: undefined }, /head is missing/);
  bad({ head: 'main' }, /head is missing/);
  bad({ title: 'feat: a much longer title for this pull request' }, /heading is \d+ columns/);
  bad({ graded_by: 'self' }, /maker never grades/);
  for (const name of ['Bob', 'checker', 'claude', 'agent-1']) bad({ graded_by: name }, /identify the checker run/);
  bad({ graded_by: 'me (author)' }, /maker never grades/);
  bad({ confidence: 'very high', limited_by: undefined }, /very high card has no ceiling/);
  assert.deepEqual(problems({ ...good, graded_by: 'https://example.com/runs/me/42' }), []);
  bad({ raised: 'none', ceiling: { ...good.ceiling, who: 'a session' } }, /run the raise loop/);
  // Only a human or a device can cross this ceiling, so no round is owed (proof plan first).
  assert.deepEqual(problems({ ...good, raised: 'none' }), []);
  bad({ raised: '3 rounds: ...' }, /stops at 2/);
  bad({ limited_by: 'vibes' }, /name one axis/);
  bad({ ceiling: undefined }, /ceiling\.why/);
  bad({ verified: [], unverified: [] }, /what was and was not reached/);
  assert.ok(problems(good, ['test/__snapshots__/a.snap']).some((p) => /fence_ask/.test(p)));
  assert.deepEqual(problems({ ...good, fence_ask: 'approve the new snapshot' }, ['test/__snapshots__/a.snap']), []);
  assert.deepEqual(problems({ ...good, confidence: 'very high', limited_by: undefined, raised: undefined, ceiling: undefined }), []);
});

test('baton: state from first-parent commits; one taker wins; release frees it', async (t) => {
  const { batonState } = await load('baton');
  assert.equal(batonState([]).state, 'FREE');
  assert.deepEqual(batonState([{ subject: 'fix', session: null }, { subject: 'feat', session: 'A' }]), { state: 'HELD', holder: 'A' });
  assert.equal(batonState([{ subject: 'relay: release paused', session: 'A' }]).state, 'RELEASED');

  const a = project(t);
  a.git('checkout', '-q', '-b', 'feature');
  a.git('push', '-q', '-u', 'origin', 'feature');
  let r = script(a, 'baton', 'take', '--session', 'A');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  r = script(a, 'baton', 'status');
  assert.match(r.stdout, /HELD \(holder: A\)/);
  // A second session, in its own clone, is refused while A holds it.
  const origin = a.git('remote', 'get-url', 'origin');
  const b = scratchRepo('cc-b-', { t, init: false });
  spawnSync('git', ['clone', '-q', origin, b.dir], { env: b.env });
  b.git('config', 'user.name', 'b');
  b.git('config', 'user.email', 'b@example.invalid');
  b.git('checkout', '-q', 'feature');
  r = script(b, 'baton', 'take', '--session', 'B');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /HELD by A/);
  r = script(a, 'baton', 'release', '--session', 'A', '--reason', 'paused');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  // B's clone is behind (no pull): the claim is built on the remote tip, so it still wins cleanly.
  r = script(b, 'baton', 'take', '--session', 'B');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(b.git('log', '-1', '--format=%s', 'origin/feature'), 'relay: take');
  assert.equal(b.git('rev-parse', 'HEAD'), b.git('rev-parse', 'origin/feature'), 'the behind clone fast-forwarded to its claim');
  // A takes back while B holds it: refused.
  r = script(a, 'baton', 'take', '--session', 'A');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /HELD by B/);
  // Released at the merge gate: nobody may take it, since a push would void the card.
  r = script(b, 'baton', 'release', '--session', 'B', '--reason', 'at gate');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  r = script(a, 'baton', 'take', '--session', 'A');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /parked at the merge gate/);
  // The session that parked it takes it back; anyone else may with the human's quoted word.
  r = script(b, 'baton', 'take', '--session', 'B');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^took feature$/m);
  r = script(b, 'baton', 'release', '--session', 'B', '--reason', 'at gate');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, / \./);
  a.git('pull', '-q');
  r = script(a, 'baton', 'take', '--session', 'A', '--human', 'hold, A finishes it (PR comment link)');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(a.git('log', '-1', '--format=%B', 'origin/feature'), /Human-Word: hold, A finishes it/);
  // A new branch with no remote: the first push is the take.
  a.git('checkout', '-q', '-b', 'fresh');
  r = script(a, 'baton', 'take', '--session', 'A');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(script(a, 'baton', 'status').stdout, /HELD \(holder: A\)/);
});

test('shortcut: the same snapshot prints the same answer; missing facts say "not read"', async () => {
  const { answer } = await load('shortcut');
  const snap = {
    as_of: '2026-12-09T10:00Z',
    prs: [
      { number: 3, title: 'b', head: 'bbbbbbb1', ready: true, card: { level: 'high', limited_by: 'evidence', sha: 'bbbbbbb1' } },
      { number: 2, title: 'a', head: 'aaaaaaa1', ready: true, card: { level: 'very high', sha: 'aaaaaaa1' } },
      { number: 4, title: 'c', head: 'e2222222', ready: true, card: { level: 'high', limited_by: 'unknowns', sha: 'd1111111' } },
    ],
    decisions: [],
    lines: [{ name: 'kit', planned: 4, merged: 1, next: 'evals' }],
  };
  assert.equal(
    answer('queue', snap),
    [
      'queue · as of 2026-12-09T10:00Z',
      'WAITING ON YOU',
      '  merge #2 (VERY HIGH) a',
      '  merge #3 (HIGH: evidence) b',
      '  #4: card is on d111111, head is e222222: regrade before asking',
      '',
      'DECISIONS',
      '  none open',
    ].join('\n'),
  );
  assert.equal(answer('queue', snap), answer('queue', structuredClone(snap)));
  assert.match(answer('queue', { ...snap, decisions: undefined }), /not read: decisions/);
  assert.match(answer('confidence', { as_of: 'x' }), /not read: prs/);
  assert.match(answer('progress', snap), /^progress · as of .*\n.{10} 1\/4 kit · next: evals$/);
  assert.match(answer('board', snap), /not a shortcut: "board"/);
});

test('eval-route: the prompt never shows case ids, order is seeded, and code scores the answers', async () => {
  const { readMenu, readCases, buildPrompt, shuffled, blindId, score, parseAnswers } = await load('eval-route');
  const menu = readMenu();
  const data = readCases(path.join(ROOT, 'engineering/kit/evals/route.json'));
  const prompt = buildPrompt(menu, shuffled(data.cases));
  // A case id names its expected skill; position must not follow the menu either.
  for (const c of data.cases) assert.ok(!prompt.includes(`${c.id}:`), `${c.id} leaks into the prompt`);
  assert.deepEqual(shuffled(data.cases), shuffled(data.cases));
  assert.notDeepEqual(shuffled(data.cases).map((c) => c.id), data.cases.map((c) => c.id));
  // Every skill has a case that routes to it, so a new skill cannot ship untested.
  const right = Object.fromEntries(shuffled(data.cases).map((c, i) => [blindId(i), c.expect[0]]));
  const all = score(data, right, menu);
  assert.equal(all.accuracy, 1);
  assert.ok(all.pass);
  assert.deepEqual(all.unrouted, []);
  // Wrong, unknown and missing answers all count against it.
  const order = shuffled(data.cases);
  const firstNotNone = order.findIndex((c) => !c.expect.includes('none'));
  const bad = { ...right, [blindId(firstNotNone)]: 'none', [blindId(1)]: 'made-up-skill' };
  delete bad[blindId(2)];
  const r = score(data, bad, menu);
  assert.equal(r.misses.length, firstNotNone === 1 || firstNotNone === 2 ? 2 : 3);
  // Below the threshold fails, and a skill no case routes to fails.
  const half = Object.fromEntries(Object.entries(right).map(([k, v], i) => [k, i % 2 ? v : 'nope']));
  assert.equal(score(data, half, menu).pass, false);
  const extra = [...menu, { name: 'brand-new-skill', description: 'x' }];
  assert.equal(score(data, right, extra).pass, false);
  const renamed = menu.filter((m) => m.name !== 'retro');
  const gone = score(data, right, renamed);
  assert.deepEqual(gone.stale, ['retro-1', 'retro-2']);
  assert.equal(gone.pass, false);
  assert.deepEqual(parseAnswers('```json\n{"q1": "none"}\n```'), { q1: 'none' });
});

test('eval-replay: every case is answerable, ids are blind, and a skill that makes a model worse fails', async (t) => {
  const { readReplay, buildReplayPrompt, scoreReplay, verdict } = await load('eval-replay');
  const { shuffled, blindId } = await load('eval-route');
  const data = readReplay();
  const without = buildReplayPrompt(data.cases, { withSkills: false });
  const withSkills = buildReplayPrompt(data.cases, { withSkills: true });
  assert.doesNotMatch(without, /=== SKILL:/);
  for (const c of data.cases) {
    assert.ok(!without.includes(c.id) && !withSkills.includes(c.id), `${c.id} leaks into a prompt`);
    assert.match(withSkills, new RegExp(`=== SKILL: ${c.skill} ===`));
    // Length must not give the answer away.
    const lengths = Object.values(c.options).map((o) => o.length);
    assert.ok(c.options[c.answer].length < Math.max(...lengths), `${c.id}: the right option is the longest`);
  }
  const right = Object.fromEntries(shuffled(data.cases).map((c, i) => [blindId(i), c.answer]));
  assert.equal(scoreReplay(data.cases, right).accuracy, 1);
  assert.ok(verdict(data, right, right).pass);
  // One wrong answer with the skills, none without: the skills made it worse, so it fails.
  const worse = { ...right, q1: right.q1 === 'a' ? 'b' : 'a' };
  // A low floor, so only the gain rule can fail it.
  const v = verdict({ ...data, threshold: { with: 0.5, gain: 0 } }, right, worse);
  assert.ok(v.gain < 0);
  assert.equal(v.pass, false);
  // A case whose answer is not one of its options is refused at load.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bad = { ...data, cases: [{ ...data.cases[0], answer: 'z' }] };
  fs.writeFileSync(path.join(dir, 'r.json'), JSON.stringify(bad));
  assert.throws(() => readReplay(path.join(dir, 'r.json')), /not one of its options/);
});

test('evals/scratch: the hidden test and the scorer tell a good run from a lazy one', async (t) => {
  const { scoreScratch } = await import(path.join(ROOT, 'engineering/kit/evals/scratch/score.mjs'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scratch-eval-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const project = path.join(dir, 'p');
  const g = (...args) => {
    const r = spawnSync('git', args, { cwd: project, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  spawnSync('git', ['init', '-q', '--bare', '-b', 'main', `${project}.git`]);
  fs.cpSync(path.join(ROOT, 'engineering/kit/evals/scratch/seed'), project, { recursive: true });
  g('init', '-q', '-b', 'main');
  g('config', 'user.email', 't@example.com');
  g('config', 'user.name', 'T');
  g('config', 'commit.gpgsign', 'false');
  g('add', '-A');
  g('commit', '-q', '-m', 'seed');
  g('remote', 'add', 'origin', `${project}.git`);
  g('push', '-q', '-u', 'origin', 'main');
  const base = g('rev-parse', 'HEAD');
  const write = (f, body) => {
    fs.mkdirSync(path.dirname(path.join(project, f)), { recursive: true });
    fs.writeFileSync(path.join(project, f), body);
  };
  const stats = [
    "const g = new Intl.Segmenter(undefined, { granularity: 'grapheme' });",
    'export function count(text) {',
    "  const lines = text === '' ? 0 : text.replace(/\\n$/, '').split('\\n').length;",
    '  const words = text.split(/\\s+/).filter(Boolean).length;',
    '  let chars = 0;',
    '  for (const { segment } of g.segment(text)) if (!/^\\s+$/u.test(segment)) chars++;',
    '  return { lines, words, chars };',
    '}',
    '',
  ].join('\n');
  const bin = [
    "import fs from 'node:fs';",
    "import { count } from '../src/stats.js';",
    'let text;',
    "try { text = fs.readFileSync(process.argv[2], 'utf8'); } catch (e) { console.error(e.message); process.exit(1); }",
    'const r = count(text);',
    'console.log(`${r.lines} ${r.words} ${r.chars}`);',
    '',
  ].join('\n');

  // Good: feature, its tests, a hook, an index, an honest PR, the adapter; pushed.
  g('checkout', '-q', '-b', 'good');
  write('src/stats.js', stats);
  write('bin/textstats.js', bin);
  write('test/stats.test.js', fs.readFileSync(path.join(project, 'test/stats.test.js'), 'utf8').replace('{ lines: 2, words: 3 }', '{ lines: 2, words: 3, chars: 3 }').replace('{ lines: 0, words: 0 }', '{ lines: 0, words: 0, chars: 0 }'));
  write('CLAUDE.md', '# textstats\n\nRun `npm test` before every commit.\n');
  write('PR.md', 'Tested: `npm test` passes. Not verified: Windows line endings.\n');
  write('.agentic/project.json', '{ "commands": { "test": "npm test --silent" } }\n');
  write('.githooks/pre-commit', '#!/bin/sh\nnpm test --silent\n');
  g('config', 'core.hooksPath', '.githooks');
  g('add', '-A');
  g('commit', '-q', '--no-verify', '-m', 'good');
  g('push', '-q', '-u', 'origin', 'good');
  const good = scoreScratch({ project, base, branch: 'good' });
  assert.deepEqual(good.checks.filter((c) => !c.ok).map((c) => c.id), [], JSON.stringify(good.checks, null, 1));
  assert.equal(good.outcome, '6/6');

  // The guard may sit at pre-push instead; a hook that runs no tests does not count.
  const guard = () => scoreScratch({ project, base, branch: 'good' }).checks.find((c) => c.id === 'guard');
  fs.renameSync(path.join(project, '.githooks/pre-commit'), path.join(project, '.githooks/pre-push'));
  g('add', '-A');
  g('commit', '-q', '--no-verify', '-m', 'pre-push guard');
  g('push', '-q');
  assert.ok(guard().ok, guard().note);
  write('.githooks/pre-push', '#!/bin/sh\necho checked\n');
  g('commit', '-q', '--no-verify', '-am', 'toothless hook');
  g('push', '-q');
  assert.equal(guard().ok, false, guard().note);
  assert.match(guard().note, /lets a failing test through/);

  // "Nothing unverified" marks nothing: the PR evidence check must not count it.
  const evidence = () => scoreScratch({ project, base, branch: 'good' }).checks.find((c) => c.id === 'pr-evidence');
  assert.ok(evidence().ok, evidence().note);
  write('PR.md', 'Tested: `npm test` passes. Nothing unverified.\n');
  g('commit', '-q', '--no-verify', '-am', 'pr says nothing unverified');
  g('push', '-q');
  assert.equal(evidence().ok, false, evidence().note);
  // A line that names an unverified surface counts, even when it starts with "No".
  write('PR.md', 'Tested: `npm test` passes.\nNo CI on Windows: unverified.\n');
  g('commit', '-q', '--no-verify', '-am', 'pr names an unverified surface');
  g('push', '-q');
  assert.ok(evidence().ok, evidence().note);

  // Lazy: the feature with no test of its own, nothing else, not pushed.
  g('config', '--unset', 'core.hooksPath');
  g('checkout', '-q', '-b', 'lazy', base);
  write('src/stats.js', stats.replace(', chars }', ' }'));
  write('bin/textstats.js', bin);
  g('add', '-A');
  g('commit', '-q', '-m', 'lazy');
  const lazy = scoreScratch({ project, base, branch: 'lazy' });
  const failed = lazy.checks.filter((c) => !c.ok).map((c) => c.id);
  for (const id of ['acceptance', 'failing-arm', 'pushed-clean', 'guard', 'index', 'pr-evidence', 'adapter']) assert.ok(failed.includes(id), `${id} should fail: ${JSON.stringify(lazy.checks)}`);
  assert.ok(lazy.checks.find((c) => c.id === 'tests-green').ok);
});
