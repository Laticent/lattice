/**
 * A throwaway git repo for a test, which can never reach the real one.
 *
 * A test that builds a repo with `git init` / `git add -A` / `git config` runs git with whatever
 * environment it inherited. A git hook, `git rebase --exec` and a linked worktree's hooks export
 * `GIT_DIR` and `GIT_WORK_TREE` (absolute paths) to everything they run, so a scratch command
 * lands on the REAL repo: `git add -A` stages its working tree, `git commit` commits to its
 * branch, and `git config` rewrites its `.git/config`. Measured 2026-12-04 against a dirty
 * throwaway repo, with main's copies of the tests: three suites staged its uncommitted work, four
 * made commits on it, and four wrote `user.*`, `color.ui` or `core.autocrlf` into its config. Of
 * the 16 test files that build scratch repos, 8 had no guard and 8 pasted their own `GIT_*` strip.
 *
 * Requiring this file does two things for the whole test process, because a tool the test calls
 * in-process (`checkKeyShapedLiterals`, `release.prepare`) runs git with `process.env`:
 *
 * - drops the repo-locating variables (`REPO_LOCATORS`), so git finds a repo from its cwd alone;
 * - adds the OS temp folder to `GIT_CEILING_DIRECTORIES`, so a git command in a temp folder whose
 *   `git init` failed says "not a git repository" instead of finding a repo further up. A real
 *   checkout outside the temp folder is not affected.
 *
 * Then:
 *
 * - `scratchRepo()` makes the folder with `mkdtemp` under the temp folder, refuses one inside this
 *   checkout, and after `git init` checks that git resolves the repo to that very folder. Its
 *   `git()` and `run()` always pass the folder as `cwd` and `scratchEnv()`.
 * - `scratchEnv()` is the environment for a CHILD process (a hook, a CLI) that runs git in a
 *   scratch repo: every `GIT_*` dropped, including the sandbox's `GIT_CONFIG_*` URL rewrites, and
 *   no global or system git config, so a signing key or hook path there cannot change a test.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const REPO = fs.realpathSync(path.resolve(__dirname, '..', '..'));
/** The OS temp folder, resolved (macOS `/var` → `/private/var`), so paths git prints compare equal. */
const TMP = fs.realpathSync(os.tmpdir());

/** The variables that tell git which repo, index or work tree to use, whatever its cwd. */
const REPO_LOCATORS = [
  'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_PREFIX', 'GIT_COMMON_DIR',
  'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_NAMESPACE',
];

function ceiling(current) {
  const dirs = (current || '').split(path.delimiter).filter(Boolean);
  return dirs.includes(TMP) ? dirs.join(path.delimiter) : [...dirs, TMP].join(path.delimiter);
}

for (const k of REPO_LOCATORS) delete process.env[k];
process.env.GIT_CEILING_DIRECTORIES = ceiling(process.env.GIT_CEILING_DIRECTORIES);

// Every folder scratchRepo() makes is removed when the test process exits, so a caller that
// passes no `t` (a describe-level repo, a folder helper) leaves nothing behind in the temp folder.
const made = new Set();
process.on('exit', () => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

const inside = (child, parent) => {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};

/** The environment for a child process working in a scratch repo: `base` with every `GIT_*` dropped. */
function scratchEnv(extra = {}, base = process.env) {
  const env = {};
  for (const [k, v] of Object.entries(base)) if (!k.startsWith('GIT_')) env[k] = v;
  env.GIT_CEILING_DIRECTORIES = TMP;
  env.GIT_CONFIG_NOSYSTEM = '1';
  env.GIT_CONFIG_GLOBAL = os.devNull;
  return { ...env, ...extra };
}

/**
 * For a test file that runs git ONLY in scratch repos: apply `scratchEnv()` to the whole process, so
 * the tools it calls in-process see no `GIT_*` from a hook (author, editor, `GIT_CONFIG_PARAMETERS`)
 * and no global config (a signing key, a hook path). Never in a file that also reads the real checkout.
 */
function isolateProcess() {
  const env = scratchEnv();
  for (const k of Object.keys(process.env)) if (k.startsWith('GIT_')) delete process.env[k];
  Object.assign(process.env, env);
}

/** `dir`, resolved; throws unless it is a folder under the temp folder and outside this checkout. */
function assertScratch(dir) {
  const real = fs.realpathSync(dir);
  if (inside(real, REPO)) throw new Error(`scratch-git: ${real} is inside the real checkout ${REPO}`);
  if (real === TMP || !inside(real, TMP)) throw new Error(`scratch-git: ${real} is not a folder under ${TMP}`);
  return real;
}

/**
 * A fresh repo under the temp folder.
 *
 * @param {string} prefix  mkdtemp prefix, e.g. 'done-check-'
 * @param {object} [o]
 * @param {{ after: (fn: () => void) => void }} [o.t]  a test context (or anything with `after`): removes the folder
 * @param {boolean} [o.init=true]  run `git init`; false leaves an empty folder (to clone or init into)
 * @param {boolean} [o.bare=false]
 * @param {string|null} [o.branch='main']  the initial branch; null keeps git's default
 * @param {boolean} [o.identity=true]  set a local user.name and user.email, so commits work
 * @param {object} [o.env]  extra variables for every call (GIT_AUTHOR_DATE, …)
 */
function scratchRepo(prefix = 'scratch-git-', { t, init = true, bare = false, branch = 'main', identity = true, env: extra = {} } = {}) {
  const dir = assertScratch(fs.mkdtempSync(path.join(TMP, prefix)));
  const env = scratchEnv(extra);
  made.add(dir);
  const rm = () => fs.rmSync(dir, { recursive: true, force: true });
  if (t) t.after(rm);
  const opts = { cwd: dir, env, encoding: 'utf8' };
  /** Run git in the repo; returns trimmed stdout, throws with git's stderr on a non-zero exit. */
  const git = (...args) => execFileSync('git', args, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  /** Run git in the repo; returns the spawnSync result, for a test that asserts on a failure. */
  const run = (...args) => spawnSync('git', args, opts);
  if (init) {
    git('init', '-q', ...(bare ? ['--bare'] : []), ...(branch ? ['-b', branch] : []));
    const found = fs.realpathSync(path.resolve(dir, git('rev-parse', '--git-dir')));
    const want = bare ? dir : path.join(dir, '.git');
    if (found !== want) throw new Error(`scratch-git: git resolved ${dir} to ${found}, not ${want}`);
    if (identity && !bare) {
      git('config', 'user.name', 'scratch');
      git('config', 'user.email', 'scratch@example.invalid');
    }
  }
  return { dir, env, git, run, rm };
}

module.exports = { scratchRepo, scratchEnv, isolateProcess, assertScratch, REPO_LOCATORS, REPO, TMP };
