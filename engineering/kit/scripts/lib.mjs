// Shared helpers for the command-center scripts. Node 18+, no dependencies.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/** Run git in `cwd`; returns trimmed stdout. Throws with git's stderr on failure. */
export function git(args, cwd = process.cwd(), { allowFail = false } = {}) {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch (err) {
    if (allowFail) return null;
    throw new Error(`git ${args.join(' ')}: ${(err.stderr || err.message).toString().trim()}`);
  }
}

/** The repository root containing `cwd`. */
export const repoRoot = (cwd = process.cwd()) => git(['rev-parse', '--show-toplevel'], cwd);

/** `.agentic/project.json`, or null when the project has none. */
export function readProject(root) {
  const file = path.join(root, '.agentic', 'project.json');
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** A glob (`**`, `*`, `?`) as an anchored RegExp over forward-slash paths. */
export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      const slash = glob[i + 2] === '/';
      re += slash ? '(?:.*/)?' : '.*';
      i += slash ? 2 : 1;
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  // A pattern with no slash matches the file name anywhere, the way most ignore files read it.
  return new RegExp(glob.includes('/') ? `^${re}$` : `(^|/)${re}$`);
}

export const matchesAny = (file, globs = []) => globs.some((g) => globToRegExp(g).test(file));

/** Parse `--key value` and `--flag` arguments after positional ones. */
export function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) out._.push(a);
    else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) out[a.slice(2)] = argv[++i];
    else out[a.slice(2)] = true;
  }
  return out;
}

/** Files changed between the merge base with `base` and HEAD, plus uncommitted changes. */
export function changedFiles(root, base) {
  const committed = git(['diff', '--name-only', `${base}...HEAD`], root, { allowFail: true });
  if (committed === null) throw new Error(`cannot diff against ${base}: fetch it first (git fetch origin)`);
  const working = git(['diff', '--name-only', 'HEAD'], root);
  const untracked = git(['ls-files', '--others', '--exclude-standard'], root);
  return [...new Set([...committed.split('\n'), ...working.split('\n'), ...untracked.split('\n')].filter(Boolean))].sort();
}

/** The base ref to compare against: --base, else origin/<project.baseBranch>, else origin/main. */
export const baseRef = (args, project) => args.base || `origin/${project?.baseBranch || 'main'}`;
