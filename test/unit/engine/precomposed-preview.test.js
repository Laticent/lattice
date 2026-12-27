/**
 * The precomposed preview sheet (#3644, lib/engine/index.js "THE PRECOMPOSED PREVIEW SHEET").
 *
 * The docs build composes the default deck's sheet with the engine's own ThemeStore
 * (docs/scripts/sync-playground-assets.mjs), and the Studio's first slide renders with it before
 * feybon.css or the palette is registered. Two things must hold: the engine uses the sheet ONLY
 * where it is the sheet the store would compose, and the store, once registered, wins again.
 */
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { ThemeStore } = require('../../../lib/engine/themes.js');
const { createEngine } = require('../../../lib/engine/index.js');

const ROOT = path.join(__dirname, '..', '..', '..');
const BASE = fs.readFileSync(path.join(ROOT, 'dist', 'feybon.css'), 'utf8');
const CUOIO = fs.readFileSync(path.join(ROOT, 'dist', 'palettes-min', 'cuoio-min.css'), 'utf8');
const CUOIO_DARK = fs.readFileSync(path.join(ROOT, 'dist', 'palettes-min', 'cuoio-dark-min.css'), 'utf8');
const DECK = '---\npalette: cuoio\n---\n\n# Quarterly review\n\nRevenue grew in every region.\n';
const PANES = '---\npalette: cuoio\n---\n\n<!-- @meta{layout=columns} -->\n\n## Two sides\n\n### Left\n\nOne.\n\n### Right\n\nTwo.\n';
const SENTINEL = '/* precomposed */section{color:red}';

function composed() {
  const store = new ThemeStore();
  store.add('feybon', BASE);
  store.add('cuoio', CUOIO);
  return store.cssFor('cuoio', undefined);
}

describe('preparedPreviewCss', () => {
  test('the build-composed sheet is exactly what a registered engine composes for the default deck', () => {
    const e = createEngine();
    e.addThemes([{ name: 'feybon', css: BASE }, { name: 'cuoio', css: CUOIO }]);
    assert.equal(e.render(DECK, undefined, { preview: true }).css, composed());
  });

  test('used for a preview render of the default deck while neither theme is registered', () => {
    const fresh = createEngine().render(DECK, undefined, { preview: true, preparedPreviewCss: { css: SENTINEL } });
    assert.equal(fresh.css, SENTINEL);
    // …and the html matches what a registered engine renders: the two themes counted as known.
    const e = createEngine();
    e.addThemes([{ name: 'feybon', css: BASE }, { name: 'cuoio', css: CUOIO }]);
    assert.equal(fresh.html, e.render(DECK, undefined, { preview: true }).html);
  });

  test('declined once a host has registered the themes: the store is the source of truth again', () => {
    const e = createEngine();
    e.addThemes([{ name: 'feybon', css: BASE }, { name: 'cuoio', css: CUOIO }]);
    assert.notEqual(e.render(DECK, undefined, { preview: true, preparedPreviewCss: { css: SENTINEL } }).css, SENTINEL);
  });

  test('declined while only one of the two themes is registered (a saved-theme host registers feybon alone)', () => {
    for (const only of [{ name: 'feybon', css: BASE }, { name: 'cuoio', css: CUOIO }]) {
      const e = createEngine();
      e.addThemes([only]);
      assert.notEqual(e.render(DECK, undefined, { preview: true, preparedPreviewCss: { css: SENTINEL } }).css, SENTINEL, only.name);
    }
  });

  test('declined outside a preview, for another theme or size, flat styles, or a deck with panes', () => {
    const opts = { preparedPreviewCss: { css: SENTINEL } };
    assert.notEqual(createEngine().render(DECK, undefined, opts).css, SENTINEL, 'not a preview');
    assert.notEqual(createEngine().render(DECK.replace('cuoio', 'indaco'), undefined, { ...opts, preview: true }).css, SENTINEL, 'another theme');
    assert.notEqual(createEngine().render(DECK.replace('palette: cuoio', 'palette: cuoio\nsize: 4:3'), undefined, { ...opts, preview: true }).css, SENTINEL, 'another size');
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

// THE DARK TWIN (lib/engine/index.js "THE DARK TWIN"): `cuoio-dark` is `@import 'cuoio'; :root{color-scheme:dark}`, so the
// prepared Cuoio sheet serves it with that one rule packed and appended. The Studio's dark first slide then loads the one
// sheet a light one does. What must hold: the same html as a registered engine, and the same sheet once the mode rule is
// set aside, on real decks; the rule is the last `color-scheme` in both sheets, so the cascade is the same.
const DARK_RULE = /article\.feybon > :where\(section\):not\(\[\\20 root\]\)\s*\{\s*color-scheme\s*:\s*dark\s*;?\s*\}/g;
const withoutDark = (css) => css.replace(DARK_RULE, '').replace(/\n{2,}/g, '\n');
const registeredDark = () => {
  const e = createEngine();
  e.addThemes([{ name: 'feybon', css: BASE }, { name: 'cuoio', css: CUOIO }, { name: 'cuoio-dark', css: CUOIO_DARK }]);
  return e;
};

describe('preparedPreviewCss for the dark twin', () => {
  test('a cuoio-dark preview renders from the prepared sheet plus the dark rule, with the html a registered engine renders', () => {
    const light = composed();
    const fresh = createEngine().render(DECK, 'cuoio-dark', { preview: true, preparedPreviewCss: { css: light } });
    assert.ok(fresh.css.startsWith(light), 'the prepared sheet, as it came');
    assert.equal(fresh.css.slice(light.length), 'article.feybon > :where(section):not([\\20 root]){color-scheme:dark}');
    assert.equal(fresh.html, registeredDark().render(DECK, 'cuoio-dark', { preview: true }).html);
  });

  test('on every baseline and example deck without panes: the same html, and the same sheet with the mode rule set aside', () => {
    const light = composed();
    const reg = registeredDark();
    const decks = ['test/integration/baseline-decks', 'examples'].flatMap((d) =>
      fs.readdirSync(path.join(ROOT, d)).filter((n) => n.endsWith('.md')).map((n) => path.join(d, n)));
    let served = 0;
    for (const f of decks) {
      const md = fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^(---\n[\s\S]*?)^(palette|size):.*\n/gm, '$1');
      const fresh = createEngine().render(md, 'cuoio-dark', { preview: true, preparedPreviewCss: { css: light } });
      if (!fresh.css.startsWith(light)) continue; // a deck with panes composes its own sheet: declined, as for light
      served++;
      const want = reg.render(md, 'cuoio-dark', { preview: true });
      assert.equal(fresh.html, want.html, `${f}: html`);
      assert.equal(withoutDark(fresh.css), withoutDark(want.css), `${f}: the sheet without the mode rule`);
      for (const [name, css] of [['prepared', fresh.css], ['composed', want.css]]) {
        const rules = [...css.matchAll(DARK_RULE)];
        assert.equal(rules.length, 1, `${f}: one dark rule in the ${name} sheet`);
        assert.ok(!css.includes('color-scheme', rules[0].index + rules[0][0].length), `${f}: the dark rule is the last color-scheme in the ${name} sheet`);
      }
    }
    assert.ok(served >= 100, `at least 100 decks were served from the prepared sheet (${served})`);
  });

  test('declined once a host has registered cuoio-dark itself', () => {
    const e = createEngine();
    e.addThemes([{ name: 'cuoio-dark', css: CUOIO_DARK }]);
    assert.notEqual(e.render(DECK, 'cuoio-dark', { preview: true, preparedPreviewCss: { css: SENTINEL } }).css.slice(0, SENTINEL.length), SENTINEL);
  });
});

// EVERY SHIPPED PALETTE (theme-font-urls.mjs `composePreviewSheets`): the build stages Cuoio's sheet whole and, for each
// other palette, only the end that differs. What must hold for each, light and dark: the joined sheet is the one a
// registered engine composes (runs of blank lines aside, and in dark the mode rule set aside), and the html is the same.
describe('preparedPreviewCss for every shipped palette', async () => {
  const urls = await import('../../../docs/src/lib/theme-font-urls.mjs');
  const min = (name) => fs.readFileSync(path.join(ROOT, 'dist', 'palettes-min', `${name}-min.css`), 'utf8');
  const shipped = fs.readdirSync(path.join(ROOT, 'dist', 'palettes-min')).filter((n) => n.endsWith('-min.css')).map((n) => n.slice(0, -'-min.css'.length));
  const base = urls.prepareThemeFontUrls(BASE);
  const { sheet, tails } = urls.composePreviewSheets(ThemeStore, base, min);
  const registered = createEngine();
  registered.addThemes([{ name: 'feybon', css: urls.stripPluginFaces(base) }, ...shipped.map((name) => ({ name, css: min(name) }))]);
  const squash = (css) => css.replace(/(?<!\\)\n{2,}/g, '\n');
  const sheetOf = (name) => (name === urls.PREPARED_PREVIEW_PALETTE ? sheet : urls.joinPreviewTail(sheet, tails.get(name)));

  test('covers every palette the build ships, so none is left on the slow path', () => {
    assert.deepEqual([...urls.PREPARED_PALETTES], shipped.filter((n) => !n.endsWith('-dark')).sort());
    assert.deepEqual([...tails.keys()].sort(), urls.PREPARED_PALETTES.filter((n) => n !== urls.PREPARED_PREVIEW_PALETTE));
  });

  const slides = (md) => md.replace(/^(---\n[\s\S]*?)^(palette|size|color-mode):.*\n/gm, '$1');
  const GALLERY = slides(fs.readFileSync(path.join(ROOT, 'test/integration/baseline-decks/gallery.md'), 'utf8'));
  for (const name of urls.PREPARED_PALETTES) {
    for (const mode of ['light', 'dark']) {
      const theme = urls.preparedThemeFor(name, mode);
      if (mode === 'dark' && theme === name) continue; // no dark twin ships: dark renders the palette itself
      test(`${theme}: the sheet and the html a registered engine renders`, () => {
        const css = sheetOf(name);
        for (const md of [slides(DECK), GALLERY]) {
          const fresh = createEngine().render(md, theme, { preview: true, preparedPreviewCss: { css, palette: name } });
          const want = registered.render(md, theme, { preview: true });
          assert.equal(fresh.html, want.html);
          assert.ok(fresh.css.startsWith(css), 'served from the prepared sheet');
          if (mode === 'light') assert.ok(squash(fresh.css) === squash(want.css), 'the composed sheet');
          else {
            assert.ok(withoutDark(fresh.css) === withoutDark(want.css), 'the composed sheet, the mode rule aside');
            for (const out of [fresh.css, want.css]) {
              const rules = [...out.matchAll(DARK_RULE)];
              assert.equal(rules.length, 1);
              assert.ok(!out.includes('color-scheme', rules[0].index + rules[0][0].length), 'the mode rule is the last color-scheme');
            }
          }
        }
      });
    }
  }

  test('a sheet serves only the palette it is for', () => {
    const opts = { preview: true, preparedPreviewCss: { css: SENTINEL, palette: 'indaco' } };
    assert.equal(createEngine().render(slides(DECK), 'indaco', opts).css, SENTINEL);
    for (const other of ['cuoio', 'cuoio-dark', 'onyx']) assert.ok(!createEngine().render(slides(DECK), other, opts).css.startsWith(SENTINEL), other);
    const e = createEngine();
    e.addThemes([{ name: 'indaco', css: min('indaco') }]);
    assert.ok(!e.render(slides(DECK), 'indaco', opts).css.startsWith(SENTINEL), 'a registered indaco wins');
  });

  test('a palette that cannot share the base fails the build, and a file that is not a tail never joins', () => {
    const withFont = (name) => (name === 'indaco' ? `${min(name)}\n@font-face{font-family:x;src:url(fonts/x.woff2)}` : min(name));
    assert.throws(() => urls.composePreviewSheets(ThemeStore, base, (n) => (n === 'indaco' ? `@import url("https://x/y.css");${min(n)}` : min(n))), /preview/);
    assert.throws(() => urls.composePreviewSheets(ThemeStore, base, withFont), /unprepared URL/);
    assert.throws(() => urls.joinPreviewTail(sheet, '<!doctype html>'), /not a preview tail/);
  });
});
