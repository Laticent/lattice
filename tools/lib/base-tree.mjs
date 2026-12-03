// A renderable copy of another commit's tree, for a SAME-MACHINE comparison.
//
// Two renders on one machine are byte-identical; a golden blessed on another machine is not,
// because Skia rasterizes the PDF's photo layer through CPU-dispatched code paths
// (engineering/pipeline.md §4a). So the honest way to ask "did the source change?" is to
// render the other commit HERE and compare render with render. tools/golden-diff.mjs does
// that against a PR's base; tools/regression-gate.mjs `--control` does it against the commit
// that last blessed each drifting golden. Both build the tree with this function.
//
// It is an export of the commit WITHOUT its PDFs, not a worktree. The render reads none of
// them, so a second copy of every PDF (151 MB of the tree's 237 MB) buys nothing, and in CI's
// blobless clone a worktree would also fetch every PDF that differs. Nothing the render runs
// calls git, so plain files are enough. The tree reuses this checkout's node_modules:
// rendering needs the commit's own lib/ and dist/, not its own dependency install. With
// ownWorkspaces (below) it keeps its own @laticent/* workspace packages too.
// Measured 2026-11-27 in the 4-core sandbox: about 50 s to export and build.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { renderBuildSteps, staleSteps } from './regress-control.mjs';

const { linkOwnWorkspaces } = createRequire(import.meta.url)('./workspace-links.js');

// OWN WORKSPACES (opt-in, `ownWorkspaces: true`; `regress --control` uses it, golden-diff does not).
// The borrowed node_modules links each @laticent/* workspace package back to THIS checkout, so a
// tree that borrows it renders this checkout's workspace code and its prebuilt, gitignored dist/,
// not the commit's (the third review of #3589). With ownWorkspaces the tree gets a real
// node_modules folder instead, laid out as tools/render-identity.mjs lays out its reference tree:
// every third-party entry of this checkout's node_modules is linked in, and the commit's own
// workspaces are linked under the names ITS package.json files declare (tools/lib/workspace-links.js,
// shared with render-identity and squadra's reference tree, which also refuses a glob or unscoped
// workspace). docs/node_modules is linked too, since workspace code under docs/src/lib resolves
// through it first. An old commit whose workspace a later rename removed finds its own package.
export function linkTreeModules(repoRoot, dir) {
  const borrowed = join(repoRoot, 'node_modules');
  const own = join(dir, 'node_modules');
  mkdirSync(join(own, '@laticent'), { recursive: true });
  for (const entry of readdirSync(borrowed)) {
    if (entry !== '@laticent') symlinkSync(join(borrowed, entry), join(own, entry));
  }
  const linked = linkOwnWorkspaces(dir);
  const docsModules = join(repoRoot, 'docs', 'node_modules');
  if (existsSync(docsModules) && existsSync(join(dir, 'docs'))) symlinkSync(docsModules, join(dir, 'docs', 'node_modules'), 'dir');
  return linked;
}

// Returns { root } once built, or { error } if it could not be. Never throws.
export function buildBaseTree({ repoRoot, ref, dir, ownWorkspaces = false, install = false }) {
  try {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const tar = `${dir}.tar`;
    execFileSync('git', ['archive', '--format=tar', '-o', tar, ref, '--', '.', ':(exclude)*.pdf'], { cwd: repoRoot, stdio: 'ignore' });
    execFileSync('tar', ['-xf', tar, '-C', dir]);
    rmSync(tar, { force: true });
    // `install`: the commit's own dependencies from its own lockfile, for a comparison across a
    // dependency change, which borrowed packages would render the same on both sides. The browser
    // is this checkout's, already downloaded. Scripts off: the repo's `prepare` is a full build, and
    // renderTree runs the render builds itself.
    if (install) execFileSync('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: dir, stdio: 'ignore', env: { ...process.env, PUPPETEER_SKIP_DOWNLOAD: '1' } });
    else if (ownWorkspaces) linkTreeModules(repoRoot, dir);
    else execFileSync('ln', ['-s', join(repoRoot, 'node_modules'), join(dir, 'node_modules')]);
    try {
      execFileSync(process.execPath, ['tools/build.js', '--only-uncommitted'], { cwd: dir, stdio: 'ignore' });
    } catch {
      // A step unrelated to rendering can fail under a symlinked node_modules (the agent
      // kit checks its bundler banners). What rendering needs is checked below.
    }
    if (!existsSync(join(dir, 'dist', 'lattice.css'))) throw new Error('build produced no dist/lattice.css');
    return { root: dir };
  } catch (err) {
    return { error: String(err.message || err).split('\n')[0] };
  }
}

// A tree ready to RENDER another commit: its own workspaces (ownWorkspaces) and its render builds
// made and then checked. buildBaseTree's general build swallows a failed step, and a render bundle
// missing from one side would make that side's cells crash and hide the other side's failures.
// The after-merge component matrix renders a merge's parent with it
// (.github/workflows/matrix-merge.yml, through tools/matrix-scope.js --tree). The regression
// gate's `--control` runs the same check as treeWithRenderBuilds in tools/regression-gate.mjs,
// which is fenced, so it keeps its own copy. With `install` the tree installs its own lockfile
// instead of borrowing this checkout's packages. Returns { root } or { error }. Never throws.
export function renderTree({ repoRoot, ref, dir, install = false }) {
  const tree = buildBaseTree({ repoRoot, ref, dir, ownWorkspaces: true, install });
  if (tree.error) return tree;
  const steps = renderBuildSteps(readdirSync(join(tree.root, 'tools')));
  const run = (args) => (step) => execFileSync(process.execPath, [join('tools', step), ...args], { cwd: tree.root, stdio: 'ignore' });
  const failed = staleSteps(steps, run([]));
  const stale = failed.length ? failed : staleSteps(steps, run(['--check']));
  return stale.length ? { error: `the render builds failed or are incomplete (${stale.join(', ')})` } : tree;
}
