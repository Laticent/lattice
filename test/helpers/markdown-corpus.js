/**
 * The repo's Markdown corpus for differential tests: every `.md` under the demo decks, the baseline decks, the
 * component roots (the plugins' chart kinds included) and design/. A reader rewritten for speed is held to its old
 * form over these files (test/unit/authoring/class-comment-strip.test.js, test/unit/core/prose-words.test.js).
 */
const fs = require('node:fs');
const path = require('node:path');
const { componentCorpusRoots } = require('../../lib/packages/fs.js');

const ROOT = path.join(__dirname, '../..');

/** Every `.md` file under `dir`, skipping node_modules, dot directories and `.tmp.md` drafts. */
function markdownFiles(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) markdownFiles(p, out);
    else if (e.name.endsWith('.md') && !e.name.endsWith('.tmp.md')) out.push(p);
  }
  return out;
}

/** The corpus files, absolute paths. */
const corpusFiles = () => [
  ...markdownFiles(path.join(ROOT, 'examples')),
  ...markdownFiles(path.join(ROOT, 'test/integration/baseline-decks')),
  ...componentCorpusRoots(path.join(ROOT, 'lib/components')).flatMap((r) => markdownFiles(r)),
  ...markdownFiles(path.join(ROOT, 'design')),
];

module.exports = { ROOT, markdownFiles, corpusFiles };
