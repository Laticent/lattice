/**
 * A finish's strength and mask, the second and third words of `finish:` (lib/core/resolve-finish.js) —
 * restraint over ANY finish, on one key with its name (`finish: atrium 40 clear`).
 *
 * Five claims, each with its control:
 *   1. the kernel sorts words onto three axes (name, strength, mask) and drops what it does not know;
 *   2. BOTH render paths stamp the tokens (the engine here, the real runtime bundle below)
 *      and a deck without the words is unchanged;
 *   3. a slide's token evicts the deck's on ITS axis only, and an axis token never evicts the finish;
 *   4. an axis the deck leaves out falls back to the theme's word (`finish: 40` on Editorial keeps ledger);
 *   5. the CSS reads the class BEFORE the finish's baked value, and flips to the hard mirror in export.
 * The rendered behavior (dimmed / masked pixels in the real PDF) is verified by the demo deck
 * examples/backdrop-register.md, not here — jsdom computes no custom properties.
 * See engineering/decisions/2026-09-26-backdrop-register.md (the old key's record).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..', '..', '..');
const latticeEngine = require(path.join(ROOT, 'lib/engine'));
const {
  FINISH_AXIS_NAMES, FINISH_AXIS_TOKENS, parseFinish, finishClasses, finishClassesFromFrontMatter, isFinishVariantClass,
  isFinishStrengthToken, isFinishMaskToken,
} = require(path.join(ROOT, 'lib/core/resolve-finish.js'));
const { lintText } = require(path.join(ROOT, 'lib/authoring/lint.js'));
const { FINISH_STRENGTH_NAMES, FINISH_MASK_NAMES } = require(path.join(ROOT, 'lib/finishes/finish-axes.js'));

const deck = (fm, body) =>
  ['---', 'palette: indaco', ...fm, '---', '', body || '# Deck\n\nSome prose.\n\n---\n\n## Two\n\nMore prose.'].join('\n');
const classesOf = (fm, body) => {
  const doc = new JSDOM(latticeEngine.createEngine().render(deck(fm, body)).html).window.document;
  return [...doc.querySelectorAll('section')].map((s) => s.className.split(/\s+/).filter(Boolean));
};
/** The strength and mask classes a value stamps (the name's left out). */
const axisClasses = (v) => String(finishClasses(v) || '').split(/\s+/).filter((c) => isFinishStrengthToken(c) || isFinishMaskToken(c));

test('kernel: words sort onto the name, strength and mask; order does not matter; `%` is accepted', () => {
  assert.equal(finishClasses('atrium 40 clear'), 'finish finish-atrium finish-40 finish-clear');
  assert.equal(finishClasses('clear 40 atrium'), 'finish finish-atrium finish-40 finish-clear');
  assert.deepEqual(axisClasses('spot-tr 60%'), ['finish-60', 'finish-spot-tr']);
  assert.deepEqual(axisClasses('halo full'), ['finish-full']);
  assert.deepEqual(axisClasses('open'), ['finish-open']);
  const p = parseFinish('Atrium 40 clear');
  assert.deepEqual([p.name, p.strength, p.mask], ['atrium', '40', 'clear']);
});

test('kernel: unknown words stamp nothing; a second word on a filled axis is dropped', () => {
  assert.deepEqual(axisClasses('35 blur'), []);
  const p = parseFinish('atrium 40 60 clear spot-c halo');
  assert.equal(p.name, 'atrium');
  assert.equal(p.strength, '40');
  assert.equal(p.mask, 'clear');
  assert.deepEqual(p.duplicate.sort(), ['60', 'halo', 'spot-c']);
  assert.deepEqual(parseFinish('35 blur').unknown, ['35', 'blur']);
  assert.deepEqual(axisClasses(''), []);
  assert.deepEqual(axisClasses(undefined), []);
});

test('kernel: `no-backdrop` is no axis token, and no axis token turns the compositor on', () => {
  assert.ok(!FINISH_AXIS_TOKENS.includes('no-backdrop')); // rename-vocabulary: keep
  assert.ok(!FINISH_AXIS_NAMES.includes('none'));
  for (const t of FINISH_AXIS_TOKENS) assert.equal(isFinishVariantClass(t), false, t);
  assert.equal(isFinishVariantClass('finish-atrium'), true, 'control: a name is a variant');
});

test('kernel: an axis the deck leaves out falls back to its theme, axis by axis', () => {
  // Failing arm: read `finish:` whole (no per-axis fallback) and `finish: 40` drops Editorial's ledger.
  assert.deepEqual(finishClassesFromFrontMatter('theme: editorial\nfinish: 40'), ['finish', 'finish-ledger', 'finish-40']);
  assert.deepEqual(finishClassesFromFrontMatter('theme: editorial\nfinish: clear'), ['finish', 'finish-ledger', 'finish-clear']);
  assert.deepEqual(finishClassesFromFrontMatter('theme: editorial\nfinish: halo 60'), ['finish', 'finish-halo', 'finish-60']);
  assert.deepEqual(finishClassesFromFrontMatter('theme: editorial'), ['finish', 'finish-ledger']);
  assert.deepEqual(finishClassesFromFrontMatter('theme: editorial\nfinish: none 40'), ['finish-40'], '`none` turns the theme\'s finish off');
  // A word on no axis reads as a misspelled name: no finish, never the theme's in its place.
  assert.deepEqual(finishClassesFromFrontMatter('theme: editorial\nfinish: ledgr'), []);
  assert.deepEqual(finishClassesFromFrontMatter('finish: atriumm'), []);
});

test('kernel: never reads finish-override\'s nested `backdrop:` child as a strength', () => {
  const nested = 'finish: atrium\nfinish-override:\n  backdrop:\n    strength: 0.4'; // rename-vocabulary: keep
  assert.deepEqual(finishClassesFromFrontMatter(nested), ['finish', 'finish-atrium']);
  // The Studio's front-matter writer may quote a value with a space; the reader must take it.
  assert.deepEqual(finishClassesFromFrontMatter('finish: "atrium 40 clear"  # quiet deck'), ['finish', 'finish-atrium', 'finish-40', 'finish-clear']);
});

test('engine: stamps both axis tokens on every slide, and nothing without them', () => {
  const on = classesOf(['finish: atrium 40 clear']);
  const off = classesOf(['finish: atrium']);
  assert.ok(on.length >= 2);
  for (const cls of on) {
    assert.ok(cls.includes('finish-atrium') && cls.includes('finish-40') && cls.includes('finish-clear'), cls.join(' '));
  }
  for (const cls of off) {
    assert.ok(cls.includes('finish-atrium'), cls.join(' '));
    assert.ok(!cls.some((c) => isFinishStrengthToken(c) || isFinishMaskToken(c)), cls.join(' '));
  }
});

test('engine: the old `backdrop:` key stamps nothing: nothing reads it', () => {
  for (const cls of classesOf(['finish: atrium', 'backdrop: 40 clear'])) { // rename-vocabulary: keep
    assert.ok(!cls.some((c) => isFinishStrengthToken(c) || isFinishMaskToken(c)), cls.join(' '));
  }
});

test('engine: a slide\'s token evicts the deck\'s on its own axis only; an axis token keeps the deck\'s finish', () => {
  const body = '# Deck\n\nSome prose.\n\n---\n\n<!-- @meta{class=finish-spot-tr} -->\n\n## Two\n\nMore prose.\n\n---\n\n<!-- @meta{class=finish-full} -->\n\n## Three\n\nProse.\n\n---\n\n<!-- @meta{class=finish-meridian} -->\n\n## Four\n\nProse.';
  const [one, two, three, four] = classesOf(['finish: halo 40 clear'], body);
  assert.ok(one.includes('finish-40') && one.includes('finish-clear'));
  // mask replaced, strength and finish kept
  assert.ok(two.includes('finish-spot-tr') && !two.includes('finish-clear'), two.join(' '));
  assert.ok(two.includes('finish-40') && two.includes('finish-halo'), two.join(' '));
  // strength replaced, mask and finish kept
  assert.ok(three.includes('finish-full') && !three.includes('finish-40'), three.join(' '));
  assert.ok(three.includes('finish-clear') && three.includes('finish-halo'), three.join(' '));
  // the finish replaced, both axes kept
  assert.ok(four.includes('finish-meridian') && !four.includes('finish-halo'), four.join(' '));
  assert.ok(four.includes('finish-40') && four.includes('finish-clear'), four.join(' '));
});

test('css: the compositor reads the class first, then the baked value', () => {
  const css = fs.readFileSync(path.join(ROOT, 'lib/base/base.finish.css'), 'utf8');
  assert.match(css, /background-image:\s*var\(--finish-scrim,\s*var\(--fin-mask,\s*none\)\),\s*var\(--finish-dim-scrim,\s*var\(--fin-dim-scrim,\s*none\)\)/);
  for (const n of [20, 40, 60, 80]) {
    // A step always uses the veil: a deck's step can sit over a finish saved with an old baked
    // mask, and group opacity around that mask is the poppler wedge.
    assert.match(css, new RegExp(`section\\.finish-${n} \\{ --finish-strength-opacity: 0\\.${n / 10}; --finish-veil-weight: 1; --finish-dim-scrim: var\\(--finish-veil-fill\\); \\}`));
  }
  for (const t of FINISH_AXIS_TOKENS) {
    assert.ok(new RegExp(`section\\.${t}\\b`).test(css), `no rule for ${t}`);
  }
  // The export flip must FOLLOW the class rules, or a class would win in print and ship the
  // feathered mask, which grays in the vector PDF.
  const lastClass = css.lastIndexOf('section.finish-spot-br');
  const flip = css.indexOf('section.finish { --finish-scrim: var(--finish-scrim-opaque); }');
  assert.ok(flip > lastClass && lastClass > 0, 'export flip must come after the class rules');
  // The veil the masks use is (100 − N)% canvas, N from the step, else the baked strength.
  assert.ok(css.includes('--finish-veil-fill: linear-gradient(color-mix(in srgb, var(--fin-canvas) calc(100% - var(--finish-strength-opacity, var(--fin-strength, 1)) * 100%), transparent) 0 0);'));
});

test('lint: an unknown word and a doubled axis both warn; a clean value is silent', () => {
  const rules = (fm) => lintText(deck(fm)).filter((f) => f.rule === 'unknown-finish');
  assert.equal(rules(['finish: atrium 40 clear']).length, 0);
  assert.equal(rules(['finish: atrium 35']).length, 1);
  assert.equal(rules(['finish: atrium 40 60']).length, 1);
  assert.equal(rules(['finish: atrium halo']).length, 1, 'two names');
});

test('lint: the old `backdrop:` key merges into `finish:` (key-renamed)', () => {
  const renamed = (fm) => lintText(deck(fm)).filter((f) => f.rule === 'key-renamed');
  // Failing arm: drop the `backdrop` row from lint-core's KEY_RENAMES and these find nothing.
  const [scalar] = renamed(['finish: atrium', 'backdrop: 40 clear']); // rename-vocabulary: keep
  assert.ok(scalar, 'the scalar form is reported');
  assert.equal(scalar.autofixable, true);
  const [map] = renamed(['finish: atrium', 'backdrop:', '  strength: 0.4']); // rename-vocabulary: keep
  assert.ok(map, 'the old map form is reported too');
  assert.notEqual(map.autofixable, true, 'a map form has no words to move');
});
/* ── The runtime's own mirror, from a baked block (the export path) ──────────────────── */

const RUNTIME_BUNDLE = path.join(ROOT, 'dist', 'lattice-runtime.js');
const { frontMatterBlock } = require(path.join(ROOT, 'lib/core/deck-front-matter.js'));

function renderRuntimeBaked(deckSource, markup) {
  const bundle = fs.readFileSync(RUNTIME_BUNDLE, 'utf8');
  // CONTENT, not mtime (guards-register-paths.test.js explains why). The spot tokens are
  // built from this list at runtime, so the list itself is the fingerprint.
  assert.ok(/"tl", *"t", *"tr", *"l", *"c", *"r", *"bl", *"b", *"br"/.test(bundle),
    'dist/lattice-runtime.js predates the finish axes — run `npm run runtime:build` and re-run.');
  const dom = new JSDOM(
    `<!DOCTYPE html><html><head></head><body>${markup}${frontMatterBlock(deckSource)}</body></html>`,
    { url: 'https://example.test/deck.html', runScripts: 'dangerously', pretendToBeVisual: true },
  );
  dom.window.fetch = () => Promise.reject(new Error('baked: no fetch expected'));
  const el = dom.window.document.createElement('script');
  el.textContent = bundle;
  dom.window.document.body.appendChild(el);
  return new Promise((r) => setTimeout(() => r(dom.window.document), 1000));
}

test('runtime: stamps the tokens from a baked block, and evicts per axis', async () => {
  const markup = '<section class="content"><h2>One</h2></section>'
    + '<section class="content finish-80"><h2>Two</h2></section>';
  const on = await renderRuntimeBaked(deck(['finish: atrium 40 clear']), markup);
  const off = await renderRuntimeBaked(deck(['finish: atrium']), markup);
  const [a, b] = [...on.querySelectorAll('section')].map((s) => s.className.split(/\s+/));
  assert.ok(a.includes('finish-atrium') && a.includes('finish-40') && a.includes('finish-clear'), a.join(' '));
  assert.ok(b.includes('finish-80') && !b.includes('finish-40') && b.includes('finish-clear'), b.join(' '));
  assert.ok(b.includes('finish-atrium'), `an axis token keeps the deck's finish: ${b.join(' ')}`);
  const offCls = [...off.querySelectorAll('section')].map((s) => s.className).join(' | ');
  assert.ok(!/finish-(40|clear)\b/.test(offCls.replace('finish-80', '')), `control: ${offCls}`);
});

/* ── Fixes from the maker-checker pass ─────────────────────────────────────────────────── */

test('css: `no-finish` clears the strength and mask layers a deck line still stamps', () => {
  const css = fs.readFileSync(path.join(ROOT, 'lib/base/base.finish.css'), 'utf8');
  const optOut = css.match(/section\.no-finish\s*\{[^}]*--fin-wash: none[^}]*\}/);
  assert.ok(optOut, 'opt-out rule missing');
  for (const decl of ['--finish-scrim: none', '--finish-scrim-opaque: none', '--finish-dim-scrim: none', '--finish-opacity: 1']) {
    assert.ok(optOut[0].includes(decl), `opt-out must reset ${decl}`);
  }
  // It must FOLLOW the axes' print flip, or the flip re-arms the mask in the PDF.
  assert.ok(css.indexOf(optOut[0]) > css.indexOf('section.finish { --finish-scrim: var(--finish-scrim-opaque); }'));
  assert.doesNotMatch(css, /no-backdrop/, 'the pre-1.0 spelling draws nothing'); // rename-vocabulary: keep
});

test('css: the veil steps clear of the overflow QA ring', () => {
  const css = fs.readFileSync(path.join(ROOT, 'lib/base/base.finish.css'), 'utf8');
  assert.match(css, /section\.finish\.overflow:not\(\[data-lattice-overflow-marker="reader"\]\):not\(\[data-lattice-overflow-marker="off"\]\) > \.finish-layer > \.finish-layer-mask \{\s*inset: 4px;/);
});

test('lint: the axis classes are known and never a second finish; `no-backdrop` is renamed to `no-finish`', () => { // rename-vocabulary: keep
  const unknown = (cls) => lintText(`---\npalette: indaco\nfinish: atrium\n---\n\n<!-- @meta{class=${cls}} -->\n\n## A\n\nBody.\n`)
    .filter((f) => f.rule === 'unknown-class').map((f) => f.classToken);
  assert.deepEqual(unknown('finish-40 finish-clear'), []);
  // An axis token beside a finish name is no second finish selector. Failing arm: count `finish-40` as a selector in
  // lint-core's conflicting-variants check and both of these warn.
  const conflicts = (cls) => lintText(`---\npalette: indaco\nfinish: atrium\n---\n\n<!-- @meta{class=${cls}} -->\n\n## A\n\nBody.\n`)
    .filter((f) => f.rule === 'conflicting-variants').map((f) => f.classToken);
  assert.deepEqual(conflicts('finish-halo finish-40 finish-clear'), []);
  assert.deepEqual(conflicts('finish-40 finish-60'), ['finish-60'], 'control: two strengths conflict');
  assert.deepEqual(conflicts('finish-halo finish-atrium'), ['finish-atrium'], 'control: two names conflict');
  // Failing arm: drop the `no-backdrop` row from lint-core's renamed-class table and the fix is gone. // rename-vocabulary: keep
  const old = lintText(`---\npalette: indaco\nfinish: atrium\n---\n\n<!-- @meta{class=no-backdrop} -->\n\n## A\n\nBody.\n`).find((f) => f.classToken === 'no-backdrop'); // rename-vocabulary: keep
  assert.equal(old?.rule, 'unknown-class');
  assert.equal(old?.autofixable, true);
  assert.match(old?.message ?? '', /no-finish/);
});

test('lint: a quoted value is read the way the engine reads it', () => {
  const words = (v) => lintText(deck([`finish: ${v}`])).filter((f) => f.rule === 'unknown-finish').map((f) => f.classToken);
  assert.deepEqual(words('"atrium 40 clear"'), []);
  assert.deepEqual(words('atrium 40 clear # quiet'), []);
});

/* ── Clear behind content = the frame's content box (owner decision 2026-09-26) ─────────── */

test('css: clear paints the frame content box, not a central ellipse', () => {
  const css = fs.readFileSync(path.join(ROOT, 'lib/base/base.finish.css'), 'utf8');
  // The padding chain that makes the layer's content box the section's content box.
  assert.match(css, /section\.finish > \.finish-layer,\s*section\.finish > \.finish-layer > \.finish-layer-mask \{\s*padding: inherit;/);
  const layer = css.match(/section\.finish > \.finish-layer > \.finish-layer-mask::before \{[^}]*\}/);
  assert.ok(layer, 'clear layer missing');
  for (const decl of ['padding: inherit', 'background-origin: content-box', 'background-repeat: no-repeat',
    'var(--finish-clear-scrim, var(--fin-clear-scrim, none))', 'filter: var(--finish-clear-filter, none)']) {
    assert.ok(layer[0].includes(decl), `clear layer must carry ${decl}`);
  }
  const clear = css.match(/section\.finish-clear \{[^}]*\}/)[0];
  assert.match(clear, /--finish-clear-scrim: var\(--finish-clear-fill\)/);
  assert.doesNotMatch(clear, /--finish-clear-mask/, 'the register must not use the legacy ellipse');
});

test('css: the clear edge is soft in both exports; the Studio raster masks instead of blurring', () => {
  const css = fs.readFileSync(path.join(ROOT, 'lib/base/base.finish.css'), 'utf8');
  // The CLI's vector PDF keeps the blur: a zeroed bleed or blur is the hard-edged panel the
  // owner rejected (decision §4.7).
  const print = css.match(/@media print \{\s*section\.finish \{[^}]*\}/);
  assert.ok(print, 'print guard missing');
  assert.doesNotMatch(print[0], /--finish-clear-(bleed|blur|filter)/);
  // The Studio raster (html-to-image) draws the soft edge with a MASK: its blur came out as
  // vertical stripes over a dot texture. It also keeps a spotlight's feathered scrim: the
  // hard-edged mirror printed a solid arc.
  const studio = css.match(/section\.finish\.lattice-exporting \{\s*--finish-clear-filter: none;[^}]*\}/);
  assert.ok(studio, 'Studio raster clear rule missing');
  assert.doesNotMatch(studio[0], /--finish-scrim:/, 'the Studio raster must keep the feathered spotlight');
  assert.match(css, /section\.finish\.lattice-exporting > \.finish-layer > \.finish-layer-mask::before \{[^}]*mask-image: linear-gradient\(to right, var\(--finish-clear-ramp\)\)/);
  assert.doesNotMatch(css, /section\.finish\.lattice-exporting \{[^}]*--fin-mask:/, 'the Studio raster keeps a baked mask soft');
  // Never a 0px blur: Chromium still rasterizes the page for it and poppler outlines the box.
  assert.doesNotMatch(css, /--finish-clear-blur: 0px/);
});

test('css: open, spotlight and no-finish switch the clear layer off; tone slides offset it', () => {
  const css = fs.readFileSync(path.join(ROOT, 'lib/base/base.finish.css'), 'utf8');
  assert.match(css.match(/section\.finish-open \{[^}]*\}/)[0], /--finish-clear-scrim: none/);
  assert.match(css.match(/section:is\(\.finish-spot-tl,[^{]*\{[^}]*\}/)[0], /--finish-clear-scrim: none/);
  const optOut = css.match(/section\.no-finish\s*\{[^}]*--fin-wash: none[^}]*\}/)[0];
  assert.match(optOut, /--finish-clear-scrim: none/);
  assert.match(optOut, /--fin-clear-scrim: none/);
  assert.match(optOut, /--finish-clear-filter: none/);
  assert.match(css, /tone-skip[^)]*\)\.finish > \.finish-layer > \.finish-layer-mask::before \{\s*left: -8px;/);
});

test('css: a baked strength without a mask stays opacity; steps and masks use the veil', () => {
  const css = fs.readFileSync(path.join(ROOT, 'lib/base/base.finish.css'), 'utf8');
  // The compositor: a step, else the baked strength, drawn as opacity only while the veil weight is 0.
  assert.ok(css.includes('opacity: var(--finish-opacity, calc(1 - (1 - var(--finish-strength-opacity, var(--fin-strength, 1))) * (1 - var(--finish-veil-weight, var(--fin-veil-weight, 0)))));'));
  assert.ok(css.includes('var(--finish-dim-scrim, var(--fin-dim-scrim, none))'));
  // Only a finish's own baked strength with no mask keeps opacity: nothing sets the weight on
  // `section.finish`, so the fallback is 0 and a deck without the register exports as before.
  assert.doesNotMatch(css, /section\.finish \{[^}]*--finish-veil-weight/);
  // No rule veils every finish slide (it seamed baked-strength pages in poppler).
  assert.doesNotMatch(css, /section\.finish \{\s*--finish-opacity: 1;/);
  // Masks switch to the veil; `open` removes every mask and switches back.
  assert.match(css.match(/section\.finish-clear \{[^}]*\}/)[0], /--finish-veil-weight: 1;[^}]*--finish-dim-scrim: var\(--finish-veil-fill\)/);
  assert.match(css.match(/section:is\(\.finish-spot-tl,[^{]*\{[^}]*\}/)[0], /--finish-veil-weight: 1;/);
  assert.match(css.match(/section\.finish-open \{[^}]*\}/)[0], /--finish-veil-weight: 0;[^}]*--finish-dim-scrim: none;/);
});

test('css: the on-screen clear fade is wide, and the content box stays canvas', () => {
  const css = fs.readFileSync(path.join(ROOT, 'lib/base/base.finish.css'), 'utf8');
  const bleed = Number(css.match(/--finish-clear-bleed: calc\(var\(--_sec-1cqi, 1cqi\) \* ([\d.]+)\)/)[1]);
  const blur = Number(css.match(/--finish-clear-blur: calc\(var\(--_sec-1cqi, 1cqi\) \* ([\d.]+)\)/)[1]);
  // A narrow fade reads as a panel with a border (owner review, 2026-09-26).
  assert.ok(bleed >= 4, `bleed ${bleed}cqi is too narrow to read as a fade`);
  // Two standard deviations inside the bleed keeps the content box's edge ≥97.7% canvas.
  assert.ok(blur * 2 <= bleed, `blur ${blur}cqi reaches into the content box`);
});

test('css: the frame keyline is drawn on top of the finish, clear of the header chrome', () => {
  const css = fs.readFileSync(path.join(ROOT, 'lib/base/base.finish.css'), 'utf8');
  // The section's inset shadow paints UNDER every finish layer, so an export face's solid wash
  // buried it (backdrop-register.md §4.10). The keyline is drawn again as the mask's outline.
  const top = css.match(/section\.finish > \.finish-layer > \.finish-layer-mask::after \{[^}]*\}/);
  assert.ok(top, 'the on-top keyline rule is missing');
  // A spread SHADOW, not an outline: Chrome snaps outline widths to whole pixels.
  assert.match(top[0], /inset: calc\(1\.32 \* var\(--_sec-1cqi, 1cqi\)\);/);
  assert.match(top[0], /box-shadow: 0 0 0 calc\(0\.22 \* var\(--_sec-1cqi, 1cqi\)\) var\(--fin-frame-mark, transparent\);/);
  assert.doesNotMatch(top[0], /^\s*outline(-offset)?:/m);
  // It steps back by the mask's own inset on a tone slide (8px) and under the overflow ring (4px).
  assert.match(css, /tone-skip[^)]*\)\.finish > \.finish-layer > \.finish-layer-mask::after \{\s*left: calc\(1\.32 \* var\(--_sec-1cqi, 1cqi\) - 8px\);/);
  assert.match(css, /\[data-lattice-overflow-marker="off"\]\) > \.finish-layer > \.finish-layer-mask::after \{\s*inset: calc\(1\.32 \* var\(--_sec-1cqi, 1cqi\) - 4px\);/);
  // Every opt-out that clears the shadow frame clears the keyline too.
  const clears = css.match(/--fin-frame: 0 0 transparent;[^\n]*\n\s*--fin-frame-mark: transparent;/g) || [];
  assert.equal(clears.length, 2, 'no-finish and print mode both clear --fin-frame-mark');
  // The shipped gallery preset carries the keyline color, at the inset outside the header.
  const gallery = css.match(/section\.finish-gallery,\s*section\.finish-gallery :is\([^)]*\) \{[^}]*\}/)[0];
  assert.match(gallery, /--fin-frame: inset 0 0 0 calc\(1\.1 \* var\(--_sec-1cqi, 1cqi\)\)/);
  assert.match(gallery, /--fin-frame-mark: color-mix\(/);
});

test('generator: a frame edge writes the keyline color and the outer inset', () => {
  const g = require('../../../lib/finishes/finish-generate.js');
  const css = g.generateFinishCss('framed', { edge: { type: 'frame' } });
  assert.match(css, /--fin-frame:inset 0 0 0 calc\(1\.1 \* var\(--_sec-1cqi, 1cqi\)\)[^;]*calc\(1\.32 \* var\(--_sec-1cqi, 1cqi\)\)/);
  assert.match(css, /--fin-frame-mark:color-mix\(/);
  assert.doesNotMatch(g.generateFinishCss('plain', { edge: { type: 'none' } }), /--fin-frame-mark/);
});

test('kernel and lint agree: a YAML flow list renders, and only a trailing % is dropped', () => {
  const warn = (v) => lintText(`---\npalette: indaco\nfinish: ${v}\n---\n\n## A\n\nB\n`).filter((f) => f.rule === 'unknown-finish').length;
  assert.deepEqual(axisClasses('[atrium, 40, clear]'), ['finish-40', 'finish-clear']);
  assert.equal(warn('[atrium, 40, clear]'), 0);
  assert.deepEqual(axisClasses('[atrium, 60%, open]'), ['finish-60', 'finish-open']);
  for (const v of ['atrium 4%0', 'atrium %40']) {
    assert.deepEqual(axisClasses(v), [], v);
    assert.equal(warn(v), 1, v);
  }
});

/* ── The keep-outs: `clear-footer` and `clear-hero` (2026-11-20-deck-preset-study.md L6) ──── */

test('kernel: the keep-outs are mask words, so they evict `clear` and a spot, not a strength', () => {
  assert.deepEqual(axisClasses('atrium clear-footer'), ['finish-clear-footer']);
  assert.deepEqual(axisClasses('atrium 40 clear-hero'), ['finish-40', 'finish-clear-hero']);
  assert.ok(isFinishMaskToken('finish-clear-footer') && isFinishMaskToken('finish-clear-hero'));
  assert.ok(!isFinishStrengthToken('finish-clear-hero'));
  // One word per axis: a second mask is a duplicate, and the first one wins.
  const both = parseFinish('clear clear-hero');
  assert.deepEqual(axisClasses('atrium clear clear-hero'), ['finish-clear']);
  assert.ok(both.duplicate.includes('clear-hero'), JSON.stringify(both));
});

test('css: the keep-outs move the same clear layer onto the footer band; `clear` keeps its rule', () => {
  const css = fs.readFileSync(path.join(ROOT, 'lib/base/base.finish.css'), 'utf8');
  const on = css.match(/section\.finish-clear-footer,\s*section\.finish-clear-hero \{[^}]*\}/);
  assert.ok(on, 'keep-out switch rule missing');
  assert.match(on[0], /--finish-clear-scrim: var\(--finish-clear-fill\)/);
  assert.match(on[0], /--finish-scrim: none/);
  const band = css.match(/section\.finish:is\(\.finish-clear-footer, \.finish-clear-hero\) > \.finish-layer > \.finish-layer-mask::before \{[^}]*\}/);
  assert.ok(band, 'footer band geometry missing');
  // The band is the footer Cell's own row (stage.css), and it reads no new blur or bleed.
  assert.match(band[0], /height: calc\(var\(--frame-inset-b\) \+ var\(--chrome-fs\) \* 1\.6\)/);
  assert.doesNotMatch(band[0], /filter|--finish-clear-(blur|bleed):/);
  // The hero arm moves only the top edge, to the content box's, as `clear` does.
  assert.match(css, /section\.finish\.finish-clear-hero\.big-number > \.finish-layer > \.finish-layer-mask::before \{\s*top: 0;\s*height: auto;\s*padding-top: inherit;\s*\}/);
  // Never a pseudo on the hero stack: the PDF writer reads one as covering the number.
  assert.doesNotMatch(css, /finish-clear-hero[^{]*\.cell-stage/);
  // `clear` is exactly as before.
  assert.match(css, /section\.finish-clear \{\s*--finish-scrim: none;\s*--finish-scrim-opaque: none;\s*--finish-clear-scrim: var\(--finish-clear-fill\);\s*--finish-veil-weight: 1;\s*--finish-dim-scrim: var\(--finish-veil-fill\);\s*\}/);
});

test('the Studio reads the axis words from the engine, not a copy', () => {
  const ts = fs.readFileSync(path.join(ROOT, 'docs/src/components/studio/deck-axes.ts'), 'utf8');
  assert.match(ts, /import finishAxes from '\.\.\/\.\.\/\.\.\/\.\.\/lib\/finishes\/finish-axes\.js';/);
  assert.match(ts, /export const FINISH_MASKS: readonly string\[\] = AXES\.FINISH_MASK_NAMES;/);
  assert.match(ts, /export const FINISH_STRENGTHS: readonly string\[\] = AXES\.FINISH_STRENGTH_NAMES;/);
});

/* ── Per-slide classes: the old names, and typos of the axis words ──────────────────────── */

const slideDeck = (cls) => `---\nfinish: atrium\n---\n\n<!-- @meta{layout=content, class=${cls}} -->\n\n## A\n\nText.\n`;
const unknownClass = (cls, vocab) => {
  const core = require(path.join(ROOT, 'lib/authoring/lint-core.js'));
  const findings = vocab ? core.lintTextWith(slideDeck(cls), vocab) : lintText(slideDeck(cls));
  return findings.filter((f) => f.rule === 'unknown-class');
};

test('lint: every old `backdrop-<word>` class is renamed to `finish-<word>`, and --fix rewrites it', () => {
  // Failing arm: drop the `backdrop-<word>` rows from lint-core's RENAMED_CLASSES and the old class is an unknown
  // word with no fix ("check the spelling"), so the slide silently loses its strength and mask.
  const core = require(path.join(ROOT, 'lib/authoring/lint-core.js'));
  const { buildVocab } = require(path.join(ROOT, 'lib/authoring/lint.js'));
  const vocab = buildVocab();
  for (const w of [...FINISH_STRENGTH_NAMES, ...FINISH_MASK_NAMES]) {
    const old = `backdrop-${w}`; // rename-vocabulary: keep
    const [f] = unknownClass(old);
    assert.ok(f, old);
    assert.equal(f.autofixable, true, old);
    assert.equal(f.severity, 'error', old);
    assert.equal(core.fixAllDetailed(slideDeck(old), vocab, undefined, ['unknown-class']).text, slideDeck(`finish-${w}`), old);
  }
});

test('lint: a class shaped like an axis word but not one is a typo, not a saved finish', () => {
  // Failing arm: wave every `finish-*` through (`return token.startsWith('finish-')`) and `finish-50` passes silently.
  for (const typo of ['finish-50', 'finish-spot-x', 'finish-clear-top']) assert.equal(unknownClass(typo).length, 1, typo);
  assert.equal(unknownClass('finish-50')[0].didYouMean?.startsWith('finish-'), true, 'a near-miss hint');
  for (const ok of ['finish-40', 'finish-full', 'finish-clear-hero', 'finish-spot-tr', 'finish-atrium', 'finish-myslug']) {
    assert.deepEqual(unknownClass(ok), [], ok);
  }
  // A saved finish the lint knows (the Studio adds them to `finishNames`) keeps its name, whatever its shape.
  const { buildVocab } = require(path.join(ROOT, 'lib/authoring/lint.js'));
  const live = buildVocab();
  const sets = { ...live, finishNames: [...live.finishNames, 'clear-sky'] };
  assert.deepEqual(unknownClass('finish-clear-sky', sets), [], 'a known saved finish');
  assert.equal(unknownClass('finish-clear-sky').length, 1, 'control: unknown without it');
});
