#!/usr/bin/env node
import { pathToFileURL } from 'node:url';
// evidence-plan: which real surfaces does this change reach, and how do I drive each?
// Reads the diff against the base branch and .agentic/project.json → surfaces.
//
//   node evidence-plan.mjs [--base origin/main] [--json]
//
// Exit 0 with the plan; exit 2 when there is no project.json or no diff base.
import { baseRef, changedFiles, matchesAny, parseArgs, readProject, repoRoot } from './lib.mjs';

/** Pure: the plan for a list of changed files against a surfaces map. */
export function plan(files, surfaces = []) {
  const rows = surfaces
    .map((s) => ({ ...s, files: files.filter((f) => matchesAny(f, s.paths)) }))
    .filter((s) => s.files.length);
  const covered = new Set(rows.flatMap((r) => r.files));
  return { rows, unmapped: files.filter((f) => !covered.has(f)) };
}

export function render({ rows, unmapped }) {
  const out = ['EVIDENCE PLAN', ''];
  if (!rows.length) out.push('  no surface matches this diff');
  for (const r of rows) {
    out.push(`  [${r.kind || 'local'}] ${r.surface}`);
    out.push(`      run: ${r.command || '(nobody here can drive it: mark UNVERIFIED and say who can)'}`);
    out.push(`      because: ${r.files.slice(0, 5).join(', ')}${r.files.length > 5 ? `, +${r.files.length - 5} more` : ''}`);
  }
  if (unmapped.length) {
    out.push('', '  NO SURFACE MAPPED (add a pattern to .agentic/project.json → surfaces):');
    for (const f of unmapped) out.push(`      ${f}`);
  }
  return out.join('\n');
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const root = repoRoot();
  const project = readProject(root);
  if (!project) {
    console.error('no .agentic/project.json: copy the template from the plugin and fill in "surfaces"');
    process.exit(2);
  }
  const result = plan(changedFiles(root, baseRef(args, project)), project.surfaces);
  console.log(args.json ? JSON.stringify(result, null, 2) : render(result));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (err) {
    console.error(`evidence-plan: ${err.message}`);
    process.exit(2);
  }
}
