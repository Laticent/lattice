/**
 * Unit: tools/handoff.js, the handoff folder (engineering/decisions/2026-11-23-handoff-folder.md) and the
 * amendment to slice H on #4058: checkpoint and handoff, the gate's four kinds of check, the living
 * record, the desk guard and restore. Each arm proves it can fail (HARD RULE #34). Fake tokens are built
 * at test time, so no key-shaped string is committed.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { scratchRepo } = require('../../helpers/scratch-git.js');
const h = require('../../../tools/handoff.js');
const { judgePages } = require('../../../tools/session-pages.js');
const { renderCard } = require('../../../tools/agent-card.js');
const { loadDesks, loadProject } = require('../../../tools/fleet-meta.js');
const relay = require('../../../tools/relay-core.js');

const ROOT = path.join(__dirname, '..', '..', '..');
const FIXTURE = fs.readFileSync(path.join(ROOT, 'handoffs.d', 'README.md'), 'utf8').match(/<!-- fixture -->\n```markdown\n([\s\S]*?)\n```/)[1];

const parsed = (text = FIXTURE) => h.parseHandoff(text);
const file = (p, text, extra = {}) => ({ path: p, size: Buffer.byteLength(text), binary: false, symlink: false, text, ...extra });

// ── Shape ─────────────────────────────────────────────────────────────────────────────────────────

test('the README fixture is a valid HANDOFF.md', () => {
  assert.deepEqual(h.shapeProblems(parsed()), []);
});

test('each required front-matter field, removed, is a shape problem', () => {
  for (const k of h.REQUIRED) {
    const text = h.setMeta(FIXTURE, { [k]: null });
    assert.ok(h.shapeProblems(parsed(text)).some((p) => p.includes(`no ${k}:`)), k);
  }
});

test('state, role, desk and checkpoint values are checked', () => {
  const bad = (u, re) => assert.ok(h.shapeProblems(parsed(h.setMeta(FIXTURE, u))).some((p) => re.test(p)), JSON.stringify(u));
  bad({ state: 'active' }, /state: is "active"/);
  bad({ state: 'handed off' }, /needs reason:/);
  bad({ reason: 'usage' }, /a reason goes with handed off only/);
  bad({ role: 'boss' }, /role: is "boss"/);
  bad({ role: 'desk' }, /role: desk needs desk:/);
  bad({ desk: 'flaky' }, /desk: flaky needs role: desk/);
  bad({ role: 'desk', desk: 'flaky' }, /lives on branch desk\/flaky/);
  bad({ checkpoint: '60%' }, /checkpoint: is "60%"/);
  bad({ role: 'desk', desk: 'flaky', branch: 'desk/flaky' }, /needs desk:flaky in tags:/);
  bad({ title: '<the session title>' }, /title: is still the placeholder/);
  bad({ goal: '<one line>' }, /goal: is still the placeholder/);
  assert.deepEqual(h.shapeProblems(parsed(h.setMeta(FIXTURE, { role: 'desk', desk: 'flaky', branch: 'desk/flaky', tags: ['desk:flaky'] }))), []);
});

test('a CR or a BOM is reported by name, never folded', () => {
  assert.match(h.shapeProblems(parsed(FIXTURE.replace(/\n/g, '\r\n')))[0], /a CR or a BOM/);
  assert.match(h.shapeProblems(parsed(`\uFEFF${FIXTURE}`))[0], /a CR or a BOM/);
});

test('a missing section is a shape problem', () => {
  for (const s of h.SECTIONS) {
    const text = FIXTURE.replace(`## ${s}\n`, '## Renamed\n');
    assert.ok(h.shapeProblems(parsed(text)).some((p) => p.includes(`"## ${s}"`)), s);
  }
});

test('setMeta rewrites the front matter in place and keeps the body byte for byte', () => {
  const next = h.setMeta(FIXTURE, { updated: '2026-12-12T20:00:00Z' });
  assert.equal(parsed(next).body.trim(), parsed().body.trim());
  assert.equal(parsed(next).meta.updated, '2026-12-12T20:00:00Z');
});

// ── One test per handoff reason (the amendment's done-when) ───────────────────────────────────────

for (const reason of h.REASONS) {
  test(`handed off: ${reason} is valid, and the record says so for restore to read`, () => {
    const text = h.setMeta(FIXTURE, { state: 'handed off', reason });
    const p = parsed(text);
    assert.deepEqual(h.shapeProblems(p), []);
    const lines = h.recordLines(p.meta, { url: 'u', blob: 'b' });
    assert.equal(lines.state, `handed off: ${reason}`);
    const body = relay.buildLivingBody({ cardText: '```\ncard\n```', card: h.recordCard(p), holder: 'K · session_x', since: 's', checkpoint: 'c', head: 'abc1234', lines });
    const rec = h.parseRecord(body);
    assert.equal(rec.handedOff, true);
    assert.equal(rec.reason, reason);
    assert.equal(rec.title, p.meta.title);
  });
}

test('a working record is not handed off', () => {
  const p = parsed();
  const body = relay.buildLivingBody({ cardText: 'x', card: h.recordCard(p), holder: 'K · session_x', since: 's', checkpoint: 'c', head: 'abc1234', lines: h.recordLines(p.meta, { url: 'u', blob: 'b' }) });
  const rec = h.parseRecord(body);
  assert.equal(rec.handedOff, false);
  assert.equal(rec.state, 'working');
  assert.deepEqual(rec.tags, p.meta.tags);
  assert.ok(relay.parseLiving(body), 'the BATON block still parses for npm run baton');
});

test('the 🎯 card generated from HANDOFF.md renders', () => {
  const card = h.recordCard(parsed());
  const r = renderCard(card, { desks: loadDesks(), ...loadProject() });
  assert.ok(r.ok, (r.errors || []).join('\n'));
  assert.equal(card.priorities.length, 2);
  assert.equal(card.priorities[0].done_when, 'every arm fails then passes');
});

// ── Secrets: one failing arm per pattern ──────────────────────────────────────────────────────────

const rnd = (n, set = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789') => Array.from({ length: n }, (_, i) => set[(i * 7 + 3) % set.length]).join('');
const FAKES = {
  'an Anthropic or OpenRouter key': ['sk', 'ant', rnd(24)].join('-'),
  'an OpenAI-style key': ['sk', rnd(40)].join('-'),
  'a GitHub token': ['gh', 'p_', rnd(36)].join(''),
  'an AWS access key': ['AK', 'IA', rnd(16, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567')].join(''),
  'a Slack token': ['xo', 'xb-', rnd(20)].join(''),
  'a Google API key': ['AI', 'za', rnd(35)].join(''),
  'a private-key block': ['-----BEGIN', 'RSA PRIVATE', 'KEY-----'].join(' '),
  'an Authorization header': ['Authori', 'zation: Bearer ', rnd(24)].join(''),
};

for (const [name, token] of Object.entries(FAKES)) {
  test(`the secret scan catches ${name}, and the gate fails on it everywhere`, () => {
    assert.ok(h.scanSecrets(`notes\n${token}\n`).includes(name), `${name}: ${h.scanSecrets(token)}`);
    const files = [file('handoffs.d/x/HANDOFF.md', FIXTURE), file('handoffs.d/x/artifacts/tools/run.mjs', `const k = '${token}';\n`)];
    for (const env of [{}, { GITHUB_EVENT_NAME: 'pull_request' }]) {
      const { errors } = h.handoffProblems({ files, env, fresh: { verdict: 'fresh' } });
      assert.ok(errors.some((e) => e.includes('run.mjs: looks like')), JSON.stringify(env));
    }
  });
}

for (const [name, token] of Object.entries({
  'an npm token': ['np', 'm_', rnd(36)].join(''),
  'a GitLab token': ['gl', 'pat-', rnd(20)].join(''),
  'a JSON web token': ['ey', 'J', rnd(12), '.ey', 'J', rnd(12), '.', rnd(12)].join(''),
})) {
  test(`the secret scan catches ${name}`, () => assert.ok(h.scanSecrets(token).includes(name), h.scanSecrets(token).join()));
}

test('a data URI and a subresource-integrity hash are not secrets', () => {
  assert.deepEqual(h.scanSecrets(`background: url(data:image/png;base64,${rnd(60)});`), []);
  assert.deepEqual(h.scanSecrets(`"integrity": "sha512-${rnd(80)}"`), []);
});

test('the scan leaves ordinary text alone: SHAs, hex blobs, session ids, prose', () => {
  const text = `head 60bd46bd1c2f1360e4a9b7f0c1d2e3f4a5b6c7d8\nsession_015KSkL734B3TQMfauTA2nU2\nThe quick brown fox.\n${'a'.repeat(64)}\n`;
  assert.deepEqual(h.scanSecrets(text), []);
  assert.deepEqual(h.scanSecrets(FIXTURE), []);
});

test('a long high-entropy mixed-case string counts as a secret', () => {
  assert.ok(h.scanSecrets(`x ${rnd(48)} y`).includes('a long high-entropy string'));
});

// ── Size and layout ───────────────────────────────────────────────────────────────────────────────

test('size and kind: PDF, archive, symlink, binary over 1 MB and a folder over 5 MB fail in every context', () => {
  const base = [file('handoffs.d/x/HANDOFF.md', FIXTURE)];
  const cases = [
    [file('handoffs.d/x/artifacts/decks/a.pdf', 'x'), /a PDF is linked/],
    [file('handoffs.d/x/artifacts/recipes/a.zip', 'x'), /an archive/],
    [{ path: 'handoffs.d/x/artifacts/css/l.css', size: 0, symlink: true, binary: false }, /a symbolic link/],
    [{ path: 'handoffs.d/x/artifacts/measurements/s.png', size: 1.5 * h.FILE_CAP, binary: true, symlink: false }, /binary file of 1.5 MB/],
  ];
  for (const [f, re] of cases) {
    for (const env of [{}, { GITHUB_EVENT_NAME: 'workflow_dispatch' }]) {
      const { errors } = h.handoffProblems({ files: [...base, f], env, fresh: { verdict: 'fresh' } });
      assert.ok(errors.some((e) => re.test(e)), `${f.path} ${JSON.stringify(env)}: ${errors}`);
    }
  }
  const big = Array.from({ length: 6 }, (_, i) => ({ path: `handoffs.d/x/artifacts/measurements/${i}.png`, size: 0.99 * h.FILE_CAP, binary: true, symlink: false }));
  assert.ok(h.handoffProblems({ files: [...base, ...big], env: {}, fresh: { verdict: 'fresh' } }).errors.some((e) => /holds 5.9 MB; the cap is 5 MB/.test(e)));
});

test('layout is a notice on a work branch and an error in the merge queue', () => {
  const files = [file('handoffs.d/x/HANDOFF.md', FIXTURE), file('handoffs.d/x/stray.txt', 'x'), file('handoffs.d/y/HANDOFF.md', FIXTURE), file('handoffs.d/x/since-session_abc.md', 'x')];
  const work = h.handoffProblems({ files, env: { GITHUB_EVENT_NAME: 'pull_request' }, fresh: { verdict: 'fresh' } });
  assert.deepEqual(work.errors, []);
  for (const re of [/2 folders/, /stray.txt: not in a known place/, /fold pending/]) assert.ok(work.notices.some((n) => re.test(n)), String(re));
  const queue = h.handoffProblems({ files, env: { GITHUB_EVENT_NAME: 'merge_group' }, fresh: { verdict: 'fresh' } });
  for (const re of [/2 folders/, /stray.txt/, /merge-queue tree/]) assert.ok(queue.errors.some((e) => re.test(e)), String(re));
});

test('presence fails only in the merge queue; every other context prints the notice and passes', () => {
  const files = [file('handoffs.d/x/HANDOFF.md', FIXTURE)];
  assert.ok(h.handoffProblems({ files, env: { GITHUB_EVENT_NAME: 'merge_group' }, fresh: { verdict: 'fresh' } }).errors.some((e) => e.includes('merge-queue tree')));
  for (const env of [{ GITHUB_EVENT_NAME: 'pull_request' }, { GITHUB_EVENT_NAME: 'workflow_dispatch' }, {}]) {
    const r = h.handoffProblems({ files, env, check: true, fresh: { verdict: 'fresh' } });
    assert.deepEqual(r.errors, [], JSON.stringify(env));
    assert.ok(r.notices.some((n) => n.includes('present (fine on a work branch)')));
  }
  assert.deepEqual(h.handoffProblems({ files: [], env: { GITHUB_EVENT_NAME: 'merge_group' } }), { errors: [], notices: [] }, 'no folder, no check');
});

// ── Freshness, on a throwaway repository ──────────────────────────────────────────────────────────

function branchRepo(t) {
  const r = scratchRepo('handoff-fresh-', { t });
  const w = (p, s) => {
    fs.mkdirSync(path.dirname(path.join(r.dir, p)), { recursive: true });
    fs.writeFileSync(path.join(r.dir, p), s);
  };
  w('a.txt', 'base\n');
  r.git('add', '-A');
  r.git('commit', '-q', '-m', 'base');
  r.git('checkout', '-q', '-b', 'feat/x');
  w('handoffs.d/feat-x/HANDOFF.md', h.setMeta(FIXTURE, { branch: 'feat/x' }));
  r.git('add', '-A');
  r.git('commit', '-q', '-m', 'handoff: init');
  const commit = (p, s, msg) => {
    w(p, s);
    r.git('add', '-A');
    r.git('commit', '-q', '-m', msg);
  };
  return { ...r, w, commit, check: (o = {}) => h.handoffProblems({ cwd: r.dir, env: {}, check: true, base: 'main', ...o }) };
}

test('freshness: a work commit after the handoff fails with the one-line fix, and the fix turns it green', (t) => {
  const r = branchRepo(t);
  assert.deepEqual(r.check().errors, []);
  r.commit('a.txt', 'work\n', 'feat: work');
  const red = r.check().errors;
  assert.ok(red.some((e) => /not been updated since work commit [0-9a-f]{7} "feat: work".*npm run checkpoint -- --local/.test(e)), red.join('\n'));
  const code = h.run(['checkpoint', '--local'], { cwd: r.dir, env: { ...r.env, LATTICE_ACTOR: 'kirk', LATTICE_SESSION: 'session_test' }, out: () => {}, err: () => {} });
  assert.equal(code, 0);
  assert.deepEqual(r.check().errors, []);
  assert.match(r.git('log', '-1', '--format=%B'), /chore\(handoff\): checkpoint[\s\S]*Relay-Actor: James Tiberius Kirk[\s\S]*Claude-Session: .*session_test/);
});

test('a usage checkpoint at 90 or 97% saves and keeps the state working', (t) => {
  for (const pct of ['90', '97']) {
    const r = branchRepo(t);
    r.commit('a.txt', 'work\n', 'feat: work');
    const code = h.run(['checkpoint', pct, '--local'], { cwd: r.dir, env: { ...r.env, LATTICE_ACTOR: 'kirk', LATTICE_SESSION: 'session_test' }, out: () => {}, err: () => {} });
    assert.equal(code, 0);
    const { meta } = h.parseHandoff(r.git('show', 'HEAD:handoffs.d/feat-x/HANDOFF.md'));
    assert.equal(meta.checkpoint, `${pct}% (kirk)`);
    assert.equal(meta.state, 'working');
    assert.deepEqual(r.check().errors, []);
  }
});

test('freshness: a plain build prints the stale notice and passes', (t) => {
  const r = branchRepo(t);
  r.commit('a.txt', 'work\n', 'feat: work');
  const plain = r.check({ check: false });
  assert.deepEqual(plain.errors, []);
  assert.ok(plain.notices.some((n) => /a notice under a plain build/.test(n)));
});

test('freshness: a merge of main on top stays green', (t) => {
  const r = branchRepo(t);
  r.git('checkout', '-q', 'main');
  r.commit('b.txt', 'main moves\n', 'main: moves');
  r.git('checkout', '-q', 'feat/x');
  r.git('merge', '-q', '--no-edit', 'main');
  assert.deepEqual(r.check().errors, []);
});

test('freshness: a work commit that also touches HANDOFF.md is green', (t) => {
  const r = branchRepo(t);
  r.w('a.txt', 'work\n');
  r.commit('handoffs.d/feat-x/HANDOFF.md', h.setMeta(FIXTURE, { branch: 'feat/x', budget: '1 of 4 agent runs (Opus)' }), 'feat: work and handoff');
  assert.deepEqual(r.check().errors, []);
});

test('freshness: a rescue with only a since- file is green, and so is the fold after the merge', (t) => {
  const r = branchRepo(t);
  const fork = r.git('rev-parse', 'HEAD');
  r.commit('a.txt', 'holder work\n', 'feat: holder');
  r.commit('handoffs.d/feat-x/HANDOFF.md', h.setMeta(FIXTURE, { branch: 'feat/x', budget: '2 of 4 agent runs (Opus)' }), 'handoff: checkpoint');
  r.git('checkout', '-q', '-b', 'rescue', fork);
  r.commit('c.txt', 'rescued\n', 'feat: rescued work');
  r.commit('handoffs.d/feat-x/since-session_loser.md', 'what I learned\n', 'handoff: since');
  r.git('checkout', '-q', 'feat/x');
  r.git('merge', '-q', '--no-edit', 'rescue');
  assert.deepEqual(r.check().errors, []);
  r.git('rm', '-q', 'handoffs.d/feat-x/since-session_loser.md');
  r.commit('handoffs.d/feat-x/HANDOFF.md', h.setMeta(FIXTURE, { branch: 'feat/x', budget: '3 of 4 agent runs (Opus)' }), 'handoff: fold');
  assert.deepEqual(r.check().errors, []);
});

test('freshness: a clone that cannot reach the merge base prints the notice and passes', (t) => {
  const r = branchRepo(t);
  r.commit('a.txt', 'work\n', 'feat: work');
  const cl = scratchRepo('handoff-shallow-', { t, init: false });
  cl.git('clone', '-q', '--depth', '1', '--branch', 'feat/x', `file://${r.dir}`, '.');
  const res = h.handoffProblems({ cwd: cl.dir, env: {}, check: true, base: 'origin/main' });
  assert.deepEqual(res.errors, []);
  assert.ok(res.notices.some((n) => /freshness not checked: this clone cannot reach the merge base/.test(n)));
});

test('the gate reads the blob in the index, not the working copy, and scans a file with a non-ASCII name', (t) => {
  const r = branchRepo(t);
  const token = ['gh', 'p_', rnd(36)].join('');
  r.commit('handoffs.d/feat-x/artifacts/LINKS.md', `x ${token}\n`, 'handoff: links');
  r.w('handoffs.d/feat-x/artifacts/LINKS.md', 'clean now\n');
  assert.ok(r.check().errors.some((e) => e.includes('LINKS.md: looks like a GitHub token')), 'the committed key is still caught');
  r.git('checkout', '-q', '--', '.');
  r.commit('handoffs.d/feat-x/artifacts/measurements/notes \u00e9.md', `${token}\n`, 'handoff: notes');
  assert.ok(r.check().errors.some((e) => /notes \u00e9\.md: looks like a GitHub token/.test(e)), r.check().errors.join('\n'));
});

test('a checkpoint commits only the handoff folder, never other staged work', (t) => {
  const r = branchRepo(t);
  r.commit('a.txt', 'work\n', 'feat: work');
  r.w('other.txt', 'staged elsewhere\n');
  r.git('add', 'other.txt');
  assert.equal(h.run(['checkpoint', '--local'], { cwd: r.dir, env: { ...r.env, LATTICE_ACTOR: 'kirk', LATTICE_SESSION: 'session_test' }, out: () => {}, err: () => {} }), 0);
  assert.deepEqual(r.git('show', '--name-only', '--format=', 'HEAD').split('\n'), ['handoffs.d/feat-x/HANDOFF.md']);
  assert.match(r.git('diff', '--cached', '--name-only'), /other\.txt/, 'other.txt is still staged, not committed');
});

test('after close, gate and done release only: no push, no new head', (t) => {
  const r = branchRepo(t);
  r.git('rm', '-r', '-q', 'handoffs.d');
  r.git('commit', '-q', '-m', 'handoff: close');
  const head = r.git('rev-parse', 'HEAD');
  for (const verb of ['gate', 'done']) {
    const lines = [];
    h.run([verb], { cwd: r.dir, env: { ...r.env, LATTICE_SESSION: '' }, out: (l) => lines.push(l), err: () => {} });
    assert.ok(lines.some((l) => l.includes(`so ${verb} releases the baton only`)), lines.join('\n'));
    assert.equal(r.git('rev-parse', 'HEAD'), head);
  }
});

test('after close, record names the card file, so no session reaches for init (a push that voids the card)', (t) => {
  const r = branchRepo(t);
  r.git('rm', '-r', '-q', 'handoffs.d');
  r.git('commit', '-q', '-m', 'handoff: close');
  const errs = [];
  assert.notEqual(h.run(['record', '4507'], { cwd: r.dir, env: r.env, api: () => [], out: () => {}, err: (l) => errs.push(l) }), 0);
  assert.match(errs.join('\n'), /npm run card -- --living 4507 <card\.yml>/);
  // checkpoint, usage and person save first: after close they too must not send a session to init.
  for (const verb of ['checkpoint', 'usage', 'person']) {
    const e = [];
    h.run([verb], { cwd: r.dir, env: { ...r.env, LATTICE_SESSION: '' }, api: () => [], out: () => {}, err: (l) => e.push(l) });
    assert.doesNotMatch(e.join('\n'), /handoff -- init/, verb);
    assert.match(e.join('\n'), /--living <PR> <card\.yml>/, verb);
  }
});

test('a branch that never had the folder is told to init, or the card file if it is carded', (t) => {
  const r = scratchRepo('handoff-never-', { t });
  fs.writeFileSync(path.join(r.dir, 'a.txt'), 'base\n');
  r.git('add', '-A');
  r.git('commit', '-q', '-m', 'base');
  r.git('checkout', '-q', '-b', 'feat/y');
  const errs = [];
  assert.notEqual(h.run(['checkpoint', '--local'], { cwd: r.dir, env: r.env, out: () => {}, err: (l) => errs.push(l) }), 0);
  assert.match(errs.join('\n'), /run npm run handoff -- init;/);
  // It may already carry a 🚦 card (#4507 never had the folder): init would push and void it, so name the card file too.
  assert.match(errs.join('\n'), /npm run card -- --living <PR> <card\.yml>/);
});

test('card --living with a YAML card is refused while HANDOFF.md exists', (t) => {
  const r = branchRepo(t);
  fs.writeFileSync(path.join(r.dir, 'c.yml'), 'card: continuation\n');
  const res = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'card.js'), '--living', '5', 'c.yml'], { cwd: r.dir, env: r.env, encoding: 'utf8' });
  assert.equal(res.status, 2, res.stderr);
  assert.match(res.stderr, /HANDOFF\.md exists, so the living record is generated from it/);
});

test('only committed files count: an untracked folder trips nothing, even in the merge queue', (t) => {
  const r = scratchRepo('handoff-untracked-', { t });
  fs.writeFileSync(path.join(r.dir, 'a.txt'), 'x\n');
  r.git('add', '-A');
  r.git('commit', '-q', '-m', 'base');
  fs.mkdirSync(path.join(r.dir, 'handoffs.d', 'x'), { recursive: true });
  fs.writeFileSync(path.join(r.dir, 'handoffs.d', 'x', 'a.pdf'), 'x');
  assert.deepEqual(h.handoffProblems({ cwd: r.dir, env: { GITHUB_EVENT_NAME: 'merge_group' }, check: true, base: 'main' }), { errors: [], notices: [] });
});

test('handoffs.d/README.md, the contract on main, is not a handoff: the gate and the precheck pass it', (t) => {
  const r = scratchRepo('handoff-readme-', { t });
  fs.mkdirSync(path.join(r.dir, 'handoffs.d'), { recursive: true });
  fs.writeFileSync(path.join(r.dir, 'handoffs.d', 'README.md'), '# contract\n');
  r.git('add', '-A');
  r.git('commit', '-q', '-m', 'base');
  r.git('update-ref', 'refs/remotes/origin/main', 'main');
  assert.deepEqual(h.handoffProblems({ cwd: r.dir, env: { GITHUB_EVENT_NAME: 'merge_group' }, check: true, base: 'main' }), { errors: [], notices: [] });
  const pc = spawnSync('bash', [path.join(ROOT, 'tools', 'queue-precheck.sh'), '--no-fetch'], { cwd: r.dir, env: r.env, encoding: 'utf8' });
  assert.equal(pc.status, 0, pc.stdout + pc.stderr);
});

// ── The merge ask: queue:precheck refuses while the folder is committed ───────────────────────────

test('queue:precheck refuses the merge ask while handoffs.d/ is committed, and stays quiet for the Stop hook', (t) => {
  const r = branchRepo(t);
  const script = path.join(ROOT, 'tools', 'queue-precheck.sh');
  const run = (...a) => spawnSync('bash', [script, '--no-fetch', ...a], { cwd: r.dir, env: r.env, encoding: 'utf8' });
  r.git('update-ref', 'refs/remotes/origin/main', 'main');
  const refused = run();
  assert.equal(refused.status, 2, refused.stdout + refused.stderr);
  assert.match(refused.stdout, /still carries handoffs\.d\/.*npm run handoff -- close/);
  assert.notEqual(run('--json').status, 2);
  r.git('rm', '-r', '-q', 'handoffs.d');
  r.git('commit', '-q', '-m', 'handoff: close');
  assert.equal(run().status, 0);
});

test('queue:precheck refuses a branch that is behind but clean while it carries a folder', (t) => {
  const r = branchRepo(t);
  r.git('checkout', '-q', 'main');
  r.commit('b.txt', 'main moves\n', 'main: moves');
  r.git('checkout', '-q', 'feat/x');
  r.git('update-ref', 'refs/remotes/origin/main', 'main');
  const res = spawnSync('bash', [path.join(ROOT, 'tools', 'queue-precheck.sh'), '--no-fetch'], { cwd: r.dir, env: r.env, encoding: 'utf8' });
  assert.equal(res.status, 2, res.stdout);
  assert.match(res.stdout, /merges cleanly.*still carries handoffs\.d\//);
});

test('queue:precheck still reports a conflict first (#16) on a branch that carries a folder', (t) => {
  const r = branchRepo(t);
  r.commit('a.txt', 'branch\n', 'feat: edit');
  r.git('checkout', '-q', 'main');
  r.commit('a.txt', 'main\n', 'main: edit');
  r.git('checkout', '-q', 'feat/x');
  r.git('update-ref', 'refs/remotes/origin/main', 'main');
  const res = spawnSync('bash', [path.join(ROOT, 'tools', 'queue-precheck.sh'), '--no-fetch'], { cwd: r.dir, env: r.env, encoding: 'utf8' });
  assert.equal(res.status, 1, res.stdout);
  assert.match(res.stdout, /conflicts with origin\/main/);
});

// ── Desks: derived from handoffs, never duplicated ────────────────────────────────────────────────

test('deskConflict refuses a desk a working record holds or a live session carries', () => {
  const working = [{ desk: 'flaky', branch: 'desk/flaky', pr: 9, state: 'working' }];
  assert.equal(h.deskConflict({ lane: 'flaky', records: working }).ok, false);
  assert.equal(h.deskConflict({ lane: 'flaky', records: [{ ...working[0], state: 'handed off: rotate' }] }).ok, true);
  assert.equal(h.deskConflict({ lane: 'flaky', records: [], liveSessions: [{ id: 's1', tags: ['desk:flaky'] }] }).ok, false);
  assert.equal(h.deskConflict({ lane: 'flaky', records: [], liveSessions: [{ id: 's1', tags: ['desk:flaky'] }], self: 's1' }).ok, true);
  assert.equal(h.deskConflict({ lane: 'merge', records: working }).ok, true);
});

test('the create_session hook refuses a second desk and passes everything else', (t) => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'desk-guard-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const recs = path.join(dir, 'records.json');
  const hook = path.join(ROOT, '.claude', 'hooks', 'desk-guard.mjs');
  const call = (tags, records) => {
    fs.writeFileSync(recs, JSON.stringify(records));
    return spawnSync(process.execPath, [hook], { input: JSON.stringify({ tool_name: 'mcp__claude-code-remote__create_session', tool_input: { title: 't', tags } }), env: { ...process.env, CLAUDE_PROJECT_DIR: ROOT, DESK_GUARD_RECORDS: recs }, encoding: 'utf8' });
  };
  const held = [{ desk: 'flaky', branch: 'desk/flaky', pr: 9, state: 'working' }];
  const refused = call(['desk:flaky'], held);
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /desk:flaky is held: #9/);
  assert.equal(call(['desk:flaky'], [{ ...held[0], state: 'handed off: person' }]).status, 0);
  assert.equal(call(['line:x'], held).status, 0);
  assert.equal(call(['desk:merge'], held).status, 0);
  assert.equal(call(['Desk: Flaky'], held).status, 2, 'case and spaces do not slip past');
});

test('the hook: set_session_tags adding a desk tag, a taken-but-not-checkpointed desk, an archived holder, bad input', (t) => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'desk-guard2-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const recs = path.join(dir, 'records.json');
  const hook = path.join(ROOT, '.claude', 'hooks', 'desk-guard.mjs');
  const env = { ...process.env, CLAUDE_PROJECT_DIR: ROOT, DESK_GUARD_RECORDS: recs, DESK_GUARD_SESSIONS: dir };
  const call = (input, records) => {
    fs.writeFileSync(recs, JSON.stringify(records));
    return spawnSync(process.execPath, [hook], { input, env, encoding: 'utf8' });
  };
  const working = [{ desk: 'flaky', branch: 'desk/flaky', pr: 9, state: 'working', holder: 'session_dead' }];
  assert.equal(call(JSON.stringify({ tool_input: { session_ids: ['s'], add: ['desk:flaky'] } }), working).status, 2);
  const taken = [{ desk: 'flaky', branch: 'desk/flaky', pr: 9, state: 'handed off: person', handedOff: true, recordHead: 'abc1234', tip: 'def5678000' }];
  assert.equal(call(JSON.stringify({ tool_input: { tags: ['desk:flaky'] } }), taken).status, 2, 'the tip moved past the handoff: someone took it');
  assert.equal(call(JSON.stringify({ tool_input: { tags: ['desk:flaky'] } }), [{ ...taken[0], tip: 'abc1234999' }]).status, 0);
  fs.writeFileSync(path.join(dir, 'session_dead.json'), JSON.stringify({ ccr: { id: 'session_dead', session_status: 'SESSION_STATUS_ARCHIVED' } }));
  assert.equal(call(JSON.stringify({ tool_input: { tags: ['desk:flaky'] } }), working).status, 0, 'an archived holder frees the desk');
  assert.equal(call('not json', []).status, 2, 'unreadable input refuses');
});

// ── Restore, with the paging rule (#4084's fix) ───────────────────────────────────────────────────

const row = (id, status, extra = {}) => ({ id, session_status: status, ...extra });

test('paging: stop at the first all-archived page; a named session below it is read with get_session', () => {
  const pages = [{ data: [row('a', 'SESSION_STATUS_IDLE')], has_more: true, last_id: 'a' }, { data: [row('b', 'SESSION_STATUS_ARCHIVED')], has_more: true, last_id: 'b' }];
  const j = judgePages(pages, ['a', 'deep']);
  assert.equal(j.complete, false);
  assert.match(j.stopReason, /page 2 is all archived/);
  assert.deepEqual(j.need, ['get_session deep (an open handoff names it and no page showed it)']);
  const read = judgePages(pages, ['a', 'deep'], { deep: { ccr: row('deep', 'SESSION_STATUS_RUNNING') } });
  assert.equal(read.complete, true);
  assert.equal(read.sessions.get('deep').session_status, 'SESSION_STATUS_RUNNING');
});

test('paging: a page with more and nothing archived yet asks for the next page', () => {
  const j = judgePages([{ data: [row('a', 'SESSION_STATUS_IDLE')], has_more: true, last_id: 'a' }], []);
  assert.equal(j.complete, false);
  assert.match(j.need[0], /list_sessions after_id=a/);
  assert.equal(judgePages([{ data: [row('a', 'SESSION_STATUS_IDLE')], has_more: false }], []).complete, true);
});

function handoff(pr, rec, extra = {}) {
  return { pr, branch: `feat/b${pr}`, url: `https://github.com/Laticent/lattice/pull/${pr}`, brief: FIXTURE, record: { title: `🧊 T${pr}`, role: 'worker', desk: 'none', tags: ['line:x'], state: 'handed off: person', handedOff: true, reason: 'person', holder: `session_h${pr}`, baton: 'released', head: 'abc1234', ...rec }, tip: 'abc1234ffff', ...extra };
}

test('restore: one create_session per person handoff, by exact title, tags and branch, with the brief and a read-back', () => {
  const pages = judgePages([{ data: [row('session_h1', 'SESSION_STATUS_IDLE', { title: '🧊 T1' })], has_more: false }], ['session_h1']);
  const plan = h.restorePlan({ handoffs: [handoff(1, {})], pages });
  assert.equal(plan.create.length, 1);
  const c = plan.create[0];
  assert.equal(c.title, '🧊 T1');
  assert.deepEqual(c.tags, ['line:x']);
  assert.equal(c.source_revision, 'feat/b1');
  assert.match(c.prompt, /npm run baton -- take feat\/b1/);
  assert.match(c.prompt, /## Next steps, in order/);
  assert.match(c.prompt, /read back/);
});

test('restore: skips the command center, working records, other reasons, a running holder and a taken title; refuses on incomplete pages', () => {
  const pages = judgePages(
    [{ data: [row('session_h5', 'SESSION_STATUS_RUNNING'), row('session_other', 'SESSION_STATUS_IDLE', { title: '🧊 T6' })], has_more: false }],
    ['session_h5'],
  );
  const plan = h.restorePlan({
    handoffs: [
      handoff(2, { role: 'command-center' }),
      handoff(3, { state: 'working', handedOff: false, reason: null }),
      handoff(4, { state: 'handed off: usage', reason: 'usage' }),
      handoff(5, {}),
      handoff(6, {}),
    ],
    pages,
  });
  assert.equal(plan.create.length, 0, JSON.stringify(plan.create));
  for (const re of [/#2 .*command center/, /#3 .*state: working/, /#4 .*not person/, /#5 .*still running elsewhere/, /#6 .*already has this title/]) assert.ok(plan.skip.some((s) => re.test(s)), String(re));
  assert.equal(h.restorePlan({ handoffs: [handoff(4, { state: 'handed off: usage', reason: 'usage' })], pages, all: true }).create.length, 1, '--all takes any reason');
  const partial = h.restorePlan({ handoffs: [handoff(1, {})], pages: judgePages([{ data: [row('x', 'SESSION_STATUS_IDLE')], has_more: true, last_id: 'x' }], ['session_h1']) });
  assert.equal(partial.create.length, 0);
  assert.ok(partial.need.length >= 2);
});

test('restore: a handoff whose baton was taken again (or never released) is skipped', () => {
  const pages = judgePages([{ data: [], has_more: false }], []);
  const moved = h.restorePlan({ handoffs: [handoff(1, {}, { tip: '9638c4fffff' })], pages });
  assert.equal(moved.create.length, 0);
  assert.ok(moved.skip.some((x) => /taken again after the handoff \(released at abc1234, tip 9638c4f\)/.test(x)), moved.skip.join());
  assert.equal(h.restorePlan({ handoffs: [handoff(1, { baton: 'held' })], pages }).create.length, 0);
});

test('restore: a handed-off desk is refused while another live session carries its desk tag', () => {
  const pages = judgePages([{ data: [row('session_dup', 'SESSION_STATUS_IDLE', { tags: ['desk:flaky'] }), row('session_h7', 'SESSION_STATUS_IDLE')], has_more: false }], ['session_h7']);
  const plan = h.restorePlan({ handoffs: [handoff(7, { role: 'desk', desk: 'flaky' }, { branch: 'desk/flaky' })], pages });
  assert.equal(plan.create.length, 0);
  assert.ok(plan.skip.some((s) => /already has a live session \(session_dup\)/.test(s)));
});

test('restore: a person handoff from the other account needs no get_session read, and no other reason does either unless --all', () => {
  const pages = judgePages([{ data: [row('mine', 'SESSION_STATUS_IDLE')], has_more: false }], h.restoreReads(h.restoreCandidates([handoff(1, {})]).candidates));
  assert.equal(pages.complete, true, pages.need.join());
  assert.equal(h.restorePlan({ handoffs: [handoff(1, {})], pages }).create.length, 1);
  const usage = handoff(4, { state: 'handed off: usage', reason: 'usage' });
  assert.deepEqual(h.restoreReads(h.restoreCandidates([usage, handoff(1, {})]).candidates), [], 'without --all, nothing to read');
  assert.deepEqual(h.restoreReads(h.restoreCandidates([usage], true).candidates), ['session_h4']);
});

test('restore: a brief that cannot be read is a skip line, not a crash; --all never duplicates an idle session of this account', () => {
  const pages = judgePages([{ data: [row('session_h4', 'SESSION_STATUS_IDLE')], has_more: false }], []);
  const gone = h.restorePlan({ handoffs: [handoff(1, {})], pages, brief: () => { throw new Error('Not Found (HTTP 404)'); } });
  assert.equal(gone.create.length, 0);
  assert.ok(gone.skip.some((x) => /could not be read \(Not Found/.test(x)));
  const idle = h.restorePlan({ handoffs: [handoff(4, { state: 'handed off: usage', reason: 'usage' })], pages, all: true });
  assert.equal(idle.create.length, 0);
  assert.ok(idle.skip.some((x) => /still exists \(idle\)/.test(x)));
  assert.match(h.restorePlan({ handoffs: [handoff(1, {})], pages }).create[0].prompt, /run npm run checkpoint at once/);
});

test('the record carries claims, traps, owner answers and the other lists from HANDOFF.md', () => {
  const text = h.setMeta(FIXTURE, { claims: ['test:a.js#b'] }).replace('## Do not\n', '## Owner answers\n- "yes" (event e1)\n\n## Unverified\n- iPad: real device\n\n## Do not\n');
  const extra = h.recordExtra(parsed(text));
  assert.deepEqual(extra.claims, ['test:a.js#b']);
  assert.deepEqual(extra.answers, ['"yes" (event e1)']);
  assert.deepEqual(extra.unverified, ['iPad: real device']);
  assert.equal(extra.traps.length, 1);
  assert.deepEqual(extra.questions, ['Q1 Should restore also recreate usage handoffs?']);
  const body = relay.buildLivingBody({ cardText: 'x', card: h.recordCard(parsed(text)), extra, holder: 'K · session_x', since: 's', checkpoint: 'c', head: 'abc1234', lines: h.recordLines(parsed(text).meta, { url: 'u', blob: 'b', note: 'red test, fixing' }) });
  assert.deepEqual(relay.livingLists(body).CLAIMS, ['test:a.js#b']);
  assert.equal(h.parseRecord(body)['since last push'], 'red test, fixing');
});

test('init writes a desk handoff with its desk tag', (t) => {
  const r = scratchRepo('handoff-init-', { t });
  fs.writeFileSync(path.join(r.dir, 'a.txt'), 'x\n');
  r.git('add', '-A');
  r.git('commit', '-q', '-m', 'base');
  r.git('checkout', '-q', '-b', 'desk/flaky');
  assert.equal(h.run(['init', '--desk', 'flaky', '--title', '🧪 Flake desk', '--tags', 'area:tests'], { cwd: r.dir, env: r.env, out: () => {}, err: () => {} }), 0);
  const meta = parsed(fs.readFileSync(path.join(r.dir, 'handoffs.d', 'desk-flaky', 'HANDOFF.md'), 'utf8')).meta;
  assert.deepEqual(meta.tags, ['area:tests', 'desk:flaky']);
  assert.equal(meta.role, 'desk');
});

test('restore reads only sessions-N.json and session_<id>.json, so an empty plan.json beside them breaks nothing', (t) => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'restore-dir-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'sessions-1.json'), JSON.stringify({ ccr: { data: [row('a', 'SESSION_STATUS_IDLE')], has_more: false } }));
  fs.writeFileSync(path.join(dir, 'session_x.json'), JSON.stringify({ ccr: row('session_x', 'SESSION_STATUS_ARCHIVED') }));
  fs.writeFileSync(path.join(dir, 'plan.json'), '');
  const { pages, reads } = h.readSessionsDir(dir);
  assert.equal(pages.length, 1);
  assert.deepEqual(Object.keys(reads), ['session_x']);
});

test('slugFor drops claude/ and turns / into -', () => {
  assert.equal(h.slugFor('claude/presets-wave-1'), 'presets-wave-1');
  assert.equal(h.slugFor('feat/cabina-handoffs'), 'feat-cabina-handoffs');
});
