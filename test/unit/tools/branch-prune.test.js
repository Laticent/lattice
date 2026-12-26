/* biome-ignore-all lint/suspicious/noTemplateCurlyInString: the workflow fixtures ARE shell and Actions source text */
/**
 * Unit: tools/branch-prune.mjs, the weekly branch prune (owner, 2026-12-18). The never-prune scan runs on the
 * real workflows; the git checks run on throwaway repos in a temp dir; GitHub is a stub. No network.
 */
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const YAML = require('yaml');

const ROOT = path.join(__dirname, '..', '..', '..');
let p;
before(async () => {
  p = await import(path.join(ROOT, 'tools', 'branch-prune.mjs'));
});

// ---------------------------------------------------------------------------------------------------
// The never-prune scan

/** Every `git … push` command line in the workflows, found WITHOUT the scan's parser (a second reader). */
function rawPushLines() {
  const dirs = [path.join(ROOT, '.github', 'workflows')];
  const acts = path.join(ROOT, '.github', 'actions');
  const files = [
    ...fs.readdirSync(dirs[0]).filter((f) => /\.ya?ml$/.test(f)).map((f) => path.join(dirs[0], f)),
    ...fs.readdirSync(acts).map((d) => path.join(acts, d, 'action.yml')).filter((f) => fs.existsSync(f)),
  ];
  const hits = [];
  for (const f of files) {
    for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
      if (/^\s*#/.test(line) || /^\s*(echo|printf)\b/.test(line)) continue;
      if (/\bgit\b.*\bpush\b/.test(line)) hits.push(`${path.basename(f)}: ${line.trim()}`);
    }
  }
  return hits;
}

test('the scan resolves every branch a workflow pushes, and misses no push', async () => {
  const scan = await p.scanRepoWorkflows(ROOT);
  assert.deepEqual(scan.unresolved, [], 'a workflow pushes a branch the scan cannot name: add it to DYNAMIC_TARGETS or make it literal');
  const raw = rawPushLines();
  assert.equal(scan.pushes, raw.length, `the scan saw ${scan.pushes} pushes, a plain grep ${raw.length}:\n${raw.join('\n')}`);
  const globs = new Set(scan.globs.map((g) => g.glob));
  // Anti-vacuity on branches that live as long as their workflows. `dist-kits` and `ci-drift-images` are
  // not listed: #4337 and #4339 stop writing them, and the scan then lets the sweep list them.
  for (const b of ['chore/golden-bless', 'chore/backlog-sync', 'ci/preview-e2e-screenshots', 'release/*']) {
    assert.ok(globs.has(b), `${b} is written by a workflow and must be never-prune`);
  }
});

test('the scan fails on a push it cannot name, and catches a new literal one (the failing arm)', () => {
  const wf = (run, env = {}) => ({ name: 'x.yml', text: YAML.stringify({ jobs: { j: { env, steps: [{ run }] } } }) });
  const scan = p.scanWorkflows(
    [
      wf('git push origin "$UNKNOWN"'),
      wf('git push origin'),
      wf('git push -q --force origin HEAD:refs/heads/new-artifacts'),
      wf('B=fresh-branch\ngit -C "$T" push origin "HEAD:$B" && echo done'),
      wf('git push "https://x-access-token:${GH_TOKEN}@github.com/${REPO}.git" \\\n  "HEAD:refs/heads/${NAME}"', { NAME: 'chore/named' }),
      wf('git push origin HEAD:main'),
      wf('git push origin "HEAD:${{ github.head_ref }}"'),
      { name: 'y.yml', text: YAML.stringify({ jobs: { j: { steps: [{ uses: 'actions/checkout@v4', with: { ref: 'read-only-branch' } }] } } }) },
      { name: 'w.yml', text: YAML.stringify({ jobs: { j: { steps: [{ uses: 'actions/checkout@v4', with: { ref: '${{ inputs.ref }}' } }] } } }) },
      { name: 'actions/z', text: YAML.stringify({ runs: { using: 'composite', steps: [{ run: 'git push origin HEAD:refs/heads/from-action' }] } }) },
    ],
    YAML,
  );
  // A computed checkout ref reads the caller's choice: not a branch to keep, and not an error.
  assert.deepEqual(scan.unresolved.map((u) => u.target), ['$UNKNOWN', 'git push origin']);
  assert.deepEqual(scan.globs.map((g) => g.glob).sort(), ['chore/named', 'fresh-branch', 'from-action', 'new-artifacts', 'read-only-branch']);
  assert.equal(scan.pushes, 8);
});

test('neverReason: main, protected, the fixed list and the workflow branches', () => {
  const scan = { globs: [{ glob: 'dist-kits', where: 'publish-kits.yml::publish#5' }, { glob: 'release/*', where: 'release.yml::prepare#8' }] };
  const prot = new Set(['stable']);
  assert.match(p.neverReason('main', scan, prot), /never-prune/);
  assert.match(p.neverReason('gh-readonly-queue/main/pr-1', scan, prot), /gh-readonly-queue/);
  assert.equal(p.neverReason('keep/old-proof', scan, prot), null, 'no naming pattern protects a branch');
  assert.equal(p.neverReason('stable', scan, prot), 'protected');
  assert.match(p.neverReason('dist-kits', scan, prot), /publish-kits\.yml/);
  assert.match(p.neverReason('release/v2', scan, prot), /release\.yml/);
  assert.equal(p.neverReason('dist-kits-preflight', scan, prot), null);
  assert.equal(p.neverReason('keepsake', scan, prot), null);
});

// ---------------------------------------------------------------------------------------------------
// Classes, references and the issue

const facts = (o = {}) => ({ inMain: false, unique: [{ sha: 'u1', subject: 'feat: the newest' }, { sha: 'u0', subject: 'old' }], contentInMain: false, closedPr: null, sha: 'f'.repeat(40), refs: [], ...o });

test('classify: SAFE only when nothing would be lost; a reference outranks everything', () => {
  assert.equal(p.classify(facts({ inMain: true, unique: [] })).cls, p.SAFE);
  assert.equal(p.classify(facts({ unique: [] })).cls, p.SAFE);
  assert.equal(p.classify(facts({ contentInMain: true })).cls, p.SAFE);
  assert.match(p.classify(facts({ closedPr: { number: 9, headSha: 'f'.repeat(40) } })).why, /refs\/pull\/9\/head/);
  const u = p.classify(facts({ closedPr: { number: 9, headSha: 'e'.repeat(40) } }));
  assert.equal(u.cls, p.UNIQUE, 'a commit after the PR closed is unique work');
  assert.match(u.why, /2 unique commits, newest: "feat: the newest"/);
  assert.equal(p.classify(facts({ inMain: true, unique: [], refs: ['#12'] })).cls, p.REFERENCED);
});

test('namedIn: a whole branch name only, URLs and sentence ends included', () => {
  assert.ok(p.namedIn('see https://raw.githubusercontent.com/o/r/evidence/3883-renders/a.png', 'evidence/3883-renders'));
  assert.ok(p.namedIn('it lives on dist-kits.', 'dist-kits'));
  assert.ok(p.namedIn('`dist-kits`', 'dist-kits'));
  assert.ok(!p.namedIn('dist-kits-preflight', 'dist-kits'));
  assert.ok(!p.namedIn('xa-b', 'a-b'));
  assert.ok(!p.namedIn('a-bc', 'a-b'));
  assert.ok(!p.namedIn('dist-kits.yml', 'dist-kits'));
});

const row = (name, cls, sha = name.padEnd(40, '0').replace(/[^0-9a-f]/g, 'a')) => ({ name, sha, date: '2026-11-01T00:00:00Z', pr: null, cls, why: 'x' });

test('the issue round-trips: name, SHA and ticks; parse trusts nothing else', () => {
  const rows = [row('claude/a', p.SAFE), row('fix/b', p.UNIQUE), row('evidence/c', p.REFERENCED)];
  const body = p.renderIssue({ rows, never: [{ name: 'main', reason: 'protected' }], runUrl: 'RUN', now: new Date('2026-12-18') });
  assert.ok(body.startsWith(p.MARKER));
  assert.match(body, /\*\*3\*\* \(1 SAFE · 1 UNIQUE WORK · 1 REFERENCED\)/);
  assert.match(body, /gh api repos\/\{owner\}\/\{repo\}\/git\/refs -f ref=refs\/heads\/<name> -f sha=<sha>/);
  const ticked = body.replace('- [ ] `fix/b`', '- [x] `fix/b`');
  const parsed = p.parseIssue(ticked);
  assert.deepEqual(parsed.map((r) => [r.name, r.section, r.ticked]), [
    ['claude/a', p.SAFE, false],
    ['fix/b', p.UNIQUE, true],
    ['evidence/c', p.REFERENCED, false],
  ]);
  assert.equal(parsed[0].sha12, rows[0].sha.slice(0, 12));
  // The never-pruned list is not a candidate list.
  assert.ok(!parsed.some((r) => r.name === 'main'));
});

test('the issue body stays under the limit by deferring the newest rows, which are then not deletable', () => {
  const rows = Array.from({ length: 40 }, (_, i) => ({ ...row(`claude/b${String(i).padStart(2, '0')}`, p.SAFE), date: `2026-10-${String(i % 28 + 1).padStart(2, '0')}T00:00:00Z` }));
  const full = p.renderIssue({ rows, never: [], runUrl: 'RUN', now: new Date('2026-12-18') });
  const capped = p.renderIssue({ rows, never: [], runUrl: 'RUN', now: new Date('2026-12-18'), limit: Math.floor(full.length * 0.7) });
  assert.ok(capped.length <= full.length * 0.7);
  const listed = p.parseIssue(capped);
  assert.ok(listed.length > 0 && listed.length < 40);
  assert.match(capped, new RegExp(`${40 - listed.length} newer branches did not fit`));
  // The oldest stay listed.
  assert.ok(listed.some((r) => r.name === 'claude/b00'));
});

test('linksTo: a real link into the branch under any owner and repository name; a mention or a look-alike host is not', () => {
  // The repository's former names, built from parts so no file spells them: links written before the rename (#4223)
  // and before the move between owners (#1744) still protect their branches. The failing arm: a matcher keyed to the
  // current repository name drops every one of these.
  const former = ['l', 'at', 'tice'].join('');
  assert.ok(p.linksTo(`https://raw.githubusercontent.com/SlideWright/${former}/ci-drift-images/pr-1/a.png`, 'ci-drift-images'));
  assert.ok(p.linksTo(`https://github.com/Laticent/${former}/blob/fix/x/a.md`, 'fix/x'));
  assert.ok(p.linksTo(`(https://github.com/Laticent/${former}/tree/fix/x)`, 'fix/x'));
  assert.ok(p.linksTo(`https://github.com/Laticent/${former}/compare/main...fix/x`, 'fix/x'));
  assert.ok(p.linksTo('https://github.com/Laticent/feybon/tree/fix/x', 'fix/x'));
  assert.ok(p.linksTo('https://github.com/laticent/FEYBON/commits/fix/x', 'fix/x'), 'GitHub reads owner and repository without case');
  assert.ok(!p.linksTo(`https://chore-home-ceiling-3645.${former}-docs-5ji.pages.dev`, 'chore/home-ceiling-3645'));
  assert.ok(!p.linksTo('https://chore-home-ceiling-3645.feybon-docs.pages.dev', 'chore/home-ceiling-3645'));
  assert.ok(!p.linksTo('preview of `chore/home-ceiling-3645`', 'chore/home-ceiling-3645'));
  assert.ok(!p.linksTo('https://github.com/Laticent/feybon/tree/fix/xy', 'fix/x'));
});

test('inUse: an open PR holds its head and its base; a closed one holds nothing', () => {
  const pr = (state, head, base) => ({ state, head: { ref: head }, base: { ref: base } });
  assert.deepEqual([...p.inUse([pr('open', 'feat/b', 'feat/a'), pr('closed', 'old', 'main')])].sort(), ['feat/a', 'feat/b']);
});

test('planDelete: SAFE goes; others only when ticked; a moved, gone or newly unsafe branch stays', () => {
  const sha = (c) => c.repeat(40);
  const listed = [
    { name: 'safe', sha12: sha('a').slice(0, 12), section: p.SAFE, ticked: false },
    { name: 'uniq-ticked', sha12: sha('b').slice(0, 12), section: p.UNIQUE, ticked: true },
    { name: 'uniq', sha12: sha('c').slice(0, 12), section: p.UNIQUE, ticked: false },
    { name: 'moved', sha12: sha('d').slice(0, 12), section: p.SAFE, ticked: false },
    { name: 'gone', sha12: sha('e').slice(0, 12), section: p.SAFE, ticked: false },
    // Listed SAFE, now referenced: a SAFE row has no box, so it stays.
    { name: 'now-referenced', sha12: sha('f').slice(0, 12), section: p.SAFE, ticked: false },
  ];
  const fresh = new Map([
    ['safe', { sha: sha('a'), cls: p.SAFE }],
    ['uniq-ticked', { sha: sha('b'), cls: p.UNIQUE }],
    ['uniq', { sha: sha('c'), cls: p.UNIQUE }],
    ['moved', { sha: sha('9'), cls: p.SAFE }],
    ['now-referenced', { sha: sha('f'), cls: p.REFERENCED }],
  ]);
  const { del, keep } = p.planDelete(listed, fresh);
  assert.deepEqual(del.map((d) => d.name), ['safe', 'uniq-ticked']);
  assert.equal(del[0].sha, sha('a'), 'the delete uses the full SHA read now');
  assert.deepEqual(Object.fromEntries(keep.map((k) => [k.name, k.reason])), {
    uniq: 'UNIQUE WORK, box not ticked',
    moved: 'moved since it was listed (now 999999999999)',
    gone: 'no longer a candidate (gone, open PR, protected, never-prune or younger than the limit)',
    'now-referenced': 'REFERENCED, box not ticked',
  });
});

test('searchRefs: URL forms only (any owner), one name a query, drops the prune issue, fails toward keeping', () => {
  // The phrase is the branch name alone, so a link under any owner or former repository name is found; linksTo confirms.
  assert.deepEqual(p.urlForms('fix/x'), ['"fix/x"']);
  const calls = [];
  const api = (ep) => {
    // Hits are confirmed against the issue's text: #77 links into b3, #78 only mentions it, #79 is unreadable.
    if (ep === 'repos/o/r/issues/77') return { body: '![shot](https://raw.githubusercontent.com/old/r/b3/a.png)' };
    if (ep === 'repos/o/r/issues/78') return { body: 'Cloudflare preview of `b3`: https://b3.r-docs.pages.dev' };
    if (ep === 'repos/o/r/issues/79') throw new Error('HTTP 502');
    if (ep.startsWith('repos/')) return [];
    const q = decodeURIComponent(ep.split('q=')[1].split('&')[0]);
    calls.push(q);
    if (q.includes('boom')) throw new Error('HTTP 500');
    const hits = [];
    if (q.includes('"b3"') && q.includes('is:pull-request')) hits.push({ number: 77 }, { number: 78 });
    if (q.includes('"b4"') && q.includes('is:pull-request')) hits.push({ number: 79 });
    if (q.includes('"b3"')) hits.push({ number: 5 }); // the prune issue itself
    return { items: hits };
  };
  const names = ['b1', 'b2', 'b3', 'b4', 'b5'];
  const refs = p.searchRefs(names, { repo: 'o/r', api, exclude: new Set([5]), pause: 0 });
  assert.deepEqual([...refs.get('b3')], ['#77']);
  assert.deepEqual([...refs.get('b4')], ['#79'], 'an unreadable hit counts (fail toward keeping)');
  assert.deepEqual([...refs.get('b1')], []);
  assert.equal(calls.length, 5 * 2, 'one phrase a name, once per kind');
  // A long name splits into more queries, each under GitHub's 256-character limit (a 302-character query was
  // refused with HTTP 422 on 2026-12-18 and read as "search failed" for most branches).
  const terms = Array.from({ length: 6 }, (_, i) => `"feybon/form-${i}/bisect/ios-compose-pre-3281-and-a-long-tail"`);
  const long = p.searchQueries(terms);
  assert.ok(long.length >= 2 && long.every((q) => q.length <= 240 && q.split(' OR ').length <= 6));
  assert.equal(long.join(' OR ').split(' OR ').length, 6, 'no term is dropped');
  assert.ok(calls.every((q) => (q.match(/ OR /g) || []).length <= 5), 'GitHub allows at most 5 operators');
  const failed = p.searchRefs(['boom'], { repo: 'o/r', api, pause: 0 });
  assert.match([...failed.get('boom')][0], /^search failed \(HTTP 500\)/);
});

// ---------------------------------------------------------------------------------------------------
// Git: facts, the bundle round trip, the lease delete

// -c maintenance.auto=false: a fixture fetch must not leave a detached `git maintenance` writing into tmp
// while the test's finally removes it (the race the auto-maintenance test below pins in the tool).
const GIT_ENV = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const sh = (cwd, ...args) => execFileSync('git', ['-c', 'maintenance.auto=false', ...args], { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } }).trim();
const commit = (dir, file, text, msg) => {
  fs.writeFileSync(path.join(dir, file), text);
  sh(dir, 'add', file);
  sh(dir, 'commit', '-q', '-m', msg);
  return sh(dir, 'rev-parse', 'HEAD');
};

function fixture() {
  const tmp = fs.mkdtempSync(path.join(tmpdir(), 'branch-prune-test-'));
  const origin = path.join(tmp, 'origin.git');
  const work = path.join(tmp, 'work');
  sh(tmp, 'init', '-q', '--bare', '-b', 'main', origin);
  sh(tmp, 'init', '-q', '-b', 'main', work);
  sh(work, 'remote', 'add', 'origin', origin);
  commit(work, 'a.txt', 'one\n', 'base');
  const tips = {};
  // squashed: two commits whose sum lands on main as one squash commit.
  sh(work, 'checkout', '-q', '-b', 'squashed');
  commit(work, 'b.txt', 'b1\n', 'b 1');
  tips.squashed = commit(work, 'b.txt', 'b2\n', 'b 2');
  // picked: one commit cherry-picked onto main (patch-equivalent).
  sh(work, 'checkout', '-q', '-b', 'picked', 'main');
  tips.picked = commit(work, 'c.txt', 'c\n', 'c');
  // unique: work found nowhere else.
  sh(work, 'checkout', '-q', '-b', 'unique', 'main');
  tips.unique = commit(work, 'd.txt', 'd\n', 'unique work');
  // merged: an ancestor of main.
  sh(work, 'checkout', '-q', '-b', 'merged', 'main');
  tips.merged = commit(work, 'e.txt', 'e\n', 'e');
  sh(work, 'checkout', '-q', 'main');
  sh(work, 'merge', '-q', '--ff-only', 'merged');
  sh(work, 'merge', '-q', '--squash', 'squashed');
  sh(work, 'commit', '-q', '-m', 'squash of b');
  sh(work, 'cherry-pick', tips.picked);
  commit(work, 'a.txt', 'two\n', 'main moves on');
  sh(work, 'push', '-q', 'origin', 'main', 'squashed', 'picked', 'unique', 'merged');
  sh(work, 'fetch', '-q', 'origin');
  return { tmp, work, origin, tips };
}

test('gitFacts on real history: ancestor, patch-equivalent, squash-merged and unique', () => {
  const { tmp, work, tips } = fixture();
  try {
    const main = 'refs/remotes/origin/main';
    assert.equal(p.gitFacts(work, main, tips.merged).inMain, true);
    assert.deepEqual(p.gitFacts(work, main, tips.picked).unique, []);
    const sq = p.gitFacts(work, main, tips.squashed);
    assert.equal(sq.unique.length, 2, 'squash commits are not patch-equivalent one by one');
    assert.equal(sq.contentInMain, true, 'but every file they changed reads the same in main');
    // A path git would quote (non-ASCII) must still be compared, never read as "same as main".
    sh(work, 'checkout', '-q', '-b', 'accent', 'refs/remotes/origin/main');
    const accent = commit(work, 'café notes.md', 'x\n', 'add café notes');
    assert.equal(p.gitFacts(work, main, accent).contentInMain, false);
    sh(work, 'checkout', '-q', 'main');
    const u = p.gitFacts(work, main, tips.unique);
    assert.deepEqual(u.unique.map((c) => c.subject), ['unique work']);
    assert.equal(u.contentInMain, false);
    assert.equal(p.classify({ ...u, sha: tips.unique, closedPr: null, refs: [] }).cls, p.UNIQUE);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('bundleAndVerify: every branch restores from the bundle with its SHA; the temp refs are removed', () => {
  const { tmp, work, tips } = fixture();
  try {
    const items = ['squashed', 'picked', 'unique', 'merged'].map((name) => ({ name, sha: tips[name] }));
    const before = sh(work, 'for-each-ref', '--format=%(refname)');
    const b = p.bundleAndVerify(work, 'refs/remotes/origin/main', items, path.join(tmp, 'out'));
    assert.equal(b.restored, 3);
    assert.equal(b.inMain, 1, 'a tip already in main needs no bundle');
    assert.equal(sh(work, 'for-each-ref', '--format=%(refname)'), before);
    assert.equal(fs.readFileSync(b.manifest, 'utf8').trim().split('\n').length, 4);
    // Restore by hand, the way the docs say: a clone of main, then fetch the bundle.
    const again = path.join(tmp, 'again');
    sh(tmp, 'clone', '-q', '--bare', '--single-branch', '-b', 'main', path.join(tmp, 'origin.git'), again);
    sh(again, 'fetch', '-q', b.bundle, 'refs/heads/unique:refs/heads/unique');
    assert.equal(sh(again, 'rev-parse', 'refs/heads/unique'), tips.unique);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// Since git 2.47 every `git fetch` ends by spawning `git maintenance run --auto --detach`: a child that holds
// objects/maintenance.lock and keeps writing after the fetch returns, so removing the scratch clone raced it
// (ENOTEMPTY, merge queue 2026-12-18). Trace2 logs that spawn on any git version, so this fails without a race.
test('bundleAndVerify spawns no auto-maintenance child in the scratch clone it removes', () => {
  const { tmp, work, tips } = fixture();
  const trace = path.join(tmp, 'trace2.jsonl');
  const was = process.env.GIT_TRACE2_EVENT;
  try {
    process.env.GIT_TRACE2_EVENT = trace;
    const items = ['squashed', 'unique'].map((name) => ({ name, sha: tips[name] }));
    assert.equal(p.bundleAndVerify(work, 'refs/remotes/origin/main', items, path.join(tmp, 'out')).restored, 2);
    const events = fs.readFileSync(trace, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    assert.ok(events.some((e) => e.event === 'start' && e.argv.includes('fetch')), 'the trace saw the bundle fetch');
    const spawned = events.filter((e) => e.event === 'child_start' && e.argv.includes('maintenance')).map((e) => e.argv.join(' '));
    assert.deepEqual(spawned, []);
  } finally {
    if (was === undefined) delete process.env.GIT_TRACE2_EVENT;
    else process.env.GIT_TRACE2_EVENT = was;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('verifyBundle fails on a bundle that lacks history main does not have (the failing arm)', () => {
  const { tmp, work, tips } = fixture();
  try {
    sh(work, 'checkout', '-q', '-b', 'two', tips.unique);
    const top = commit(work, 'd.txt', 'd2\n', 'second');
    sh(work, 'checkout', '-q', 'main');
    const bad = path.join(tmp, 'bad.bundle');
    sh(work, 'bundle', 'create', '-q', bad, 'refs/heads/two', '--not', 'refs/heads/two~1');
    assert.throws(() => p.verifyBundle(work, bad, [{ name: 'two', sha: top }], path.join(tmp, 'v1.git')), /prerequisite|restore/);
    const good = path.join(tmp, 'good.bundle');
    sh(work, 'bundle', 'create', '-q', good, 'refs/heads/two', '--not', 'refs/remotes/origin/main');
    p.verifyBundle(work, good, [{ name: 'two', sha: top }], path.join(tmp, 'v2.git'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('leaseDelete: deletes at the listed SHA, refuses a branch that moved, and a dry run deletes nothing', () => {
  const { tmp, work, origin, tips } = fixture();
  try {
    const heads = () => sh(origin, 'for-each-ref', '--format=%(refname:lstrip=2)', 'refs/heads').split('\n');
    const dry = p.leaseDelete(work, [{ name: 'picked', sha: tips.picked }], { dryRun: true });
    assert.deepEqual(dry.deleted.map((d) => d.name), ['picked']);
    assert.ok(heads().includes('picked'));
    // Someone pushes to `unique` after it was listed.
    const other = path.join(tmp, 'other');
    sh(tmp, 'clone', '-q', origin, other);
    sh(other, 'checkout', '-q', 'unique');
    commit(other, 'd.txt', 'more\n', 'more');
    sh(other, 'push', '-q', 'origin', 'unique');
    const r = p.leaseDelete(work, [{ name: 'picked', sha: tips.picked }, { name: 'unique', sha: tips.unique }], { dryRun: false });
    assert.deepEqual(r.deleted.map((d) => d.name), ['picked']);
    assert.deepEqual(r.failed.map((f) => f.name), ['unique']);
    assert.match(r.failed[0].reason, /stale info|rejected/);
    assert.ok(!heads().includes('picked'));
    assert.ok(heads().includes('unique'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------------------------------
// The workflow

test('the workflow: least privilege, pinned actions, a label-only delete by a writer, bundle before delete', () => {
  const text = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'branch-prune.yml'), 'utf8');
  const wf = YAML.parse(text);
  assert.deepEqual(wf.permissions, { contents: 'write', issues: 'write' });
  assert.deepEqual(wf.on.issues, { types: ['labeled'] });
  for (const m of text.matchAll(/uses:\s*(\S+)/g)) assert.match(m[1], /@[0-9a-f]{40}$/, `${m[1]} is not pinned by SHA`);
  assert.match(wf.jobs.list.if, /github\.event_name != 'issues'/);
  const del = wf.jobs.delete;
  assert.match(del.if, /github\.event\.label\.name == 'branch:delete'/);
  assert.match(del.if, /github\.event\.issue\.user\.login == 'github-actions\[bot\]'/);
  const names = del.steps.map((s) => s.name || s.uses);
  assert.match(names[0], /write access/, 'the permission check runs first');
  assert.match(del.steps[0].run, /admin\|write\)/);
  const up = del.steps.findIndex((s) => String(s.uses).startsWith('actions/upload-artifact'));
  const push = del.steps.findIndex((s) => /branch-prune\.mjs push/.test(s.run || ''));
  assert.ok(up > 0 && push > up, 'the bundle is uploaded before anything is deleted');
  assert.equal(del.steps[up].with['retention-days'], 90);
  assert.equal(del.steps[up].with['if-no-files-found'], 'error');
  assert.equal(wf.jobs.list.concurrency.group, del.concurrency.group);
  // The label exists in the taxonomy.
  const labels = JSON.parse(fs.readFileSync(path.join(ROOT, '.github', 'labels.json'), 'utf8'));
  assert.ok(labels.some((l) => l.name === p.LABEL));
});
