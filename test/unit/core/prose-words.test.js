/**
 * proseWordCount (lib/core/prose-words.js) counts in one character scan what a chain of three regex passes and a split
 * counted, because that chain cost 5x more inside a long-lived process than in a fresh one and was most of Lente's cold
 * deck-facts pass (engineering/decisions/2026-12-12-lente-deck-facts.md §6). The scan must count exactly what the chain
 * counted, so this file pins it to the chain on hand-picked edges, a seeded fuzz and every Markdown file the repo ships,
 * and counts its reads (HARD RULE #32: work, not a clock).
 */
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { componentCorpusRoots } = require('../../../lib/packages/fs.js');
const { proseWordCount, stripAllComments, stripClassComments } = require('../../../lib/core/prose-words.js');
const { splitSlideChunks } = require('../../../lib/core/slide-boundaries.mjs');
const { charReads } = require('../../helpers/work-count');

// The chain as it stood before the scan.
const viaChain = (slide) =>
  stripAllComments(stripClassComments(slide))
    .replace(/^##?\s.*$/gm, '')
    .replace(/[#>*`_[\]()|-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean).length;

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

describe('proseWordCount counts what the regex chain counted', () => {
  test('hand-picked edges', () => {
    for (const s of [
      '', ' ', 'one', 'one two', '# Title\n\nbody words', '## Title\nbody', '### Third level counts', '#\nnext line goes too',
      '##\n## also gone\nkept', '#\r\nkept', '#\r\rkept', '# a\u2028b', '#\u2028gone', '#\u00a0gone\nkept', '##x kept', '#x kept',
      ' # not a heading', 'a # b', 'x\n# gone\ny', 'x\r# gone\ry', 'x\u2029# gone', '#', '##', '# ', '#\n', '#\n\n# x\n',
      'a-b c_d e*f g`h i|j k(l)m [n] o>p', 'snake_case and kebab-case', '<!-- note -->words', 'a<!-- x -->b',
      '<!-- class: lead -->\n# T\n\ntext', '<!-- _class: a --> two words', 'tab\tseparated\fwords\vhere', '\ufeffbom word',
      'ideo\u3000graphic\u205fspace\u202fnarrow\u1680ogham\u2000en\u200aquad', '😀 emoji 😀x', '#\t# also gone\nkept',
    ]) {
      assert.equal(proseWordCount(s), viaChain(s), JSON.stringify(s));
    }
  });

  test('a seeded fuzz of 50,000 short strings over the characters the scan cares about', () => {
    let seed = 4351;
    const rnd = (n) => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed % n;
    };
    const parts = ['#', '##', ' ', '\t', '\n', '\r', '\r\n', '\u2028', '\u2029', '\u00a0', '\u3000', '\ufeff', 'a', 'bc', '-', '_', '*', '`', '>', '|', '(', ')', '[', ']', '<!--', '-->', '<!-- class:', '!', '.', '😀'];
    for (let i = 0; i < 50000; i++) {
      let s = '';
      for (let n = rnd(14); n >= 0; n--) s += parts[rnd(parts.length)];
      assert.equal(proseWordCount(s), viaChain(s), JSON.stringify(s));
    }
  });

  test('every Markdown file in the repo, whole and slide by slide, counts the same', () => {
    const files = [
      ...markdownFiles(path.join(ROOT, 'examples')),
      ...markdownFiles(path.join(ROOT, 'test/integration/baseline-decks')),
      ...componentCorpusRoots(path.join(ROOT, 'lib/components')).flatMap((r) => markdownFiles(r)),
      ...markdownFiles(path.join(ROOT, 'design')),
    ];
    assert.ok(files.length > 50, `found ${files.length} files`);
    let slides = 0;
    for (const f of files) {
      const src = fs.readFileSync(f, 'utf8');
      assert.equal(proseWordCount(src), viaChain(src), path.relative(ROOT, f));
      for (const chunk of splitSlideChunks(src).chunks) {
        slides++;
        assert.equal(proseWordCount(chunk), viaChain(chunk), `${path.relative(ROOT, f)}: ${JSON.stringify(chunk.slice(0, 60))}`);
      }
    }
    assert.ok(slides > 1000, `the corpus carries real slides (${slides})`);
  });

  test('failing arm: a count that keeps `###` headings out disagrees with the chain', () => {
    const wrong = (s) => viaChain(s.replace(/^###\s.*$/gm, ''));
    const s = '### Third level\n\nbody';
    assert.notEqual(wrong(s), viaChain(s));
    assert.equal(proseWordCount(s), viaChain(s));
  });
});

describe('proseWordCount is one pass', () => {
  const reads = (src) => {
    const r = charReads(() => proseWordCount(src));
    return Math.max(r.scanned, r.reads);
  };

  test('a 40,000-character slide is read a bounded number of times per character', () => {
    const src = `# Title\n\n${'word `code` -dash- [link](url) #tag\n'.repeat(1000)}`;
    assert.ok(reads(src) <= 4 * src.length, `${reads(src)} reads for ${src.length} characters`);
  });

  test('failing arm: a count that rescans to the line end from every character is caught', () => {
    const rescan = (src) => {
      for (let i = 0; i < src.length; i++) for (let j = i; j < src.length && src.charCodeAt(j) !== 10; j++);
    };
    const src = 'x'.repeat(4000);
    const r = charReads(() => rescan(src));
    assert.ok(Math.max(r.scanned, r.reads) > 4 * src.length);
  });
});
