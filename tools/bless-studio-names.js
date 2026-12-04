#!/usr/bin/env node
/**
 * Lowers tools/studio-plugin-names-baseline.json to the counts the tree holds now: the studioNamesPlugin ratchet's
 * baseline (tools/check-ownership.js; engineering/decisions/2026-11-29-studio-reaches-plugins-through-the-contract.md §3).
 *
 * It only moves DOWN. A count above the baseline is refused, by file and name: the fix is to reach the plugin through
 * the contract, not to raise the baseline. With no baseline file it writes the first one (S1 of #3666).
 *
 * `--admit <file>` (repeatable) is for a WIDENED scan only: it lets a file the baseline has never held enter at the
 * count it holds, as new coverage. A file the baseline already holds is never admitted, so a count cannot rise through it.
 *
 *   npm run studio-names:bless
 *   npm run studio-names:bless -- --admit docs/src/pages/proto/anima.astro
 */
const fs = require('node:fs');
const path = require('node:path');
const { studioPluginNameCounts, studioNamesFindings } = require('./check-ownership.js');

const FILE = path.join(__dirname, 'studio-plugin-names-baseline.json');
const COMMENT =
  'The studioNamesPlugin ratchet (tools/check-ownership.js): each file\'s count of plugin names in code, held EXACTLY. ' +
  'It only moves down: reach the plugin through lib/plugins/studio.generated.mjs or the host\'s markup, then run ' +
  'npm run studio-names:bless. Never raise a count. Empty by the last PR of #3666 ' +
  '(engineering/decisions/2026-11-29-studio-reaches-plugins-through-the-contract.md).';

const argv = process.argv.slice(2);
const admit = new Set(argv.flatMap((a, i) => (argv[i - 1] === '--admit' ? [a] : [])));
const counts = studioPluginNameCounts();
if (fs.existsSync(FILE)) {
  const baseline = JSON.parse(fs.readFileSync(FILE, 'utf8')).files || {};
  for (const file of admit) {
    if (Object.hasOwn(baseline, file)) {
      process.stderr.write(`studio-names:bless --admit ${file}: the baseline already holds it, so it cannot be admitted (that would raise it)\n`);
      process.exit(1);
    }
    if (!Object.hasOwn(counts, file)) {
      process.stderr.write(`studio-names:bless --admit ${file}: the scan counts nothing there\n`);
      process.exit(1);
    }
    baseline[file] = counts[file];
  }
  const raised = studioNamesFindings(counts, baseline).filter((e) => / where the baseline allows /.test(e));
  if (raised.length) {
    process.stderr.write(`studio-names:bless refuses to raise the baseline:\n${raised.map((e) => `  - ${e}`).join('\n')}\n`);
    process.exit(1);
  }
}
const files = Object.fromEntries(Object.keys(counts).sort().map((f) => [f, Object.fromEntries(Object.keys(counts[f]).sort().map((n) => [n, counts[f][n]]))]));
fs.writeFileSync(FILE, `${JSON.stringify({ _comment: COMMENT, files }, null, 2)}\n`);
const total = Object.values(files).reduce((s, row) => s + Object.values(row).reduce((a, b) => a + b, 0), 0);
process.stdout.write(`studio-names: ${total} name(s) in ${Object.keys(files).length} file(s) → ${path.relative(process.cwd(), FILE)}\n`);
