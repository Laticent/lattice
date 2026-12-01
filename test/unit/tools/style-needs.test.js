/**
 * Unit: tools/style-needs.js — which style modules a document needs.
 *
 * The scanner's one hard rule is zero false negatives: it may load a module a document does not
 * use, never skip one it does. These tests pin each way a selector could be misread into a miss.
 */
const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { buildIndex, scanDocument, neededModules, askableOf } = require('../../../tools/style-needs');
const csstree = require('css-tree');

const mods = (o) => Object.entries(o).map(([id, text]) => ({ id, text }));
const docOf = (html) => new JSDOM(html).window.document;
const need = (css, html, opts, runtime) => {
  const index = buildIndex(mods(css), opts);
  const doc = docOf(html);
  const flags = neededModules(index, scanDocument(doc.documentElement), opts?.selectors ? doc : undefined, runtime);
  return Object.fromEntries(Object.keys(css).map((id, i) => [id, flags[i]]));
};

describe('style-needs', () => {
  test('a class selector needs its class; a missing class skips the module', () => {
    const css = { a: 'section.a { color: red }', b: 'section.b { color: red }' };
    assert.deepEqual(need(css, '<section class="a"></section>'), { a: true, b: false });
  });

  test('every token of a compound must be present (attribute name, tag, id)', () => {
    const css = { x: 'section[data-form="2d"] > h2.lead#t { color: red }' };
    assert.equal(need(css, '<section data-form="2d"><h2 class="lead" id="t"></h2></section>').x, true);
    assert.equal(need(css, '<section data-form="2d"><h2 class="lead"></h2></section>').x, false, 'id missing');
    assert.equal(need(css, '<section><h2 class="lead" id="t"></h2></section>').x, false, 'attribute missing');
  });

  test(':is() and :where() are alternatives, not requirements', () => {
    const css = { x: ':where(.a, .b) .c { color: red }' };
    assert.equal(need(css, '<i class="b"></i><i class="c"></i>').x, true);
    assert.equal(need(css, '<i class="c"></i>').x, false);
  });

  test(':not() arguments never add a requirement', () => {
    const css = { x: '.a:not(.never) { color: red }', y: '.a:not(:has(.never)) { color: red }' };
    assert.deepEqual(need(css, '<i class="a"></i>'), { x: true, y: true });
  });

  test(':has() arguments are alternatives, like :is(), unless they hold a state pseudo-class', () => {
    const css = { x: '.stage:has(> table.reflow, > .grid) { color: red }', y: '.stage:has(input:checked) { color: red }' };
    assert.deepEqual(need(css, '<i class="stage"></i>'), { x: false, y: true }, 'no table.reflow, no .grid: x is skipped; y keeps its :has() loose');
    assert.equal(need(css, '<i class="stage"><table class="reflow"></table></i>').x, true);
    assert.equal(need(css, '<i class="stage"><b class="grid"></b></i>').x, true);
    assert.equal(need(css, '<i class="stage"></i>', undefined, { c: ['reflow'], t: ['table'] }).x, true, 'a runtime token counts');
  });

  test('a custom-property rule counts only when its selector is met AND a needed module reads the property', () => {
    const css = {
      finish: 'section.chart-finish-pigment { --finish-ink: red } section.chart-finish-tone { --finish-ink: blue }',
      chart: '.chart-frame { color: var(--finish-ink) }',
      other: 'section { color: black }',
    };
    assert.equal(need(css, '<section class="chart-finish-pigment"></section>').finish, false, 'stamped section, no chart: not read');
    assert.equal(need(css, '<section class="chart-finish-pigment"><div class="chart-frame"></div></section>').finish, true);
    assert.equal(need(css, '<section><div class="chart-frame"></div></section>').finish, false, 'read, but its selector is not met');
    assert.equal(need(css, '<section class="chart-finish-tone" style="border-color: var(--finish-ink)"></section>').finish, true, "the document's own style reads it");
    assert.equal(need(css, '<section class="chart-finish-tone"></section>', undefined, { text: 'a{fill:var(--finish-ink)}' }).finish, true, "the deck's own sheet reads it");
    for (const selectors of [false, true]) {
      assert.equal(need(css, '<section class="chart-finish-pigment"><div class="chart-frame"></div></section>', { selectors }).finish, true, `selectors: ${selectors}`);
    }
  });

  test('a reader that is itself a custom-property rule is followed to a fixed point', () => {
    const css = {
      a: 'section.s { --a: 1 }',
      b: 'section.s { --b: var(--a) }',
      reader: '.r { width: calc(var(--b) * 1px) }',
    };
    assert.deepEqual(need(css, '<section class="s"><i class="r"></i></section>'), { a: true, b: true, reader: true });
    assert.deepEqual(need(css, '<section class="s"></section>'), { a: false, b: false, reader: false });
  });

  test('a custom-property rule that script reads (readProps) stays keyed on its selector alone', () => {
    const css = { x: 'section.s { --chart-text-min: 12px }', y: 'section.s { --cat-3: red }', z: 'section.s { --quiet: 0 }' };
    const opts = { readProps: ['--chart-text-min', '--cat-'] };
    assert.deepEqual(need(css, '<section class="s"></section>', opts), { x: true, y: true, z: false });
  });

  test("the document's own <style> block is a reader (HTML and SVG)", () => {
    const css = { x: ':root { --t: 1 }', anim: '@keyframes spin { to { opacity: 0 } }' };
    assert.equal(need(css, '<style>section h1 { color: var(--t) }</style><h1></h1>').x, true);
    assert.equal(need(css, '<svg><style>rect { fill: var(--t) }</style></svg>').x, true);
    assert.equal(need(css, '<style>h1 { animation: spin 1s }</style>').anim, true, 'a keyframe named in a <style> block');
    assert.deepEqual(need(css, '<style>h1 { color: red }</style>'), { x: false, anim: false });
  });

  test(':is() arms that differ only in attribute values are one requirement, so they fit under the cap', () => {
    const hues = Array.from({ length: 20 }, (_, i) => `[data-hue="${i}"],[data-key-hue="${i}"]`).join(',');
    const css = { x: `section.stamped :where(:is(${hues})) { fill: red }` };
    assert.equal(need(css, '<section class="stamped"></section>').x, false, 'no hue attribute: skipped');
    assert.equal(need(css, '<section class="stamped"><b data-key-hue="3"></b></section>').x, true);
  });

  test('past the alternative cap, earlier alternatives collapse to their shared tokens instead of dropping the :is()', () => {
    const arms = Array.from({ length: 12 }, (_, i) => `.k${i}`).join(',');
    const css = { x: `section:is(.a,.b,.c) :where(:is(${arms})) { color: red }` };
    assert.equal(need(css, '<section class="a"></section>').x, false, 'no .kN: skipped (3 x 12 > 32 used to drop the :is)');
    assert.equal(need(css, '<section><i class="k7"></i></section>').x, true, 'collapsed: .a/.b/.c no longer required, .kN still is');
  });

  test('a custom-property rule on :root counts when anything reads the property', () => {
    const css = { x: ':root { --t: 1 }', y: 'section.y { width: var(--t) }' };
    assert.deepEqual(need(css, '<i></i>'), { x: false, y: false });
    assert.deepEqual(need(css, '<section class="y"></section>'), { x: true, y: true });
    assert.equal(need(css, '<svg><rect fill="var(--t)"></rect></svg>').x, true, 'an attribute in the document reads it');
    assert.equal(need(css, '<i></i>', { readProps: ['--t'] }).x, true, 'script reads it');
    for (const selectors of [false, true]) assert.equal(need(css, '<section class="y"></section>', { selectors }).x, true, `selectors: ${selectors}`);
  });

  test('a rule with any ordinary declaration is keyed on its selector as before', () => {
    assert.equal(need({ x: 'section.s { --t: 1; color: red }' }, '<section class="s"></section>').x, true);
  });

  test('a universal or :root rule makes its module unconditional', () => {
    const css = { x: ':root { color: red }', y: '* { box-sizing: border-box }' };
    assert.deepEqual(need(css, '<i></i>'), { x: true, y: true });
  });

  test('a module with no selectors (banner, @layer statement) is kept', () => {
    assert.equal(need({ x: '/* banner */', y: '@layer a, b;' }, '<i></i>').x, true);
    assert.equal(need({ x: '/* banner */', y: '@layer a, b;' }, '<i></i>').y, true);
  });

  test('a named definition is needed only when a needed module mentions the name', () => {
    const css = {
      anim: '@keyframes spin { to { transform: rotate(1turn) } }',
      user: 'section.u { animation: spin 1s }',
      other: 'section.o { color: red }',
    };
    assert.deepEqual(need(css, '<section class="u"></section>'), { anim: true, user: true, other: false });
    assert.deepEqual(need(css, '<section class="o"></section>'), { anim: false, user: false, other: true });
  });

  test('@property and @font-face definitions follow the same name edge', () => {
    const css = {
      p: '@property --gap { syntax: "<length>"; inherits: true; initial-value: 0px }',
      f: '@font-face { font-family: "Fancy"; src: url(x.woff2) }',
      u: 'section.u { margin-top: var(--gap); font-family: Fancy }',
    };
    assert.deepEqual(need(css, '<section class="u"></section>'), { p: true, f: true, u: true });
    assert.deepEqual(need(css, '<section></section>'), { p: false, f: false, u: false });
  });

  test('a ::highlight() rule is runtime-requested: no document scan satisfies it', () => {
    const css = { x: '::highlight(said) { background: red }' };
    assert.equal(need(css, '<i></i>').x, false);
  });

  test('verify mode asks the document about met alternatives only', () => {
    const css = { x: 'section svg path { fill: red }' };
    const html = '<section><svg></svg></section><div><path></path></div>';
    assert.equal(need(css, html).x, true, 'tokens alone cannot tell the combinator failed');
    assert.equal(need(css, html, { selectors: true }).x, false, 'the selector does not match');
    assert.equal(need(css, '<section><svg><path></path></svg></section>', { selectors: true }).x, true);
  });

  test('verify mode keeps a module whose selector the engine cannot parse', () => {
    const css = { x: 'section.a:fake-pseudo(1) { color: red }' };
    assert.equal(need(css, '<section class="a"></section>', { selectors: true }).x, true);
  });

  describe('what the checker broke (each case was a real false negative)', () => {
    const ask = (sel, nested = false) => {
      const ast = csstree.parse(`${sel}{}`);
      const first = ast.children.first.prelude.children.first;
      return askableOf(first, nested);
    };

    test('askable keeps the whole name of :focus-visible and :focus-within', () => {
      assert.equal(ask('.btn:focus-visible'), '.btn');
      assert.equal(ask('.f:focus-within .g'), '.f .g');
      assert.equal(ask('.a:hover'), '.a');
    });

    test('a state pseudo-class inside :not() / :is() / :has() is not askable', () => {
      assert.equal(ask('.x:not(.a:hover)'), null);
      assert.equal(ask('.btn:is(:hover, :focus)'), null);
      assert.equal(ask('.a:has(:focus-within)'), null);
    });

    test('nested, @scope-relative, leading-combinator and legacy-pseudo selectors are not askable', () => {
      assert.equal(ask('.a', true), null);
      assert.equal(ask('&>.b'), null);
      assert.equal(ask(':scope>img'), null);
      assert.equal(ask('.a:before'), null);
    });

    test('verify keeps a module whose only met selector carries a state pseudo', () => {
      const css = { x: '.btn:focus-visible { outline: 1px solid red }', y: '.x:not(.a:hover) { color: red }' };
      assert.deepEqual(need(css, '<i class="btn x a"></i>', { selectors: true }), { x: true, y: true });
    });

    test('rules inside @scope or nested in a rule are kept, not dropped', () => {
      const css = { x: '@scope (.card) { :scope > img { width: 1px } }', y: '.p { & > .b { color: red } }' };
      assert.deepEqual(need(css, '<div class="card"><img></div><i class="p"><i class="b"></i></i>', { selectors: true }), { x: true, y: true });
    });

    test('escaped names, namespaces and case are normalized', () => {
      assert.equal(need({ x: '.a\\:b { color: red }' }, '<i class="a:b"></i>').x, true);
      assert.equal(need({ x: '.\\31 0 { color: red }' }, '<i class="10"></i>').x, true);
      assert.equal(need({ x: '[*|lang] { color: red }' }, '<i lang="en"></i>').x, true);
      assert.equal(need({ x: '.Foo { color: red }' }, '<i class="foo"></i>').x, true);
    });

    test('every module that defines a name counts, and font names ignore case', () => {
      const css = {
        k1: '@keyframes x { to { opacity: 0 } }',
        k2: '@keyframes x { to { opacity: 1 } }',
        f: '@font-face { font-family: Fancy; src: url(a.woff2) }',
        u: 'section.u { animation: x 1s; font-family: fancy }',
      };
      assert.deepEqual(need(css, '<section class="u"></section>'), { k1: true, k2: true, f: true, u: true });
    });

    test('the document itself can mention a defined name (inline style)', () => {
      const css = { k: '@keyframes spin { to { opacity: 0 } }' };
      assert.equal(need(css, '<i style="animation: spin 1s"></i>').k, true);
      assert.equal(need(css, '<i></i>').k, false);
    });

    test('runtime tokens count as present and are never verified', () => {
      const css = { x: 'section[data-guide] .y { color: red }', z: '.later:hover { color: red }' };
      const html = '<section><i class="y"></i></section>';
      assert.deepEqual(need(css, html, { selectors: true }, { a: ['data-guide'] }), { x: true, z: false });
      assert.deepEqual(need(css, html, { selectors: true }), { x: false, z: false });
    });

    test('a selector the parser cannot read keeps its module instead of throwing', () => {
      assert.doesNotThrow(() => buildIndex(mods({ x: '.a:is(.b,) { color: red }', y: '.a, 12px .b { color: red }' })));
      assert.deepEqual(need({ x: '.a, 12px .b { color: red }' }, '<i></i>'), { x: true });
    });
  });

  test('the token index drops subsumed alternatives and answers the same', () => {
    // `.a` is met whenever `.a.b` is, so the longer alternative adds nothing; `.c` stays.
    const css = { m: '.a { color: red } .a.b { color: blue } .a .b .d { color: green } .c { color: red }' };
    const pruned = buildIndex(mods(css));
    assert.equal(pruned[0].alts.length, 2);
    for (const html of ['<i class="a"></i>', '<i class="b"></i>', '<i class="c"></i>', '<i class="a b d"></i>', '<i></i>']) {
      const doc = docOf(html);
      const tokens = scanDocument(doc.documentElement);
      const full = buildIndex(mods(css), { selectors: true }); // unpruned (each alternative carries its selector)
      assert.deepEqual(neededModules(pruned, tokens), neededModules(full, tokens), html);
    }
  });
});

describe('runtimeReadProps (the Lattice adapter)', () => {
  const { runtimeReadProps } = require('../../../tools/style-needs-lattice');
  const props = runtimeReadProps();
  test('reads getPropertyValue, runtime var() writes and the Mermaid token map from source', () => {
    for (const name of ['--chart-text-min', '--rough-ink-stroke', '--bg']) assert.ok(props.includes(name), name);
    assert.ok(props.includes('--cat-'), 'a template literal yields its prefix');
  });
  test('does not read var() in engine code, whose output the scan sees', () => {
    assert.ok(!props.includes('--journey-face-bg'), 'journey.transform.js writes it into the scanned HTML');
  });
});


describe('derivedRuntimeTokens (the Lattice adapter)', () => {
  const { derivedRuntimeTokens } = require('../../../tools/style-needs-lattice');
  test('lists the color-mode classes bleed ink computes from a photo, which no call pattern shows', () => {
    // bleed-auto-ink.md: the runtime put `color-light` on a bleed slide after the scan, and `section.color-light` never loaded.
    const index = [{ alts: [[['color-light'], [], ['section'], []], [['dark'], [], ['section'], []]] }];
    const { c } = derivedRuntimeTokens(index);
    assert.ok(c.includes('color-light'), 'the ink for a light photo');
    assert.ok(c.includes('dark'), 'the ink for a dark photo');
  });
});
