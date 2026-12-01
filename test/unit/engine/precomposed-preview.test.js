/**
 * The precomposed preview sheet (#3644, lib/engine/index.js "THE PRECOMPOSED PREVIEW SHEET").
 *
 * The docs build composes the default deck's sheet with the engine's own ThemeStore
 * (docs/scripts/sync-playground-assets.mjs), and the Studio's first slide renders with it before
 * lattice.css or the palette is registered. Two things must hold: the engine uses the sheet ONLY
 * where it is the sheet the store would compose, and the store, once registered, wins again.
 */
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { ThemeStore } = require('../../../lib/engine/themes.js');
const { createEngine } = require('../../../lib/engine/index.js');

const ROOT = path.join(__dirname, '..', '..', '..');
const BASE = fs.readFileSync(path.join(ROOT, 'dist', 'lattice.css'), 'utf8');
const CUOIO = fs.readFileSync(path.join(ROOT, 'dist', 'themes', 'cuoio-min.css'), 'utf8');
const DECK = '---\ntheme: cuoio\n---\n\n# Quarterly review\n\nRevenue grew in every region.\n';
const PANES = '---\ntheme: cuoio\n---\n\n<!-- @meta{layout=columns} -->\n\n## Two sides\n\n### Left\n\nOne.\n\n### Right\n\nTwo.\n';
const SENTINEL = '/* precomposed */section{color:red}';

function composed() {
  const store = new ThemeStore();
  store.add('lattice', BASE);
  store.add('cuoio', CUOIO);
  return store.cssFor('cuoio', undefined);
}

describe('preparedPreviewCss', () => {
  test('the build-composed sheet is exactly what a registered engine composes for the default deck', () => {
    const e = createEngine();
    e.addThemes([{ name: 'lattice', css: BASE }, { name: 'cuoio', css: CUOIO }]);
    assert.equal(e.render(DECK, undefined, { preview: true }).css, composed());
  });

  test('used for a preview render of the default deck while neither theme is registered', () => {
    const fresh = createEngine().render(DECK, undefined, { preview: true, preparedPreviewCss: { css: SENTINEL } });
    assert.equal(fresh.css, SENTINEL);
    // …and the html matches what a registered engine renders: the two themes counted as known.
    const e = createEngine();
    e.addThemes([{ name: 'lattice', css: BASE }, { name: 'cuoio', css: CUOIO }]);
    assert.equal(fresh.html, e.render(DECK, undefined, { preview: true }).html);
  });

  test('declined once a host has registered the themes: the store is the source of truth again', () => {
    const e = createEngine();
    e.addThemes([{ name: 'lattice', css: BASE }, { name: 'cuoio', css: CUOIO }]);
    assert.notEqual(e.render(DECK, undefined, { preview: true, preparedPreviewCss: { css: SENTINEL } }).css, SENTINEL);
  });

  test('declined while only one of the two themes is registered (a saved-theme host registers lattice alone)', () => {
    for (const only of [{ name: 'lattice', css: BASE }, { name: 'cuoio', css: CUOIO }]) {
      const e = createEngine();
      e.addThemes([only]);
      assert.notEqual(e.render(DECK, undefined, { preview: true, preparedPreviewCss: { css: SENTINEL } }).css, SENTINEL, only.name);
    }
  });

  test('declined outside a preview, for another theme or size, flat styles, or a deck with panes', () => {
    const opts = { preparedPreviewCss: { css: SENTINEL } };
    assert.notEqual(createEngine().render(DECK, undefined, opts).css, SENTINEL, 'not a preview');
    assert.notEqual(createEngine().render(DECK.replace('cuoio', 'indaco'), undefined, { ...opts, preview: true }).css, SENTINEL, 'another theme');
    assert.notEqual(createEngine().render(DECK.replace('theme: cuoio', 'theme: cuoio\nsize: 4:3'), undefined, { ...opts, preview: true }).css, SENTINEL, 'another size');
    assert.notEqual(createEngine().render(DECK, undefined, { ...opts, preview: true, styles: 'flat' }).css, SENTINEL, 'flat styles');
    assert.notEqual(createEngine().render(PANES, undefined, { ...opts, preview: true }).css, SENTINEL, 'panes');
  });

  test('the borrowed theme knowledge ends with the render', () => {
    const e = createEngine();
    e.render(DECK, undefined, { preview: true, preparedPreviewCss: { css: SENTINEL } });
    assert.equal(e.hasTheme('cuoio'), false);
    assert.notEqual(e.render(DECK, undefined, { preview: true }).css, SENTINEL);
  });
});
