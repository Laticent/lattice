#!/usr/bin/env node
/**
 * tools/matrix-scope.js — how deep the after-merge component matrix runs for `<base>..HEAD`.
 *
 *   node tools/matrix-scope.js <base>   → {"scope":"none"|"local"|"shared","components":[…]}
 *
 * The rule is `matrixScope` in lib/conformance/changed-paths.js; this is only its CLI, for
 * .github/workflows/matrix-merge.yml (engineering/decisions/2026-11-29-check-the-seam.md §6 C3).
 * It runs before `npm ci`, so it loads nothing but the manifests and the setting classes: a merge
 * that moves no cell costs a checkout and a few seconds.
 */
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { matrixScope } = require('../lib/conformance/changed-paths');
const { REFERENCE_THEMES } = require('./lib/matrix-settings');
const { loadAll } = require('../lib/components');

/** The scope, with local components limited to ones the catalog knows (a deleted folder is no cell). */
function scopeFor(paths, known) {
  const r = matrixScope(paths, REFERENCE_THEMES);
  const components = r.components.filter((n) => known.has(n));
  return r.scope === 'local' && !components.length ? { scope: 'none', components } : { ...r, components };
}

async function buildTree(ref, dir) {
  const { renderTree } = await import('./lib/base-tree.mjs');
  const root = path.join(__dirname, '..');
  // A lockfile change gets the tree its own install: borrowed packages would render a dependency
  // bump the same on both sides, and the delta would be empty by construction.
  // `git diff --quiet` exits 1 on a difference and something else on an error; only a difference
  // means the dependencies changed.
  const diff = require('node:child_process').spawnSync('git', ['diff', '--quiet', ref, 'HEAD', '--', 'package-lock.json'], { cwd: root });
  if (diff.status !== 0 && diff.status !== 1) { process.stderr.write(`matrix-scope: cannot compare the lockfile with ${ref}\n`); process.exit(1); }
  const install = diff.status === 1;
  if (install) process.stdout.write('dependencies changed: the commit before installs its own lockfile\n');
  const r = renderTree({ repoRoot: root, ref, dir: path.resolve(dir), install });
  if (r.error) { process.stderr.write(`matrix-scope: cannot build ${ref}: ${r.error}\n`); process.exit(1); }
  process.stdout.write(`${r.root}\n`);
}

if (require.main === module && process.argv[2]?.startsWith('--tree=')) {
  // `--tree=<ref> <dir>`: a renderable copy of <ref> in <dir>, with its own workspaces and render
  // builds (tools/lib/base-tree.mjs renderTree). Exit 1 when it cannot be built. Needs npm ci.
  buildTree(process.argv[2].slice('--tree='.length), process.argv[3]);
} else if (require.main === module) {
  // --no-renames: a file moved out of a render path must list its old path too, or it scopes as none.
  const base = process.argv[2];
  if (!base) { process.stderr.write('usage: node tools/matrix-scope.js <base ref>\n'); process.exit(2); }
  const root = path.join(__dirname, '..');
  const paths = execFileSync('git', ['diff', '--name-only', '--no-renames', base, 'HEAD'], { cwd: root, encoding: 'utf8' }).split('\n');
  process.stdout.write(`${JSON.stringify(scopeFor(paths, new Set(loadAll().map((m) => m.name))))}\n`);
}

module.exports = { scopeFor };
