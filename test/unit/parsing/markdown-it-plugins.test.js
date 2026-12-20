/**
 * Unit: the shared markdown-it engine plugins (lib/integrations/markdown-it/plugins.js).
 *
 * Each plugin is a markdown-it core-ruler hook that transforms the
 * token stream of slides whose `<section>` carries a specific layout
 * class. Tests load the plugins onto the owned slide pipeline (markdown-it +
 * lib/engine/slides — the tokenizer the engine runs them on),
 * apply one plugin in isolation, render fixture markdown, and assert on the HTML.
 *
 * Why one plugin per test instance: the plugins use named ruler hooks
 * (`split_list_counter`, `verdict_grid_badges`, etc.); applying the same plugin
 * twice to one instance would throw, and applying unrelated plugins together (or
 * the full transformer registry) can hide a regression in one plugin under
 * another's side effects. A fresh isolated host per test is cheap.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const MarkdownIt = require('markdown-it');
const { installSlidePipeline } = require('../../../lib/engine/slides');
const plugins = require('../../../lib/integrations/markdown-it/plugins');
const fitBerth = require('../../../lib/core/fit-berth');

/** Marker berths the engine emits per slide (overflow / illegible / fixme). */
// `data-lattice-berth` attributes per berthed slide: the three berths PLUS `.marker-rail`,
// the container the clip and type-floor markers share. The rail carries the attribute
// because `berth()` requires it at every level of its lookup — see lib/core/fit-berth.js.
// Derived, not typed, so a fourth berth or a second rail cannot silently pass this.
const BERTHS_PER_SLIDE = fitBerth.BERTHS.length + 1;

/**
 * The chart finish is stamped on EVERY section by deckClassPropagate's own pass (a look with no
 * absent state: lib/core/resolve-chart-finish.js), so it is not one of the DECK class tokens the
 * "adds nothing" cases below count. They assert the deck-wide registers, not that stamp.
 */
const noFinishStamp = (c) => !/^(chart-finish|color-intensity)-/.test(c);

describe('markdown-it-plugins', () => {
  // Apply ONE plugin in isolation on the owned slide pipeline (markdown-it +
  // lib/engine/slides — the slide/directive tokenizer the
  // engine runs the plugins on). Render fixture markdown,
  // assert on the HTML. Isolation (not the full engine) keeps each plugin's
  // regression from hiding under another plugin's side effects or the transformer
  // registry — isolation the host gives us.
  // NOTE: the owned pipeline defaults to `split: headings`, so a fixture with
  // several headings meant to live on ONE slide must declare `split: rule`.
  const { runSourceHooks } = require('../../../lib/engine/source-hooks.js');
  function makeHost(plugin) {
    const md = new MarkdownIt('commonmark', { html: true, breaks: true });
    md.enable(['table', 'strikethrough']); // match lib/engine/index.js's markdown-it config
    installSlidePipeline(md);
    if (plugin) md.use(plugin);
    // The engine's door first (lib/engine/source-hooks.js), as every engine entry runs it: a record reaches the rules only
    // through it, and an old comment not at all (the cut, slice E).
    return { render: (src) => ({ html: md.render(runSourceHooks(src)) }) };
  }

  // ── deckClassPropagate ─────────────────────────────────────────────────

  test('deckClassPropagate: deck-wide `class:` is appended to every section, even those with `_class:`', () => {
    const m = makeHost(plugins.deckClassPropagate);
    const md = [
      '---',
      'class: no-note',
      '---',
      '',
      '# Slide 1',
      '',
      '---',
      '',
      '<!-- @meta{layout=title} -->',
      '',
      '# Slide 2',
      '',
      '---',
      '',
      '<!-- @meta{layout=cards-grid, class=compact} -->',
      '',
      '# Slide 3',
    ].join('\n');
    const { html } = m.render(md);
    const sections = [...html.matchAll(/<section[^>]*class="([^"]*)"/g)].map(m => m[1].split(/\s+/).filter(Boolean));
    assert.equal(sections.length, 3);
    for (const cls of sections) {
      assert.ok(cls.includes('no-note'), `missing 'no-note' on a section; got [${cls.join(', ')}]`);
    }
    // Per-slide layout tokens must survive — append, not replace.
    assert.ok(sections[1].includes('title'),       `slide 2 lost 'title'; got [${sections[1].join(', ')}]`);
    assert.ok(sections[2].includes('cards-grid'),  `slide 3 lost 'cards-grid'; got [${sections[2].join(', ')}]`);
    assert.ok(sections[2].includes('compact'),     `slide 3 lost 'compact'; got [${sections[2].join(', ')}]`);
  });

  test('deckClassPropagate: idempotent — a slide that already declares the deck token gets it once, not twice', () => {
    const m = makeHost(plugins.deckClassPropagate);
    const md = [
      '---', 'class: dark', '---', '',
      '<!-- @meta{layout=list, class=dark} -->',
      '# Already-dark slide',
    ].join('\n');
    const { html } = m.render(md);
    const cls = html.match(/<section[^>]*class="([^"]*)"/)[1].split(/\s+/).filter(Boolean);
    const darkCount = cls.filter(c => c === 'dark').length;
    assert.equal(darkCount, 1, `'dark' should appear exactly once; got [${cls.join(', ')}]`);
  });

  test('deckClassPropagate: no-op when front matter has no `class:` directive', () => {
    const m = makeHost(plugins.deckClassPropagate);
    const md = [
      '---', 'palette: indaco', '---', '',
      '<!-- @meta{layout=title} -->',
      '# Title',
    ].join('\n');
    const { html } = m.render(md);
    const cls = html.match(/<section[^>]*class="([^"]*)"/)[1].split(/\s+/).filter(Boolean);
    assert.deepEqual(cls.filter(noFinishStamp), ['title'], `expected only 'title'; got [${cls.join(', ')}]`);
  });

  test('deckClassPropagate: handles space-separated multi-token deck class', () => {
    const m = makeHost(plugins.deckClassPropagate);
    const md = [
      '---', 'class: no-note numbered', '---', '',
      '<!-- @meta{layout=cards-grid} -->',
      '# Card slide',
    ].join('\n');
    const { html } = m.render(md);
    const cls = html.match(/<section[^>]*class="([^"]*)"/)[1].split(/\s+/).filter(Boolean);
    assert.ok(cls.includes('no-note'));
    assert.ok(cls.includes('numbered'));
    assert.ok(cls.includes('cards-grid'));
  });

  test('deckClassPropagate: front-matter `drawing: sketch` propagates the mapped class to every section', () => {
    const m = makeHost(plugins.deckClassPropagate);
    const md = [
      '---', 'drawing: sketch', '---', '',
      '# Slide 1', '',
      '---', '',
      '<!-- @meta{layout=cards-grid} -->',
      '# Slide 2',
    ].join('\n');
    const { html } = m.render(md);
    const sections = [...html.matchAll(/<section[^>]*class="([^"]*)"/g)].map(x => x[1].split(/\s+/).filter(Boolean));
    assert.equal(sections.length, 2);
    for (const cls of sections) assert.ok(cls.includes('sketch'), `missing 'sketch'; got [${cls.join(', ')}]`);
    // Composes with the per-slide layout class, not replaces it.
    assert.ok(sections[1].includes('cards-grid'), `slide 2 lost 'cards-grid'; got [${sections[1].join(', ')}]`);
  });

  test('deckClassPropagate: `drawing: sketch-headings` maps to the one sketch-headings token', () => {
    const m = makeHost(plugins.deckClassPropagate);
    const md = ['---', 'drawing: sketch-headings', '---', '', '# Slide'].join('\n');
    const { html } = m.render(md);
    const cls = html.match(/<section[^>]*class="([^"]*)"/)[1].split(/\s+/).filter(Boolean);
    assert.ok(!cls.includes('sketch'));
    assert.ok(cls.includes('sketch-headings'));
  });

  test('deckClassPropagate: `drawing:` (mode) and `finish:` (backdrop) COMPOSE on every section', () => {
    const m = makeHost(plugins.deckClassPropagate);
    const md = ['---', 'class: numbered', 'drawing: sketch', 'finish: atrium', '---', '', '# Slide'].join('\n');
    const { html } = m.render(md);
    const cls = html.match(/<section[^>]*class="([^"]*)"/)[1].split(/\s+/).filter(Boolean);
    assert.ok(cls.includes('numbered'), `lost class:; got [${cls.join(', ')}]`);
    assert.ok(cls.includes('sketch'), `lost drawing:; got [${cls.join(', ')}]`);
    assert.ok(cls.includes('finish'), `lost finish base; got [${cls.join(', ')}]`);
    assert.ok(cls.includes('finish-atrium'), `lost finish preset; got [${cls.join(', ')}]`);
  });

  test('deckClassPropagate: `color-mode: system` propagates the color-system token to every section', () => {
    const m = makeHost(plugins.deckClassPropagate);
    const md = ['---', 'color-mode: system', '---', '', '# Slide 1', '', '---', '', '<!-- @meta{layout=cards-grid} -->', '# Slide 2'].join('\n');
    const { html } = m.render(md);
    const sections = [...html.matchAll(/<section[^>]*class="([^"]*)"/g)].map(x => x[1].split(/\s+/).filter(Boolean));
    assert.equal(sections.length, 2);
    for (const cls of sections) assert.ok(cls.includes('color-system'), `missing 'color-system'; got [${cls.join(', ')}]`);
    assert.ok(sections[1].includes('cards-grid'), `slide 2 lost 'cards-grid'; got [${sections[1].join(', ')}]`);
  });

  test('deckClassPropagate: `color-mode: inherited` maps to the color-inherited token', () => {
    const m = makeHost(plugins.deckClassPropagate);
    const md = ['---', 'color-mode: inherited', '---', '', '# Slide'].join('\n');
    const { html } = m.render(md);
    const cls = html.match(/<section[^>]*class="([^"]*)"/)[1].split(/\s+/).filter(Boolean);
    assert.ok(cls.includes('color-inherited'), `missing 'color-inherited'; got [${cls.join(', ')}]`);
  });

  test('deckClassPropagate: `color-mode: dark` stamps `dark`; `light` stamps the collision-free `color-light`', () => {
    // light maps to `color-light` (not bare `light`, which is the divider.light LAYOUT component).
    for (const [val, tok] of [['dark', 'dark'], ['light', 'color-light']]) {
      const m = makeHost(plugins.deckClassPropagate);
      const { html } = m.render(['---', `color-mode: ${val}`, '---', '', '# Slide'].join('\n'));
      const cls = html.match(/<section[^>]*class="([^"]*)"/)[1].split(/\s+/).filter(Boolean);
      assert.ok(cls.includes(tok), `color-mode: ${val} should stamp '${tok}'; got [${cls.join(', ')}]`);
    }
  });

  test('deckClassPropagate: `color-mode: light` does NOT stamp the bare `light` (would re-layout divider.light)', () => {
    const m = makeHost(plugins.deckClassPropagate);
    const md = ['---', 'color-mode: light', '---', '', '<!-- @meta{layout=divider} -->', '# Part Two'].join('\n');
    const { html } = m.render(md);
    const cls = html.match(/<section[^>]*class="([^"]*)"/)[1].split(/\s+/).filter(Boolean);
    assert.ok(cls.includes('color-light'), `should stamp 'color-light'; got [${cls.join(', ')}]`);
    assert.ok(cls.includes('divider'), `divider layout preserved; got [${cls.join(', ')}]`);
    assert.ok(!cls.includes('light'), `must NOT add bare 'light' (that is the divider.light subtopic variant); got [${cls.join(', ')}]`);
  });

  test('deckClassPropagate: `color-mode:` WINS over the legacy `class: dark` alias (no conflicting token)', () => {
    const m = makeHost(plugins.deckClassPropagate);
    // A deck that carries BOTH the legacy alias and the first-class key: the key wins,
    // and the alias's color token is dropped so `dark` + `color-system` never co-occur.
    const md = ['---', 'class: dark numbered', 'color-mode: system', '---', '', '# Slide'].join('\n');
    const { html } = m.render(md);
    const cls = html.match(/<section[^>]*class="([^"]*)"/)[1].split(/\s+/).filter(Boolean);
    assert.ok(cls.includes('color-system'), `color-mode: system should win; got [${cls.join(', ')}]`);
    assert.ok(!cls.includes('dark'), `the alias 'dark' must be dropped when color-mode: is set; got [${cls.join(', ')}]`);
    assert.ok(cls.includes('numbered'), `a non-color class token must survive; got [${cls.join(', ')}]`);
  });

  test('deckClassPropagate: a color word in the deck-wide `class:` is pre-1.0 and is never stamped', () => {
    const m = makeHost(plugins.deckClassPropagate);
    for (const word of ['dark', 'light', 'print']) {
      const { html } = m.render(['---', `class: ${word} no-note`, '---', '', '# Slide'].join('\n'));
      const cls = html.match(/<section[^>]*class="([^"]*)"/)[1].split(/\s+/).filter(Boolean);
      assert.ok(!cls.includes(word) && cls.includes('no-note'), `${word}: got [${cls.join(', ')}]`);
    }
  });

  test('deckClassPropagate: a per-slide `_class: light` overrides a deck-wide `color-mode: dark`', () => {
    const m = makeHost(plugins.deckClassPropagate);
    const md = [
      '---', 'color-mode: dark', '---', '',
      '# Slide 1 (deck dark)', '',
      '---', '',
      '<!-- @meta{class=light} -->',
      '# Slide 2 (bright island)',
    ].join('\n');
    const { html } = m.render(md);
    const sections = [...html.matchAll(/<section[^>]*class="([^"]*)"/g)].map(x => x[1].split(/\s+/).filter(Boolean));
    assert.ok(sections[0].includes('dark'), `slide 1 should be dark; got [${sections[0].join(', ')}]`);
    assert.ok(sections[1].includes('light'), `slide 2 should keep its light pin; got [${sections[1].join(', ')}]`);
    assert.ok(!sections[1].includes('dark'), `slide 2 must NOT also get the deck 'dark'; got [${sections[1].join(', ')}]`);
  });

  test('deckClassPropagate: a per-slide `boardroom` opts one slide OUT of the deck-wide style', () => {
    const m = makeHost(plugins.deckClassPropagate);
    const md = [
      '---', 'drawing: sketch', 'finish: atrium', '---', '',
      '# Slide 1 (gets the deck sketch)', '',
      '---', '',
      '<!-- @meta{class=no-sketch} -->',
      '# Slide 2 (clean, but keeps the backdrop)',
    ].join('\n');
    const { html } = m.render(md);
    const sections = [...html.matchAll(/<section[^>]*class="([^"]*)"/g)].map(x => x[1].split(/\s+/).filter(Boolean));
    assert.ok(sections[0].includes('sketch'), `slide 1 should be sketch; got [${sections[0].join(', ')}]`);
    assert.ok(!sections[1].includes('sketch'), `slide 2 opted out; should NOT be sketch; got [${sections[1].join(', ')}]`);
    // …but the deck-wide finish backdrop still applies to the opted-out slide.
    assert.ok(sections[1].includes('finish-atrium'), `slide 2 should keep the backdrop; got [${sections[1].join(', ')}]`);
  });

  test('deckClassPropagate: an unknown `finish:` value maps to no class (silent baseline)', () => {
    const m = makeHost(plugins.deckClassPropagate);
    const md = ['---', 'finish: sketchh', '---', '', '<!-- @meta{layout=title} -->', '# Slide'].join('\n');
    const { html } = m.render(md);
    const cls = html.match(/<section[^>]*class="([^"]*)"/)[1].split(/\s+/).filter(Boolean);
    assert.deepEqual(cls.filter(noFinishStamp), ['title'], `unknown finish should add nothing; got [${cls.join(', ')}]`);
  });

  test('deckClassPropagate: a per-slide finish-* OVERRIDES the deck finish (no two presets stacked)', () => {
    const m = makeHost(plugins.deckClassPropagate);
    const md = [
      '---', 'finish: atrium', '---', '',
      '# Slide 1 (gets the deck finish)', '',
      '---', '',
      '<!-- @meta{class=finish finish-halo} -->',
      '# Slide 2 (its own finish overrides the deck)',
    ].join('\n');
    const { html } = m.render(md);
    const sections = [...html.matchAll(/<section[^>]*class="([^"]*)"/g)].map(x => x[1].split(/\s+/).filter(Boolean));
    assert.equal(sections.length, 2);
    // Slide 1: deck finish applies in full.
    assert.ok(sections[0].includes('finish') && sections[0].includes('finish-atrium'),
      `slide 1 should carry the deck finish; got [${sections[0].join(', ')}]`);
    // Slide 2: keeps its OWN finish-halo, does NOT also get the deck's finish-atrium
    // (two presets on one section would composite two finishes — the murk bug).
    assert.ok(sections[1].includes('finish-halo'), `slide 2 lost its own finish; got [${sections[1].join(', ')}]`);
    assert.ok(!sections[1].includes('finish-atrium'),
      `slide 2 must NOT inherit the deck finish-atrium; got [${sections[1].join(', ')}]`);
    // The base `finish` compositor token is still present (it carries the slots).
    assert.ok(sections[1].includes('finish'), `slide 2 lost the base finish token; got [${sections[1].join(', ')}]`);
  });

  test('deckClassPropagate: no-finish opts a slide out of the deck finish (no deck preset appended)', () => {
    const m = makeHost(plugins.deckClassPropagate);
    const md = [
      '---', 'finish: atrium', '---', '',
      '<!-- @meta{class=no-finish} -->',
      '# Clean slide',
    ].join('\n');
    const { html } = m.render(md);
    const cls = html.match(/<section[^>]*class="([^"]*)"/)[1].split(/\s+/).filter(Boolean);
    assert.ok(cls.includes('no-finish'), `should keep no-finish; got [${cls.join(', ')}]`);
    assert.ok(!cls.includes('finish-atrium'),
      `no-finish must not inherit the deck finish-atrium; got [${cls.join(', ')}]`);
  });

  test('deckClassPropagate: `claim: quiet` propagates claim-quiet to every section', () => {
    const m = makeHost(plugins.deckClassPropagate);
    const md = [
      '---', 'claim: quiet', '---', '',
      '# Slide 1', '',
      '---', '',
      '<!-- @meta{layout=cards-grid} -->',
      '# Slide 2',
    ].join('\n');
    const { html } = m.render(md);
    const sections = [...html.matchAll(/<section[^>]*class="([^"]*)"/g)].map(x => x[1].split(/\s+/).filter(Boolean));
    assert.equal(sections.length, 2);
    for (const cls of sections) assert.ok(cls.includes('claim-quiet'), `missing 'claim-quiet'; got [${cls.join(', ')}]`);
    assert.ok(sections[1].includes('cards-grid'), `slide 2 lost 'cards-grid'; got [${sections[1].join(', ')}]`);
  });

  test('deckClassPropagate: a per-slide claim-* OVERRIDES the deck claim (no two presets stacked)', () => {
    const m = makeHost(plugins.deckClassPropagate);
    const md = [
      '---', 'claim: quiet', '---', '',
      '# Slide 1 (gets the deck quiet)', '',
      '---', '',
      '<!-- @meta{layout=big-number, class=claim-hero} -->',
      '# Slide 2 (its own hero overrides the deck quiet)',
    ].join('\n');
    const { html } = m.render(md);
    const sections = [...html.matchAll(/<section[^>]*class="([^"]*)"/g)].map(x => x[1].split(/\s+/).filter(Boolean));
    assert.ok(sections[0].includes('claim-quiet'), `slide 1 should be quiet; got [${sections[0].join(', ')}]`);
    assert.ok(sections[1].includes('claim-hero'), `slide 2 should keep its own hero; got [${sections[1].join(', ')}]`);
    assert.ok(!sections[1].includes('claim-quiet'), `slide 2 must NOT inherit the deck quiet; got [${sections[1].join(', ')}]`);
  });

  test('deckClassPropagate: `claim: framed` and an unknown value map to no class (the frame baseline)', () => {
    const m = makeHost(plugins.deckClassPropagate);
    for (const v of ['framed', 'nonsense']) {
      const md = ['---', `claim: ${v}`, '---', '', '<!-- @meta{layout=title} -->', '# Slide'].join('\n');
      const { html } = m.render(md);
      const cls = html.match(/<section[^>]*class="([^"]*)"/)[1].split(/\s+/).filter(Boolean);
      assert.deepEqual(cls.filter(noFinishStamp), ['title'], `claim: ${v} should add nothing; got [${cls.join(', ')}]`);
    }
  });

  // ── deck-wide `stamp-shape:` / `status-shape:` SHAPE registers ───────────────────────

  test('deckClassPropagate: `stamp-shape: seal` + `status-shape: edge` propagate the shape token to every section', () => {
    const m = makeHost(plugins.deckClassPropagate);
    const md = [
      '---', 'stamp-shape: seal', 'status-shape: edge', '---', '',
      '# Slide 1', '',
      '---', '',
      '<!-- @meta{layout=cards-grid} -->',
      '# Slide 2',
    ].join('\n');
    const { html } = m.render(md);
    const sections = [...html.matchAll(/<section[^>]*class="([^"]*)"/g)].map(x => x[1].split(/\s+/).filter(Boolean));
    assert.equal(sections.length, 2);
    for (const cls of sections) {
      assert.ok(cls.includes('stamp-shape-seal'), `missing 'stamp-shape-seal'; got [${cls.join(', ')}]`);
      assert.ok(cls.includes('tone-edge'), `missing 'tone-edge'; got [${cls.join(', ')}]`);
    }
    // Composes with the per-slide layout class, not replaces it.
    assert.ok(sections[1].includes('cards-grid'), `slide 2 lost 'cards-grid'; got [${sections[1].join(', ')}]`);
  });

  test('deckClassPropagate: a per-slide `stamp-shape-*` / `tone-*` shape OVERRIDES the deck register', () => {
    const m = makeHost(plugins.deckClassPropagate);
    const md = [
      '---', 'stamp-shape: seal', 'status-shape: edge', '---', '',
      '# Slide 1 (deck shapes)', '',
      '---', '',
      '<!-- @meta{class=stamp-shape-notch tone-glow} -->',
      '# Slide 2 (its own shapes win)',
    ].join('\n');
    const { html } = m.render(md);
    const sections = [...html.matchAll(/<section[^>]*class="([^"]*)"/g)].map(x => x[1].split(/\s+/).filter(Boolean));
    // Slide 1 carries the deck shapes.
    assert.ok(sections[0].includes('stamp-shape-seal') && sections[0].includes('tone-edge'),
      `slide 1 should carry the deck shapes; got [${sections[0].join(', ')}]`);
    // Slide 2 keeps its OWN shapes and does NOT also get the deck's (no two stacked).
    assert.ok(sections[1].includes('stamp-shape-notch') && !sections[1].includes('stamp-shape-seal'),
      `slide 2 stamp should be its own; got [${sections[1].join(', ')}]`);
    assert.ok(sections[1].includes('tone-glow') && !sections[1].includes('tone-edge'),
      `slide 2 tone should be its own; got [${sections[1].join(', ')}]`);
  });

  test('deckClassPropagate: a semantic `tone-pass` does NOT suppress the deck `status-shape:` shape (orthogonal axes)', () => {
    const m = makeHost(plugins.deckClassPropagate);
    const md = [
      '---', 'status-shape: edge', '---', '',
      '<!-- @meta{class=tone-pass} -->',
      '# A passing slide — its SHAPE still comes from the deck',
    ].join('\n');
    const { html } = m.render(md);
    const cls = html.match(/<section[^>]*class="([^"]*)"/)[1].split(/\s+/).filter(Boolean);
    assert.ok(cls.includes('tone-pass'), `should keep the semantic tone; got [${cls.join(', ')}]`);
    assert.ok(cls.includes('tone-edge'), `semantic tone must not suppress the deck shape; got [${cls.join(', ')}]`);
  });

  test('deckClassPropagate: an unknown `stamp-shape:` / `status-shape:` value maps to no class (silent default)', () => {
    const m = makeHost(plugins.deckClassPropagate);
    const md = ['---', 'stamp-shape: sael', 'status-shape: raill', '---', '', '<!-- @meta{layout=title} -->', '# Slide'].join('\n');
    const { html } = m.render(md);
    const cls = html.match(/<section[^>]*class="([^"]*)"/)[1].split(/\s+/).filter(Boolean);
    assert.deepEqual(cls.filter(noFinishStamp), ['title'], `unknown shapes should add nothing; got [${cls.join(', ')}]`);
  });

  // ── deck-wide `spectrum:` register (white-label brand bar) ─────────────

  test('deckClassPropagate: `spectrum: off` / `solid` propagate the token; `on`/unknown add nothing', () => {
    const m = makeHost(plugins.deckClassPropagate);
    for (const [v, expected] of [['off', 'no-spectrum'], ['solid', 'spectrum-solid']]) {
      const md = ['---', `spectrum: ${v}`, '---', '', '# Slide 1', '', '---', '', '<!-- @meta{layout=cards-grid} -->', '# Slide 2'].join('\n');
      const sections = [...m.render(md).html.matchAll(/<section[^>]*class="([^"]*)"/g)].map(x => x[1].split(/\s+/).filter(Boolean));
      assert.equal(sections.length, 2);
      for (const cls of sections) assert.ok(cls.includes(expected), `spectrum: ${v} missing '${expected}'; got [${cls.join(', ')}]`);
      assert.ok(sections[1].includes('cards-grid'), `slide 2 lost 'cards-grid'; got [${sections[1].join(', ')}]`);
    }
    for (const v of ['on', 'nonsense']) {
      const cls = m.render(['---', `spectrum: ${v}`, '---', '', '<!-- @meta{layout=title} -->', '# Slide'].join('\n')).html.match(/<section[^>]*class="([^"]*)"/)[1].split(/\s+/).filter(Boolean);
      assert.deepEqual(cls.filter(noFinishStamp), ['title'], `spectrum: ${v} should add nothing; got [${cls.join(', ')}]`);
    }
  });

  test('deckClassPropagate: a per-slide `spectrum-*` OVERRIDES the deck register (no two stacked)', () => {
    const m = makeHost(plugins.deckClassPropagate);
    const md = [
      '---', 'spectrum: solid', '---', '',
      '# Slide 1 (deck solid)', '',
      '---', '',
      '<!-- @meta{layout=content, class=no-spectrum} -->',
      '# Slide 2 (its own off wins)',
    ].join('\n');
    const sections = [...m.render(md).html.matchAll(/<section[^>]*class="([^"]*)"/g)].map(x => x[1].split(/\s+/).filter(Boolean));
    assert.ok(sections[0].includes('spectrum-solid'), `slide 1 should be solid; got [${sections[0].join(', ')}]`);
    assert.ok(sections[1].includes('no-spectrum') && !sections[1].includes('spectrum-solid'),
      `slide 2 should keep its own off, not inherit solid; got [${sections[1].join(', ')}]`);
  });

  // ── accent-finish registers: spectrum / card-spectrum / rule / eyebrow ────────────────
  test('deckClassPropagate: the accent registers each propagate their mapped token', () => {
    const m = makeHost(plugins.deckClassPropagate);
    const md = ['---',
      'spectrum: left', 'card-spectrum: rainbow top', 'heading-rule: short', 'eyebrow: dot',
      '---', '', '# Slide 1', '', '---', '', '<!-- @meta{layout=cards-grid} -->', '# Slide 2'].join('\n');
    const sections = [...m.render(md).html.matchAll(/<section[^>]*class="([^"]*)"/g)].map(x => x[1].split(/\s+/).filter(Boolean));
    for (const cls of sections) {
      for (const t of ['spectrum-left', 'with-card-spectrum', 'card-spectrum-top', 'heading-rule-short', 'eyebrow-dot']) {
        assert.ok(cls.includes(t), `missing '${t}'; got [${cls.join(', ')}]`);
      }
    }
  });

  test('deckClassPropagate: a pinned card STYLE (`card-spectrum: duo`) propagates its variant token', () => {
    const m = makeHost(plugins.deckClassPropagate);
    const md = ['---', 'spectrum: solid', 'card-spectrum: duo', '---', '', '# Slide 1'].join('\n');
    const s = [...m.render(md).html.matchAll(/<section[^>]*class="([^"]*)"/g)].map(x => x[1].split(/\s+/).filter(Boolean));
    // The section bar is solid; the card rail is INDEPENDENTLY pinned to duo.
    assert.ok(s[0].includes('spectrum-solid'), `slide 1 missing deck STYLE; got [${s[0].join(', ')}]`);
    assert.ok(s[0].includes('card-spectrum-duo'), `slide 1 missing pinned card STYLE; got [${s[0].join(', ')}]`);
  });

  test('deckClassPropagate: each spectrum axis is guarded INDEPENDENTLY (an edge/card/card-edge override does not suppress the deck STYLE)', () => {
    const m = makeHost(plugins.deckClassPropagate);
    const md = ['---',
      'spectrum: duo', 'card-spectrum: rainbow left',
      '---', '',
      '# Slide 1 (deck duo + card)', '',
      '---', '',
      '<!-- @meta{layout=content, class=spectrum-left} -->',  // a per-slide EDGE token…
      '# Slide 2', '',
      '---', '',
      '<!-- @meta{layout=content, class=card-spectrum-solid} -->',  // …a per-slide CARD STYLE pin…
      '# Slide 3', '',
      '---', '',
      '<!-- @meta{layout=content, class=card-spectrum-top} -->',  // …and a per-slide CARD EDGE override
      '# Slide 4',
    ].join('\n');
    const s = [...m.render(md).html.matchAll(/<section[^>]*class="([^"]*)"/g)].map(x => x[1].split(/\s+/).filter(Boolean));
    // Slide 2: its own EDGE token must NOT suppress the deck STYLE (duo) or the deck card.
    assert.ok(s[1].includes('spectrum-duo'), `slide 2 lost deck STYLE 'spectrum-duo'; got [${s[1].join(', ')}]`);
    assert.ok(s[1].includes('spectrum-left'), `slide 2 missing its edge; got [${s[1].join(', ')}]`);
    assert.ok(s[1].includes('with-card-spectrum'), `slide 2 lost deck card rail; got [${s[1].join(', ')}]`);
    // Slide 3: its own CARD STYLE pin (solid) replaces the deck card (rainbow) but not deck STYLE/edge.
    assert.ok(s[2].includes('card-spectrum-solid') && !s[2].includes('with-card-spectrum'), `slide 3 should pin the card rail; got [${s[2].join(', ')}]`);
    assert.ok(!s[2].some((c) => c === 'with-card-spectrum'), `slide 3 deck card 'with-card-spectrum' should be suppressed by its pin; got [${s[2].join(', ')}]`);
    assert.ok(s[2].includes('spectrum-duo'), `slide 3 lost deck STYLE 'spectrum-duo'; got [${s[2].join(', ')}]`);
    // Slide 4: its own CARD EDGE override wins, but the deck card STYLE + deck STYLE survive.
    assert.ok(s[3].includes('card-spectrum-top'), `slide 4 missing its card-edge; got [${s[3].join(', ')}]`);
    assert.ok(s[3].includes('with-card-spectrum'), `slide 4 lost the deck card rail; got [${s[3].join(', ')}]`);
    assert.ok(s[3].includes('spectrum-duo'), `slide 4 lost deck STYLE 'spectrum-duo'; got [${s[3].join(', ')}]`);
  });

  // THE RESTORE TOKENS. A deck value writes no token when it is the default, so a slide inside a
  // deck that set another value needs the default's own token to ask for it back. Each one is in
  // its register's override set, so carrying it drops the deck's token on THAT axis only, and the
  // slide renders as the default. (`claim-framed` is the older instance of the same move.)
  test('deckClassPropagate: a restore token drops the deck token on its own axis, and only there', () => {
    const m = makeHost(plugins.deckClassPropagate);
    const restores = [
      ['with-spectrum', 'spectrum-solid'],
      ['spectrum-top', 'spectrum-left'],
      ['card-spectrum-left', 'card-spectrum-top'],
      ['spectrum-regular', 'spectrum-thick'],
      ['card-spectrum-regular', 'card-spectrum-hairline'],
      ['trim-spectrum-quiet', 'trim-spectrum-mono'],
      ['heading-rule-auto', 'heading-rule-accent'],
      ['eyebrow-plain', 'eyebrow-dot'],
      ['headline-align-auto', 'headline-align-center'],
    ];
    const md = ['---',
      'spectrum: solid left thick', 'card-spectrum: rainbow top hairline', 'trim-spectrum: mono',
      'heading-rule: accent', 'eyebrow: dot', 'headline-align: center',
      '---', '', '# Slide 1',
      ...restores.flatMap(([own]) => ['', '---', '', `<!-- @meta{class=content ${own}} -->`, `# ${own}`]),
    ].join('\n');
    const s = [...m.render(md).html.matchAll(/<section[^>]*class="([^"]*)"/g)].map(x => x[1].split(/\s+/).filter(Boolean));
    const deckTokens = restores.map(([, deck]) => deck);
    // Slide 1 carries every deck token, so the evictions below are real, not an absent stamp.
    for (const t of deckTokens) assert.ok(s[0].includes(t), `slide 1 missing deck '${t}'; got [${s[0].join(', ')}]`);
    restores.forEach(([own, deck], i) => {
      const cls = s[i + 1];
      assert.ok(cls.includes(own), `${own} slide lost its own token; got [${cls.join(', ')}]`);
      assert.ok(!cls.includes(deck), `${own} slide still carries the deck's '${deck}'; got [${cls.join(', ')}]`);
      for (const other of deckTokens.filter((t) => t !== deck)) {
        assert.ok(cls.includes(other), `${own} slide dropped '${other}' from another axis; got [${cls.join(', ')}]`);
      }
    });
  });

  test('deckClassPropagate: trim-spectrum propagates + a per-slide token overrides the deck', () => {
    const m = makeHost(plugins.deckClassPropagate);
    const md = ['---', 'trim-spectrum: rainbow', '---', '',
      '# Slide 1 (deck trim on)', '', '---', '',
      '<!-- @meta{layout=content, class=trim-spectrum-quiet} -->', '# Slide 2 (opt out)'].join('\n');
    const s = [...m.render(md).html.matchAll(/<section[^>]*class="([^"]*)"/g)].map(x => x[1].split(/\s+/).filter(Boolean));
    assert.ok(s[0].includes('trim-spectrum-rainbow'), `slide 1 missing deck trim; got [${s[0].join(', ')}]`);
    assert.ok(s[1].includes('trim-spectrum-quiet') && !s[1].includes('trim-spectrum-rainbow'), `slide 2 should opt out; got [${s[1].join(', ')}]`);
    assert.ok(!s[1].some((c) => c === 'trim-spectrum-rainbow'), `slide 2 deck trim should be suppressed; got [${s[1].join(', ')}]`);
  });

  test('deckClassPropagate: a per-slide rule/eyebrow token overrides the deck register', () => {
    const m = makeHost(plugins.deckClassPropagate);
    const md = ['---', 'heading-rule: accent', 'eyebrow: dot', '---', '',
      '# Slide 1 (deck accent+dot)', '', '---', '',
      '<!-- @meta{layout=content, class=no-heading-rule eyebrow-arrow} -->', '# Slide 2'].join('\n');
    const s = [...m.render(md).html.matchAll(/<section[^>]*class="([^"]*)"/g)].map(x => x[1].split(/\s+/).filter(Boolean));
    assert.ok(s[0].includes('heading-rule-accent') && s[0].includes('eyebrow-dot'), `slide 1; got [${s[0].join(', ')}]`);
    assert.ok(s[1].includes('no-heading-rule') && !s[1].includes('heading-rule-accent'), `slide 2 rule override; got [${s[1].join(', ')}]`);
    assert.ok(s[1].includes('eyebrow-arrow') && !s[1].includes('eyebrow-dot'), `slide 2 eyebrow override; got [${s[1].join(', ')}]`);
  });

  test('deckClassPropagate: a per-slide `insight-*` token overrides the deck-wide callout label', () => {
    const m = makeHost(plugins.deckClassPropagate);
    // Deck default THE ASK; one slide pins TAKEAWAY. Both classes share
    // specificity, so without the override guard the deck token would ride
    // along and win by CSS source order (the-ask sits later than takeaway).
    const md = ['---', 'class: insight-the-ask', '---', '',
      '# Slide 1 (deck default)', '', '---', '',
      '<!-- @meta{class=insight-takeaway} -->', '# Slide 2'].join('\n');
    const s = [...m.render(md).html.matchAll(/<section[^>]*class="([^"]*)"/g)].map(x => x[1].split(/\s+/).filter(Boolean));
    assert.ok(s[0].includes('insight-the-ask'), `slide 1 deck default; got [${s[0].join(', ')}]`);
    assert.ok(s[1].includes('insight-takeaway') && !s[1].includes('insight-the-ask'), `slide 2 override; got [${s[1].join(', ')}]`);
  });

  // The meta, progress and watermark Tiles are self-contained Form Tiles (issue
  // #356): each owns its kernel + cross-path parity pin in test/unit/forms/
  // <id>-tile.test.js, so their coverage is no longer here.

  // ── Form — the composition model, applied to every slide ─────────────────
  // There is no toggle. `readFormMode`, `FORM_MODES` and the `form:` key are
  // retired, as are the per-slide `form` / `no-form` opt-outs. What survives is
  // the FRAME choice: the sovereign Frames carry no chrome Cells.

  test('the deck-wide toggle is gone — no reader, no mode vocabulary', () => {
    // Asserted, not merely deleted: re-exporting either symbol would quietly
    // reinstate a configurable Form, which is the thing being removed.
    assert.equal(plugins.readFormMode, undefined);
    assert.equal(plugins.FORM_MODES, undefined);
    assert.equal(plugins.applyFormToggleToHtml, undefined);
  });

  test('formToggleClass: the `form` class is the CHROME-HOSTING Frame hook', () => {
    assert.equal(plugins.formToggleClass('content'), 'content form');
    assert.equal(plugins.formToggleClass('cards-grid compact'), 'cards-grid compact form');
    assert.equal(plugins.formToggleClass(''), 'form'); // bare slide
    // A sovereign Frame composes as Form too — it declares one Cell and no chrome
    // Cells, so it takes no chrome hook. That it IS Form is said on the attributes
    // (asserted in the applyFormToHtml arm below), never by the absence of a class.
    // Iterated from SOVEREIGN_FRAMES, not a literal list: the hand-written copy of this
    // set has drifted twice in this repo, and a test that carries its own stale copy
    // certifies the drift instead of catching it. `topic` was the one it missed.
    for (const sov of plugins.SOVEREIGN_FRAMES) {
      assert.equal(plugins.formToggleClass(sov), sov, `${sov} takes no chrome hook`);
      assert.equal(plugins.hostsChromeCells(sov), false, `${sov} hosts no chrome Cells`);
      assert.equal(plugins.isSovereignFrame(sov), true);
      assert.equal(plugins.frameIdFor(sov), sov, `${sov} names its own Frame`);
      // AND AN AUTHORED `form` TOKEN IS STRIPPED. This is the one case where the
      // retired token was still live: the class survived, the slide picked up
      // `section.form`'s chrome geometry, and its ink moved 16px at 2560x1440 — while
      // `lint:deck` told the author the token was inert. The Frame decides alone.
      assert.equal(plugins.formToggleClass(`${sov} form`), sov, `${sov} refuses an authored form token`);
      assert.equal(plugins.formToggleClass(` ${sov}  form `), sov, 'whitespace does not smuggle it through');
      // ...UNLESS THE ENGINE PUT IT THERE. `authored: false` is how the split envelope's
      // re-authored pages say "this is my own composition, not a reader's mistake" — they
      // keep the layout class for styling and take real chrome Cells, and stripping would
      // pull that chrome back off. The option exists so BOTH twins ask one kernel: the
      // rule used to live as a `data-split-role` check inside the DOM twin, which the
      // engine twin structurally could not mirror (it is handed a class string, not a
      // node), so the two paths agreed only because auto-split happens to run later.
      assert.equal(plugins.formToggleClass(`${sov} form`, { authored: false }), `${sov} form`,
        `${sov} keeps a form class the ENGINE composed`);
      // `authored: false` MEANS "DO NOT STRIP", NOT "TREAT AS NON-SOVEREIGN". Conflating
      // the two adds a `form` class to every native-slice page of a sovereign run — a
      // `premise lat-split-native` body page carries `data-split-role` and NO `form`, and
      // giving it one is the chrome geometry that moved `split-horizontal` and
      // `autosplit-coverage` when the abandoned cut made the class universal.
      assert.equal(plugins.formToggleClass(`${sov} lat-split-native`, { authored: false }), `${sov} lat-split-native`,
        `a native-slice ${sov} page is not handed a chrome hook it never had`);
    }
    assert.ok(plugins.SOVEREIGN_FRAMES.includes('topic'), 'topic is a sovereign Frame');
    assert.equal(plugins.hostsChromeCells('content'), true, 'the standard Frame hosts chrome Cells');
    assert.equal(plugins.frameIdFor('content'), 'standard');
    // THE `form` CLASS WINS OVER A SOVEREIGN TOKEN — the one branch of `frameIdFor` that
    // no export-based test can reach, and it went in claimed as "mutation-proved" when it
    // was not. `roleOpenTag` overwrites `data-frame` on exactly the pages where the two
    // rules differ, so `frameIdFor`'s answer never reaches a rendered artifact; deleting
    // this rule leaves the unit suite, the integration tier, the golden decks and
    // `check:chart-fit` all green. Its only consumer that could differ is the DOM twin,
    // on a future surface that runs after a split — which is precisely why the kernel has
    // to be right rather than merely unobserved. Found by the red-team and checker lenses
    // independently, both by deleting the line and watching nothing go red.
    //
    // The shape is real: `compareOptionSections` re-authors a `split-compare` slide into
    // body pages that keep the layout class for its `.compare-left` / `.compare-right`
    // styling AND take a real `cell-footer`. Those pages compose under the chrome-hosting
    // Frame, and `examples/split-decision.md` ships four of them.
    assert.equal(plugins.frameIdFor('split-compare form'), 'standard',
      'a split body page keeps the layout class for styling but composes as `standard`');
    assert.equal(plugins.frameIdFor('split-compare'), 'split-compare',
      'unsplit, the same component is sovereign');
    assert.equal(plugins.frameIdFor('content lat-split-cover form split-cover-premise'), 'standard',
      'a re-authored cover names the Frame it composes as, not the one it was authored as');
    // `math` IS NOT SOVEREIGN. It left its sovereign frame in 2026-09 — every
    // variant takes `form` and renders with the masthead, the footer, the rail and
    // `meta:` like any other component. Asserted per variant, from the COMPONENT
    // MANIFEST rather than a hardcoded list, so a ninth variant is covered the day
    // it is declared rather than the day someone remembers this file.
    const MANIFEST = require('../../../lib/components/math/math/math.manifest.json');
    for (const variant of MANIFEST.variants) {
      // `decompose` is authored as the compound `math matrix decompose`.
      const cls = variant === 'decompose' ? 'math matrix decompose' : `math ${variant}`;
      assert.equal(plugins.formToggleClass(cls), `${cls} form`,
        `math ${variant} must take the form class — math has no sovereign frame`);
    }
    // A BARE `math` slide follows `feature` — math.docs.md: "the bare layout
    // defaults to it" — so it must never diverge from the variants above.
    assert.equal(plugins.formToggleClass('math'), 'math form',
      'bare math must track the feature variant');
  });

  test('formToggleClass: a retired `no-form` token no longer opts out; idempotent', () => {
    // Idempotent on a slide that already carries the class.
    assert.equal(plugins.formToggleClass('content form'), 'content form');
    assert.equal(plugins.formToggleClass(plugins.formToggleClass('content')), 'content form');
    // A deck still carrying `no-form` composes as Form anyway. The dead token stays
    // on the class list — the engine does not rewrite an author's source — and
    // `lint:deck` is what tells them to delete it.
    assert.equal(plugins.formToggleClass('content no-form'), 'content no-form form');
  });

  test('applyFormToHtml: every section composes as Form; the Frame is stated positively', () => {
    const html =
      '<section class="content" data-lattice-slide="1"></section>' +
      '<section class="divider" data-lattice-slide="2"></section>' +
      '<section data-lattice-slide="3"></section>';
    const out = plugins.applyFormToHtml(html);
    // EVERY section — sovereign or not — says it composes as Form, in the 2D medium,
    // and names its Frame. This is the statement that replaced the absent class.
    assert.equal(out.match(/data-form="2d"/g).length, 3);
    // Asserted per SECTION, by field, not as one literal string. Attribute ORDER is
    // semantically nothing in HTML, and pinning it made this arm fail for a change that
    // altered no behavior at all — which is a test reporting on its own implementation
    // rather than on the contract.
    const sections = [...out.matchAll(/<section\b[^>]*>/g)].map((m) => ({
      frame: (m[0].match(/(?<!-)\bdata-frame="([^"]*)"/) || [])[1],
      medium: (m[0].match(/(?<!-)\bdata-form="([^"]*)"/) || [])[1],
      classes: ((m[0].match(/(?<![-\w])class="([^"]*)"/) || ['', ''])[1]).split(/\s+/).filter(Boolean),
    }));
    assert.deepEqual(sections, [
      { frame: 'standard', medium: '2d', classes: ['content', 'form'] },
      // the sovereign divider names its Frame and takes no chrome hook
      { frame: 'divider', medium: '2d', classes: ['divider'] },
      // a bare slide composes under the standard Frame and gets the chrome hook
      { frame: 'standard', medium: '2d', classes: ['form'] },
    ]);
    // It takes no deck source, so there is nothing a front-matter key can change:
    // the same HTML in gives the same HTML out, whatever the deck said.
    assert.equal(plugins.applyFormToHtml(html), out);
    // Idempotent across a second pass.
    assert.equal(plugins.applyFormToHtml(out), out);
    // AUTHORITATIVE: a forged value is replaced, not respected. Both values are the
    // ENGINE's statement about the Frame — a value an author typed cannot also be that.
    const forged = plugins.applyFormToHtml('<section class="title" data-form="spatial" data-frame="evil"></section>');
    assert.match(forged, /data-form="2d"/);
    assert.match(forged, /data-frame="title"/);
    assert.doesNotMatch(forged, /spatial|evil/);
    // EVERY SPELLING THE HTML GRAMMAR ADMITS, not just the double-quoted one. A
    // single-quoted or unquoted forgery used to survive as a DUPLICATE attribute — the
    // engine's value still won (HTML5 keeps the first), so nothing rendered wrong, but
    // the document was invalid and the docblock's "replaced, not respected" was false
    // for two thirds of the grammar.
    for (const spelling of ['data-form=\'spatial\'', 'data-form=spatial', 'data-form="spatial"']) {
      const out = plugins.applyFormToHtml(`<section class="content" ${spelling}></section>`);
      assert.equal((out.match(/data-form=/g) || []).length, 1, `one data-form for ${spelling}`);
      assert.match(out, /data-form="2d"/);
    }
    // A PREFIXED SIBLING IS NOT OURS TO TOUCH, and the strip must stay idempotent while
    // leaving it alone. Both were got wrong at once: a lookbehind added to guard the
    // sibling was inert (the pattern needs whitespace before `data-frame=`, which a
    // prefixed name has none of) AND broke idempotency, because once `data-form` is
    // stripped `data-frame` follows `<section` directly and the lookbehind skipped it —
    // so a second pass emitted the attribute twice.
    const sibling = '<section class="content" data-lattice-data-frame="keep" data-form=spatial></section>';
    const once = plugins.applyFormToHtml(sibling);
    assert.equal(plugins.applyFormToHtml(once), once, 'idempotent with a prefixed sibling present');
    assert.match(once, /data-lattice-data-frame="keep"/, 'a prefixed sibling attribute is left alone');
    assert.equal((once.match(/(?<!-)data-frame=/g) || []).length, 1, 'exactly one data-frame');
  });

  // ── applyDeckLogoToHtml ────────────────────────────────────────────────

  function logoFixture(html) {
    // Helper: minimal Marp-shaped section list for the rewriter to walk.
    return html;
  }

  test('applyDeckLogoToHtml: a built-in NAME resolves to an inlined mark, a path does not', () => {
    // `logo: lattice` has to work where there is no deck FILE — the Playground, the
    // Studio, an exported .html opened offline — so it resolves to a data URI rather
    // than a path. Anything else is what the author typed and stays that way.
    const html = '<section id="1" data-lattice-slide="1"></section>';
    const named = plugins.applyDeckLogoToHtml(html, '---\nlogo: lattice\n---\n');
    const namedSrc = named.match(/<img[^>]*class="deck-logo[^"]*"[^>]*src="([^"]*)"/);
    assert.ok(namedSrc, 'expected a deck-logo img for `logo: lattice`');
    assert.ok(namedSrc[1].startsWith('data:image/svg+xml,'), `expected an inlined mark; got ${namedSrc[1].slice(0, 40)}`);

    const pathed = plugins.applyDeckLogoToHtml(html, '---\nlogo: ../brand/mark.svg\n---\n');
    const pathedSrc = pathed.match(/<img[^>]*class="deck-logo[^"]*"[^>]*src="([^"]*)"/);
    assert.equal(pathedSrc[1], '../brand/mark.svg');
  });

  test('applyDeckLogoToHtml: a `logo-<color>` class gives the slide its own tint filter and points the mark at it', () => {
    const html = logoFixture('<section id="1" class="logo-accent-ink" data-lattice-slide="1"></section><section id="2" data-lattice-slide="2"></section><section id="3" class="logo-ink" data-lattice-slide="3"></section>');
    const out = plugins.applyDeckLogoToHtml(html, '---\nlogo: ./a.svg\n---\n');
    const sections = out.split(/(?=<section)/);
    assert.match(sections[0], /style="--deck-logo-filter:url\(#deck-logo-tint-0\);--deck-logo-opacity:1;"/);
    assert.match(sections[0], /<filter id="deck-logo-tint-0"/);
    assert.doesNotMatch(sections[1], /deck-logo-tint/, 'an untinted slide carries no filter');
    assert.match(sections[2], /deck-logo-tint-2/, 'the id is the slide position, unique per slide');
    // a slice render of slide 2 (deck offset 1) names the same filter the whole-deck render does
    const slice = plugins.applyDeckLogoToHtml(logoFixture('<section id="1" class="logo-ink"></section>'), '---\nlogo: ./a.svg\n---\n', 1);
    assert.match(slice, /deck-logo-tint-1/);
  });

  test('applyDeckLogoToHtml: `no-logo` removes the mark on that slide only', () => {
    const html = logoFixture('<section id="1"></section><section id="2" class="no-logo"></section><section id="3"></section>');
    const out = plugins.applyDeckLogoToHtml(html, '---\nlogo: ./a.svg\n---\n');
    const sections = out.split(/(?=<section)/);
    assert.match(sections[0], /deck-logo/);
    assert.doesNotMatch(sections[1], /deck-logo/);
    assert.match(sections[2], /deck-logo/);
  });

  test('applyDeckLogoToHtml: `logo:` with default `logo-on: all` injects <img class="deck-logo"> into every section', () => {
    const html = logoFixture([
      '<section id="1" data-lattice-slide="1"></section>',
      '<section id="2" class="title" data-lattice-slide="2"></section>',
      '<section id="3" data-lattice-slide="3"></section>',
    ].join(''));
    const md = '---\nlogo: ./acme.svg\n---\n';
    const out = plugins.applyDeckLogoToHtml(html, md);
    const imgs = [...out.matchAll(/<img[^>]*class="deck-logo[^"]*"[^>]*>/g)];
    assert.equal(imgs.length, 3, `expected 3 deck-logo imgs; got ${imgs.length}`);
    // No brand class when style is default `auto`.
    for (const m of imgs) {
      assert.ok(!/deck-logo-brand/.test(m[0]),
        `unexpected 'deck-logo-brand'; got ${m[0]}`);
    }
    // Inline custom property must carry the src for the mask rule.
    // The img's src attribute carries the path; CSS handles the
    // grayscale-watermark filter via the `.deck-logo` class.
    assert.match(out, /src="\.\/acme\.svg"/);
  });

  test('applyDeckLogoToHtml: img is the first child of each section (so absolute positioning is predictable)', () => {
    const html = '<section id="1" data-lattice-slide="1"><h1>Title</h1></section>';
    const md = '---\nlogo: ./acme.svg\n---\n';
    const out = plugins.applyDeckLogoToHtml(html, md);
    // Deliberately NOT pinned to the section's exact attribute list — an unrelated
    // attribute addition on the open tag would otherwise look like a positioning
    // regression. What matters is that the img is the FIRST thing after the open tag.
    assert.match(out, /<section [^>]*data-lattice-slide="1"[^>]*><img[^>]*class="deck-logo[^>]*><h1>Title<\/h1><\/section>/);
  });

  test('applyDeckLogoToHtml: the tint props land on the SECTION, not on the img', () => {
    // Custom properties inherit downward only; the img reads them by inheritance, and a sibling
    // or section-level rule can read them where they sit (#1404).
    const html = '<section id="1" class="logo-accent" data-lattice-slide="1"></section>';
    const out = plugins.applyDeckLogoToHtml(html, '---\nlogo: ./acme.svg\n---\n');
    const sectionTag = out.match(/<section [^>]*>/)[0];
    const imgTag = out.match(/<img [^>]*>/)[0];
    assert.match(sectionTag, /--deck-logo-filter:url\(#deck-logo-tint-0\)/, 'the section carries the tint vars');
    assert.doesNotMatch(imgTag, /--deck-logo-/, 'the img must NOT carry them — a sibling could not read them there');
  });

  test('applyDeckLogoToHtml: an existing section style is PRESERVED, not overwritten', () => {
    // Every Lattice section from a deck with a `class:` directive carries `style="--class:…"`,
    // and Marp background directives write one too. `setAttr` replaces, so merging is the
    // whole point; prepending also leaves a later author declaration winning.
    const html = '<section id="1" class="logo-accent" data-lattice-slide="1" style="--class:content;"></section>';
    const out = plugins.applyDeckLogoToHtml(html, '---\nlogo: ./acme.svg\n---\n');
    assert.match(out, /--class:content;/, 'REGRESSION: the section lost its own inline style');
    assert.match(out, /--deck-logo-filter:/);
    assert.equal((out.match(/style="/g) || []).length, 1, 'exactly one style attribute — a duplicate is silently dropped');
  });

  test('applyDeckLogoToHtml: nothing marks the corner — the marker berths do not reserve for it', () => {
    // `data-logo-corner` used to be stamped here, and `--corner-logo-reserve` read it to
    // push the overflow / legibility tabs left of the mark. Both are gone: the markers are one
    // capsule berthed at the slide's BOTTOM edge, where a mark at the top-right frame inset
    // cannot reach them, so there is no reserve to compute and nothing to keep in step with the logo's
    // own tokens. Pinned as an absence, because reintroducing the attribute without the
    // reserve (or the reserve without the attribute) is the shape of a silent half-revert.
    const html = '<section id="1" data-lattice-slide="1"></section>';
    for (const fm of [
      '---\nlogo: ./acme.svg\n---\n',
      '---\nlogo: ./acme.svg\nlogo-x: 50\nlogo-y: 84\n---\n',
      '---\nlogo: ./acme.svg brand\n---\n',
    ]) {
      assert.doesNotMatch(plugins.applyDeckLogoToHtml(html, fm), /data-logo-corner/);
    }
  });

  test('applyDeckLogoToHtml: ignores literal <section> text inside code blocks', () => {
    // The realistic shape: markdown-it escapes fenced/inline code, so a slide that
    // TALKS about `<section>` carries `&lt;section&gt;` and must not confuse the walker.
    const html = [
      '<section id="1" data-lattice-slide="1"><code>&lt;section&gt;</code></section>',
      '<section id="2" data-lattice-slide="2"><p>before <code>&lt;section&gt;&lt;img&gt;</code> after</p></section>',
    ].join('');
    const md = '---\nlogo: ./acme.svg\n---\n';
    const out = plugins.applyDeckLogoToHtml(html, md);
    const imgs = [...out.matchAll(/<img[^>]*class="deck-logo[^"]*"/g)];
    assert.equal(imgs.length, 2, `expected exactly 2 deck-logo imgs (one per real slide); got ${imgs.length}`);
    assert.equal((out.match(/<code>&lt;section&gt;/g) || []).length, 2, 'the escaped code text is untouched');
  });

  test('applyDeckLogoToHtml: an UNBALANCED raw <section> in slide content stops the walk — the same way every sibling pass at this stage stops', () => {
    // A raw, unescaped `<section>` inside slide content (only reachable through an
    // author HTML block) opens a nesting the depth-aware walker never sees closed, so
    // `splitSections` returns the remainder as an opaque gap and every section-scoped
    // pass at this pipeline stage leaves it alone. That is a property of the SHARED
    // walker, not of this transform: `fit-berth.applyToHtml` berths exactly the same
    // one section on exactly this input.
    //
    // It is asserted rather than merely tolerated because the transform used to key on
    // `data-lattice-slide` — an attribute the owned `lib/engine` never writes, which is
    // why `logo:` rendered nothing at all on every browser surface (#1652). Keying on
    // the shared walker instead is what fixed that, and it inherits the walker's
    // behavior here; a future change that makes the walker forgiving should make this
    // test read `2`, for the berths and the Tiles too.
    const html = [
      '<section id="1" data-lattice-slide="1"><p>first</p></section>',
      '<section id="2" data-lattice-slide="2"><p>before <section> after</p></section>',
    ].join('');
    const md = '---\nlogo: ./acme.svg\n---\n';
    const out = plugins.applyDeckLogoToHtml(html, md);
    assert.equal((out.match(/<img[^>]*class="deck-logo[^"]*"/g) || []).length, 1, 'only the balanced section is reached');
    const berthed = fitBerth.applyToHtml(html);
    assert.equal(
      (berthed.match(/data-lattice-berth/g) || []).length, BERTHS_PER_SLIDE,
      'the sibling berth pass reaches exactly the same one section — one walker, one behavior',
    );
  });

  test('applyDeckLogoToHtml: injects on the OWNED engine\'s sections, which carry no `data-lattice-slide` (#1652)', () => {
    // The regression this pins. The matcher used to require `data-lattice-slide`, an
    // attribute only the Marp/emulator re-tag writes — so on `lib/engine`, the canonical
    // render path behind the Studio, the playground and the CLI, this function was dead
    // code and `logo:` produced nothing for ANY value: an external `https:` URL, a
    // site-relative path and a `data:` URI all rendered no logo at all.
    const engineHtml = [
      '<article class="lattice">',
      '<section id="1" class="content form" style="--theme: indaco;"><div class="cell-stage"><h1>One</h1></div></section>',
      '<section id="2" class="content form" style="--theme: indaco;"><div class="cell-stage"><h1>Two</h1></div></section>',
      '</article>',
    ].join('\n');
    for (const src of ['https://lattice.style/lattice-mark.svg', '/lattice-mark.svg', 'data:image/svg+xml,%3Csvg/%3E']) {
      const out = plugins.applyDeckLogoToHtml(engineHtml, `---\nlogo: ${src}\n---\n`);
      assert.equal((out.match(/class="deck-logo"/g) || []).length, 2, `both slides get a logo for ${src}`);
      assert.match(out, /<section[^>]*><img class="deck-logo"/, 'the logo is the FIRST child, as the CSS corner rules require');
    }
    // The author's existing inline style survives — it is prepended to, not replaced.
    const tinted = plugins.applyDeckLogoToHtml(engineHtml.replace('class="content form" style', 'class="content form logo-accent" style'), '---\nlogo: ./a.svg\n---\n');
    assert.match(tinted, /style="--deck-logo-filter:url\(#deck-logo-tint-0\);--deck-logo-opacity:1;--theme: indaco;"/, 'tint vars prepend onto the engine\'s own style');
  });

  // ── `logo-on: title` under a SLICE render ──────────────────────────────
  // `logo-on: title` selects the deck's first slide. Until the deck offset was passed in, this
  // function had only the document in front of it to decide firstness with — right for a whole-deck
  // render, wrong for every slice, because a slice IS its own document's first section. So the
  // Studio preview painted the deck logo on slide 7 and the export did not. It was 25 of the
  // slice-equivalence sweep's 27 unattributed residuals (#1442) — a real defect that had been
  // sitting inside a bucket named `unclassified`.

  test('applyDeckLogoToHtml: `logo-title` on a whole-deck render still selects the first slide', () => {
    const html = [
      '<section id="1" class="title logo-title"></section>',
      '<section id="2" class="logo-title"></section>',
    ].join('');
    const md = '---\nlogo: ./acme.svg\n---\n';
    // No offset supplied — a whole-deck render, and the reading is unchanged.
    assert.equal((plugins.applyDeckLogoToHtml(html, md).match(/class="deck-logo/g) || []).length, 1);
    // An explicit 0 is the same statement said out loud, and must not change it.
    assert.equal((plugins.applyDeckLogoToHtml(html, md, 0).match(/class="deck-logo/g) || []).length, 1);
  });

  test('applyDeckLogoToHtml: `logo-title` paints NOTHING on a slice taken from past the deck start', () => {
    // The section below is the document's first and the DECK's eighth. Firstness has to come from
    // the supplied offset, or a slice of any non-title slide shows a mark the deck does not carry.
    const html = '<section id="1" class="logo-title"><p>body</p></section>';
    const md = '---\nlogo: ./acme.svg\n---\n';
    assert.match(plugins.applyDeckLogoToHtml(html, md), /class="deck-logo/, 'with no offset it is read as the deck start');
    assert.doesNotMatch(plugins.applyDeckLogoToHtml(html, md, 7), /class="deck-logo/, 'slide 8 of the deck is not the title slide');
    // And the tint custom properties go with it — they are what made the residual show up as a
    // `style` difference rather than only as stray markup.
    assert.doesNotMatch(plugins.applyDeckLogoToHtml('<section id="1" class="logo-title logo-accent"></section>', '---\nlogo: ./a.svg\n---\n', 7), /--deck-logo-filter/);
  });

  test('applyDeckLogoToHtml: a slice of a `.title` slide still gets the logo, wherever it sits', () => {
    // The offset narrows FIRSTNESS, not the `title` class. A deck whose title slide is not slide 1
    // (a cover after a legal notice, say) must still paint there when that slide is sliced.
    const html = '<section id="1" class="title logo-title"><h1>Cover</h1></section>';
    const md = '---\nlogo: ./acme.svg\n---\n';
    assert.match(plugins.applyDeckLogoToHtml(html, md, 3), /class="deck-logo/);
  });

  test('applyDeckLogoToHtml: an offset never narrows the default scope (every slide)', () => {
    // `all` does not consult firstness at all, so a slice must look exactly like its deck row.
    const html = '<section id="1"><p>body</p></section>';
    const md = '---\nlogo: ./acme.svg\n---\n';
    assert.equal(plugins.applyDeckLogoToHtml(html, md, 9), plugins.applyDeckLogoToHtml(html, md));
  });

  test('applyDeckLogoToHtml: idempotent — a section that already carries the logo is left alone', () => {
    // The runtime's DOM mirror re-injects on every transform pass and skips a section
    // that already has one; the HTML pass has to converge the same way, or a document
    // that goes through the engine twice grows a second `<img class="deck-logo">`.
    const html = '<section id="1" data-lattice-slide="1"><p>body</p></section>';
    const md = '---\nlogo: ./acme.svg\n---\n';
    const once = plugins.applyDeckLogoToHtml(html, md);
    const twice = plugins.applyDeckLogoToHtml(once, md);
    assert.equal(once, twice, 're-running the pass must be a no-op');
    assert.equal((twice.match(/class="deck-logo/g) || []).length, 1, 'exactly one logo');
  });

  test('applyDeckLogoToHtml: `logo-title` injects only on the first slide and on `title`-classed slides', () => {
    const html = [
      '<section id="1" class="title logo-title" data-lattice-slide="1"></section>',
      '<section id="2" class="logo-title" data-lattice-slide="2"></section>',
      '<section id="3" class="title logo-title" data-lattice-slide="3"></section>',
    ].join('');
    const md = '---\nlogo: ./acme.svg\n---\n';
    const out = plugins.applyDeckLogoToHtml(html, md);
    const sections = out.split(/(?=<section)/);
    assert.equal(sections.length, 3);
    assert.match(sections[0], /<img[^>]*class="deck-logo/,    `cover should have logo: ${sections[0]}`);
    assert.doesNotMatch(sections[1], /<img[^>]*class="deck-logo/, `body should NOT have logo: ${sections[1]}`);
    assert.match(sections[2], /<img[^>]*class="deck-logo/,    `second cover should have logo: ${sections[2]}`);
  });

  test('applyDeckLogoToHtml: no-op when front matter has no `logo:` directive', () => {
    const html = '<section id="1" data-lattice-slide="1"></section>';
    const md = '---\npalette: indaco\n---\n';
    const out = plugins.applyDeckLogoToHtml(html, md);
    assert.equal(out, html);
  });

  test('applyDeckLogoToHtml: tolerates quoted YAML value and paths with spaces', () => {
    const html = '<section id="1" data-lattice-slide="1"></section>';
    const md = '---\nlogo: "./assets/with space/acme.svg"\n---\n';
    const out = plugins.applyDeckLogoToHtml(html, md);
    assert.match(out, /<img[^>]*class="deck-logo/);
    assert.match(out, /src="\.\/assets\/with space\/acme\.svg"/);
  });

  test('applyDeckLogoToHtml: HTML-escapes src to prevent attribute-injection', () => {
    const html = '<section id="1" data-lattice-slide="1"></section>';
    const md = '---\nlogo: "./acme.svg\\"><script>alert(1)</script>"\n---\n';
    const out = plugins.applyDeckLogoToHtml(html, md);
    assert.doesNotMatch(out, /<script>alert\(1\)<\/script>/);
    assert.match(out, /&quot;|&lt;|&gt;/);
  });

  test('applyDeckLogoToHtml: no inline style when placement/size are absent (default corner unchanged)', () => {
    const html = '<section id="1" data-lattice-slide="1"></section>';
    const md = '---\nlogo: ./acme.svg\n---\n';
    const out = plugins.applyDeckLogoToHtml(html, md);
    assert.doesNotMatch(out, /style="[^"]*--logo-/);
  });

  // ── verdictGridBadges ──────────────────────────────────────────────────

  // The composed shapes (lib/plugins/checks/shared/compose.js), spelled from the check's own
  // markup so the tests pin the composition, not a retyped disc.
  const checkSpan = (sem, shape, word) => `<span class="state ${sem} ${shape} lat-state" role="img" aria-label="${word}"></span>`;
  const pillOf = (sem, shape, word, label) =>
    `<span class="lat-pill" data-shape="pill"><span class="lat-pill-lead">${checkSpan(sem, shape, word)}</span>${label}</span>`;
  const has = (html, s) => assert.ok(html.includes(s), `missing ${s}`);

  test('verdictGridBadges: all six markers become a check in a pill, with shape classes', () => {
    const m = makeHost(plugins.verdictGridBadges);
    const md = [
      '<!-- @meta{layout=verdict-grid} -->',
      '## Title',
      '',
      '- Card',
      '  - [x] Pass item',
      '  - [-] Warn item',
      '  - [!] Fail item',
      '  - [?] Unknown item',
      '  - [ ] Open item',
      '  - [/] Skip item',
      '  - body line passes through untouched',
    ].join('\n');
    const { html } = m.render(md);
    has(html, pillOf('pass', 'state-full', 'yes', 'Pass item'));
    has(html, pillOf('warn', 'state-half', 'partly', 'Warn item'));
    has(html, pillOf('fail', 'state-empty', 'no', 'Fail item'));
    has(html, pillOf('unknown', 'state-unknown', 'unknown', 'Unknown item'));
    // `[ ]` is the open ring in verdict-grid as everywhere: "not assessed", not "not met".
    has(html, pillOf('todo', 'state-todo', 'open', 'Open item'));
    has(html, pillOf('skip', 'state-slashed', 'does not apply', 'Skip item'));
    // The body line (no marker) is not composed, and nothing builds a chip by hand any more.
    assert.match(html, /body line passes through untouched/);
    assert.doesNotMatch(html, /<span class="lat-pill"[^>]*>(?:<span[^>]*>)*[^<]*body line/);
    assert.doesNotMatch(html, /class="badge/);
  });

  test('verdictGridBadges: pricing reads [ ] as the open ring, like every layout', () => {
    // Pricing used to borrow verdict-grid's old "not met" reading of `[ ]`, so an
    // unchecked feature row drew a red ✕ under a legend showing the ring. `[ ]` is the
    // open ring on a pricing card as in a checklist, a `state-cells` cell or an inline mark.
    const m = makeHost(plugins.verdictGridBadges);
    const md = [
      '<!-- @meta{layout=pricing} -->',
      '## Plans',
      '',
      '- Starter `$0`',
      '  - [x] Included',
      '  - [ ] Unchecked',
      '  - [/] Not included',
      '  - For one team.',
    ].join('\n');
    const { html } = m.render(md);
    // Pricing composes a ROW, not a pill: the check, then the label.
    has(html, `${checkSpan('pass', 'state-full', 'yes')}Included`);
    has(html, `${checkSpan('todo', 'state-todo', 'open')}Unchecked`);
    has(html, `${checkSpan('skip', 'state-slashed', 'does not apply')}Not included`);
    assert.doesNotMatch(html, /state-empty/);
    assert.doesNotMatch(html, /lat-pill/);
  });

  test('badge and cell labels land as text, never as markup', () => {
    // The label reaches an html_inline token after markdown-it has DECODED it, so a
    // typed `&lt;b&gt;` is `<b>` by then. Unescaped, the engine emitted a live element
    // while the runtime mirror (which writes textContent) showed the literal text.
    const badge = makeHost(plugins.verdictGridBadges).render([
      '<!-- @meta{layout=verdict-grid} -->', '', '- Card', '  - [!] A &lt;b&gt;x&lt;/b&gt; &amp; B',
    ].join('\n')).html;
    has(badge, pillOf('fail', 'state-empty', 'no', 'A &lt;b&gt;x&lt;/b&gt; &amp; B'));
    const cell = makeHost(plugins.obligationMatrixBadges).render([
      '<!-- @meta{layout=table, class=state-cells} -->', '', '| A | B |', '| - | - |', '| x | [?] &lt;i&gt; |',
    ].join('\n')).html;
    assert.match(cell, /<span class="state unknown state-unknown">&lt;i&gt;<\/span>/);
  });

  test('inline HTML in a label keeps its text and drops its tag, as the runtime\'s textContent does', () => {
    const badge = makeHost(plugins.verdictGridBadges).render(
      '<!-- @meta{layout=verdict-grid} -->\n\n- Card\n  - [x] <em>x</em> crit').html;
    has(badge, pillOf('pass', 'state-full', 'yes', 'x crit'));
    assert.doesNotMatch(badge, /&lt;em&gt;/, 'a tag must never print as literal text');
    const cell = makeHost(plugins.obligationMatrixBadges).render(
      '<!-- @meta{layout=table, class=state-cells} -->\n\n| A | B |\n| - | - |\n| x | [x] <b>y</b> |').html;
    assert.match(cell, /<span class="state pass state-full">y<\/span>/);
  });

  test('verdictGridBadges: does NOT fire on slides without the verdict-grid class', () => {
    const m = makeHost(plugins.verdictGridBadges);
    const md = '## Title\n\n- Card\n  - [x] would-be-pass';
    const { html } = m.render(md);
    assert.doesNotMatch(html, /lat-state/);
    // The literal `[x]` text is preserved when the plugin does not fire.
    assert.match(html, /\[x\]/);
  });

  test('verdictGridBadges: top-level body items (depth 1) are not transformed', () => {
    // The plugin only fires at listDepth >= 2 (nested badge items).
    const m = makeHost(plugins.verdictGridBadges);
    const md = [
      '<!-- @meta{layout=verdict-grid} -->',
      '- [x] this is a depth-1 item — should NOT be a badge',
    ].join('\n');
    const { html } = m.render(md);
    assert.doesNotMatch(html, /lat-state/);
  });

  // ── obligationMatrixBadges ─────────────────────────────────────────────

  test('obligationMatrixBadges: [x] / [-] / [ ] / [/] markers in <td> become state spans with shape classes', () => {
    const m = makeHost(plugins.obligationMatrixBadges);
    const md = [
      '<!-- @meta{layout=obligation-matrix} -->',
      '## Title',
      '',
      '| Reg | A | B | C | D |',
      '| --- | :-: | :-: | :-: | :-: |',
      '| X   | [x] | [-] | [ ] | [/] |',
    ].join('\n');
    const { html } = m.render(md);
    assert.match(html, /<span class="state pass state-full">/);
    assert.match(html, /<span class="state warn state-half">/);
    // obligation-matrix [ ] = exempt → neutral todo/ring (not "not met")
    assert.match(html, /<span class="state todo state-todo">/);
    assert.match(html, /<span class="state skip state-slashed">/);
  });

  // ── matrixGridCells ────────────────────────────────────────────────────

  test('matrixGridCells: [x] / [-] / [ ] markers in <td> become shape spans; only [x] keeps its label', () => {
    const m = makeHost(plugins.matrixGridCells);
    const md = [
      '<!-- @meta{layout=matrix-grid} -->',
      '## Title',
      '',
      '| Verb | Self | Team | Org |',
      '| --- | :-: | :-: | :-: |',
      '| Create | [ ] | [-] | [x] Distinguished |',
    ].join('\n');
    const { html } = m.render(md);
    assert.match(html, /<span class="cell cell-empty">/);
    assert.match(html, /<span class="cell cell-outlined">/);
    // The filled cell also names its row's hue — body row 0, so hue 1 (the mark contract).
    assert.match(html, /<span class="cell cell-filled" data-label="Distinguished" data-hue="1" data-encodes="hue" data-paint="bg">Distinguished<\/span>/);
    // Outlined/empty carry no VISIBLE label, but do carry a screen-reader-only
    // state name — the a11y gap a maker-checker review found (#5): the shape +
    // hue alone name nothing for anything reading DOM text, not the render.
    assert.match(html, /cell-empty">\s*<span class="cell-sr-label">not applicable<\/span>/);
    assert.match(html, /cell-outlined">\s*<span class="cell-sr-label">reachable<\/span>/);
  });

  test('matrixGridCells: does NOT fire outside the matrix-grid class', () => {
    const m = makeHost(plugins.matrixGridCells);
    const md = [
      '## Title',
      '',
      '| A | B |',
      '| --- | :-: |',
      '| row | [x] would-be-cell |',
    ].join('\n');
    const { html } = m.render(md);
    assert.doesNotMatch(html, /class="cell /);
    assert.match(html, /\[x\] would-be-cell/, 'literal marker preserved when plugin does not fire');
  });

  test('matrixGridCells: a cell with no marker passes through unchanged', () => {
    const m = makeHost(plugins.matrixGridCells);
    const md = [
      '<!-- @meta{layout=matrix-grid} -->',
      '## Title',
      '',
      '| Verb | Self |',
      '| --- | :-: |',
      '| Create | plain text |',
    ].join('\n');
    const { html } = m.render(md);
    assert.doesNotMatch(html, /class="cell /);
    assert.match(html, />plain text<\/td>/);
  });

  // ── checklistItemStates ──────────────────────────────────────────────

  test('checklistItemStates: top-level [x]/[-]/[ ]/[/] items get state + shape classes on <li>', () => {
    const m = makeHost(plugins.checklistItemStates);
    const md = [
      '<!-- @meta{layout=checklist} -->',
      '- [x] Done',
      '- [-] Partial',
      '- [ ] Todo',
      '- [/] Skipped',
    ].join('\n');
    const { html } = m.render(md);
    assert.match(html, /<li class="state pass state-full">\s*Done/);
    assert.match(html, /<li class="state warn state-half">\s*Partial/);
    // checklist [ ] = todo → neutral todo/ring (not a red "not done")
    assert.match(html, /<li class="state todo state-todo">\s*Todo/);
    assert.match(html, /<li class="state skip state-slashed">\s*Skipped/);
    // The marker (`[x]` etc.) is stripped from the rendered text.
    assert.doesNotMatch(html, /\[x\]/);
    assert.doesNotMatch(html, /\[ \]/);
    assert.doesNotMatch(html, /\[\/\]/);
  });

  test('checklistItemStates: items without a marker pass through unchanged', () => {
    const m = makeHost(plugins.checklistItemStates);
    const md = [
      '<!-- @meta{layout=checklist} -->',
      '- [x] Marked',
      '- Unmarked item should not get a class',
    ].join('\n');
    const { html } = m.render(md);
    assert.match(html, /<li class="state pass state-full">/);
    // The unmarked item should NOT carry a state class.
    assert.match(html, /<li>Unmarked item should not get a class<\/li>/);
  });

  test('checklistItemStates: does NOT fire outside the checklist class', () => {
    const m = makeHost(plugins.checklistItemStates);
    const md = '- [x] would-be-state\n';
    const { html } = m.render(md);
    assert.doesNotMatch(html, /state pass/);
    assert.match(html, /\[x\]/, 'literal marker preserved when plugin does not fire');
  });

  // ── slotLabelLift ───────────────────────────────────────────────────

  test('slotLabelLift: wraps lead inline content in the engine label on decision slides', () => {
    const m = makeHost(plugins.slotLabelLift);
    const md = [
      '<!-- @meta{layout=decision} -->',
      '- Build',
      '  - body about building',
      '- Why not buy',
      '  - body about not buying',
    ].join('\n');
    const { html } = m.render(md);
    assert.match(html, /<li><span class="lat-label">Build<\/span>/);
    assert.match(html, /<li><span class="lat-label">Why not buy<\/span>/);
  });

  test('slotLabelLift: a pre-bolded `**Label**` is emphasis INSIDE the label (W3)', () => {
    const m = makeHost(plugins.slotLabelLift);
    const md = [
      '<!-- @meta{layout=compare-prose, class=transition} -->',
      '- **Before**',
      '  - body',
    ].join('\n');
    const { html } = m.render(md);
    // The label wraps the author's bold; the bold is never the label on its own.
    assert.match(html, /<span class="lat-label"><strong>Before<\/strong><\/span>/, html);
  });

  test('slotLabelLift: a bold FIRST WORD does not split the label (W3)', () => {
    const m = makeHost(plugins.slotLabelLift);
    const md = '<!-- @meta{layout=decision} -->\n- **Build** in region\n  - body';
    const { html } = m.render(md);
    assert.match(html, /<span class="lat-label"><strong>Build<\/strong> in region<\/span>/, html);
  });

  test('slotLabelLift: fires on compare-prose, compare-prose transition, and decision', () => {
    for (const cls of ['compare-prose', 'compare-prose transition', 'decision']) {
      const m = makeHost(plugins.slotLabelLift);
      const md = `<!-- @meta{class=${cls}} -->\n- Lead\n  - body`;
      const { html } = m.render(md);
      assert.match(html, /<span class="lat-label">Lead<\/span>/, `expected lift on ${cls} but got: ${html}`);
    }
  });

  test('slotLabelLift: does NOT fire on unrelated layouts', () => {
    for (const cls of ['cards-grid', 'list', 'content', 'closing']) {
      const m = makeHost(plugins.slotLabelLift);
      const md = `<!-- @meta{class=${cls}} -->\n- Lead\n  - body`;
      const { html } = m.render(md);
      assert.doesNotMatch(html, /<span class="lat-label">Lead<\/span>/, `should not lift on ${cls}`);
    }
  });

  test('slotLabelLift: fires on timeline, authority-chain, and actors', () => {
    for (const cls of ['timeline', 'authority-chain', 'actors']) {
      const m = makeHost(plugins.slotLabelLift);
      const md = `<!-- @meta{class=${cls}} -->\n- Lead\n  - body`;
      const { html } = m.render(md);
      assert.match(html, /<span class="lat-label">Lead<\/span>/, `expected lift on ${cls} but got: ${html}`);
    }
  });

  test('slotLabelLift: fires on the list-steps staged-flow variants (chevron, converge, ghost)', () => {
    // These variants style `li > .lat-label` as the stage label, so the lift is
    // load-bearing — nested `- Problem` MUST become the label.
    for (const cls of ['chevron', 'converge', 'ghost']) {
      const m = makeHost(plugins.slotLabelLift);
      const md = `<!-- @meta{class=list-steps ${cls}} -->\n- Lead\n  - body`;
      const { html } = m.render(md);
      assert.match(html, /<span class="lat-label">Lead<\/span>/, `expected lift on list-steps ${cls} but got: ${html}`);
    }
  });

  test('slotLabelLift: staged-flow variants are scoped to a list-steps host (generic words do NOT lift alone)', () => {
    // chevron/converge/ghost are generic English words, so they only trigger the
    // lift ON a list-steps section — a bare `.ghost` section (some future
    // unrelated component) must NOT have its lead silently wrapped.
    for (const cls of ['chevron', 'converge', 'ghost']) {
      const m = makeHost(plugins.slotLabelLift);
      const md = `<!-- @meta{class=${cls}} -->\n- Lead\n  - body`;
      const { html } = m.render(md);
      assert.doesNotMatch(html, /<span class="lat-label">Lead<\/span>/, `should not lift on bare .${cls}`);
    }
  });

  test('slotLabelLift: fires on q-and-a (wraps the question so flex can size it)', () => {
    for (const cls of ['q-and-a', 'q-and-a rail', 'q-and-a grid']) {
      const m = makeHost(plugins.slotLabelLift);
      const md = `<!-- @meta{class=${cls}} -->\n- Why not delay?\n  - Because the window closes.`;
      const { html } = m.render(md);
      assert.match(html, /<li><span class="lat-label">Why not delay\?<\/span>/, `expected lift on ${cls} but got: ${html}`);
    }
  });

  test('slotLabelLift: `timeline` does NOT match the `timeline-list` chart class', () => {
    // `timeline-list` is a chart-family layout whose <li> leads carry a date
    // chip + title that the chart transform owns — the lift must not touch
    // it. A plain \b boundary would mis-fire (hyphen is a word boundary).
    const m = makeHost(plugins.slotLabelLift);
    const md = '<!-- @meta{layout=timeline-list} -->\n1. `2024 Q3` Lead\n   - body';
    const { html } = m.render(md);
    assert.doesNotMatch(html, /lat-label/, `timeline-list must not be lifted, got: ${html}`);
  });

  test('slotLabelLift: actors keeps the trailing `code` actor-name pill outside the label', () => {
    const m = makeHost(plugins.slotLabelLift);
    const md = '<!-- @meta{layout=actors} -->\n- Owns the model `Head of Product`\n  - body';
    const { html } = m.render(md);
    // Label lifted; the code chip stays a sibling, not a child of <strong>.
    assert.match(html, /<span class="lat-label">Owns the model\s*<\/span>\s*<code>Head of Product<\/code>/);
  });

  test('slotLabelLift: only the top-level li lead is lifted, not nested li leads', () => {
    const m = makeHost(plugins.slotLabelLift);
    const md = [
      '<!-- @meta{layout=decision} -->',
      '- Build',
      '  - nested lead text',
    ].join('\n');
    const { html } = m.render(md);
    assert.match(html, /<span class="lat-label">Build<\/span>/);
    // The nested li's lead text should NOT be wrapped in the label.
    assert.doesNotMatch(html, /<span class="lat-label">nested lead text<\/span>/);
  });

  // ── stripHeadingPeriods ─────────────────────────────────────────────

  test('stripHeadingPeriods: removes trailing period from headings on no-period slides', () => {
    const m = makeHost(plugins.stripHeadingPeriods);
    const { html } = m.render('<!-- @meta{class=no-period} -->\n## Signal to noise.');
    assert.match(html, /<h2[^>]*>Signal to noise<\/h2>/);
  });

  test('stripHeadingPeriods: strips trailing period from h1, h2, h3', () => {
    const m = makeHost(plugins.stripHeadingPeriods);
    const { html } = m.render([
      '---', 'split: rule', '---', // keep all headings on one slide (engine default is headings-split)
      '<!-- @meta{class=no-period} -->',
      '# Title.',
      '## Section.',
      '### Sub.',
    ].join('\n'));
    assert.match(html, /<h1[^>]*>Title<\/h1>/);
    assert.match(html, /<h2[^>]*>Section<\/h2>/);
    assert.match(html, /<h3[^>]*>Sub<\/h3>/);
  });

  test('stripHeadingPeriods: leaves headings without a trailing period unchanged', () => {
    const m = makeHost(plugins.stripHeadingPeriods);
    const { html } = m.render('<!-- @meta{class=no-period} -->\n## No period here');
    assert.match(html, /<h2[^>]*>No period here<\/h2>/);
  });

  test('stripHeadingPeriods: does NOT fire on slides without the no-period class', () => {
    const m = makeHost(plugins.stripHeadingPeriods);
    const { html } = m.render('## Has a period.');
    assert.match(html, /<h2[^>]*>Has a period\.<\/h2>/);
  });

  // ── addHeadingPeriods ───────────────────────────────────────────────

  test('addHeadingPeriods: appends a period to headings that lack one on with-period slides', () => {
    const m = makeHost(plugins.addHeadingPeriods);
    const { html } = m.render('<!-- @meta{class=with-period} -->\n## Signal to noise');
    assert.match(html, /<h2[^>]*>Signal to noise\.<\/h2>/);
  });

  test('addHeadingPeriods: appends period to h1, h2, h3', () => {
    const m = makeHost(plugins.addHeadingPeriods);
    const { html } = m.render([
      '---', 'split: rule', '---', // keep all headings on one slide (engine default is headings-split)
      '<!-- @meta{class=with-period} -->',
      '# Title',
      '## Section',
      '### Sub',
    ].join('\n'));
    assert.match(html, /<h1[^>]*>Title\.<\/h1>/);
    assert.match(html, /<h2[^>]*>Section\.<\/h2>/);
    assert.match(html, /<h3[^>]*>Sub\.<\/h3>/);
  });

  test('addHeadingPeriods: does not double-append when heading already ends with a period', () => {
    const m = makeHost(plugins.addHeadingPeriods);
    const { html } = m.render('<!-- @meta{class=with-period} -->\n## Already done.');
    assert.match(html, /<h2[^>]*>Already done\.<\/h2>/);
    assert.doesNotMatch(html, /<h2[^>]*>Already done\.\.<\/h2>/);
  });

  test('addHeadingPeriods: does not append when heading ends with !, ?, :, or …', () => {
    const m = makeHost(plugins.addHeadingPeriods);
    for (const [src, pattern] of [
      ['## Urgent!',    /<h2[^>]*>Urgent!<\/h2>/],
      ['## Question?',  /<h2[^>]*>Question\?<\/h2>/],
      ['## Note:',      /<h2[^>]*>Note:<\/h2>/],
      ['## Continued…', /<h2[^>]*>Continued…<\/h2>/],
    ]) {
      const { html } = m.render(`<!-- @meta{class=with-period} -->\n${src}`);
      assert.match(html, pattern);
    }
  });

  test('addHeadingPeriods: does NOT fire on slides without the with-period class', () => {
    const m = makeHost(plugins.addHeadingPeriods);
    const { html } = m.render('## No period added');
    assert.match(html, /<h2[^>]*>No period added<\/h2>/);
  });

  // ```functionplot and ```anima are plugin packages now (lib/plugins/function-plot, lib/plugins/anima):
  // their cases live in each plugin's fixtures (test/unit/plugins/conformance.test.js), and the one
  // fence table that replaced the wrapper chain in test/unit/plugins/fence-hydrate-resolve.test.js.
});
