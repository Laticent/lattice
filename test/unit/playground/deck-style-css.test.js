/**
 * Unit: the playground engine's `deckStyleCss` (lib/playground/index.js), the text the Studio appends after the theme
 * for a deck's front-matter `style:` (engineering/decisions/2026-12-22-positional-css.md §3b).
 *
 * The claim is one source: the Studio gets exactly the CLI export's `exportGlobalCss` text, so a deck looks the same in
 * both. Each case compares against `exportGlobalCss` itself, and fails if the engine writes its own copy, drops the
 * positional rewrite, applies an in-slide `<style>`, or hands a deck with no `style:` anything at all.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { exportGlobalCss } = require('../../../lib/export/author-css.js');
const { packTheme } = require('../../../lib/engine/css.js');

const ROOT = path.join(__dirname, '..', '..', '..');
const latticeCss = fs.readFileSync(path.join(ROOT, 'dist', 'lattice.css'), 'utf8');
const indacoCss = fs.readFileSync(path.join(ROOT, 'palettes', 'indaco', 'indaco.css'), 'utf8');

async function loadEngine() {
  const pg = (await import('../../../lib/playground/index.js')).default;
  pg.addThemes([latticeCss, indacoCss]);
  return pg;
}

const STYLE_FM = ['---', 'palette: indaco', 'style: |', '  h1 { color: rgb(200, 30, 30); }', '  section:nth-of-type(2) h1 { color: rgb(30, 30, 200); }', '  :root { --accent: rgb(10, 120, 60); }', '---', ''].join('\n');
const DECK = `${STYLE_FM}# One\n\n---\n\n# Two\n\n---\n\n# Three\n`;

describe('playground deckStyleCss', () => {
  test("is the CLI export's own exportGlobalCss text for the deck", async () => {
    const pg = await loadEngine();
    const { html } = pg.render(DECK, 'indaco');
    const fm = DECK.match(/^---\n([\s\S]*?)\n---/)[1];
    const css = pg.deckStyleCss(DECK, html);
    assert.equal(css, exportGlobalCss(fm, html));
    assert.match(css, /h1 \{ color: rgb\(200, 30, 30\); \}/, 'the plain rule rides as written');
  });

  test('rewrites a positional rule to the class the engine stamps on that slide', async () => {
    const pg = await loadEngine();
    const { html } = pg.render(DECK, 'indaco');
    const css = pg.deckStyleCss(DECK, html);
    const cls = (css.match(/section\.(lattice-pos-[a-z0-9]+) h1/) || [])[1];
    assert.ok(cls, `the positional rule was not rewritten: ${css}`);
    const sections = html.split('<section').slice(1);
    const carriers = sections.map((s, k) => (s.slice(0, s.indexOf('>')).includes(cls) ? k + 1 : 0)).filter(Boolean);
    assert.deepEqual(carriers, [2], 'only the second slide earns the class');
  });

  test("copies the author's :root tokens onto the slides, as the CLI does", async () => {
    const pg = await loadEngine();
    const css = pg.deckStyleCss(DECK, pg.render(DECK, 'indaco').html);
    assert.match(css, /:where\(section:not\(section \*\)\):not\(\[\\20 root\]\), :root\{--accent: ?rgb\(10, 120, 60\)\}/);
  });

  test('scoped, it is packed as the scoped sheet is, so it ranks against the theme as in the CLI', async () => {
    const pg = await loadEngine();
    const { html, css: sheet } = pg.render(DECK, 'indaco');
    const scoped = pg.deckStyleCss(DECK, html, { scoped: true });
    assert.equal(scoped, packTheme(pg.deckStyleCss(DECK, html)));
    // The theme's heading rule and the author's are raised by the same `article.lattice > section`.
    assert.match(sheet, /article\.lattice > section h2/);
    assert.match(scoped, /article\.lattice > section\.lattice-pos-n0p2 h1 ?\{ color: rgb\(30, 30, 200\); \}/);
    assert.match(scoped, /article\.lattice > section h1 ?\{ color: rgb\(200, 30, 30\); \}/);
    assert.equal(pg.deckStyleCss('# One\n', '', { scoped: true }), '');
  });

  test('a deck with no style: gets nothing, front matter or not', async () => {
    const pg = await loadEngine();
    assert.equal(pg.deckStyleCss('---\npalette: indaco\n---\n# One\n', ''), '');
    assert.equal(pg.deckStyleCss('# One\n', ''), '');
    assert.equal(pg.deckStyleCss('', ''), '');
  });

  test('an in-slide <style> tag is never part of it', async () => {
    const pg = await loadEngine();
    const deck = '---\npalette: indaco\n---\n# One\n\n<style>h1{color:rgb(1,2,3)}</style>\n';
    assert.equal(pg.deckStyleCss(deck, pg.render(deck, 'indaco').html), '');
  });

  test('a nested style: key is not the deck’s', async () => {
    const pg = await loadEngine();
    assert.equal(pg.deckStyleCss('---\nfooter:\n  style: "h1{color:red}"\n---\n# One\n', ''), '');
  });
});
