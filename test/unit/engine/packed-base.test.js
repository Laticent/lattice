/**
 * The packed base (lib/engine/packed-base.js, css.js `packBase`).
 *
 * Composing a sheet is nearly all packing the base, so the docs build packs it once and the live preview composes every
 * palette from that. What must hold: a sheet composed from the packed base is byte for byte the sheet composed from the base as
 * written, for every shipped theme, a saved one, and every slide size; and the page never packs the base itself.
 */
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { ThemeStore, packsApart } = require('../../../lib/engine/themes.js');
const { createEngine } = require('../../../lib/engine/index.js');
const { packBase, addPaneTwins, packTheme, composeCss, scaffold, resolveSize, geometryVarsCss, orientationCss, hoistImports, EVERY_PANE } = require('../../../lib/engine/css.js');
const { PACKED_BASE, PACKED_PANE_BASE } = require('../../../lib/engine/packed-base.js');
const { widenForPanes } = require('../../../lib/core/pane-css.js');
const { splitSelectorList } = require('../../../lib/core/leading-is.js');
const { mayHavePanes } = require('../../../lib/core/pane-detect.js');
const { stripCssComments } = require('../../../lib/core/css-comments.js');
const { tokenWork } = require('../../../lib/core/css-tokens.js');

const ROOT = path.join(__dirname, '..', '..', '..');
const BASE = fs.readFileSync(path.join(ROOT, 'dist', 'feybon-min.css'), 'utf8');
const PALETTES = fs.readdirSync(path.join(ROOT, 'dist', 'palettes-min')).filter((f) => f.endsWith('-min.css'))
  .map((f) => ({ name: f.slice(0, -'-min.css'.length), css: fs.readFileSync(path.join(ROOT, 'dist', 'palettes-min', f), 'utf8') }));
// What a saved theme may do that a shipped one does not: a web font, rules on both sides of the import, a rule keyed to a
// saved layout, and the import's own text inside a string and a comment.
const SAVED = [
  { name: 'saved-font', css: "@import url(https://fonts.example/a.css);\n@import 'feybon';\n:root{--accent:red}\nsection.my-card li{color:red}" },
  { name: 'saved-late', css: "section{color:red}\n@import 'onyx';\n@import 'ghost';\n:root{--x:1}" },
  { name: 'saved-text', css: "@import 'feybon';section::after{content:\"@import 'feybon';\"}/* @import 'feybon'; */" },
];
const THEMES = [...PALETTES, ...SAVED];

const storeOf = (entries) => {
  const store = new ThemeStore();
  for (const { name, css } of entries) store.add(name, css);
  return store;
};
const PACKED = [
  { name: PACKED_BASE, css: packBase(BASE) },
  { name: PACKED_PANE_BASE, css: packBase(BASE, { panes: EVERY_PANE }) },
];
// A preview's sheet is an export's without the engine's own comments: that text is taken out here, and nothing else.
const live = (css, size) => {
  const g = resolveSize(size);
  for (const own of [scaffold(g), geometryVarsCss(g), orientationCss(g)]) if (own) {
    assert.ok(css.includes(own));
    css = css.replace(own, () => stripCssComments(own));
  }
  return css;
};
const written = () => storeOf([{ name: 'feybon', css: BASE }, ...THEMES]);
const packed = () => storeOf([...PACKED, ...THEMES]);

describe('a sheet composed from the packed base', () => {
  test('is the sheet composed from the base as written, for every theme', () => {
    const [a, b] = [written(), packed()];
    assert.ok(PALETTES.length >= 30, `the shipped palettes were found (${PALETTES.length})`);
    for (const { name } of [{ name: 'feybon' }, ...THEMES]) {
      const want = a.cssFor(name);
      assert.ok(want.length > BASE.length, `${name}: the whole base is in the sheet`);
      assert.ok(b.cssFor(name, undefined, { live: 'plain' }) === live(want), `${name}: plain`);
      const panes = { panes: ['form', 'my-card'], paneLayouts: ['my-card'], live: 'panes' };
      assert.ok(b.cssFor(name, undefined, panes) === a.cssFor(name, undefined, panes), `${name}: panes`);
    }
  });

  test('and for every slide size', () => {
    const [a, b] = [written(), packed()];
    for (const size of ['4k', 'mobile-landscape', '1:1', '4:5', '9:16', 'card-iso']) {
      assert.ok(b.cssFor('indaco', size, { live: 'plain' }) === live(a.cssFor('indaco', size), size), size);
      assert.ok(a.cssFor('indaco', size) !== a.cssFor('indaco'), `${size}: the size changes the sheet, or this case proves nothing`);
    }
  });

  test('holds no character outside Latin-1 for a shipped theme, so a browser keeps it at one byte a character', () => {
    const b = packed();
    for (const { name } of PALETTES) for (const [size, live] of [[undefined, 'plain'], ['9:16', 'plain'], ['mobile-landscape', 'plain'], [undefined, 'panes']]) {
      const [wide] = b.cssFor(name, size, { live }).match(/[\u0100-\uffff]/) ?? [];
      assert.equal(wide, undefined, `${name} at ${size ?? 'HD'}, ${live}`);
    }
  });

  test('is one of a few kept: the one used longest ago goes, and one in use is not composed again', () => {
    const b = packed();
    const names = PALETTES.slice(0, 12).map((p) => p.name);
    const [first, ...rest] = names;
    for (const name of rest) {
      b.cssFor(name, undefined, { live: 'plain' });
      b.cssFor(first, undefined, { live: 'plain' });
    }
    const kept = [...b._cssCache.keys()].map((k) => k.split('\u0000')[0]);
    assert.deepEqual(kept, [...names.slice(-7), first]);
  });

  test('is the whole theme packed in one pass: the base goes in where its import stood', () => {
    // The definition the split has to meet, on a theme with rules on both sides of the import.
    const theme = "section.k{a:b}\n@import 'feybon';\n:root{--x:1}";
    const base = 'section::after{content:"9"}\nsection.kpi > p{c:d}';
    for (const flat of [false, true]) {
      const whole = packTheme(theme.replace("@import 'feybon';", base), { flat });
      assert.ok(composeCss({ themeCss: theme, baseFeybonCss: base, flat }).includes(whole), `flat: ${flat}`);
    }
    const wide = packTheme(widenForPanes(theme.replace("@import 'feybon';", base), ['kpi'], ['kpi']));
    assert.ok(composeCss({ themeCss: theme, baseFeybonCss: base, panes: ['kpi'], paneLayouts: ['kpi'] }).includes(wide));
  });
});

describe('a saved theme with broken CSS', () => {
  // Text that is not a run of finished statements runs on into the base or the rules after it, so packing it apart would change
  // the slide and the exported file. The definition here is the sheet packed whole, written out.
  const BASE_RULES = 'section.kpi > p{c:d}\nsection::after{content:"9"}\n@keyframes q{from{top:0}to{top:1px}}\n:root{--z:1}\n';
  const whole = (theme, { flat = false, panes = null } = {}) => {
    const g = resolveSize();
    const inlined = theme.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, '').split("@import 'feybon';").join(BASE_RULES);
    const packedWhole = packTheme(panes ? widenForPanes(inlined, panes, panes) : inlined, { flat });
    return hoistImports(`${scaffold(g)}\n\n${packedWhole}\n\n${geometryVarsCss(g)}\n\n${orientationCss(g)}`);
  };
  const GOOD = ':root{--accent:red}\nsection.kpi li{color:red}\n';
  const I = "@import 'feybon';\n";
  const BROKEN = {
    'a missing brace before the import': `:root{--accent:red\n${I}${GOOD}`,
    'a missing brace after it': `${I}:root{--accent:red\nsection.kpi li{color:red}`,
    'an extra brace': `${GOOD}}\n${I}${GOOD}`,
    'an open string': `section::after{content:"x}\n${I}${GOOD}`,
    'an open url': `${I}section{background:url(a.png}\n${GOOD}`,
    'a half-pasted rule at the end': `${I}${GOOD}section.kpi { color: `,
    'half a selector': `section.a,\n${I}${GOOD}`,
    'an import never ended': `${I}${GOOD}@import url(https://fonts.example/b.css)`,
    'a stray @charset': `@charset utf-8\n${I}${GOOD}`,
    'the import inside a rule': `@keyframes a{from{top:0}\n${I}to{top:1px}}\n${GOOD}`,
    'a style tag pasted with it': `<style>\n${I}${GOOD}</style>`,
    'a brace in a string': `section::after{content:"{"}\n${I}${GOOD}`,
    'a stray word': `foo ${I}${GOOD}`,
    'a semicolon in the text before a brace': `section[data-x="a;b"]{color:red}\n${I}${GOOD}`,
  };
  for (const [name, theme] of Object.entries(BROKEN)) {
    test(`composes as one text: ${name}`, () => {
      assert.equal(packsApart(theme), false);
      for (const o of [{}, { flat: true }, { panes: ['kpi'] }]) {
        const args = { themeCss: theme, baseFeybonCss: BASE_RULES, ...o, paneLayouts: o.panes };
        assert.equal(composeCss(args), whole(theme, o), JSON.stringify(o));
        assert.equal(composeCss({ ...args, packedBase: '.PACKED{}' }), live(whole(theme, o)), 'a live sheet, with the base at hand');
      }
      // The preview of a page that could not load the whole base still draws.
      assert.ok(composeCss({ themeCss: theme, packedBase: '.PACKED{}' }).includes('.PACKED'));
    });
  }

  test('is told before its parent theme is written in, too', () => {
    assert.equal(packsApart("@media x @import 'onyx';\nb{c:d}"), false);
    assert.equal(packsApart(`@import 'onyx';\n${GOOD}`), true);
    assert.equal(packsApart(`@import url("https://fonts.example/css2?a:wght@400;700");\n${I}${GOOD}`), true, 'a web font whose address holds a semicolon');
  });

  test('an open comment ends where the text does, so it packs apart, to the same sheet', () => {
    for (const theme of [`/* mine\n${I}${GOOD}`, `${I}${GOOD}/* todo\n${GOOD}`]) {
      assert.equal(packsApart(theme), true);
      assert.equal(composeCss({ themeCss: theme, baseFeybonCss: BASE_RULES }), whole(theme));
    }
  });

  test('every shipped palette, and the saved themes above, pack apart', () => {
    for (const { name, css } of THEMES) assert.ok(packsApart(css), name);
  });
});

describe('the pane base made from the plain one', () => {
  // The order of the arms in one selector list means nothing, so each list is sorted before the two are compared.
  const sorted = (css) => css.split('{').map((run) => {
    const from = Math.max(run.lastIndexOf('}'), run.lastIndexOf(';')) + 1;
    return run.slice(0, from) + splitSelectorList(run.slice(from)).map((arm) => arm.trim()).sort().join(',');
  }).join('{');

  test('holds the rules of the shipped pane base, in its order, and no other', () => {
    const [plain, panes] = PACKED.map((p) => p.css);
    const made = addPaneTwins(plain);
    assert.ok(sorted(made) === sorted(panes));
    assert.ok(sorted(plain) !== sorted(panes), 'the plain base lacks them, or this case proves nothing');
  });

  test('twins what the pack twins: each arm, inside an at-rule, after a statement, and no slide-level or pane rule', () => {
    const css = '@layer a,b;section.list > ul, h2{a:b}\n@media print{section.kpi p{c:d}}section{e:f}fey-pane > .cell-stage{g:h}@keyframes q{from{top:0}}';
    assert.equal(sorted(addPaneTwins(packBase(css))), sorted(packBase(css, { panes: EVERY_PANE })));
    assert.equal(addPaneTwins(packBase(css)).match(/section fey-pane\./g).length, 2);
  });
});

test('the page reads no part of the base again: composing a palette from the packed base tokenizes the palette alone', () => {
  const store = packed();
  const spent = (compose) => {
    const before = tokenWork.tokens;
    compose();
    return tokenWork.tokens - before;
  };
  const own = spent(() => store.cssFor('indaco', undefined, { live: 'plain' }));
  // A base no earlier test packed, so the store packs it here.
  const whole = spent(() => storeOf([{ name: 'feybon', css: `${BASE}\n.unseen{a:b}` }, ...THEMES]).cssFor('indaco'));
  assert.ok(own < whole / 20, `the palette alone took ${own} tokens, against ${whole} with the base`);
});

describe('a live render', () => {
  const engineOf = (entries) => {
    const e = createEngine();
    e.addThemes(entries);
    return e;
  };
  const DECK = '---\npalette: indaco\n---\n\n# Quarterly review\n\nRevenue grew.\n';

  test('with only the packed base registered, gives the html and sheet of an engine that holds the whole one', () => {
    const shown = engineOf([...PACKED, ...THEMES]).render(DECK, 'indaco', { liveSheet: 'plain' });
    const want = engineOf([{ name: 'feybon', css: BASE }, ...THEMES]).render(DECK, 'indaco');
    assert.equal(shown.html, want.html);
    assert.ok(shown.css === live(want.css));
    assert.ok(engineOf(PACKED).render('# x', 'feybon', { liveSheet: 'plain' }).css === live(engineOf([{ name: 'feybon', css: BASE }]).render('# x', 'feybon').css), 'a deck on the base theme');
  });

  test('a pane deck on the base theme, with only the pane base registered', () => {
    const panes = '<fey-pane class="list">\n\n- a\n\n</fey-pane>\n';
    const css = engineOf([PACKED[1]]).render(panes, 'feybon', { liveSheet: 'panes' }).css;
    assert.ok(css === engineOf([{ name: 'feybon', css: BASE }]).render(panes, 'feybon', { liveSheet: 'panes' }).css);
    assert.ok(css.length > BASE.length);
  });

  test('an export never reads the packed base', () => {
    const e = engineOf([{ name: PACKED_BASE, css: '.PACKED{}' }, { name: PACKED_PANE_BASE, css: '.PACKED{}' }, { name: 'feybon', css: 'section{a:b}' }, ...THEMES]);
    const out = e.render(DECK, 'indaco', { preview: true, styles: 'flat' });
    assert.ok(!`${out.css}${out.flatCss}`.includes('.PACKED'));
    assert.ok(e.render(DECK, 'indaco', { liveSheet: 'plain' }).css.includes('.PACKED'), 'a live one does');
  });
});

test('every shipped deck that draws a pane is known to before the render', () => {
  // The preview fetches the sheet from this answer. A miss costs it a second render (single-slide-render.ts `renderLive`).
  const e = createEngine();
  e.addThemes([{ name: 'feybon', css: 'section{a:b}' }]);
  let drawn = 0;
  for (const dir of ['test/integration/baseline-decks', 'examples']) {
    for (const f of fs.readdirSync(path.join(ROOT, dir)).filter((n) => n.endsWith('.md'))) {
      const md = fs.readFileSync(path.join(ROOT, dir, f), 'utf8');
      if (!e.render(md, 'feybon').html.includes('<fey-pane ')) continue;
      drawn++;
      assert.ok(mayHavePanes(md), `${dir}/${f}`);
    }
  }
  assert.ok(drawn >= 5, `decks with panes were found (${drawn})`);
  assert.equal(mayHavePanes('# Plain\n\n- a\n'), false);
});
