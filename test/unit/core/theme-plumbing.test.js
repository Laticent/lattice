/**
 * THEME PLUMBING (P0) — the keys a theme RECOMMENDS (`palette`, `color-mode`, `mode`, `chart-finish`, `color-intensity`,
 * a finish's strength and mask) and the theme TOKENS, wired through every path before any theme sets them.
 * engineering/decisions/2026-11-20-deck-preset-study.md §5 D1 and D10, §8 Phase 0.
 *
 * No shipped theme sets these keys yet (they arrive in the later waves), so every arm runs on a
 * PROBE theme swapped in with `withThemeTable`, and each claim carries its control: the same deck
 * without the theme, or with the key written, renders the old way. The runtime arm patches the real
 * dist/lattice-runtime.js the same way, because that bundle evaluates its own copy of the table.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..', '..', '..');
const latticeEngine = require(path.join(ROOT, 'lib/engine'));
const fmk = require(path.join(ROOT, 'lib/core/front-matter-key.js'));
const { topLevelRegisterValue, frontMatterValue, withThemeTable, DECK_THEMES } = fmk;
const { themeTokenClass, themeTokenClassFromFrontMatter, themeTokensCss, themeTokenProblem } = require(path.join(ROOT, 'lib/core/resolve-theme.js'));
const { resolvePalette } = require(path.join(ROOT, 'lib/core/resolve-palette.js'));
const { deckColorModeToken, readFrontMatterColorMode } = require(path.join(ROOT, 'lib/core/resolve-color-mode.js'));
const { finishAxisClassesFromFrontMatter, finishClassesFromFrontMatter, isFinishAxisToken } = require(path.join(ROOT, 'lib/core/resolve-finish.js'));
const { ownFrontMatterValue } = fmk;
const { chartFinishFromFrontMatter } = require(path.join(ROOT, 'lib/core/resolve-chart-finish.js'));
const { withBundleFrontMatter } = require(path.join(ROOT, 'lib/export/bundle-front-matter.js'));
const { readTheme } = require(path.join(ROOT, 'tools/export-marp.js'));
const { isSurfaceRegisterToken } = require(path.join(ROOT, 'lib/core/surface-registers.js'));

/** The probe: every recommendation key, a multi-word value on both multi-word keys, and one token. */
const PROBE = {
  label: 'Probe',
  desc: 'test only',
  values: { palette: 'cuoio', 'color-mode': 'dark', drawing: 'sketch', 'chart-finish': 'etch', 'color-intensity': 'vivid', finish: 'atrium 40 clear', 'heading-rule': 'short' },
  tokens: { '--rule-w': '2px' },
};
const TABLE = { ...DECK_THEMES, probe: PROBE };
const withProbe = (fn) => withThemeTable(TABLE, fn);

const deck = (fm, body = '## Two\n\nBody.') => ['---', ...fm, '---', '', '# Cover', '', '---', '', body].join('\n');
const classesOf = (html) => [...new JSDOM(html).window.document.querySelectorAll('section')]
  .map((s) => (s.getAttribute('class') || '').split(/\s+/).filter(Boolean));

/* ── The kernel ─────────────────────────────────────────────────────────────────────────── */

test('kernel: an absent or empty top-level key reads as the theme; a written one wins; a nested one is not the key', () => {
  withProbe(() => {
    assert.equal(topLevelRegisterValue('theme: probe', 'palette'), 'cuoio');
    assert.equal(topLevelRegisterValue('theme: probe\npalette:', 'palette'), 'cuoio', 'an empty key says nothing');
    assert.equal(topLevelRegisterValue('theme: probe\npalette: # todo', 'palette'), 'cuoio', 'a comment-only key says nothing');
    assert.equal(topLevelRegisterValue('theme: probe\npalette: indaco', 'palette'), 'indaco', 'the deck wins');
    assert.equal(topLevelRegisterValue('theme: probe\nfoo:\n  palette: indaco', 'palette'), 'cuoio', 'a nested theme: is not the deck key');
    assert.equal(topLevelRegisterValue('pptx:\n  theme: probe', 'palette'), null, 'a nested theme: drives nothing');
    assert.equal(frontMatterValue('theme: probe', 'finish'), 'atrium 40 clear', 'multi-word, verbatim');
    assert.equal(frontMatterValue('theme: probe', 'chart-finish'), 'etch', 'a loose key');
    // Control: the same reads with no theme.
    assert.equal(topLevelRegisterValue('palette: indaco', 'palette'), 'indaco');
    assert.equal(topLevelRegisterValue('heading-rule: short', 'palette'), null);
    // A key outside the family reads exactly as the strict reader does.
    assert.equal(topLevelRegisterValue('theme: probe\nfooter:', 'footer'), '');
  });
  // The table is restored: outside the probe, `probe` is no theme.
  assert.equal(topLevelRegisterValue('theme: probe', 'palette'), null);
});

test('kernel: the palette a theme names keeps its case; each chart-finish key the deck writes beats the theme on its own axis', () => {
  withThemeTable({ ...TABLE, cased: { label: 'C', desc: '', values: { palette: 'NoirStudio' } } }, () => {
    assert.equal(topLevelRegisterValue('theme: cased', 'palette'), 'NoirStudio');
  });
  withProbe(() => {
    assert.equal(chartFinishFromFrontMatter('theme: probe'), 'etch vivid');
    assert.equal(chartFinishFromFrontMatter('theme: probe\nchart-finish: tone'), 'tone vivid', 'the finish the deck wrote wins; the theme keeps the intensity');
    assert.equal(chartFinishFromFrontMatter('theme: probe\ncolor-intensity: muted'), 'etch muted', 'the intensity the deck wrote wins');
    assert.equal(chartFinishFromFrontMatter('theme: probe\nchart-finish:'), 'etch vivid', 'an empty key says nothing');
    assert.equal(chartFinishFromFrontMatter('theme: probe\nmarks: pigment'), 'etch vivid', 'the retired marks: renders nothing');
  });
});

test('kernel: the color mode yields to the deck\'s own key and a -dark theme, never to a class word', () => {
  withProbe(() => {
    assert.equal(deckColorModeToken('theme: probe'), 'dark');
    assert.equal(readFrontMatterColorMode('---\ntheme: probe\n---\n'), 'dark');
    assert.equal(deckColorModeToken('theme: probe\ncolor-mode: light'), 'color-light', 'the deck key wins');
    assert.equal(deckColorModeToken('theme: probe\npalette: cuoio-dark'), '', 'a -dark theme pins the scheme');
    // A color word in the deck-wide `class:` is pre-1.0 and never stamped, so it pins nothing: the theme applies.
    for (const t of ['dark', 'light', 'print', 'color-light', 'color-system', 'color-inherited']) {
      assert.equal(deckColorModeToken(`theme: probe\nclass: ${t} kpi`), 'dark', `class: ${t}`);
    }
  });
  assert.equal(deckColorModeToken('class: light'), '', 'control');
});

test('kernel: the finish render read takes the theme per axis; the what-did-the-deck-write read does not', () => {
  withProbe(() => {
    assert.deepEqual(finishAxisClassesFromFrontMatter('theme: probe'), ['finish-40', 'finish-clear']);
    // The deck's strength wins on its axis; the theme keeps the name and the mask.
    assert.deepEqual(finishClassesFromFrontMatter('theme: probe\nfinish: 80'), ['finish', 'finish-atrium', 'finish-80', 'finish-clear']);
    assert.equal(ownFrontMatterValue('theme: probe', 'finish'), null, 'the linter-facing read sees only what the deck wrote');
  });
});

test('export + engine agree on the deck class under a recommended color mode (#1416 class)', () => {
  const { withSanitizedDeckClass, deckClassTokensFromFrontMatter } = require(path.join(ROOT, 'lib/core/deck-class-register.js'));
  withProbe(() => {
    const src = deck(['theme: probe', 'class: color-system lead']);
    const exported = withSanitizedDeckClass(src).match(/^class:[ \t]*(.*)$/m)?.[1] ?? '';
    assert.deepEqual(deckClassTokensFromFrontMatter('theme: probe\nclass: color-system lead'), exported.split(/\s+/).filter(Boolean));
  });
});

test('lint: a recommended theme is not reported as a line the deck wrote', () => {
  const { lintText } = require(path.join(ROOT, 'lib/authoring/lint'));
  const unknownTheme = (md) => lintText(md, {}).filter((f) => f.rule === 'unknown-palette').length;
  withThemeTable({ ...TABLE, saved: { label: 'S', desc: '', values: { palette: 'my-saved-palette' } } }, () => {
    assert.equal(unknownTheme(deck(['theme: saved'])), 0, 'the deck wrote no theme');
    assert.equal(unknownTheme(deck(['theme: saved', 'palette: nosuchtheme'])), 1, 'control: a written typo is still reported');
  });
});

/* ── Theme tokens (D10) ────────────────────────────────────────────────────────────────── */

test('tokens: only a theme that sets tokens stamps a class and emits CSS', () => {
  for (const name of Object.keys(DECK_THEMES)) assert.equal(themeTokenClass(name), '', `${name} sets no tokens and stamps nothing`);
  assert.equal(themeTokensCss(), '', 'no shipped theme emits CSS, so the bundle is unchanged');
  withProbe(() => {
    assert.equal(themeTokenClass('Probe'), 'theme-probe');
    assert.deepEqual(themeTokenClassFromFrontMatter('theme: probe'), ['theme-probe']);
    assert.deepEqual(themeTokenClassFromFrontMatter('pptx:\n  theme: probe'), [], 'top-level only');
    assert.equal(themeTokensCss(), 'section.theme-probe {\n  --rule-w: 2px;\n}');
    assert.ok(isSurfaceRegisterToken('theme-probe'), 'the token rides a split page like every deck register');
  });
  assert.ok(!isSurfaceRegisterToken('theme-probe'), 'control: outside the probe, no such token');
});

test('tokens: a value that breaks a house rule fails the build, not a slide', () => {
  assert.equal(themeTokenProblem('--rule-w', '2px'), null);
  assert.equal(themeTokenProblem('--rail-w', 'calc(var(--sp-card-w) * 2)'), null);
  assert.match(themeTokenProblem('rule-w', '2px'), /custom-property/);
  assert.match(themeTokenProblem('--fs-title', '40px'), /HARD RULE #4/);
  assert.match(themeTokenProblem('--rule-color', '#ff0000'), /hex/, 'HARD RULE #3');
  for (const bad of ['red}section{color:red', '1px; color: red', '1px</style><script>', '2px !important', '/* x */ 1px']) {
    assert.ok(themeTokenProblem('--rule-w', bad), `refused: ${bad}`);
  }
  assert.throws(() => themeTokensCss({ bad: { values: {}, tokens: { '--x': '#fff' } } }), /theme bad/);
});

/* ── The engine (lib/engine + lib/integrations/markdown-it/plugins.js) ─────────────────── */

test('engine: the palette a theme names renders the palette a written `palette:` does', () => {
  const engine = latticeEngine.createEngine();
  // Two stand-in palettes, each marking its own CSS, so the assertion reads which one the engine picked.
  engine.addThemes(['/* @theme cuoio */\nsection { --probe-palette: cuoio; }', '/* @theme indaco */\nsection { --probe-palette: indaco; }']);
  const palette = (md) => (engine.render(md).css.match(/--probe-palette: (\w+)/) || [])[1] ?? null;
  withProbe(() => {
    assert.equal(palette(deck(['theme: probe'])), 'cuoio', 'the palette the theme names is the palette');
    assert.equal(palette(deck(['theme: probe', 'palette: indaco'])), 'indaco', 'a written theme still wins');
    assert.equal(palette(deck(['theme: probe'])), palette(deck(['palette: cuoio'])));
  });
  // Control: outside the probe the unknown theme recommends nothing.
  assert.equal(palette(deck(['theme: probe'])), null);
});

test('engine: the theme stamps its color mode, hand, marks, finish and token class on every slide', () => {
  const engine = latticeEngine.createEngine();
  withProbe(() => {
    for (const cls of classesOf(engine.render(deck(['theme: probe'])).html)) {
      for (const t of ['dark', 'sketch', 'chart-finish-etch', 'color-intensity-vivid', 'finish-40', 'finish-clear', 'theme-probe', 'heading-rule-short']) {
        assert.ok(cls.includes(t), `${t} in ${cls.join(' ')}`);
      }
    }
    // Every key the deck writes wins over its recommendation.
    const own = classesOf(engine.render(deck(['theme: probe', 'color-mode: light', 'drawing: clean', 'chart-finish: pigment', 'color-intensity: muted', 'finish: 80'])).html);
    for (const cls of own) {
      assert.ok(cls.includes('color-light') && !cls.includes('dark'), cls.join(' '));
      assert.ok(!cls.includes('sketch') && !cls.includes('chart-finish-etch') && !cls.includes('finish-40'), cls.join(' '));
      assert.ok(cls.includes('finish-80') && cls.includes('finish-clear') && cls.includes('finish-atrium'), `the theme keeps the other axes: ${cls.join(' ')}`);
    }
    // A pre-1.0 `class: light` is refused: the theme's color mode applies (lint moves the word to `color-mode:`).
    for (const cls of classesOf(engine.render(deck(['theme: probe', 'class: light'])).html)) {
      assert.ok(cls.includes('dark') && !cls.includes('light'), cls.join(' '));
    }
  });
  // Control: the shipped themes stamp none of it.
  for (const cls of classesOf(engine.render(deck(['theme: editorial'])).html)) {
    assert.ok(!cls.some((t) => t.startsWith('theme-') || t === 'dark' || t === 'sketch' || isFinishAxisToken(t)), cls.join(' '));
  }
});

/* ── The CLI palette, Export-to-Marp ────────────────────────────────────────────────────── */

test('cli + export: the palette pick and the Marp bundle take the palette the theme names', () => {
  withProbe(() => {
    assert.equal(resolvePalette({ md: deck(['theme: probe']), env: {} }).name, 'cuoio');
    assert.equal(resolvePalette({ md: deck(['theme: probe', 'palette: indaco']), env: {} }).name, 'indaco');
    assert.equal(resolvePalette({ md: deck(['theme: probe']), cliArg: 'indaco', env: {} }).name, 'indaco', 'the CLI argument still wins');
    assert.equal(readTheme(deck(['theme: probe'])), 'cuoio');
    // The probe recommends the default palette, which the bundle's own default already is: no line.
    const top = (bundle) => bundle.slice(0, bundle.indexOf('\n---\n') + 5);
    assert.equal(top(withBundleFrontMatter(deck(['theme: probe']))), '---\nmarp: true\n---\n');
    const own = withBundleFrontMatter(deck(['palette: indaco', 'theme: probe']));
    assert.equal((top(own).match(/^theme:/gm) || []).length, 1, 'a written palette is kept, never doubled');
    assert.match(top(own), /^theme: indaco$/m);
  });
  // A theme that recommends another palette: Marp picks the theme, so the bundle writes the palette as Marp's theme:.
  withThemeTable({ ...TABLE, ink: { label: 'Ink', desc: 'probe', values: { palette: 'indaco' } } }, () => {
    const baked = withBundleFrontMatter(deck(['theme: ink']));
    assert.match(baked, /^---\nmarp: true\ntheme: indaco\n---\n/); // rename-vocabulary: keep
  });
  // Control: no theme, no palette line; and the deck's own theme: (the look) never reaches Marp's top.
  const plain = withBundleFrontMatter(deck(['theme: editorial']));
  assert.doesNotMatch(plain.slice(0, plain.indexOf('\n---\n') + 5), /^theme:/m);
  assert.equal(readTheme(deck(['palette: cuoio  # brand'])), 'cuoio', 'a trailing comment no longer drops the palette');
});

/* ── The browser runtime (lib/runtime), the export path's renderer ──────────────────────── */

const RUNTIME_BUNDLE = path.join(ROOT, 'dist', 'lattice-runtime.js');
const { frontMatterBlock } = require(path.join(ROOT, 'lib/core/deck-front-matter.js'));

function runtimeWithProbe(deckSource, markup) {
  const bundle = fs.readFileSync(RUNTIME_BUNDLE, 'utf8');
  // The bundle evaluates its own copy of the table, so the probe goes in the same way `withThemeTable`
  // swaps it, at the one line the module seeds it from. A bundle without the line predates P0.
  assert.ok(bundle.includes('activeTable = DECK_THEMES;'), 'dist/lattice-runtime.js predates the theme plumbing — run `npm run build`.');
  const patched = bundle.replace('activeTable = DECK_THEMES;', `activeTable = Object.assign({}, DECK_THEMES, { probe: ${JSON.stringify(PROBE)} });`);
  const dom = new JSDOM(
    `<!DOCTYPE html><html><head></head><body>${markup}${frontMatterBlock(deckSource)}</body></html>`,
    { url: 'https://example.test/deck.html', runScripts: 'dangerously', pretendToBeVisual: true },
  );
  dom.window.fetch = () => Promise.reject(new Error('baked: no fetch expected'));
  const el = dom.window.document.createElement('script');
  el.textContent = patched;
  dom.window.document.body.appendChild(el);
  return new Promise((r) => setTimeout(() => r(dom.window.document), 1000));
}

test('runtime: stamps the theme color mode, finish and token class from a baked block', async () => {
  const markup = '<section class="content"><h2>One</h2></section>';
  const on = await runtimeWithProbe(deck(['theme: probe']), markup);
  const cls = on.querySelector('section').className.split(/\s+/);
  for (const t of ['dark', 'finish-atrium', 'finish-40', 'finish-clear', 'theme-probe', 'heading-rule-short']) assert.ok(cls.includes(t), `${t} in ${cls.join(' ')}`);
  const off = await runtimeWithProbe(deck(['theme: editorial']), markup);
  const offCls = off.querySelector('section').className;
  assert.ok(!/\b(dark|theme-|finish-40|finish-clear)\b/.test(offCls), `control: ${offCls}`);
});
