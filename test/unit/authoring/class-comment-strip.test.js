/**
 * stripClassComments (lib/core/prose-words.js, re-exported by lib/authoring/prose-budgets.js) replaced a regex that backtracked in cubic
 * time on an unterminated `<!-- class:` (#1890: 4000 spaces took 24 s and froze the Studio). The
 * scan must remove exactly what the old regex removed, so this file pins it to the old regex on a
 * seeded corpus and on every Markdown file the repo ships, and bounds the time on the inputs that
 * used to freeze it.
 */
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { componentCorpusRoots } = require('../../../lib/packages/fs.js');
const { stripClassComments } = require('../../../lib/authoring/prose-budgets.js');
const { reviewText } = require('../../../lib/authoring/review-core.js');
const { charReads } = require('../../helpers/work-count');
const { assertLinearRegexes } = require('../../helpers/regex-trace');

// The regex as it stood before #1890. Only ever run on short inputs here: it is cubic.
const OLD = /<!--\s*_?class:\s*[^>]*?\s*-->/g;
const viaOld = (s) => s.replace(OLD, '');

const ROOT = path.join(__dirname, '../../..');

function markdownFiles(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) markdownFiles(p, out);
    else if (e.name.endsWith('.md') && !e.name.endsWith('.tmp.md')) out.push(p);
  }
  return out;
}

describe('stripClassComments matches the old regex', () => {
  test('hand-picked edges', () => {
    for (const s of [
      '<!-- class: a -->', '<!--_class: a b-->', '<!-- class:-->', '<!--class:->', '<!-- class: a > b -->',
      'x<!-- class: a -->y<!-- _class: b -->z', '<!--<!-- class: a -->', '<!-- class: a --->', '<!-- class: --!>-->',
      '<!-- class: a\n b -->', '<!-- _ class: a -->', '<!-- class: a', '<!-- class: a --> -->', ' <!-- class: x -->',
      '<!-- class: a -- > -->', '<!-- class: <!-- class: x -->', '<!-- note --><!-- class: a -->',
    ]) {
      assert.equal(stripClassComments(s), viaOld(s), JSON.stringify(s));
    }
  });

  test('a seeded fuzz of 20,000 short strings over the characters the pattern cares about', () => {
    let seed = 1890;
    const rnd = (n) => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed % n; };
    const parts = ['<!--', '-->', ' ', '\t', '\n', '_', 'class:', 'class', ':', '-', '>', '<', '!', 'a', '--', '<!-- class:', '<!--_class:'];
    for (let i = 0; i < 20000; i++) {
      let s = '';
      for (let n = rnd(12); n >= 0; n--) s += parts[rnd(parts.length)];
      assert.equal(stripClassComments(s), viaOld(s), JSON.stringify(s));
    }
  });

  test('every Markdown file in the repo strips to the same text', () => {
    const files = [
      ...markdownFiles(path.join(ROOT, 'examples')),
      ...markdownFiles(path.join(ROOT, 'test/integration/baseline-decks')),
      // Every component root, the plugins' kinds (the chart kinds) included.
      ...componentCorpusRoots(path.join(ROOT, 'lib/components')).flatMap((r) => markdownFiles(r)),
      ...markdownFiles(path.join(ROOT, 'design')),
    ];
    assert.ok(files.length > 50, `found ${files.length} files`);
    assert.ok(files.some((f) => f.endsWith(path.join('kinds', 'gantt', 'gantt.gallery.md'))), 'the walk misses the plugin kinds (gantt)');
    let directives = 0;
    for (const f of files) {
      const src = fs.readFileSync(f, 'utf8');
      directives += (src.match(OLD) || []).length;
      assert.equal(stripClassComments(src), viaOld(src), path.relative(ROOT, f));
    }
    // The floor was 100 before the cut (meta-record §15, slice E) moved every deck to `@meta` records. Re-measured
    // 2026-11-27: 28 old directives remain, in docs and demo decks that quote the old form on purpose (migration
    // examples, lint teaching). The fuzz above carries the edge cases; this floor only proves the walk still reads
    // real files that hold the form.
    assert.ok(directives > 10, `the corpus carries real directives (${directives})`);
  });
});

describe('stripClassComments is linear', () => {
  // The old regex took 381 ms, 3.1 s and 23.9 s on 1000, 2000 and 4000 spaces (cubic). No clock (HARD RULE #32): the
  // strip is a hand walker, so `charReads` counts its reads (one per character today), and every regex the strip and
  // the review run must be one recheck calls linear (test/helpers/regex-trace.js), which is the shape the bug had.
  const work = (fn) => { const r = charReads(fn); return Math.max(r.scanned, r.reads); };
  const reads = (src) => work(() => stripClassComments(src));
  // reviewText builds one pattern at run time from its checkbox table, so the census cannot hold it.
  const allow = { '/`\\{([x\\-/ ])\\}`/g': 'built at run time in review-core; recheck 4.6.2 safe' };

  test('an unterminated directive followed by 4000 spaces is read once, in the strip and in reviewText', () => {
    const src = `# Title\n\n<!-- class: ${' '.repeat(4000)}\n\nwords here`;
    assert.ok(reads(src) <= 2 * src.length, `${reads(src)} reads for ${src.length} characters`);
    assertLinearRegexes(() => stripClassComments(src));
    assertLinearRegexes(() => reviewText(src), { allow });
  });

  test("the issue's own input: '<!-- _class: ' and 3000 spaces, tabs or newlines, read in linear work", () => {
    for (const ws of [' ', '\t', '\n', '\n\n']) {
      const src = `<!-- _class: ${ws.repeat(3000)}`;
      assert.ok(reads(src) <= 2 * src.length, `${JSON.stringify(ws)}: ${reads(src)} reads for ${src.length} characters`);
      assertLinearRegexes(() => stripClassComments(src));
      assert.equal(stripClassComments(src), src);
    }
  });

  test('failing arm: a strip that rescans from every blank is caught by the count', () => {
    // A stand-in for the cubic shape: from each position, read on to the end of the run. The count sees it.
    const rescan = (src) => { for (let i = 0; i < src.length; i++) for (let j = i; j < src.length && src.charCodeAt(j) === 32; j++); return src; };
    const src = `<!-- _class: ${' '.repeat(3000)}`;
    assert.ok(work(() => rescan(src)) > 2 * src.length);
  });
});
