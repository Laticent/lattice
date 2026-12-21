/**
 * Unit: lattice-engine (the native Marpit re-implementation, P1).
 *
 * Contract tests — the engine reproduces Marpit's token/attribute contract
 * the Lattice plugins bind to (slide splitting, directive application,
 * `![bg]` consumption, math) and composes the real plugins + transformer
 * registry. twemoji is the one intentional divergence from marp-core's
 * historical behavior (emoji render via font, not <img class="emoji">) per
 * engineering/decisions/2026-06-10-marp-replacement-proposal.md. (marp-core
 * was retired as a comparison target in the P4 pivot — no differential-parity
 * test against it remains; see engineering/decisions/2026-06-12-p4-regression-gate-retire-marp.md.)
 */

const { test, describe } = require('node:test');
const { themeEntries, themePath } = require('../../../lib/palette/files.js');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createEngine } = require('../../../lib/engine');
const { engineThemes } = require('../../../lib/engine/test-seams.js');
const { applyFinishLayerToHtml } = require('../../../lib/integrations/markdown-it/plugins');
const { composeCss, parseSizes, scaffold, orientationFor, orientationCss } = require('../../../lib/engine/css');

const ROOT = path.join(__dirname, '..', '..', '..');

// Stub themes keyed by @theme name — enough for the structural HTML contract
// (real palettes @import 'lattice'; the page/bundler resolves that, not the
// engine). One per palette so the `palette:` directive resolves in both engines.
const THEME_NAMES = ['lattice', ...themeEntries(path.join(ROOT, 'palettes'))
  .filter((f) => f.endsWith('.css'))
  .map((f) => f.replace(/\.css$/, ''))];
const THEME_CSS = THEME_NAMES.map((n) => `/* @theme ${n} */\nsection{}`);

function makeEngine() {
  const eng = createEngine();
  eng.addThemes(THEME_CSS);
  return eng;
}

// Per-section structural fingerprint. Discounts twemoji (intentional drop).
function profile(html) {
  const secs = [];
  const re = /<section\b([^>]*)>([\s\S]*?)<\/section>/g;
  let m;
  while ((m = re.exec(html))) {
    const attrs = m[1];
    const body = m[2].replace(/<img class="emoji"[^>]*>/g, '');
    const style = (attrs.match(/\bstyle="([^"]*)"/) || [])[1] || '';
    secs.push({
      cls: ((attrs.match(/(?<![\w-])class="([^"]*)"/) || [])[1] || '').split(/\s+/).filter(Boolean).sort().join(' '),
      style: style.replace(/&quot;/g, '"').split(/;(?![^(]*\))/).map((s) => s.trim()).filter(Boolean).sort().join(';'),
      pills: (body.match(/class="lat-pill"/g) || []).length,
      states: (body.match(/class="state\b/g) || []).length,
      strongs: (body.match(/<strong>/g) || []).length,
      tables: (body.match(/<table>/g) || []).length,
      lis: (body.match(/<li\b/g) || []).length,
      imgs: (body.match(/<img\b/g) || []).length,
      headers: (body.match(/<header>/g) || []).length,
    });
  }
  return secs;
}

describe('lattice-engine: contract', () => {
  test('splits slides on `---` into <section>s wrapped in article.lattice', () => {
    const { html } = makeEngine().render('# A\n\n---\n\n# B\n\n---\n\n# C\n', 'lattice');
    assert.equal((html.match(/<section\b/g) || []).length, 3);
    assert.match(html, /<article class="lattice">/);
  });

  test('applies `_class:` to the section and `class:` deck-wide (deckClassPropagate)', () => {
    const md = '---\nclass: compact\n---\n\n# A\n\n---\n\n<!-- @meta{layout=title} -->\n\n# B\n';
    const secs = profile(makeEngine().render(md, 'lattice').html);
    // `form` is the CHROME-HOSTING Frame's CSS hook, so the `title` bookend — a
    // SOVEREIGN Frame, one Cell and no chrome Cells — does not carry it. That both
    // slides compose as Form is stated on `data-form` / `data-frame`, asserted in
    // the arm below. Slide A names no component, so it takes the catch-all `content`
    // layout (#1292) — `compact` is a modifier, not a layout, and a slide is never
    // layout-less. Slide B named `title`, a real component.
    assert.equal(secs[0].cls, 'chart-finish-pigment color-intensity-muted compact content form');
    // The title's manifest drops the running header (`chrome.header: false`), stamped as the band's own
    // switch (lib/core/component-chrome.js).
    assert.equal(secs[1].cls, 'chart-finish-pigment color-intensity-muted compact no-header title');
  });

  test('per-slide color mode wins over the deck-wide one (light slide in a dark deck)', () => {
    // A `color-mode: dark` deck with a slide's own `light`: the light slide must NOT also inherit the deck's
    // `dark` (a `dark light` conflict) — deckClassPropagate drops the deck token when the slide pins its own.
    // Mirror case: a `color-mode: light` deck with a `dark` slide.
    const toks = (s) => new Set(s.cls.split(/\s+/).filter(Boolean));
    const darkDeck = profile(makeEngine().render('---\ncolor-mode: dark\n---\n\n# A\n\n---\n\n<!-- @meta{class=light} -->\n\n# B\n', 'lattice').html);
    assert.ok(toks(darkDeck[0]).has('dark'));
    assert.ok(toks(darkDeck[1]).has('light') && !toks(darkDeck[1]).has('dark')); // per-slide wins, no "dark light"
    const lightDeck = profile(makeEngine().render('---\ncolor-mode: light\n---\n\n# A\n\n---\n\n<!-- @meta{class=dark} -->\n\n# B\n', 'lattice').html);
    assert.ok(toks(lightDeck[0]).has('color-light'));
    assert.ok(toks(lightDeck[1]).has('dark') && !toks(lightDeck[1]).has('color-light')); // per-slide wins, no "light dark"
  });

  test('pagination is on by default, a class opts a slide out, and a paginate comment is ignored', () => {
    const md = '# A\n\n---\n\n<!-- @meta{layout=content, class=no-pagination} -->\n\n# B\n\n---\n\n<!-- @meta{paginate=false} -->\n\n# C\n';
    const { html } = makeEngine().render(md, 'lattice');
    const secs = html.match(/<section[^>]*>/g);
    assert.match(secs[0], /data-lattice-pagination="1"/);
    assert.doesNotMatch(secs[1], /data-lattice-pagination=/);
    assert.doesNotMatch(secs[1], /--paginate:/);
    assert.match(secs[2], /data-lattice-pagination="3"/, 'the retired `_paginate: false` comment must not hide the number');
    const off = makeEngine().render(`---\npagination: false\n---\n\n${md}`, 'lattice').html.match(/<section[^>]*>/g);
    assert.ok(off.every((s) => !/data-lattice-pagination=/.test(s)), 'front matter `pagination: false` numbers nothing');
  });

  // NB: plain render() is the EXPORT path — it strips data-debug (preview-only). The
  // previewers render with `{ preview: true }` to keep the flag; these tests do too.
  const previewRender = (eng, md) => eng.render(md, 'lattice', { preview: true }).html;

  test('debug: front matter stamps data-debug on every section; no --debug prop', () => {
    const md = '---\ndebug: on\n---\n\n# A\n\n---\n\n# B\n';
    const secs = previewRender(makeEngine(), md).match(/<section[^>]*>/g);
    assert.match(secs[0], /data-debug="on"/);
    assert.match(secs[1], /data-debug="on"/);
    // Preview-only flag: never a CSS custom property (nothing reads it; export strips
    // the data-attr, and we don't want a --debug leaking into inline style either).
    assert.doesNotMatch(secs[0], /--debug/);
  });

  test('debug: bare `_debug` flag stamps data-debug=""; `_debug: off` overrides deck-wide on', () => {
    const md = '---\ndebug: on\n---\n\n<!-- @meta{debug} -->\n\n# A\n\n---\n\n<!-- @meta{debug=off} -->\n\n# B\n';
    const secs = previewRender(makeEngine(), md).match(/<section[^>]*>/g);
    assert.match(secs[0], /data-debug=""/); // bare flag → default profile
    assert.match(secs[1], /data-debug="off"/); // spot mutes this slide
  });

  test('debug: a facet list passes through verbatim; a deck without debug has none', () => {
    const on = previewRender(makeEngine(), '<!-- @meta{debug=identity size} -->\n\n# A\n');
    assert.match(on, /data-debug="identity size"/);
    const off = previewRender(makeEngine(), '# A\n');
    assert.doesNotMatch(off, /data-debug/);
  });

  test('debug: EXPORT render (no preview flag) strips data-debug → bytes identical to no-debug', () => {
    const eng = makeEngine();
    const withDebug = eng.render('---\ndebug: on\n---\n\n# A\n\n---\n\n<!-- @meta{debug=size} -->\n\n# B\n', 'lattice').html;
    const without = eng.render('# A\n\n---\n\n# B\n', 'lattice').html;
    assert.doesNotMatch(withDebug, /data-debug/); // preview-only flag never exported
    assert.equal(withDebug, without); // section tags byte-identical
  });

  // Reader-lens tags (engineering/decisions/2026-07-13-lente-reader-lenses.md §7). `_lens` is a
  // KNOWN, non-APPLIED directive: STRIPPED from the body, never a section attribute, never in the
  // export — so internal lens membership can't leak into shared HTML.
  test('lens: `_lens` tag is stripped from the export and is not a section attribute', () => {
    const eng = makeEngine();
    const html = eng.render('<!-- @meta{layout=kpi} -->\n<!-- @meta{lens=brief ask} -->\n\n# Revenue\n', 'lattice').html;
    assert.doesNotMatch(html, /_lens/); // the tag never reaches the output
    assert.doesNotMatch(html, /data-lens/); // NOT applied — no section attribute
    assert.match(html, /Revenue/); // the slide itself renders normally
  });

  test('lens: a deck WITH `_lens` tags exports byte-identical to the same deck without them', () => {
    const eng = makeEngine();
    const tagged = eng.render('<!-- @meta{layout=kpi} -->\n<!-- @meta{lens=brief} -->\n\n# A\n\n---\n\n<!-- @meta{lens="-evidence"} -->\n\n# B\n', 'lattice').html;
    const plain = eng.render('<!-- @meta{layout=kpi} -->\n\n# A\n\n---\n\n# B\n', 'lattice').html;
    assert.equal(tagged, plain); // zero-delta: the only difference in source is the stripped tag
  });

  test('lens: the degenerate BARE `<!-- @meta{lens} -->` strips too (flag directive), never leaks', () => {
    const html = makeEngine().render('<!-- @meta{lens} -->\n\n# A\n', 'lattice').html;
    assert.doesNotMatch(html, /_lens/);
  });

  test('composes the real plugins: verdict-grid check → a pill holding the check', () => {
    const md = '<!-- @meta{layout=verdict-grid} -->\n\n# V\n\n- Tier\n  - [x] included\n';
    const { html } = makeEngine().render(md, 'lattice');
    assert.match(html, /<span class="lat-pill" data-shape="pill"><span class="lat-pill-lead"><span class="state pass state-full lat-state"[^>]*><\/span><\/span>included<\/span>/);
  });

  test('does NOT double-wrap an already-bold slot label (clean inline tokens)', () => {
    const md = '<!-- @meta{layout=actors} -->\n\n## H\n\n- **Speed**\n  - body\n';
    const { html } = makeEngine().render(md, 'lattice');
    assert.match(html, /<strong>Speed<\/strong>/);
    assert.doesNotMatch(html, /<strong><strong>/);
  });

  test('a Marp `![bg]` is an ordinary picture since the engine break (2026-11-13), never the section background', () => {
    for (const md of ['# A\n\n![bg](pic.svg)\n', '# A\n\n![bg fit](pic.svg)\n']) {
      const html = makeEngine().render(md, 'lattice').html;
      assert.match(html, /<img src="pic\.svg" alt="bg[^"]*"/);
      assert.doesNotMatch(html, /background-image:url/);
    }
  });

  test('rebases relative inline <img> srcs against opts.baseUrl (preview), no-op without it (export)', () => {
    const md = '# A\n\n![Acme](acme.svg) ![Remote](https://x/y.png)\n';
    // Preview path (a baseUrl is supplied) — the logo-wall repro: relative → absolute.
    const preview = makeEngine().render(md, 'lattice', { baseUrl: 'https://o/v/h/samples/' }).html;
    assert.match(preview, /<img src="https:\/\/o\/v\/h\/samples\/acme\.svg"/);
    assert.match(preview, /src="https:\/\/x\/y\.png"/); // remote untouched
    // Export/CLI path (no baseUrl) — src stays verbatim so exported bytes are stable.
    const exported = makeEngine().render(md, 'lattice').html;
    assert.match(exported, /<img src="acme\.svg"/);
  });

  test('renders inline and display math via KaTeX', () => {
    const { html } = makeEngine().render('Inline $a^2$ here.\n\n$$\\int x\\,dx$$\n', 'lattice');
    assert.match(html, /class="katex"/);
  });

  test('addThemes / hasTheme reflect registration; theme directive gated on it', () => {
    const eng = createEngine();
    assert.equal(eng.hasTheme('indaco'), false);
    eng.addThemes(['/* @theme indaco */\nsection{}']);
    assert.equal(eng.hasTheme('indaco'), true);
    // Unregistered theme is not applied as a section attr (marp-core parity).
    const { html } = eng.render('---\npalette: ghost\n---\n\n# A\n', 'ghost');
    assert.doesNotMatch(html, /data-theme|--theme:/);
    // The failing arm: a registered palette is stamped, under marp-core's name.
    assert.match(eng.render('---\npalette: indaco\n---\n\n# A\n').html, /data-theme="indaco"/);
  });

  test('cssFor is memoized per (theme, size) and re-registration invalidates it', () => {
    const eng = createEngine();
    eng.addThemes(['/* @theme lattice\n * @size hd 1280px 720px */\nsection { color: #111; }']);
    eng.addThemes(["/* @theme cuoio */\n@import 'lattice';\n:root { --accent: #840; }"]);
    const themes = engineThemes(eng);
    const a = themes.cssFor('cuoio');
    const b = themes.cssFor('cuoio');
    assert.equal(a, b); // stable output on repeat
    assert.ok(a.length > 0 && a.includes('--accent'));
    assert.ok(themes._cssCache.size >= 1); // populated
    // A cache HIT must not recompute — force a miss and confirm identical bytes.
    themes._cssCache.clear();
    assert.equal(themes.cssFor('cuoio'), a); // cold recompose == cached
    // Re-registering ANY theme drops the memo, so a changed base can't serve stale CSS.
    themes.cssFor('cuoio'); // repopulate
    eng.addThemes(["/* @theme cuoio */\n@import 'lattice';\n:root { --accent: #840; }"]);
    assert.equal(themes._cssCache.size, 0); // add() cleared it
    assert.equal(themes.cssFor('cuoio'), a); // still correct after invalidation
  });
});

describe('lattice-engine: css emission (P1.1)', () => {
  const BASE = '/* @theme lattice\n * @size hd 1280px 720px\n * @size 4K 3840px 2160px */\nsection { color: #111; }';
  const PALETTE = "/* @theme cuoio */\n@import 'lattice';\n:root { --accent: #840; }";

  test('scaffold emits the load-bearing rules with @size geometry', () => {
    const s = scaffold({ width: '1280px', height: '720px' });
    assert.match(s, /width:\s*1280px/);
    assert.match(s, /height:\s*720px/);
    assert.match(s, /container-type:\s*size/);
    assert.match(s, /content:\s*attr\(data-lattice-pagination\)/);
    assert.match(s, /@page\s*\{[^}]*size:\s*1280px 720px/);
    assert.match(s, /@media print/);
  });

  test('scaffold scopes the slide box to article.lattice > section (geometry specificity)', () => {
    const s = scaffold({ width: '1280px', height: '720px' });
    // Bare `section` (0,0,1) would lose @size to a preview frame's `.lattice >
    // section { width }` (0,1,1); the scaffold's `article.lattice > section` (0,1,2)
    // wins, so the slide keeps its @size instead of collapsing to the frame's.
    assert.match(s, /article\.lattice > section\s*\{[^}]*container-type:\s*size/);
    assert.doesNotMatch(s, /^section\s*\{/m); // no UNscoped section box at a line start
  });

  test('scaffold carries NONE of marp-core’s baggage', () => {
    const s = scaffold({ width: '1280px', height: '720px' });
    assert.doesNotMatch(s, /marp-h1/);
    assert.doesNotMatch(s, /data-marp-twemoji/);
    assert.doesNotMatch(s, /scroll-snap-align/);
    assert.doesNotMatch(s, /webkit-media-controls/);
    assert.doesNotMatch(s, /padding:\s*inherit/); // the rule that forced !important
  });

  test('composeCss resolves @import ‘lattice’ against the registered base', () => {
    const out = composeCss({ themeCss: PALETTE, baseLatticeCss: BASE });
    assert.doesNotMatch(out, /@import\s+['"]lattice['"]/); // resolved, not left dangling
    assert.match(out, /--accent:\s*#840/); // palette tokens present
    assert.match(out, /color:\s*#111/); // base rules inlined
  });

  // Regression: a CSS minifier drops the space after `@import`, so the
  // playground/Drawing Board (which fetch the MINIFIED dist palettes) ship the
  // base import as `@import"lattice"`. THEME_IMPORT_RE required `\s+`, so the
  // base never inlined — every palette collapsed to scaffold-only CSS and slides
  // rendered unstyled everywhere the browser engine runs. See THEME_IMPORT_RE in
  // lib/engine/css.js.
  test('composeCss resolves the MINIFIED base import (@import"lattice", no space)', () => {
    const MIN_PALETTE = `/* @theme cuoio */@import"lattice";:root{--accent:#840}`;
    const out = composeCss({ themeCss: MIN_PALETTE, baseLatticeCss: BASE });
    assert.doesNotMatch(out, /@import\s*['"]lattice['"]/); // resolved, not left dangling
    assert.match(out, /--accent:\s*#840/); // palette tokens present
    assert.match(out, /color:\s*#111/); // base rules inlined — the load-bearing assertion
  });

  test('size: directive selects the matching registry geometry', () => {
    // parseSizes reads the Marp-facing ARTIFACT here (dist carries the stamped
    // directives); the RESOLUTION below goes through the engine's registry.
    assert.equal(parseSizes(BASE).get('4K').width, '3840px');
    const out = composeCss({ themeCss: PALETTE, baseLatticeCss: BASE, sizeName: '4K' });
    assert.match(out, /width:\s*3840px/);
    assert.match(out, /size:\s*3840px 2160px/);
  });

  test('render() returns scaffold + resolved theme; unknown theme → empty', () => {
    const eng = createEngine();
    eng.addThemes([BASE, PALETTE]);
    const { css } = eng.render('# A\n', 'cuoio');
    assert.match(css, /container-type:\s*size/); // scaffold
    assert.match(css, /--accent:\s*#840/); // resolved palette
    assert.equal(eng.render('# A\n', 'ghost').css, '');
  });

  test('render() reports the resolved @size box in px (drives preview fit-scale)', () => {
    const eng = createEngine();
    eng.addThemes([BASE, PALETTE]);
    // No size: → HD default box.
    const hd = eng.render('# A\n', 'cuoio');
    assert.deepEqual({ width: hd.width, height: hd.height }, { width: 1280, height: 720 });
    // size: 4K → the 3840×2160 box (numbers, not '3840px'), so a host divides by
    // the real width instead of a hardcoded 1280 (the 4K-preview-oversized bug).
    const k = eng.render('---\nsize: 4K\n---\n# A\n', 'cuoio');
    assert.deepEqual({ width: k.width, height: k.height }, { width: 3840, height: 2160 });
  });

  test('geometry() resolves the box without a full render (marp escape-hatch path)', () => {
    const eng = createEngine();
    eng.addThemes([BASE, PALETTE]);
    assert.deepEqual(eng.geometry('# A\n', 'cuoio'), { width: 1280, height: 720 });
    assert.deepEqual(eng.geometry('---\nsize: 4K\n---\n# A\n', 'cuoio'), { width: 3840, height: 2160 });
    // Unknown theme / no registered sizes still yields a usable HD divisor.
    assert.deepEqual(createEngine().geometry('# A\n', 'ghost'), { width: 1280, height: 720 });
  });

  // ── Social / mobile portrait + square @sizes ──────────────────────────────
  const SOCIAL = '/* @theme lattice\n * @size hd 1280px 720px\n * @size story 1080px 1920px\n * @size square 1080px 1080px\n * @size 9:16 1080px 1920px */\nsection { color: #111; }';

  // parseSizes is the reader for the Marp-facing artifacts, not the render path —
  // the registry is (lib/core/sizes.js). It still has to handle every shape the
  // stamp emits, aspect aliases included.
  test('parseSizes reads the social/mobile @size names + aspect aliases', () => {
    const m = parseSizes(SOCIAL);
    assert.deepEqual(m.get('story'), { width: '1080px', height: '1920px' });
    assert.deepEqual(m.get('square'), { width: '1080px', height: '1080px' });
    assert.deepEqual(m.get('9:16'), { width: '1080px', height: '1920px' });
  });

  test('orientationFor classifies aspect → name + canvas-scale (landscape stays 1)', () => {
    assert.deepEqual(orientationFor({ width: 1280, height: 720 }), { name: 'landscape', scale: 1 });
    assert.deepEqual(orientationFor({ width: 1080, height: 1080 }), { name: 'square', scale: 1.65 });
    // Portrait scale ramps with how tall the canvas is (4:5 large → 9:19.5 capped).
    assert.deepEqual(orientationFor({ width: 1080, height: 1350 }), { name: 'portrait', scale: 1.95 }); // 4:5
    assert.deepEqual(orientationFor({ width: 1080, height: 1920 }), { name: 'portrait', scale: 2.19 }); // 9:16
    assert.deepEqual(orientationFor({ width: 1080, height: 2340 }), { name: 'portrait', scale: 2.29 }); // 9:19.5
    // Degenerate geometry falls back to a landscape no-op (never NaN).
    assert.deepEqual(orientationFor({ width: 'x', height: 0 }), { name: 'landscape', scale: 1 });
  });

  test('orientationCss is empty for landscape (byte-identical) and scales portrait/square', () => {
    assert.equal(orientationCss({ width: 1280, height: 720 }), '');
    const story = orientationCss({ width: 1080, height: 1920 });
    assert.match(story, /--canvas-scale:\s*2\.19/);
    assert.match(story, /justify-content:\s*center/);
    assert.match(orientationCss({ width: 1080, height: 1080 }), /--canvas-scale:\s*1\.65/);
    // Safe-area bands (px) for the `safe` modifier — 12% top / 20% bottom of height.
    assert.match(story, /--safe-top:\s*230px/);   // 1920 * 0.12
    assert.match(story, /--safe-bottom:\s*384px/); // 1920 * 0.20
    assert.equal(/--safe-/.test(orientationCss({ width: 1280, height: 720 })), false); // none for landscape
  });

  test('composeCss bakes portrait geometry into @page and appends the orientation block', () => {
    const out = composeCss({ themeCss: PALETTE, baseLatticeCss: SOCIAL, sizeName: 'story' });
    assert.match(out, /@page\s*\{[^}]*size:\s*1080px 1920px/);
    assert.match(out, /width:\s*1080px/);
    assert.match(out, /section\s*\{\s*--canvas-scale:\s*2\.19;\s*--stat-emphasis:\s*1\.45;\s*justify-content:\s*center;\s*--safe-top:\s*230px;\s*--safe-bottom:\s*384px;\s*\}/);
    // A landscape deck gets NO orientation block (the scaling never fires).
    assert.doesNotMatch(composeCss({ themeCss: PALETTE, baseLatticeCss: SOCIAL, sizeName: 'hd' }), /--canvas-scale/);
  });

  test('render() stamps data-orientation on sections for portrait, not landscape', () => {
    const eng = createEngine();
    eng.addThemes([SOCIAL, PALETTE]); // SOCIAL is `@theme lattice` carrying the story @size
    const portrait = eng.render('---\nsize: story\n---\n# A\n', 'cuoio');
    assert.match(portrait.html, /<section[^>]*data-orientation="portrait"/);
    // Landscape stays unstamped → byte-identical DOM.
    assert.doesNotMatch(eng.render('# A\n', 'cuoio').html, /data-orientation/);
  });

  test('render() stamps data-aspect with the exact shape, and leaves 16:9 unstamped', () => {
    const eng = createEngine();
    eng.addThemes([SOCIAL, PALETTE]);
    const stamp = (size) => eng.render(`---\nsize: ${size}\n---\n# A\n`, 'cuoio').html.match(/<section[^>]*data-aspect="([^"]*)"/)?.[1];
    assert.equal(stamp('standard'), '1.33');
    assert.equal(stamp('square'), '1.00');
    assert.equal(stamp('story'), '0.56');
    assert.equal(stamp('hd'), undefined);
    assert.doesNotMatch(eng.render('# A\n', 'cuoio').html, /data-aspect/);
  });

  // The browser runtime (lib/runtime/index.js) stamps the same scale when it measures the slide.
  // Both read it from lib/adaptive/families.js canvasScaleFor, so neither may carry the formula.
  test('runtime injectOrientationStyle scale stays in step with orientationFor', () => {
    const src = fs.readFileSync(require.resolve('../../../lib/runtime/index.js'), 'utf8');
    const body = src.slice(src.indexOf('function injectOrientationStyle'));
    const block = body.slice(0, body.indexOf('\n  }\n'));
    const { canvasScaleFor } = require('../../../lib/adaptive/families');
    // 920x1000 (aspect 0.92) sits in the old 0.9–0.95 seam: square to the engine.
    for (const [w, h] of [[1080, 1080], [920, 1000], [1080, 1350], [1080, 1920], [1080, 2340]]) {
      assert.equal(canvasScaleFor(w / h), orientationFor({ width: w, height: h }).scale, `scale diverged at ${w}x${h}`);
    }
    assert.match(block, /aspect > 1\.05/);
    assert.match(block, /const scale = canvasScaleFor\(aspect\)/);
    // Square is the shared classifier's call, never a literal of its own: a private 0.95 split
    // here once gave a 0.92 deck portrait scale in the browser and square scale in the export.
    assert.match(block, /deckOrientation\(aspect\) === 'square'/);
    assert.doesNotMatch(block, /0\.95|1\.75|2\.4/);
    // The only aspect literal allowed is the landscape early return, which the classifier agrees
    // with at exactly 1.05.
    assert.deepEqual(block.match(/aspect\s*[<>]=?\s*\d*\.\d+/g), ['aspect > 1.05']);
  });

  // Regression (#192 default-flip broke dark mode): every `*-dark` theme is a
  // thin wrapper — `@import '<base>'; :root{color-scheme:dark}` — so the store
  // must resolve theme-to-theme imports recursively. Without it the wrapper's
  // import hoisted as a dead `@import '<base>';` and the sheet collapsed to
  // scaffold-only (~2 KB, no tokens) → unstyled near-black slides. Sweeps the
  // REAL themes + dist/lattice.css so a new palette can't reintroduce it. See
  // lib/engine/themes.js resolveThemeImports.
  test('every real *-dark theme resolves its base import to a full sheet', () => {
    const eng = createEngine();
    const themeDir = path.join(ROOT, 'palettes');
    const files = themeEntries(themeDir).filter((f) => f.endsWith('.css'));
    for (const f of files) eng.addThemes([fs.readFileSync(themePath(themeDir, f), 'utf8')]);
    eng.addThemes([fs.readFileSync(path.join(ROOT, 'dist', 'lattice.css'), 'utf8')]);
    const darks = files.map((f) => f.replace(/\.css$/, '')).filter((n) => n.endsWith('-dark'));
    assert.ok(darks.length >= 10, `expected the dark-wrapper set, got ${darks.length}`);
    for (const name of darks) {
      const css = eng.render('# A\n', name).css;
      assert.match(css, /--fs-body\b/, `${name}: base tokens missing — collapsed sheet`);
      assert.match(css, /light-dark\(/, `${name}: light-dark() missing — base not inlined`);
      // No dead theme-name @import left behind (font url() imports are fine).
      assert.doesNotMatch(css, /@import\s+['"][A-Za-z0-9_-]+['"]/, `${name}: unresolved theme-name @import`);
      assert.ok(css.length > 100000, `${name}: sheet only ${css.length}B — collapsed`);
    }
  });

  // Regression (marp purge, #363): the playground / Drawing Board fetch the
  // MINIFIED dist palettes (dist/palettes-min/<name>-min.css), whose base import has no
  // space (`@import"lattice"`). When THEME_IMPORT_RE required `\s+`, every palette
  // collapsed to scaffold-only CSS (~7 KB) and slides rendered unstyled in every
  // browser surface. Sweep the real minified bytes so this can't regress.
  test('every minified dist palette inlines the base (the playground fetch path)', () => {
    const eng = createEngine();
    const distThemeDir = path.join(ROOT, 'dist', 'palettes-min');
    const mins = fs.readdirSync(distThemeDir).filter((f) => f.endsWith('-min.css'));
    assert.ok(mins.length >= 20, `expected the full minified palette set, got ${mins.length}`);
    eng.addThemes([fs.readFileSync(path.join(ROOT, 'dist', 'lattice-min.css'), 'utf8')]);
    for (const f of mins) eng.addThemes([fs.readFileSync(path.join(distThemeDir, f), 'utf8')]);
    for (const f of mins) {
      const name = f.replace(/-min\.css$/, '');
      const css = eng.render('# A\n', name).css;
      // The load-bearing proof: a real component rule from the base is present.
      assert.match(css, /verdict-grid/, `${name}: base not inlined — collapsed to scaffold-only`);
      assert.ok(css.length > 100000, `${name}: sheet only ${css.length}B — collapsed`);
    }
  });

  // Regression: a `:root` token block must be relocated onto the slide section
  // (as Marpit's pack does), or cqi-valued tokens declared there resolve against
  // the viewport — fine on desktop Chromium, collapsed on mobile WebKit. See the
  // rootToSection note in lib/engine/css.js.
  test('relocates :root token blocks onto :where(section):not([\\20 root]) — mobile-cqi fix, preserving (0,1,0) specificity', () => {
    const ROOTY = "/* @theme cuoio */\n@import 'lattice';\n:root { --sp-md: 1.875cqi; }\n:root, section { --fs-body: 2cqi; }";
    const out = composeCss({ themeCss: ROOTY, baseLatticeCss: BASE });
    // the cqi token is owned by a section selector, not bare :root …
    assert.match(out, /:where\(section\)[^{]*\{[^}]*--sp-md:\s*1\.875cqi/);
    assert.doesNotMatch(out, /(^|[\s,}]):root\s*\{[^}]*--sp-md/m); // no bare :root carrying it
    // … AND it carries Marpit's `:not([\20 root])` specificity guard, so the real
    // tokens (0,1,0) still beat lattice.css's `:where(:root)` fallbacks (0,0,0).
    // Bare `:where(section)` (0,0,0) was the cascade slip behind the mobile bug.
    assert.match(out, /:where\(section\):not\(\[\\20 root\]\)\s*\{[^}]*--sp-md:\s*1\.875cqi/);
  });

  test('packs theme selectors under the slide container (Marpit prepend), keeping body live-but-scoped', () => {
    const THEME =
      "/* @theme cuoio */\n@import 'lattice';\nsection.foo { color: red; }\n.bar { color: blue; }\nbody { counter-reset: n; }";
    const out = composeCss({ themeCss: THEME, baseLatticeCss: BASE });
    // a section-leading selector → article.lattice > section.foo (the slide), not a descendant
    assert.match(out, /article\.lattice > section\.foo\s*\{[^}]*color:\s*red/);
    // a bare class → descendant of the slide (still matches in-slide content)
    assert.match(out, /article\.lattice > section \.bar\s*\{[^}]*color:\s*blue/);
    // `body` becomes the dead `article.lattice > section body` so counters fall back to
    // the implicit root reset — matching marp (the "dropped counters" fix).
    assert.match(out, /article\.lattice > section body\s*\{[^}]*counter-reset:\s*n/);
  });

  test('comments out non-pagination ::after content (Marpit pagination plugin)', () => {
    const THEME =
      "/* @theme cuoio */\n@import 'lattice';\n" +
      "section.num::after { content: counter(c); color: red; }\n" +
      "section.page::after { content: attr(data-lattice-pagination); }\n" +
      "section.tag::before { content: 'DRAFT'; }";
    const out = composeCss({ themeCss: THEME, baseLatticeCss: BASE });
    assert.match(out, /\/\* content: counter\(c\); \*\//); // masked: commented, not deleted
    const live = out.replace(/\/\*[\s\S]*?\*\//g, ''); // strip comments → only live decls remain
    assert.doesNotMatch(live, /content:\s*counter\(c\)/); // no live numbered ::after content
    assert.match(out, /color:\s*red/); // sibling decls survive
    assert.match(out, /content:\s*attr\(data-lattice-pagination\)/); // the page number is kept
    assert.match(out, /content:\s*'DRAFT'/); // ::before content is untouched (not a pagination target)
  });

  test('inlines the base exactly once (a prose @import in a comment is ignored)', () => {
    // The palette mentions `@import 'lattice'` inside a comment; only the real
    // rule should inline the base — otherwise the sheet doubles in size.
    const PROSE = "/* @theme cuoio — pulls the base via @import 'lattice'; */\n@import 'lattice';\nsection { --x: 1; }";
    const out = composeCss({ themeCss: PROSE, baseLatticeCss: BASE });
    assert.equal((out.match(/color:\s*#111/g) || []).length, 1); // base body inlined once
  });
});

// The owned CSS emitter's mobile-WebKit regressions (collapsed cqi, dropped
// counters) are INVISIBLE to the headless-Chromium pixel gates — they live in the
// CSS cascade, not the rendered frame. So we gate the emitter at the RULE level:
// pack the REAL dist/lattice.css through the engine and assert the three
// load-bearing pack behaviors directly. Rule-level ⇒ browser-independent ⇒
// catches the bug class the pixel harness cannot. (These were cross-checked
// against marp-core's packer during the migration; the engine is now canonical,
// so the assertions stand on their own.)
describe('lattice-engine: CSS-pack (load-bearing rules)', () => {
  const LATTICE = fs.readFileSync(path.join(ROOT, 'dist/lattice.css'), 'utf8');
  const PALETTE = fs.readFileSync(path.join(ROOT, 'palettes/indaco/indaco.css'), 'utf8');
  const enginePack = composeCss({ themeCss: PALETTE, baseLatticeCss: LATTICE });
  const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
  // The selector block that declares the first match of `re` (e.g. a token).
  const declaringSelector = (css, re) => {
    const c = strip(css);
    const m = re.exec(c);
    if (!m) return null;
    const open = c.lastIndexOf('{', m.index);
    return c.slice(c.lastIndexOf('}', open) + 1, open).trim().replace(/\s+/g, ' ');
  };

  test('cqi tokens carry the specificity-preserving selector', () => {
    for (const re of [/--sp-md:/, /--sp-lg:/, /--radius-md:/]) {
      const e = declaringSelector(enginePack, re);
      assert.ok(e && /:where\(section\):not\(\[\\20 root\]\)/.test(e), `engine ${re} on "${e}"`); // incl. the (0,1,0) guard
    }
  });

  // The counter is RETIRED. It used to reset on `body`, which Marpit's theme scoping
  // rewrites to `section body` — a `<body>` inside a section, matching nothing — and that
  // dead selector is exactly why the Marp path stamped `01` on every divider in the deck.
  // This arm now pins the absence, so a counter cannot creep back in and reintroduce it.
  // The mechanism that replaced it is `lib/core/section-index.js`.
  test('no section counter survives — the value is an attribute', () => {
    const packed = strip(enginePack);
    assert.ok(!/counter-(?:reset|increment)\s*:\s*[^;}]*lat-divider/.test(packed),
      'a lat-divider counter is back; it cannot count across Marpit slide containers');
    assert.ok(!/counter\(\s*lat-divider/.test(packed),
      'the stamp reads a counter again rather than the stamped attribute');
  });

  // The SLIDE'S OWN `::after` is the engine's pagination marker, so the pack comments
  // out every `content` on it that isn't `attr(data-lattice-pagination)` — that is what
  // stops a theme clobbering the page number, and it is the behavior this arm pins.
  //
  // It used to be pinned as `no live content: counter(lat-…) anywhere in the packed
  // output`, which read like the same claim and was not. `counter(lat-divider)` is the
  // `numbered` bookend stamp; asserting it never survives the pack CERTIFIED a bug —
  // the modifier rendered in the unpacked emulator/CLI PDF and rendered nothing in the
  // packed stylesheet the docs Playground, the Studio and lib/runtime load. A test
  // naming the SELECTOR SHAPE the mask exists for says what the mask is for; a test
  // naming one victim's counter token only says what happened to it.
  test('the slide-own ::after carries no non-pagination content', () => {
    const offenders = [];
    for (const rule of strip(enginePack).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const [, selectorList, block] = rule;
      if (!/content\s*:/.test(block)) continue;
      for (const one of selectorList.split(',').map((x) => x.trim().replace(/\s+/g, ' '))) {
        // `article.lattice > section<compound>::after` and nothing further — a descendant
        // (`… h2::after`) is a different pseudo and the mask deliberately leaves it alone.
        if (!/^(?:article\.lattice > )?section[^\s>+~]*::?after$/.test(one)) continue;
        for (const d of block.matchAll(/content\s*:\s*([^;}]+)/g)) {
          if (!/attr\(\s*data-lattice-pagination/.test(d[1])) offenders.push(`${one} { content: ${d[1].trim()} }`);
        }
      }
    }
    assert.deepEqual(offenders, [], 'a non-pagination content survived on the slide-own ::after');
  });

  // The other half of the same contract: the `numbered` stamp must SURVIVE the pack,
  // and it does so by riding the heading's pseudo rather than the slide's own.
  test('the numbered divider stamp survives the pack on the heading pseudo', () => {
    const re = /content:\s*attr\(data-lat-section\)/;
    assert.match(strip(enginePack), re, 'the section stamp was stripped from the packed stylesheet');
    const sel = declaringSelector(enginePack, re);
    assert.match(sel, /:is\(h1, h2\)\[data-lat-section\]::after$/, 'the stamp is not on the heading pseudo');
    // Qualified on the attribute, and the attribute sits on the HEADING rather than the
    // section: `attr()` resolves against the pseudo's ORIGINATING element, so a stamp on
    // the section resolves to the empty string and the mark silently does not draw. And
    // gating on its presence is deliberate — where nothing stamped it the numeral must not
    // draw at all, because a blank mark is a gap an author sees and a wrong one is
    // misinformation the room cannot check.
  });

  // ONE counter, and no second one hiding behind it. `divider.light` and `closing` each
  // used to run their own, so a light divider restarted the count and a closing announced
  // itself as section 01. A regex for the surviving token cannot see a NEW sibling being
  // added, so this asserts the whole set.
  test('exactly one section counter exists', () => {
    // BOTH declaration forms, because the first cut of this matched NEITHER: its pattern
    // had no `:` between the property and its value, so `counter-reset: lat-divider` and
    // `counter-increment: lat-closing` both fell through and the only hit came from the
    // `content: counter(...)` function — i.e. it was exactly the "regex for the surviving
    // token" the comment above says it is not. A sibling counter re-added on the
    // SLIDE-OWN `::after` (the bug this PR fixes) would have been invisible to it twice
    // over, since `packTheme` comments that declaration out and `strip()` deletes the
    // comment.
    const packed = strip(enginePack);
    const tokens = new Set();
    for (const m of packed.matchAll(/counter-(?:reset|increment)\s*:\s*([^;}]+)/g)) {
      for (const t of m[1].match(/lat-[\w-]+/g) || []) tokens.add(t);
    }
    for (const m of packed.matchAll(/counters?\(\s*(lat-[\w-]+)/g)) tokens.add(m[1]);
    // NOT `assert.ok(tokens.size)` any more: the bookend counters are retired outright, so
    // an empty bookend set is now the CORRECT answer and the old liveness guard would fail
    // on success. The pattern's liveness is proved by the unrelated split counter instead,
    // which is a real declaration this regex must still be able to see.
    assert.ok([...tokens].some((t) => t.startsWith('lat-split')),
      'no counter found at all — the pattern stopped matching');
    // SCOPED to the bookend family, not to every `lat-*` counter in the engine: the split
    // machinery runs its own `lat-split-offset`, and asserting a repo-wide count of one
    // would fail on an unrelated feature. Caught by mutation-testing this very assertion.
    assert.deepEqual([...tokens].filter((t) => /^lat-(divider|closing)/.test(t)).sort(), []);
    // And the two retired siblings are gone from the packed output entirely — not merely
    // absent from a counter declaration, which a `content:` reference could still smuggle.
    for (const retired of ['lat-divider-light', 'lat-closing', 'lat-divider']) {
      assert.ok(!packed.includes(retired), `${retired} was retired but still appears in the packed stylesheet`);
    }
  });
});

// The .finish-layer wrapper (the backdrop layer that hosts the finish compositor).
// engineering/decisions/2026-07-01-finish-restraint-controls.md (#669).
describe('backdrop layer', () => {
  test('injects .finish-layer as a direct child of a finish section', () => {
    const { html } = makeEngine().render('---\nfinish: atrium\n---\n\n# A\n', 'lattice');
    assert.match(html, /<section\b[^>]*\bfinish\b[^>]*>\s*<div class="finish-layer"/);
  });

  test('image + finish: .finish-layer survives applyImageStructure as a sibling BEFORE .image-text (not buried in it)', () => {
    // Finding 1 regression guard: applyFinishLayerToHtml must run AFTER
    // applyImageStructure, else wrapImageText folds .finish-layer into .image-text and
    // `section.finish > .finish-layer` stops matching → the finish drops in export.
    const md = '---\nfinish: atrium\n---\n\n<!-- @meta{layout=image} -->\n\n![alt](pic.png)\n\n## Caption text here\n';
    const { html } = makeEngine().render(md, 'lattice');
    const bd = html.indexOf('class="finish-layer"');
    const it = html.indexOf('class="image-text"');
    assert.ok(bd > -1, 'a .finish-layer wrapper is injected on the image+finish slide');
    assert.ok(it === -1 || bd < it, 'the .finish-layer is a sibling BEFORE .image-text, not buried inside it');
  });

  test('backdrop restraint is BAKED into the finish CSS — the wrapper carries no deck-level stamp', () => {
    // Retired: a top-level `backdrop:` map (strength / clearance) no longer stamps an
    // inline var or a `finish-clear` class. Backdrop is a baked finish layer now
    // (--fin-*), tuned by the deck through the Studio `finish-override:` map.
    const html = makeEngine().render('---\nfinish: atrium\nbackdrop:\n  strength: 0.4\n  clearance: on\n---\n\n# A\n', 'lattice').html;
    assert.match(html, /<div class="finish-layer" aria-hidden/, 'the wrapper is injected without an inline style');
    assert.doesNotMatch(html, /--finish-strength/, 'no deck-level strength var is stamped');
    assert.doesNotMatch(html, /\bfinish-clear\b/, 'no deck-level clearance class is stamped');
  });

  test('a PER-SLIDE finish class renders on its own — implies `finish` + injects .finish-layer (no deck-wide finish:)', () => {
    // The reported gap: `<!-- @meta{layout=title, class=finish-atrium} -->` with NO deck-wide
    // `finish:` must activate the backdrop on that slide by itself.
    const { html } = makeEngine().render('<!-- @meta{layout=title, class=finish-atrium} -->\n\n# A\n', 'lattice');
    assert.match(html, /class="[^"]*\bfinish-atrium\b[^"]*"/, 'the variant class is present');
    assert.match(html, /class="[^"]*\bfinish\b[^"]*"/, 'the bare `finish` compositor class is implied');
    assert.match(html, /<section\b[^>]*\bfinish\b[^>]*>\s*<div class="finish-layer"/, 'a .finish-layer wrapper is injected');
  });

  test('applyFinishLayerToHtml is idempotent — re-processing rendered HTML (the emulator) does not double-inject', () => {
    const once = makeEngine().render('<!-- @meta{layout=title, class=finish-atrium} -->\n\n# A\n', 'lattice').html;
    const twice = applyFinishLayerToHtml(once, '');
    const count = (s) => (s.match(/class="finish-layer"/g) || []).length;
    assert.equal(count(twice), count(once), 'no second .finish-layer on re-processing');
    // the bare `finish` class isn't re-added — the section carries exactly one.
    const cls = twice.match(/<section\b[^>]*\sclass="([^"]*)"/)[1];
    assert.equal(cls.split(/\s+/).filter((t) => t === 'finish').length, 1, 'exactly one bare `finish` token');
  });
});
