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

if (require.main === module) {
  const base = process.argv[2];
  if (!base) { process.stderr.write('usage: node tools/matrix-scope.js <base ref>\n'); process.exit(2); }
  const root = path.join(__dirname, '..');
  const paths = execFileSync('git', ['diff', '--name-only', base, 'HEAD'], { cwd: root, encoding: 'utf8' }).split('\n');
  process.stdout.write(`${JSON.stringify(scopeFor(paths, new Set(loadAll().map((m) => m.name))))}\n`);
}

module.exports = { scopeFor };
