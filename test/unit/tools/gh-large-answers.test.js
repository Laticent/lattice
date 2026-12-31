/**
 * A GitHub answer past Node's default 1 MB child-process buffer. `gh api pulls?state=open` reached 1.39 MB with 53 open
 * PRs, and the Dependabot armer died with "spawnSync gh ENOBUFS" on every run from 2026-12-30 14:28 UTC.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const BIG = 'x'.repeat(2 * 1024 * 1024);

/** Run node with a stub `gh` first on PATH: it answers the first `answers` key its endpoint contains, and logs each call. */
function withGh(t, answers, args) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-large-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'answers.json'), JSON.stringify(answers));
  fs.writeFileSync(
    path.join(dir, 'gh'),
    `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(path.join(dir, 'calls'))}, JSON.stringify(args) + '\\n');
const hit = JSON.parse(fs.readFileSync(${JSON.stringify(path.join(dir, 'answers.json'))}, 'utf8')).find(([part]) => args.join(' ').includes(part));
if (!hit) { console.error('no answer for ' + args.join(' ')); process.exit(1); }
process.stdout.write(typeof hit[1] === 'string' ? hit[1] : JSON.stringify(hit[1]));
`,
    { mode: 0o755 },
  );
  const r = spawnSync(process.execPath, args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, PATH: `${dir}${path.delimiter}${process.env.PATH}`, GITHUB_STEP_SUMMARY: '' },
  });
  const calls = fs.readFileSync(path.join(dir, 'calls'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  return { ...r, calls };
}

const MESSAGE = 'build(deps): bump x\n\nupdated-dependencies:\n- dependency-name: x\n  update-type: version-update:semver-patch\n  dependency-group: patch\n...\n';
const pull = { number: 7, title: 'bump x from 1.0.0 to 1.0.1', html_url: 'https://github.com/o/r/pull/7', draft: false, user: { login: 'dependabot[bot]' }, labels: [], head: { sha: 'abc' }, auto_merge: null };

test('the Dependabot armer reads a list of open PRs larger than 1 MB, and asks GitHub only for the fields it uses', (t) => {
  const r = withGh(
    t,
    [
      ['check-runs', [{ status: 'completed', conclusion: 'success' }]],
      ['commits/abc', { message: MESSAGE, committedAt: '2026-12-30T00:00:00Z' }],
      ['issues/7/comments', [BIG]],
      ['pulls?state=open', [{ ...pull, title: BIG, user: { login: 'someone' } }, pull]],
    ],
    ['tools/dependabot-arm.mjs', '--dry-run', '--repo', 'o/r'],
  );
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^would arm {6}#7 bump x from 1\.0\.0 to 1\.0\.1: x \(patch\)$/m);
  assert.equal(r.calls.length, 4);
  for (const c of r.calls) assert.ok(c.includes('--jq'), `gh ${c.join(' ')} asks for every field`);
});

test('the merge gate reads a page of PR comments larger than 1 MB', (t) => {
  const r = withGh(
    t,
    [
      ['issues/7/comments', [{ body: BIG, author: 'a' }]],
      ['pulls/7/files', [{ filename: 'a.md' }]],
      ['.changed_files', '1'],
      ['.head.sha', 'User\tabc\tsomeone'],
    ],
    ['--input-type=module', '-e', "const { githubNewestCard } = await import('./tools/cabina/adapters/github.mjs'); const c = githubNewestCard('o/r', 7); console.log(c.head, c.comments[0].body.length, c.filesIncomplete);"],
  );
  assert.equal(r.stdout.trim(), `abc ${BIG.length} false`, r.stderr);
});
