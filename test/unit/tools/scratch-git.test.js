/**
 * test/helpers/scratch-git.js: a test's throwaway repo never reaches another repo, even when the
 * test runs under a git hook that exports GIT_DIR and GIT_WORK_TREE.
 *
 * Each case runs a child Node process with GIT_DIR and GIT_WORK_TREE aimed at a "victim" repo that
 * has uncommitted work, the way a hook in a linked worktree (or `git rebase --exec`) hands them
 * down. The control arm builds a scratch repo the old way, with `mkdtemp` + `git init` +
 * `git add -A`, and shows the hazard is real: the victim's whole working tree is staged and its
 * config rewritten. The helper arm does the same work through `scratchRepo()` and leaves the
 * victim's index and config byte for byte.
 */
const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { scratchRepo, scratchEnv, assertScratch, REPO, TMP } = require('../../helpers/scratch-git.js');

const HELPER = path.join(__dirname, '..', '..', 'helpers', 'scratch-git.js');

/** A repo with one commit, one modified file and one untracked file, nothing staged. */
function victim(t) {
  const v = scratchRepo('scratch-git-victim-', { t });
  fs.writeFileSync(path.join(v.dir, 'a.txt'), 'one\n');
  v.git('add', '-A');
  v.git('commit', '-q', '-m', 'base');
  fs.writeFileSync(path.join(v.dir, 'a.txt'), 'two\n');
  fs.writeFileSync(path.join(v.dir, 'ours.txt'), 'uncommitted work\n');
  const state = () => ({
    staged: v.git('diff', '--cached', '--name-only'),
    index: fs.readFileSync(path.join(v.dir, '.git', 'index')).toString('base64'),
    config: fs.readFileSync(path.join(v.dir, '.git', 'config'), 'utf8'),
  });
  return { ...v, state };
}

/** Run `body` in a child Node process whose environment points git at the victim. */
function underHook(v, body) {
  const env = { ...process.env, GIT_DIR: path.join(v.dir, '.git'), GIT_WORK_TREE: v.dir };
  const script = `const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');\n` +
    `const { execFileSync } = require('node:child_process');\n${body}`;
  const r = spawnSync(process.execPath, ['-e', script], { env, encoding: 'utf8' });
  return r;
}

describe('scratch-git under an inherited GIT_DIR and GIT_WORK_TREE', () => {
  test('control arm: mkdtemp + git init + git add -A stages the victim and rewrites its config', (t) => {
    const v = victim(t);
    const before = v.state();
    assert.equal(before.staged, '', 'nothing staged to start with');
    underHook(v, `
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scratch-git-old-'));
      try {
        execFileSync('git', ['init', '-q'], { cwd: dir, stdio: 'ignore' });
        execFileSync('git', ['config', 'user.name', 'leaked'], { cwd: dir });
        execFileSync('git', ['add', '-A'], { cwd: dir });
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    `);
    const after = v.state();
    assert.equal(after.staged, 'a.txt\nours.txt', 'the old way staged the victim\'s own work');
    assert.match(after.config, /name = leaked/, 'and wrote the victim\'s config');
  });

  test('helper arm: scratchRepo() does the same work and leaves the victim byte for byte', (t) => {
    const v = victim(t);
    const before = v.state();
    const r = underHook(v, `
      const { scratchRepo } = require(${JSON.stringify(HELPER)});
      const s = scratchRepo('scratch-git-new-');
      try {
        s.git('config', 'user.name', 'leaked');
        fs.writeFileSync(path.join(s.dir, 'x.txt'), 'x');
        s.git('add', '-A');
        s.git('commit', '-q', '-m', 'x');
        // A tool called in-process runs git with process.env: the helper scrubbed it on require.
        execFileSync('git', ['add', '-A'], { cwd: s.dir });
        process.stdout.write(s.git('rev-parse', '--show-toplevel'));
      } finally { s.rm(); }
    `);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, new RegExp(`^${TMP.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/scratch-git-new-`), 'git reports the scratch folder itself');
    assert.deepEqual(v.state(), before);
  });
});

describe('scratch-git guards', () => {
  test('a folder inside the checkout, or the temp folder itself, is refused', () => {
    assert.throws(() => assertScratch(REPO), /inside the real checkout/);
    assert.throws(() => assertScratch(path.join(REPO, 'test')), /inside the real checkout/);
    assert.throws(() => assertScratch(TMP), /not a folder under/);
  });

  test('scratchEnv() drops every GIT_ variable and caps the upward search at the temp folder', () => {
    const env = scratchEnv({ GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z' }, { PATH: '/bin', GIT_DIR: '/x', GIT_INDEX_FILE: '/y', GIT_CONFIG_COUNT: '1' });
    assert.deepEqual(Object.keys(env).filter((k) => k.startsWith('GIT_')).sort(), ['GIT_AUTHOR_DATE', 'GIT_CEILING_DIRECTORIES', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM']);
    assert.equal(env.GIT_CEILING_DIRECTORIES, TMP);
  });

  test('every folder scratchRepo() made is gone when the test process exits', () => {
    const r = spawnSync(process.execPath, ['-e', `
      const { scratchRepo } = require(${JSON.stringify(HELPER)});
      process.stdout.write(JSON.stringify([scratchRepo('scratch-git-exit-').dir, scratchRepo('scratch-git-exit-', { init: false }).dir]));
    `], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const dirs = JSON.parse(r.stdout);
    assert.equal(dirs.length, 2);
    for (const d of dirs) assert.equal(fs.existsSync(d), false, d);
  });

  test('isolateProcess() leaves no hook variable and no global config in process.env', () => {
    const r = spawnSync(process.execPath, ['-e', `
      const { isolateProcess } = require(${JSON.stringify(HELPER)});
      isolateProcess();
      process.stdout.write(JSON.stringify(Object.keys(process.env).filter((k) => k.startsWith('GIT_')).sort()));
    `], { env: { ...process.env, GIT_AUTHOR_NAME: 'hook', GIT_CONFIG_PARAMETERS: "'core.bare=true'", GIT_EDITOR: ':' }, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout), ['GIT_CEILING_DIRECTORIES', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM']);
  });

  test('the temp folder caps git\'s upward search, even when a repo sits above it', (t) => {
    // TMPDIR inside another repo: without the cap, a scratch folder whose `git init` failed would
    // find that repo and act on it.
    const outer = scratchRepo('scratch-git-outer-', { t });
    const tmp = path.join(outer.dir, 'tmp');
    fs.mkdirSync(tmp);
    const r = spawnSync(process.execPath, ['-e', `
      const path = require('node:path');
      const { execFileSync, spawnSync } = require('node:child_process');
      const { scratchRepo, TMP } = require(${JSON.stringify(HELPER)});
      const s = scratchRepo('plain-', { init: false });
      const viaHelper = s.run('rev-parse', '--git-dir');
      const inProcess = spawnSync('git', ['rev-parse', '--git-dir'], { cwd: s.dir, encoding: 'utf8' });
      process.stdout.write(JSON.stringify({
        tmp: TMP,
        capped: process.env.GIT_CEILING_DIRECTORIES.split(path.delimiter).includes(TMP),
        viaHelper: viaHelper.status, inProcess: inProcess.status, stderr: inProcess.stderr,
      }));
    `], { env: { ...process.env, TMPDIR: tmp }, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    assert.equal(out.tmp, fs.realpathSync(tmp), 'the child\'s temp folder sits inside the outer repo');
    assert.ok(out.capped, 'GIT_CEILING_DIRECTORIES names the temp folder');
    assert.notEqual(out.viaHelper, 0, 'scratchRepo().run() does not find the outer repo');
    assert.notEqual(out.inProcess, 0, 'neither does a tool running git with process.env');
    assert.match(out.stderr, /not a git repository/);
  });
});
