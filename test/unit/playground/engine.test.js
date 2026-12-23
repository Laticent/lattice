/**
 * Unit: the browser playground engine (lib/playground/index.js).
 *
 * The playground runs the owned engine client-side (Marp was retired in P4;
 * this entry no longer bundles marp-core — see lib/playground/index.js). This
 * test imports the SHIPPING engine module and asserts it produces the same
 * structural output the build path does — so the playground can't silently
 * drift from the PDF:
 *
 *   1. verdict-grid checks, composed into pills (a shared kernel token plugin), appear in the render,
 *      proving the shared plugins (lib/integrations/markdown-it/plugins.js) are wired.
 *   2. slide count matches the number of `---`-separated slides.
 *   3. render() returns { html, css } for the requested theme.
 *
 * The owned engine works in Node (the same way
 * test/unit/parsing/markdown-it-plugins.test.js uses it), so the engine
 * module imports and renders here without a browser.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..');
const latticeCss = fs.readFileSync(path.join(ROOT, 'dist', 'lattice.css'), 'utf8');
const cuoioCss = fs.readFileSync(path.join(ROOT, 'palettes', 'cuoio', 'cuoio.css'), 'utf8');

// lib/playground/index.js is an ESM module; dynamic import() loads it from CJS.
// In Node `typeof window === 'undefined'`, so the window.LatticePlayground
// assignment is skipped and the default export is the engine API.
async function loadEngine() {
  const mod = await import('../../../lib/playground/index.js');
  const pg = mod.default;
  pg.addThemes([latticeCss, cuoioCss]);
  return pg;
}

describe('playground engine', () => {
  test('renders verdict-grid checks in pills (token plugins are wired)', async () => {
    const pg = await loadEngine();
    const md = [
      '<!-- @meta{layout=verdict-grid} -->',
      '',
      '## Which option meets the criteria.',
      '',
      '- **Folder shape.**',
      '  - [x] Self-contained per component',
      '  - [-] Familiar pattern',
      '  - [!] No room for transform.js',
      '  - [?] Vendor roadmap',
      '  - [ ] Not assessed yet',
    ].join('\n');
    const { html, css } = pg.render(md, 'cuoio');
    assert.ok(typeof html === 'string' && html.length > 0, 'html produced');
    assert.ok(typeof css === 'string' && css.length > 0, 'css produced');
    // verdictGridBadges composes each marker item into a pill holding the check — `[!]` is
    // the red cross, and `[ ]` is the open ring here as in every layout.
    for (const [sem, shape] of [['pass', 'state-full'], ['warn', 'state-half'], ['fail', 'state-empty'], ['unknown', 'state-unknown'], ['todo', 'state-todo']]) {
      assert.match(html, new RegExp(`<span class="lat-pill-lead"><span class="state ${sem} ${shape} lat-state"`), `${sem} check in a pill`);
    }
    assert.doesNotMatch(html, /class="badge/, 'no hand-built badge');
  });

  test('slide count matches `---` separators', async () => {
    const pg = await loadEngine();
    const md = ['# One', '', '---', '', '# Two', '', '---', '', '# Three'].join('\n');
    const { html } = pg.render(md, 'cuoio');
    const slides = (html.match(/<\/section>/g) || []).length;
    assert.equal(slides, 3, 'three slides rendered');
  });

  test('checklist state markers are decoded (shared plugin parity)', async () => {
    const pg = await loadEngine();
    const md = ['<!-- @meta{layout=checklist} -->', '', '## Done', '', '- [x] Shipped', '- [ ] Pending'].join('\n');
    const { html } = pg.render(md, 'cuoio');
    assert.match(html, /class="[^"]*state pass state-full[^"]*"/, 'checklist pass state applied');
  });

  test('hasTheme reflects registered themes', async () => {
    const pg = await loadEngine();
    assert.equal(pg.hasTheme('cuoio'), true);
    assert.equal(pg.hasTheme('does-not-exist'), false);
  });

  test('render() reports the @size box so hosts fit-scale the real slide', async () => {
    const pg = await loadEngine();
    const hd = pg.render('# A\n', 'cuoio');
    assert.deepEqual({ width: hd.width, height: hd.height }, { width: 1280, height: 720 });
    // A `size: 4K` deck reports its 3840-wide box — the preview divides by this,
    // not a hardcoded 1280 (the bug where 4K previewed 3× oversized + exported
    // a cropped page). cuoio.css declares `@size 4K 3840px 2160px`.
    const k = pg.render('---\nsize: 4K\n---\n# A\n', 'cuoio');
    assert.deepEqual({ width: k.width, height: k.height }, { width: 3840, height: 2160 });
  });

  // `flatCss` is the flat-mode stylesheet (render(…, { styles: 'flat' })). This
  // wrapper rebuilds the engine's result field by field, and it silently dropped the field
  // on the first attempt — the Studio's `?? out.css` fallback then shipped the black
  // Read · Article charts again with nothing failing. Pin the pass-through here.
  test('passes flatCss through only when asked, beside the unchanged preview css', async () => {
    const pg = await loadEngine();
    const deck = '---\npalette: cuoio\n---\n\n# Hi\n';
    const plain = pg.render(deck, 'cuoio');
    assert.equal(plain.flatCss, undefined, 'no flatCss unless the caller asks');
    const flat = pg.render(deck, 'cuoio', { styles: 'flat' });
    assert.deepEqual(pg.render(deck, 'cuoio', { styles: 'scoped' }), plain, "'scoped' is the default, named");
    assert.equal(flat.css, plain.css, 'the preview css is unchanged by the option');
    assert.equal(typeof flat.flatCss, 'string');
    // The re-host arm, written as the CLI ships it — the selector Read · Article needs.
    assert.match(flat.flatCss, /,\s*figure\.chart-frame \.radar-ring[,{]/);
    assert.doesNotMatch(flat.css, /,\s*figure\.chart-frame \.radar-ring[,{]/);
  });

  // An unknown mode must not fall back to 'scoped' — a silent fallback is how #2344 shipped
  // black charts. 'baked' is a real mode, but not a stylesheet, so it names bakeSvg().
  test('rejects an unknown styles mode, and points baked at bakeSvg', async () => {
    const pg = await loadEngine();
    const deck = '# Hi\n';
    assert.throws(() => pg.render(deck, 'cuoio', { styles: 'flta' }), /unknown styles mode "flta"/);
    assert.throws(() => pg.render(deck, 'cuoio', { styles: 'baked' }), /bakeSvg/);
  });
});

