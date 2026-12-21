/**
 * Unit: the Lente pane writer (docs/src/lib/lente-write.mjs `swapPanes`, `replacePane`) against the ENGINE's own reading
 * of the slide (lib/engine, which carves `<lat-pane>`s from tokens), not the text reader the writer itself uses
 * (lib/core/pane-spec.js `splitPaneMarkdown`). A swap must leave the engine showing the same two panes, each whole
 * (heading, pills, closing insight), in the other order; a replace must change exactly one pane and leave the other.
 * Each pane is compared by its kind and its visible text: the ids inside a pane are numbered by position, by design.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { replacePane, swapPanes } from '../../../docs/src/lib/lente-write.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const { createEngine } = createRequire(import.meta.url)('../../../lib/engine');
const engine = createEngine();
engine.addThemes([{ name: 'lattice', css: fs.readFileSync(path.join(ROOT, 'dist/lattice.css'), 'utf8') }]);

const textOf = (html) => html.replace(/<title[\s\S]*?<\/title>|<desc[\s\S]*?<\/desc>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
/** The panes the engine renders for one slide, in order: each cell's kind and visible text, its heading row included
 *  (the engine lifts a pane's `###` heading and pills into the cell's head, beside the `<lat-pane>`). */
function enginePanes(md) {
  const html = engine.render(md).html;
  return html
    .split('<div class="lat-pane-cell"')
    .slice(1)
    .map((cell) => {
      const end = cell.indexOf('</lat-pane>');
      return { pane: (/data-pane="([^"]*)"/.exec(cell) || [])[1], text: textOf(cell.slice(cell.indexOf('>') + 1, end)) };
    });
}
/** The slide outside its panes, as the engine shows it: the masthead (title, pills) and the coda (the closing insight,
 *  which the engine docks below the panes wherever it stood in its pane). */
function engineFrame(md) {
  const html = engine.render(md).html;
  const between = (open, close) => {
    const i = html.indexOf(open);
    return i < 0 ? '' : textOf(html.slice(i, html.indexOf(close, i)));
  };
  return { masthead: between('<div class="cell-masthead"', '<div class="cell-stage"'), coda: between('<div class="cell-coda"', '<div class="cell-footer"') };
}

const MARKERS = '<!-- @meta{columns, class=ratio-60-40} -->\n\n`Q3 review`\n## Services outgrew licenses.\n\n<!-- @meta{pane=bar} -->\n### Revenue by line\n`$M, trailing four quarters`\n\n- Licenses `42`\n- Services `47`\n\n<!-- @meta{pane=list} -->\n### What changed\n\n- Services crossed licenses in March\n\n> The mix shift is structural.\n';
const OUTLINE = '<!-- @meta{columns} -->\n\n## The migration halved support tickets.\n\n### Before\n- 1,240 tickets a month\n\n### After\n- 610 tickets a month\n';
const MARKED_PILL = '<!-- @meta{columns} -->\n\n## Vendors\n\n<!-- @meta{pane=list} -->\n### Findings\n- one\n\n<!-- @meta{pane=list} -->\n`Shortlist`\n### Cleared\n- two\n';
const CRLF = OUTLINE.replace(/\n/g, '\r\n');
const SLIDES = { MARKERS, OUTLINE, MARKED_PILL, CRLF };

describe('Lente pane ops, as the engine reads the result', () => {
  it('every fixture renders exactly two panes before any edit (the precondition)', () => {
    for (const [name, s] of Object.entries(SLIDES)) assert.equal(enginePanes(s).length, 2, name);
  });

  it('a swap shows the same two panes, each whole, in the other order, under the same title', () => {
    for (const [name, s] of Object.entries(SLIDES)) {
      const before = enginePanes(s);
      const out = swapPanes(s);
      assert.ok(out, `${name}: swap refused`);
      assert.deepEqual(enginePanes(out), [before[1], before[0]], name);
      assert.deepEqual(engineFrame(out), engineFrame(s), `${name}: the title or pills moved`);
    }
  });

  it('the failing arm: a slide whose panes the engine reads differently from their order in the text does not pass', () => {
    // Reversing the two text blocks by hand without their markers leaves the engine's kinds where they were.
    const naive = MARKERS.replace(/<!-- @meta\{pane=(bar|list)\} -->\n/g, '');
    assert.notDeepEqual(enginePanes(naive), [enginePanes(MARKERS)[1], enginePanes(MARKERS)[0]]);
  });

  it('a replace changes exactly the pane it names, as the engine reads it', () => {
    // `ownsCoda`: the replaced pane's source ends in the closing insight, which the engine docks under that pane's column
    // (`data-dock="column"`), so it goes with the pane; otherwise the coda must stay.
    for (const [name, s, k, body, ownsCoda] of [
      ['MARKERS 0', MARKERS, 0, '<!-- @meta{pane=list} -->\n### Revenue\n\n- Up eight percent\n', false],
      ['MARKERS 1', MARKERS, 1, '<!-- @meta{pane=list} -->\n### New\n- Margins held\n', true],
      ['OUTLINE 1', OUTLINE, 1, '### After\n- 300 tickets a month\n', false],
      ['CRLF 0', CRLF, 0, '### Before\n- 1,500 tickets a month\n', false],
    ]) {
      const before = enginePanes(s);
      const out = replacePane(s, k, body);
      assert.ok(out, `${name}: replace refused`);
      const after = enginePanes(out);
      assert.equal(after.length, 2, name);
      assert.deepEqual(after[1 - k], before[1 - k], `${name}: the other pane changed`);
      assert.notDeepEqual(after[k], before[k], `${name}: the named pane did not change`);
      const words = body.replace(/<!--[\s\S]*?-->|^#+|^\s*- /gm, ' ').replace(/\s+/g, ' ').trim();
      assert.equal(after[k].text, words, `${name}: the new pane is not the body as written`);
      const [was, now] = [engineFrame(s), engineFrame(out)];
      assert.equal(now.masthead, was.masthead, `${name}: the title or pills moved`);
      assert.equal(now.coda, ownsCoda ? '' : was.coda, `${name}: the closing insight`);
    }
  });
});
