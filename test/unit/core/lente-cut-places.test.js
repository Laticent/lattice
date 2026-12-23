// A lens's cut keeps each kept slide's full-deck place in the deck's CSS (lib/core/lente-cut.mjs `withFullDeckPlaces`,
// the plan on #4461, S2): a rule that picks a slide by its place is rewritten to the places its slides take in the cut.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';
import { openDoc } from '@laticent/lente';
import { cutDeck, latticeCutAdapter, lensPreviewDeck } from '../../../lib/core/lente-cut.mjs';

const require = createRequire(import.meta.url);
const SLIDES = ['# One', '# Two', '# Three', '# Four', '# Five'];
const deck = (css, front = '') => `---\npalette: indaco\n${front}---\n\n<style>\n${css}\n</style>\n\n${SLIDES.join('\n\n---\n\n')}\n`;
const cssOf = (text) => text.slice(text.indexOf('<style>') + 7, text.indexOf('</style>')).trim();

describe('a lens cut keeps the full deck places in its CSS', () => {
  it('a rule on a kept slide names the place that slide takes in the cut', () => {
    // Full slide 4 is the cut's second (slides 1, 4, 5 kept).
    assert.equal(cssOf(lensPreviewDeck(deck('section:nth-of-type(4) h1 { color: red }'), [0, 3, 4], 5)), 'section:is(:nth-of-type(2)) h1 { color: red }');
  });

  it('a rule whose slides are all left out picks none', () => {
    assert.equal(cssOf(lensPreviewDeck(deck('section:nth-of-type(2) h1 { color: red }'), [0, 3, 4], 5)), 'section:not(*) h1 { color: red }');
  });

  it('a rule counted from the end, or by a pattern, is answered from the full deck', () => {
    // last-of-type is full slide 5, the cut's third; odd is full 1, 3, 5, of which 1 and 5 are kept: the cut's 1 and 3.
    const css = cssOf(lensPreviewDeck(deck('section:last-of-type h1 { color: red }\nsection:nth-of-type(odd) h1 { color: blue }'), [0, 3, 4], 5));
    assert.equal(css, 'section:is(:nth-of-type(3)) h1 { color: red }\nsection:is(:nth-of-type(1),:nth-of-type(3)) h1 { color: blue }');
  });

  it('the front matter style is rewritten too', () => {
    const text = lensPreviewDeck(deck('h1 { color: green }', "style: 'section:nth-of-type(4) h1 { color: red }'\n"), [0, 3, 4], 5);
    assert.match(text, /style: 'section:is\(:nth-of-type\(2\)\) h1 \{ color: red \}'/);
  });

  it('a cut that keeps every slide in place, and a deck with no such rule, are left as they are', () => {
    const all = deck('section:nth-of-type(4) h1 { color: red }');
    assert.equal(cssOf(lensPreviewDeck(all, [0, 1, 2, 3, 4], 5)), 'section:nth-of-type(4) h1 { color: red }');
    assert.equal(cssOf(lensPreviewDeck(deck('section.hushed h1 { color: red }'), [0, 3, 4], 5)), 'section.hushed h1 { color: red }');
  });

  it('a rule that picks a slide by its neighbor is left as written', () => {
    assert.equal(cssOf(lensPreviewDeck(deck('section:first-of-type + section h1 { color: red }'), [0, 3, 4], 5)), 'section:first-of-type + section h1 { color: red }');
  });

  it('a build with no rewrite loaded gives the cut as it is', () => {
    // As the playground's first paint: the loader answers null until the rewrite is fetched (lib/core/positional-load.js).
    const script = `
      const Module = require('node:module');
      const path = require.resolve(${JSON.stringify(require.resolve('../../../lib/core/positional-load.js'))});
      const m = new Module(path); m.filename = path; m.loaded = true;
      m.exports = Object.assign(() => null, { lazy: true });
      require.cache[path] = m;
      import(${JSON.stringify(new URL('../../../lib/core/lente-cut.mjs', import.meta.url).href)}).then(({ lensPreviewDeck }) => {
        process.stdout.write(lensPreviewDeck(${JSON.stringify(deck('section:nth-of-type(4) h1 { color: red }'))}, [0, 3, 4], 5));
      });`;
    const out = execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' });
    assert.equal(cssOf(out), 'section:nth-of-type(4) h1 { color: red }');
  });
});

describe('the engine agrees: a lens picks the same slides its full deck picks', () => {
  const engine = require('../../../lib/engine');
  // Which slide texts a rule's stamp lands on, read from a render: the first heading of each section that earned it.
  const picked = (text) => {
    const r = engine.render(text);
    const html = typeof r === 'string' ? r : r.html;
    const out = [];
    // The fixture's headings are plain words, so a heading's text is the run of letters and spaces it opens with.
    for (const m of html.matchAll(/<section\b[^>]*>[\s\S]*?<h[12][^>]*>([A-Za-z ]+)/g)) {
      const cls = /\sclass="([^"]*)"/.exec(m[0].slice(0, m[0].indexOf('>') + 1))?.[1] ?? '';
      if (/\blattice-pos-/.test(cls)) out.push(m[1].trim());
    }
    return out;
  };
  // Slide 2 splits into two pages at its headings; slide 4 is hidden.
  const body = ['# One', '## Two A\n\nx\n\n## Two B\n\ny', '# Three', '<!-- @meta{hide} -->\n# Four', '# Five', '# Six'];
  // The rules sit in the front matter's `style:`, which every slide keeps (a `<style>` on a left-out slide goes with it).
  const full = (css) => `---\npalette: indaco\nstyle: |\n  ${css}\n---\n\n${body.join('\n\n---\n\n')}\n`;
  const rules = ['section:nth-of-type(3) h1, section:nth-of-type(3) h2', 'section:nth-of-type(4) h1', 'section:nth-of-type(6) h1', 'section:last-of-type h1', 'section:nth-of-type(odd) h1, section:nth-of-type(odd) h2', 'section:nth-last-of-type(2) h1'];
  for (const keep of [[0, 2, 4, 5], [1, 2, 5], [0, 1, 3, 5], [2, 4]]) {
    for (const rule of rules) {
      it(`keep ${keep.join(',')}: ${rule}`, () => {
        const text = full(`${rule} { color: red }`);
        const want = picked(text).filter((h) => keep.some((i) => body[i].includes(h)));
        assert.deepEqual(picked(lensPreviewDeck(text, keep, body.length)), want);
      });
    }
  }
});

describe('a lens that pages a kept slide differently is left as written', () => {
  it('a lens whose own split makes one page of a slide the full deck splits in two', () => {
    // The full deck splits slide 2 at its headings; the lens's `split: rule` keeps it one page: which page would a rule
    // on the full deck's third page mean? The cut does not guess; the #2053 check compares what the rule does.
    const text = `---\npalette: indaco\nstyle: |\n  section:nth-of-type(3) h2 { color: red }\n---\n\n# One\n\n---\n\n## Two A\n\nx\n\n## Two B\n\ny\n\n---\n\n# Three\n`;
    const cut = cutDeck(openDoc(latticeCutAdapter, text), [1, 2], { layout: { split: 'rule' } });
    assert.match(cut, /style: \|\n {2}section:nth-of-type\(3\) h2 \{ color: red \}/);
  });
});

describe('a pane split counts as its pages, in the full deck and in the lens', () => {
  const engine = require('../../../lib/engine');
  const stamped = (text) => {
    const r = engine.render(text);
    const html = typeof r === 'string' ? r : r.html;
    return [...html.matchAll(/<section\b[^>]*>/g)].map((m, i) => (/\blattice-pos-/.test(m[0]) ? i : -1)).filter((i) => i >= 0);
  };
  // In portrait, the panes slide splits into two pages (the page rule's deck in test/integration/export/lens-export.test.js).
  const panes = '## Q3 pipeline by region\n\n<!-- @meta{pane=list} -->\n\n- EMEA leads the quarter\n- APAC holds steady\n\n<!-- @meta{pane=table} -->\n\n| Region | Q2 | Q3 |\n|---|---|---|\n| EMEA | 4.1 | 4.8 |\n| APAC | 3.0 | 3.1 |';
  const body = ['# One', '# Dropped', panes, '# Four'];
  const text = `---\nsize: portrait\nstyle: |\n  section:nth-of-type(5) h1 { color: red }\n---\n\n${body.join('\n\n---\n\n')}\n`;
  it('the full deck has five pages and the rule picks "Four"; the lens picks it at its own fourth page', () => {
    assert.deepEqual(stamped(text), [4]);
    assert.deepEqual(stamped(lensPreviewDeck(text, [0, 2, 3], 4)), [3]);
  });
});
