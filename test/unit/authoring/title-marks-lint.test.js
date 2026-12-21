/**
 * `title-marks` (lib/authoring/slide-titles.js, run through lib/authoring/lint-core.js): a warning when a slide's or a
 * pane's heading pairs `**`/`__` (bold) or `~~` (strikethrough) in its source, as the title kernel's own scan reads it
 * (lib/core/title-runs.mjs). House style, design/editorial.md §One title per slide: a heading is already bold, and a
 * strike hides what changed. Bold fixes itself when dropping its markers leaves the same words; a strike never does.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const core = require('../../../lib/authoring/lint-core.js');
const { buildVocab } = require('../../../lib/authoring/lint');
const { loadAll } = require('../../../lib/components');

const { lintTextWith, fixAllDetailed } = core;
const vocab = buildVocab(loadAll(path.join(__dirname, '../../../lib/components')));
const deck = (...slides) => `---\ntheme: indaco\n---\n\n${slides.join('\n\n---\n\n')}\n`;
const lint = (src) => lintTextWith(src, vocab).filter((f) => f.rule === 'title-marks');

test('a bold heading warns, says why, and fixes itself', () => {
  const src = deck('## Revenue **grew** in Q3', '## Costs __held__ flat');
  const f = lint(src);
  assert.equal(f.length, 2);
  assert.equal(f[0].severity, 'warning');
  assert.equal(f[0].slide, 1);
  assert.equal(f[0].line, '## Revenue **grew** in Q3');
  assert.match(f[0].message, /already bold/);
  assert.match(f[0].fix, /\*italic\*/);
  assert.equal(f[0].autofixable, true);
  assert.equal(f[0].replaceLine, '## Revenue grew in Q3');
  const fixed = fixAllDetailed(src, vocab, null, ['title-marks']).text;
  assert.match(fixed, /^## Revenue grew in Q3$/m);
  assert.match(fixed, /^## Costs held flat$/m);
  assert.equal(lint(fixed).length, 0);
});

test('a struck heading warns, says what to write instead, and never fixes itself', () => {
  const f = lint(deck('## Churn ~~8%~~ 5%'));
  assert.equal(f.length, 1);
  assert.match(f[0].message, /hides what changed/);
  assert.match(f[0].fix, /Say what changed/);
  assert.equal(f[0].autofixable, undefined);
});

test('bold and a strike in one heading are two findings', () => {
  assert.deepEqual(lint(deck('## **Churn** fell ~~8%~~')).map((f) => f.message.split(' ')[0]), ['Bold', 'A']);
});

test("a pane's ### warns on its own line", () => {
  const f = lint(deck('<!-- @meta{layout=columns} -->\n\n## Two panes\n\n<!-- @meta{pane=content} -->\n\n### **By** region\n\nText.\n\n<!-- @meta{pane=content} -->\n\n### Plain\n\nMore.'));
  assert.equal(f.length, 1);
  assert.equal(f[0].line, '### **By** region');
  assert.equal(f[0].replaceLine, '### By region');
});

test('a heading an unterminated comment hides never warns; a comment opened inside a fence hides nothing', () => {
  assert.deepEqual(lint(deck('Body.\n\n<!-- open\n\n## **Hidden**')), []);
  assert.equal(lint(deck('```\n<!--\n```\n\n## **Shown**')).length, 1);
});

test('italic, code, an escape, an unclosed run, a body line or a fenced heading never warn', () => {
  const quiet = ['## Most deals stall at *legal review*', '## Set `**x**` once', '## Two \\*\\*stars\\*\\*', '## A **lone run', '## Title\n\nBody with **bold** and ~~strike~~.', '```md\n## **Not** a heading\n```'];
  for (const s of quiet) assert.deepEqual(lint(deck(s)), [], s);
});

test('a fix that would change the words is not offered: the warning stays, for a person', () => {
  // Dropping every `__` on the line would also eat the code span's `__init__`.
  const f = lint(deck('## `__init__` **runs** first'));
  assert.equal(f.length, 1);
  assert.equal(f[0].autofixable, undefined);
  // An address, an attribute or a comment hides its text from the title's words, so the fix would rewrite it unseen
  // (the checker's review).
  for (const h of ['## See [docs](https://x.com/a__b__c) **now**', '## ![a](img/x__y__z.png) **now**', '## [a][x__y__] **now**', '## <span title="a__b__c">x</span> **now**', '## **Bold** <!-- a**b -->']) {
    const g = lint(deck(h));
    assert.equal(g.length, 1, h);
    assert.equal(g[0].autofixable, undefined, h);
  }
  // A setext heading spans lines, so its line is never rewritten.
  assert.equal(lint(deck('Revenue **grew**\n================'))[0].autofixable, undefined);
});
