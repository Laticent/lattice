const test = require('node:test');
const { themeEntries, themePath } = require('../../../lib/theme/files.js');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const panes = require('../../../lib/core/panes.js');
const { widenForPanes } = require('../../../lib/core/pane-css.js');
const { createEngine } = require('../../../lib/engine');

const ROOT = path.join(__dirname, '../../..');

function engine() {
  const e = createEngine();
  const dir = path.join(ROOT, 'themes');
  e.addThemes([
    { name: 'lattice', css: fs.readFileSync(path.join(ROOT, 'dist/lattice.css'), 'utf8') },
    ...themeEntries(dir).filter((f) => f.endsWith('.css'))
      .map((f) => ({ name: f.replace(/\.css$/, ''), css: fs.readFileSync(themePath(dir, f), 'utf8') })),
  ]);
  return e;
}
const render = (md, opts) => engine().render(md, undefined, opts).html;
const count = (html, re) => (html.match(re) || []).length;
const sections = (html) => count(html, /<section\b/g);
const cells = (html) => [...html.matchAll(/<lat-pane class="([^"]*)" data-pane="([^"]*)"/g)].map((m) => [m[1], m[2]]);
const hostClass = (html) => (html.match(/<section[^>]*\sclass="([^"]*)"/) || [])[1];

const PANES = [
  '<!-- @meta{pane=list} -->', '', '- one', '- two', '',
  '<!-- @meta{pane=table} -->', '', '| A | B |', '|---|---|', '| 1 | 2 |',
].join('\n');
const DECK = ['`Eyebrow`', '', '## Title', '', '<!-- @meta{panes=40/60} -->', PANES, '',
  '> The key insight.', '', '— A below-note.', ''].join('\n');

test('a slide with two panes is ONE section with one title and two lat-pane cells', () => {
  const html = render(DECK);
  assert.equal(sections(html), 1, 'a pane is never a slide');
  assert.equal(count(html, /<h2>/g), 1, 'the host owns the only title');
  assert.deepEqual(cells(html), [['list form', 'list'], ['table form', 'table']]);
  assert.match(html, /style="--pane-a: 40; --pane-b: 60"/);
});

test('the trailing Key Insight and below-note belong to the slide, not to pane 2', () => {
  const html = render(DECK);
  const coda = html.slice(html.indexOf('class="cell-coda"'));
  assert.match(coda, /The key insight/);
  assert.match(coda, /A below-note/);
  assert.doesNotMatch(html.slice(html.indexOf('<lat-pane'), html.lastIndexOf('</lat-pane>')), /key insight|below-note/);
});

test('the host never gains `content` or keeps a component class, and keeps its own classes', () => {
  assert.equal(hostClass(render(DECK)), 'lat-pane-host chart-finish-pigment color-intensity-muted form'); // the HOST carries the finish; a pane cell below never does
  // A spot directive placed AFTER the panes still applies to the slide.
  const late = hostClass(render(`## T\n\n${PANES}\n\n<!-- @meta{class=invert} -->\n`));
  assert.match(late, /\binvert\b/);
  assert.match(late, /\blat-pane-host\b/);
  assert.doesNotMatch(late, /\bcontent\b/);
  // An inherited class survives too.
  assert.match(hostClass(render(`<!-- @meta{class=invert, carry} -->\n\n## T\n\n${PANES}\n`)), /\binvert\b.*\blat-pane-host\b|\blat-pane-host\b.*\binvert\b/);
});

test('slides after a panes slide survive whatever sits directly above the `---`', () => {
  for (const [label, last] of [['table', '| 1 | 2 |'], ['comment', '<!-- note -->'], ['list', '- two']]) {
    const body = label === 'list'
      ? `## One\n\n<!-- @meta{pane=table} -->\n\n| A |\n|---|\n| 1 |\n\n<!-- @meta{pane=list} -->\n\n- one\n${last}\n---\n\n## Two\n\nUNIQUE2\n`
      : `## One\n\n${PANES}\n${label === 'comment' ? `\n${last}` : ''}\n---\n\n## Two\n\nUNIQUE2\n`;
    const html = render(body);
    assert.equal(sections(html), 2, label);
    assert.match(html, /UNIQUE2/, label);
  }
});

test('`split: headings` still splits the slides that follow a panes slide', () => {
  const html = render(`---\nsplit: headings\n---\n\n## One\n\n${PANES}\n\n## Two\n\n- UNIQUE2\n\n## Three\n\n- x\n`);
  assert.equal(sections(html), 3);
  assert.match(html, /UNIQUE2/);
});

test('a heading written after the first marker is still the slide title', () => {
  const html = render('<!-- @meta{pane=list} -->\n\n## TITLEX\n\n- a\n\n<!-- @meta{pane=table} -->\n\n| A |\n|---|\n| 1 |\n');
  assert.match(html, /<h2>TITLEX<\/h2>/);
  assert.equal(count(html, /<h2>/g), 1);
});

test('markers quoted inside a longer code fence are not panes', () => {
  const html = render('## T\n\n````md\n```\n<!-- @meta{pane=list} -->\n<!-- @meta{pane=list} -->\n````\n');
  assert.equal(count(html, /<lat-pane/g), 0);
  assert.match(html, /&lt;!-- @meta\{pane=list\} --&gt;/);
});

test('a comment holding `<div>` does not swallow the pane', () => {
  const html = render('## T\n\n<!-- @meta{pane=content} -->\n\nBEFORE\n\n<!-- a <div> in a note -->\n\nAFTER_C\n\n<!-- @meta{pane=list} -->\n\n- x\n');
  assert.match(html, /BEFORE/);
  assert.match(html, /AFTER_C/);
});

test('a quote pane keeps its attribution, because quote claims the trailing paragraph', () => {
  const html = render('## T\n\n<!-- @meta{pane=list} -->\n\n- a\n\n<!-- @meta{pane=quote} -->\n\n> Ship less, think more.\n\n— Jane Doe, CTO\n');
  const pane = html.slice(html.indexOf('data-pane="quote"'));
  assert.match(pane.slice(0, pane.indexOf('</lat-pane>')), /Jane Doe/);
});

test('a spot directive right under the last pane still applies to the slide', () => {
  const html = render(`## T\n\n${PANES}\n<!-- @meta{footer=FOOTX} -->\n`);
  assert.match(html, /<footer>FOOTX<\/footer>/);
});

test('author HTML shaped like a placeholder is never filled', () => {
  const forged = '<div class="lat-panes" data-panes="side" data-pane-slot="0" style="--x:1"></div>';
  const html = render(`## A\n\n${PANES}\n\n---\n\n## B\n\n${forged}\n`);
  assert.equal(count(html, /<lat-pane /g), 2);
});

test('a chart pane is built by its kernel and keeps its component classes', () => {
  const html = render('## T\n\n<!-- @meta{pane=bar} -->\n\n- A `4`\n- B `6`\n\n<!-- @meta{pane=list} -->\n\n- x\n');
  assert.equal(cells(html)[0][0], 'bar form chart-frame');
  assert.match(html, /<svg class="cart-svg bar-svg"/);
});

test('a chart pane is framed with no heading of its own — no stand-in, no masthead', () => {
  const html = render('## T\n\n<!-- @meta{pane=bar} -->\n\n- A `4`\n- B `6`\n\n<!-- @meta{pane=list} -->\n\n- x\n');
  // The host's h2 is the slide's only heading: nothing zero-width, nothing lifted from a pane.
  assert.equal((html.match(/<h2\b/g) || []).length, 1);
  assert.doesNotMatch(html, /\u200b/);
  assert.match(html, /<div class="chart-body"/);
});

test('an ordinary chart SLIDE with no heading still renders untransformed (headless is pane-only)', () => {
  const html = render('<!-- @meta{layout=bar} -->\n\n- A `4`\n- B `6`\n');
  assert.doesNotMatch(html, /chart-frame/);
});

test('a slide without panes keeps its ids when a LATER slide has panes', () => {
  const pie = '## P\n\n<!-- @meta{layout=piechart} -->\n\n- A `60%`\n- B `40%`\n';
  const panesSlide = '## Q\n\n<!-- @meta{pane=piechart} -->\n\n- C `70%`\n- D `30%`\n\n<!-- @meta{pane=list} -->\n\n- x\n';
  const alone = render(pie);
  const both = render(`${pie}\n---\n\n${panesSlide}`);
  const ids = (h) => [...h.matchAll(/id="(pie-wedge-[^"]+)"/g)].map((m) => m[1]);
  const firstSlide = both.slice(0, both.indexOf('</section>'));
  assert.deepEqual(ids(firstSlide), ids(alone));
  // The panes slide numbers its ids as slide 2, in the deck and rendered alone at offset 1.
  const second = both.slice(both.indexOf('</section>'));
  const sliced = render(panesSlide, { page: { offset: 1, total: 2 } });
  assert.deepEqual(ids(second), ids(sliced));
  assert.ok(ids(sliced).every((id) => id.startsWith('pie-wedge-2-')), ids(sliced).join(','));
});

test('parseLayout accepts 25–75 in 5% steps and stack, and reports the rest', () => {
  assert.deepEqual(panes.parseLayout('stack 35/65'), { direction: 'stack', a: 35, b: 65, rule: true });
  assert.deepEqual(panes.parseLayout('75/25'), { direction: 'side', a: 75, b: 25, rule: true });
  assert.deepEqual(panes.parseLayout('60/40 no-spine'), { direction: 'side', a: 60, b: 40, rule: false });
  assert.deepEqual(panes.parseLayout('60 / 40'), { direction: 'side', a: 60, b: 40, rule: true });
  for (const bad of ['80/20', '33/67', '60/50', 'wide']) {
    const l = panes.parseLayout(bad);
    assert.equal(l.a, 50, bad);
    assert.ok(l.error, bad);
  }
});

test('widenForPanes twins each arm that reaches a pane, and nothing else', () => {
  const css = '/* c */ section.list > .cell-stage > ul { a: b }\n'
    + ':is(section.bar, figure.chart-frame) .x { c: d }\n'
    + 'section.dark { e: f }\n'
    + 'section:where(:not(.glossary)) > table, section:where(:not(.glossary)) > :where(.cell-stage) > table td { g: h }\n'
    + '@media print { section.table > .cell-stage > table { i: j } }\n'
    + '@keyframes k { from { x: 1 } to { x: 2 } }\n'
    + '.z section, section p { e: f }\n';
  assert.equal(
    widenForPanes(css),
    '/* c */ section.list > .cell-stage > ul, section lat-pane.list > .cell-stage > ul{ a: b }\n'
    // A leading `:is()` is split only to find its arms: the authored selector stays as written.
    + ':is(section.bar, figure.chart-frame) .x, section lat-pane.bar .x{ c: d }\n'
    // Slide-level, and a class inside `:not()` is an exclusion, not a component.
    + 'section.dark { e: f }\n'
    + 'section:where(:not(.glossary)) > table, section:where(:not(.glossary)) > :where(.cell-stage) > table td, section lat-pane:where(:not(.glossary)) > :where(.cell-stage) > table td{ g: h }\n'
    + '@media print { section.table > .cell-stage > table, section lat-pane.table > .cell-stage > table{ i: j } }\n'
    + '@keyframes k { from { x: 1 } to { x: 2 } }\n'
    + '.z section, section p { e: f }\n',
  );
});

test('a comment between two arms hides neither from the widening (base.sketch.css has one)', () => {
  assert.equal(
    widenForPanes('section.sketch.cards-stack > ul > li,\n/* mid */\nsection.sketch.quote blockquote { a: b }'),
    '/* mid */section.sketch.cards-stack > ul > li, section lat-pane.sketch.cards-stack > ul > li,\n\nsection.sketch.quote blockquote, section lat-pane.sketch.quote blockquote{ a: b }',
  );
});

test('a quoted string is text to the widening: no brace, comment or semicolon inside it counts', () => {
  assert.equal(
    widenForPanes('section.quote::after { content: "/*;{" } section.list[data-x="a{b"] > p { i: j }'),
    'section.quote::after, section lat-pane.quote::after{ content: "/*;{" } section.list[data-x="a{b"] > p, section lat-pane.list[data-x="a{b"] > p{ i: j }',
  );
});

test('a `;` in a quoted value, a bad string and an unquoted url() leave the rules after them widened', () => {
  // A `;` inside an attribute value is not the end of a hoisted statement.
  assert.equal(widenForPanes('section.list[data-x="a;b"] > p { i: j }'),
    'section.list[data-x="a;b"] > p, section lat-pane.list[data-x="a;b"] > p{ i: j }');
  // An unterminated string ends at the newline, as a browser ends it — not at the end of the sheet.
  assert.match(widenForPanes('section.quote::after { content: "oops\n} section.list > p { a: b }'), /section lat-pane\.list > p\{/);
  // An apostrophe inside an unquoted url() is not a quote.
  assert.match(widenForPanes("section.bar { background: url(data:x;utf8,<svg fill='red'/>) } section.list > p { a: b }"), /section lat-pane\.list > p\{/);
  // A hoisted `@import` whose URL holds a `;` passes through whole.
  assert.equal(widenForPanes('@import "a;b"; section.list > p { a: b }'), '@import "a;b"; section.list > p, section lat-pane.list > p{ a: b }');
});

test('a component class written on a panes slide does not run that component on the slide', () => {
  // The component body rules (glossary tables, checklist states, badges …) key on the slide's
  // class. Run before the carve, `_class: glossary` put a letter-range pill on the TITLE and
  // turned a list pane into a glossary table.
  const html = render('<!-- @meta{layout=glossary} -->\n\n## Terms\n\n<!-- @meta{pane=list} -->\n\n- Alpha\n  - one\n- Beta\n  - two\n\n<!-- @meta{pane=content} -->\n\nx\n');
  const host = html.slice(html.indexOf('<section'), html.indexOf('<div class="lat-panes"'));
  assert.doesNotMatch(host, /data-glossary-range/);
  assert.doesNotMatch(host, /data-class="glossary"|--class:"glossary"/);
  assert.match(html, /<lat-pane class="list form"[^>]*>[\s\S]*?<ul>/);
});

test('a pane rule beats a slide rule reaching into the pane through the host (a math pane)', () => {
  // `section:not(.math) :is(.katex…)` matches a pane's equations through the HOST section.
  // The twin carries one more type selector, so the math pane's own rule wins the tie.
  const out = widenForPanes('section.math .katex { a: b }');
  assert.equal(out, 'section.math .katex, section lat-pane.math .katex{ a: b }');
});

test('widening a deck\'s sheet never changes what a NORMAL slide matches (every shipped sheet)', () => {
  // The invariant the whole design rests on: strip the `section lat-pane` twins back out and every
  // rule is the rule it was — same arms, same order, same block. Run over the real bundle and
  // every theme, because a kernel bug hides in their comments (a `;` inside a comment once
  // split a prelude and broke the rule defining --sketch-ink on every slide of a panes deck).
  const csstree = require('css-tree');
  const { splitSelectorList, leadingIsArms } = require('../../../lib/core/leading-is');
  const flat = (list) => splitSelectorList(list).flatMap((x) => {
    const li = leadingIsArms(x.trim());
    return li ? li.arms.map((a) => a.trim() + li.rest) : [x.trim()];
  }).map((x) => x.replace(/\s+/g, ' '));
  const rules = (css, dropTwins) => {
    const out = [];
    csstree.walk(csstree.parse(css, { parseValue: false, parseCustomProperty: false, parseAtrulePrelude: false }), {
      visit: 'Rule',
      enter(r) {
        if (r.prelude.type !== 'SelectorList') return;
        let sels = flat(r.prelude.children.toArray().map((x) => csstree.generate(x)).join(','));
        if (dropTwins) sels = sels.filter((x) => !(/^section lat-pane(?![\w-])/.test(x) && sels.includes(`section${x.slice(16)}`)));
        out.push(`${sels.join('|')}{${csstree.generate(r.block)}}`);
      },
    });
    return out;
  };
  const sheets = ['dist/lattice.css', ...themeEntries(path.join(ROOT, 'themes')).filter((f) => f.endsWith('.css')).map((f) => path.relative(ROOT, themePath(path.join(ROOT, 'themes'), f)))];
  for (const f of sheets) {
    const raw = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.deepEqual(rules(widenForPanes(raw), true), rules(raw, false), f);
  }
});

test('the shipped stylesheet carries no pane arms, so Export-to-Marp reads it as before', () => {
  const css = fs.readFileSync(path.join(ROOT, 'dist/lattice.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(css, /lat-pane\.[a-z]/);
  assert.doesNotMatch(css, /:is\(section,\s*lat-pane\)/);
});

test('a deck WITHOUT panes composes the plain sheet; a deck with panes gets the twins', () => {
  const e = engine();
  const plain = e.render('## T\n\n- a\n').css;
  assert.doesNotMatch(plain, /lat-pane\.[a-z]/);
  const withPanes = e.render(DECK).css;
  assert.match(withPanes, /lat-pane\.list\b/);
  // The base stage defaults reach a pane's body — every table's rules …
  assert.match(withPanes, /section lat-pane:where\([^{}]*\)\s*>\s*:where\(\.cell-stage\)\s*>\s*table td/);
  // … and the plain deck's sheet is unchanged by a panes deck rendered through the same engine.
  assert.equal(e.render('## T\n\n- a\n').css, plain);
});

test('the pane twins are scoped to the components the deck puts in a pane', () => {
  const css = engine().render(DECK).css;
  assert.match(css, /section lat-pane\.list\b/);
  // A component no pane of this deck holds gets no twin at all.
  assert.doesNotMatch(css, /section lat-pane\.kpi\b/);
  assert.doesNotMatch(css, /section lat-pane\.piechart\b/);
});

test('a scoped widening twins only arms whose root classes a pane of this deck carries', () => {
  const css = 'section.kpi > .cell-stage > ul { a: b } section.list > ul { c: d } '
    + 'section.lat-pane-host > .cell-stage > p { e: f } section.print > .cell-stage > p { g: h } '
    + 'section:where(.list, .kpi) > .cell-stage > ol { i: j } section > .cell-stage > table { k: l }';
  assert.equal(widenForPanes(css, ['form', 'list']),
    'section.kpi > .cell-stage > ul { a: b } section.list > ul, section lat-pane.list > ul{ c: d } '
    + 'section.lat-pane-host > .cell-stage > p { e: f } section.print > .cell-stage > p { g: h } '
    // An alternative inside :where() is not required of the element; one match is enough.
    + 'section:where(.list, .kpi) > .cell-stage > ol, section lat-pane:where(.list, .kpi) > .cell-stage > ol{ i: j } '
    + 'section > .cell-stage > table, section lat-pane > .cell-stage > table{ k: l }');
});

test('an engine keeps a bounded number of pane-scoped sheets', () => {
  const e = engine();
  const kinds = ['list', 'table', 'bar', 'line', 'stats', 'kpi', 'quote', 'agenda', 'checklist', 'glossary'];
  for (const k of kinds) e.render(`## T\n\n<!-- @meta{pane=${k}} -->\n\n- a \`1\`\n\n<!-- @meta{pane=content} -->\n\nx\n`);
  const paneSheets = [...require('../../../lib/engine/test-seams.js').engineThemes(e)._cssCache.keys()].filter((k) => !k.endsWith('\u0000'));
  assert.ok(paneSheets.length <= 8, `${paneSheets.length} pane sheets cached`);
});

test('theme rules keyed to a component reach a pane (the a11y texture channel)', () => {
  const css = engine().render(`---\ntheme: a11y-deuteranopia\n---\n\n## T\n\n<!-- @meta{pane=piechart} -->\n\n- A \`60%\`\n- B \`40%\`\n\n<!-- @meta{pane=list} -->\n\n- x\n`).css;
  assert.match(css, /lat-pane\.piechart[^{]*wedge/);
});

test('a table in a pane renders with the same table classes as a table slide', () => {
  const html = render('## T\n\n<!-- @meta{pane=list} -->\n\n- a\n\n<!-- @meta{pane=table} -->\n\n| A | B |\n|---|---|\n| 1 | 2 |\n');
  const pane = html.slice(html.indexOf('data-pane="table"'));
  // The row-label verdict leads; the reflow stamp (lib/core/table-shape.js) may follow it.
  assert.match(pane, /<div class="cell-stage">\s*<table class="lat-row-label(-off)?(?: lat-reflow-[a-z]+)?"/);
});

test('the spine between panes is on by default and `no-spine` turns it off', () => {
  assert.match(render(DECK), /<div class="lat-panes" data-panes="side" style=/);
  const off = render(`## T\n\n<!-- @meta{panes=40/60 no-spine} -->\n${PANES}\n`);
  assert.match(off, /<div class="lat-panes" data-panes="side" data-rule="none" style=/);
  assert.equal(count(off, /<lat-pane /g), 2);
});

test('the gutter is proportional and never lets the spine hug a pane', () => {
  // Measured on the demo at 1280: 64px side by side (32 either side of the spine, where the
  // first cut left 16), 48px stacked. Both are --sp-* steps, so they scale with the slide.
  const css = fs.readFileSync(path.join(ROOT, 'lib/forms/cell/pane/pane.css'), 'utf8');
  assert.match(css, /section\.lat-pane-host \{\s*--pane-gap: var\(--sp-2xl\);/);
  assert.match(css, /\[data-panes="stack"\] \{\s*--pane-gap: var\(--sp-xl\);/);
  assert.match(css, /gap: var\(--pane-gap\);/);
});

test('a chart in a pane draws on a canvas shaped like its pane; a slide chart keeps the slide canvas', () => {
  const e = engine();
  const vb = (html) => (html.match(/class="cart-svg[^"]*"[^>]*viewBox="0 0 ([\d.]+) ([\d.]+)"|viewBox="0 0 ([\d.]+) ([\d.]+)"[^>]*class="cart-svg/) || []).filter(Boolean).slice(1).map(Number);
  const bars = '- A `4`\n- B `7`\n- C `3`';
  // A full slide: the fixed 320x180 canvas, exactly as before panes existed.
  assert.deepEqual(vb(e.render(`<!-- @meta{layout=bar} -->\n\n## T\n\n${bars}\n`).html), [320, 180]);
  // A 60% stacked band is short and wide, and so is its canvas.
  const [w, h] = vb(e.render(`## T\n\n<!-- @meta{panes=stack 60/40} -->\n<!-- @meta{pane=bar} -->\n\n${bars}\n\n<!-- @meta{pane=content} -->\n\nx\n`).html);
  assert.ok(w / h > 3.5, `stacked band canvas ${w}x${h} is not band-shaped`);
  // The host's chrome takes stage height the panes do not get: a Key Insight shortens the canvas.
  const tall = vb(e.render(`## T\n\n<!-- @meta{pane=bar} -->\n\n${bars}\n\n<!-- @meta{pane=list} -->\n\n- x\n`).html);
  const short = vb(e.render(`## T\n\n<!-- @meta{pane=bar} -->\n\n${bars}\n\n<!-- @meta{pane=list} -->\n\n- x\n\n> Insight.\n`).html);
  assert.ok(short[1] < tall[1], `a Key Insight did not shorten the pane canvas (${tall} vs ${short})`);
  // The stamp that carries the canvas never reaches the output.
  assert.doesNotMatch(e.render(`## T\n\n<!-- @meta{pane=bar} -->\n\n${bars}\n\n<!-- @meta{pane=list} -->\n\n- x\n`).html, /data-pane-view/);
});

test('a keyed chart grows its key only when the printed text really grows', () => {
  const { fitKeyToPane, FS_OF_HEIGHT } = require('../../../lib/plugins/chart-family/shared/svg-legend');
  // A synthetic unit: a 200-unit diagram with a key beside it whose width grows with its type.
  const build = (_o, m) => ({ viewW: 200 + 120 * m, viewH: 200 });
  const printed = (r, pv) => {
    const s = Math.min(pv.w / r.key.viewW, pv.h / r.key.viewH);
    return { text: FS_OF_HEIGHT * 200 * r.fontScale * s, diagram: 200 * s };
  };
  const opts = (pv) => ({ orientation: undefined, paneView: pv, diagramHeight: 200, orientations: [undefined] });
  // A NARROW pane where the whole unit widens with the key's type: width binds, so a bigger key
  // prints the same text and only shrinks the diagram. The unscaled key wins (the checker's 25%
  // pie: 213px disc -> 71px, text unchanged).
  const narrow = { w: 90, h: 180 };
  const allKey = (_o, m) => ({ viewW: 320 * m, viewH: 200 });
  assert.equal(fitKeyToPane(allKey, opts(narrow)).fontScale, 1);
  // Where a bigger key DOES print larger text in a narrow pane, it may take it, never past the
  // diagram's floor and never printing smaller than the unscaled key.
  const n = fitKeyToPane(build, opts(narrow));
  const nBase = printed({ key: build(undefined, 1), fontScale: 1 }, narrow);
  const nGot = printed(n, narrow);
  assert.ok(nGot.diagram >= nBase.diagram * 0.75 && nGot.text >= nBase.text, `narrow ${JSON.stringify(nGot)}`);
  // A WIDE, short pane: height binds, so the key's type can grow at no cost to the diagram.
  const wide = { w: 400, h: 60 };
  const w = fitKeyToPane(build, opts(wide));
  const base = printed({ key: build(undefined, 1), fontScale: 1 }, wide);
  const got = printed(w, wide);
  assert.ok(w.fontScale > 1 && got.text > base.text * 1.2, `text ${base.text} -> ${got.text}`);
  assert.ok(got.diagram >= base.diagram * 0.75);
  // Without a pane: the unscaled call, as on every ordinary slide.
  assert.equal(fitKeyToPane(build, opts(null)).fontScale, 1);
});

test('a radar in a pane lays out for the pane: its rim labels count in the fit', () => {
  const e = engine();
  const series = (name, v) => `- ${name}\n${['Coverage', 'Integration', 'Cost', 'Support', 'Speed'].map((ax, i) => `  - ${ax} \`${v[i]}\``).join('\n')}`;
  const radar = `${series('Build', [6, 7, 9, 4, 5])}\n${series('Buy', [8, 5, 3, 7, 6])}`;
  const svgOf = (html) => (html.match(/<svg class="radar-svg[^"]*"[^>]*>/) || [])[0];
  const slide = svgOf(e.render(`<!-- @meta{layout=radar} -->\n\n## T\n\n${radar}\n`).html);
  const pane = svgOf(e.render(`## T\n\n<!-- @meta{pane=radar} -->\n\n${radar}\n\n<!-- @meta{pane=list} -->\n\n- x\n`).html);
  assert.ok(slide && pane, 'no radar svg');
  // The slide keeps its own drawing; the pane gets one sized for its box, with the type scale
  // the stylesheet multiplies into the rim labels (radar.transform.js composeFigure).
  assert.doesNotMatch(slide, /--radar-type-scale/);
  assert.match(pane, /--radar-type-scale:[\d.]+/);
  assert.notEqual(pane.match(/viewBox="[^"]+"/)[0], slide.match(/viewBox="[^"]+"/)[0]);
});

test('a keyed chart with labels in its diagram is scored by the smaller text, capped at the slide', () => {
  const { fitKeyToPane, FS_OF_HEIGHT } = require('../../../lib/plugins/chart-family/shared/svg-legend');
  // A 300-unit diagram whose own labels are 11 units at scale 1, growing with the key's type.
  const build = (_o, m) => ({ viewW: 300 + 200 * m, viewH: 300 + 30 * m });
  const pv = { w: 400, h: 60 };
  const opts = { orientation: undefined, paneView: pv, diagramHeight: 300, orientations: [undefined] };
  const s = (m) => Math.min(pv.w / (300 + 200 * m), pv.h / (300 + 30 * m));
  // Key alone: the key's own text (13.5 units) is scored, and a wide short pane grows it.
  const keyOnly = fitKeyToPane(build, opts);
  // With the diagram's labels counted and a ceiling, the labels land at the ceiling and stop.
  const ceiling = 11 * s(1) * 1.2;
  const both = fitKeyToPane(build, { ...opts, labelText: 11, ceiling });
  const printedLabel = 11 * both.fontScale * s(both.fontScale);
  assert.ok(printedLabel >= ceiling * 0.95 && printedLabel <= ceiling * 1.06, `label ${printedLabel} vs ${ceiling}`);
  assert.ok(both.fontScale < keyOnly.fontScale, `${both.fontScale} vs ${keyOnly.fontScale}`);
  assert.ok(FS_OF_HEIGHT * 300 > 11, 'the key is the larger text, so the labels decide');
});

test('`cards:` reaches a pane — deck-wide and per slide — as it reaches a slide', () => {
  const e = engine();
  const cards = '- Alpha\n  - One line.\n- Beta\n  - One line.';
  const paneOf = (md) => (md.match(/<lat-pane class="cards-grid[^"]*"[^>]*>/) || [''])[0];
  const slideOf = (md) => (md.match(/<section[^>]*class="cards-grid[^"]*"[^>]*>/) || [''])[0];
  for (const v of ['top', 'middle', 'bottom', 'fill', 'spread']) {
    const deck = e.render(`---\nalign: ${v}\n---\n\n## T\n\n<!-- @meta{pane=cards-grid} -->\n\n${cards}\n\n<!-- @meta{pane=content} -->\n\nx\n`).html;
    assert.match(paneOf(deck), new RegExp(`data-align="${v}"`), `deck align: ${v}`);
    const spot = e.render(`## T\n\n<!-- @meta{class=align-${v}} -->\n\n<!-- @meta{pane=cards-grid} -->\n\n${cards}\n\n<!-- @meta{pane=content} -->\n\nx\n`).html;
    assert.match(paneOf(spot), new RegExp(`data-align="${v}"`), `@meta{class=align-${v}}`);
  }
  // Nothing set: the pane takes the component's own default, the value a slide of it gets.
  const slide = e.render(`<!-- @meta{class=cards-grid} -->\n\n## T\n\n${cards}\n`).html;
  const pane = e.render(`## T\n\n<!-- @meta{pane=cards-grid} -->\n\n${cards}\n\n<!-- @meta{pane=content} -->\n\nx\n`).html;
  assert.equal(paneOf(pane).match(/data-align="(\w+)"/)[1], slideOf(slide).match(/data-align="(\w+)"/)[1]);
  // The tokens a pane needs are in the sheet, keyed on the pane.
  assert.match(e.render(`## T\n\n<!-- @meta{pane=cards-grid} -->\n\n${cards}\n\n<!-- @meta{pane=content} -->\n\nx\n`).css, /lat-pane\[data-align="top"\]\s*\{\s*--align-v:\s*flex-start/);
});

test('a pane\'s chart canvas has the shape Chromium lays the pane out at', () => {
  const e = engine();
  const bars = '- A `4`\n- B `7`\n- C `3`';
  const vb = (html) => (html.match(/class="cart-svg[^"]*"[^>]*viewBox="0 0 ([\d.]+) ([\d.]+)"|viewBox="0 0 ([\d.]+) ([\d.]+)"[^>]*class="cart-svg/) || []).filter(Boolean).slice(1).map(Number);
  // Measured in Chromium on the engine sheet: the second pane's box with a one-line title
  // (lib/engine/index.js STAGE_BANDS), width / height. The bar canvas must match within 3%.
  // (A 16:9 stack is left out: its band is flatter than the 140x72 minimum canvas.)
  // Only the `wide` family lays panes out: square, portrait, story and mobile split them into
  // slides (installPaneSplit). hd and 4K measured the same box; the 30/70 pane is the measured
  // box less the measured 64px gutter, at its share.
  const measured = {
    'hd 50/50': 544 / 439, '4K 50/50': 1632 / 1318, 'hd 30/70': (1152 - 64) * 0.7 / 439,
  };
  for (const [name, ratio] of Object.entries(measured)) {
    const [size, layout] = name.split(' ');
    const [w, h] = vb(e.render(`---\nsize: ${size}\n---\n\n## A title that is here\n\n<!-- @meta{panes="${layout}"} -->\n<!-- @meta{pane=list} -->\n\n- x\n\n<!-- @meta{pane=bar} -->\n\n${bars}\n`).html);
    assert.ok(w && h, `${name}: no bar canvas`);
    assert.ok(Math.abs(Math.log(w / h / ratio)) < 0.03, `${name}: canvas ${w}x${h} (${(w / h).toFixed(2)}) vs measured ${ratio.toFixed(2)}`);
  }
});

test('a narrow pie pane under full chrome still grows its key (the ladder finds the sizes between)', () => {
  const e = engine();
  const pie = '- Enterprise `46%`\n- Mid-market `31%`\n- SMB `23%`';
  const md = '`Customer mix`\n\n## Enterprise is now nearly half the book.\n\n`piechart 35 · table 65`\n\n'
    + `<!-- @meta{panes=35/65} -->\n<!-- @meta{pane=piechart} -->\n\n${pie}\n\n<!-- @meta{pane=table} -->\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n— ARR as of 30 September.\n`;
  const [w, h] = e.render(md).html.match(/piechart-svg" viewBox="0 0 ([\d.]+) ([\d.]+)"/).slice(1).map(Number);
  // The unscaled key beside the disc is 377x200 and prints its labels at ~3.7 units; the
  // fixed-point steps alone jumped past every size that keeps the disc above its floor and
  // fell back to it. The pick now sets the key below the disc, at a larger size.
  assert.ok(h > 200 && !(w === 377 && h === 200), `pie unit ${w}x${h}`);
});

test('on a square, portrait, story or mobile deck a panes slide splits into one slide per pane', () => {
  const e = engine();
  const deck = (size, extra = '') => `---\nsize: ${size}\n---\n\n${extra}\`Eyebrow\`\n\n## The title.\n\n<!-- speaker note -->\n\n<!-- @meta{panes=40/60} -->\n<!-- @meta{pane=bar} -->\n\n- A \`4\`\n- B \`7\`\n\n<!-- @meta{pane=list} -->\n\n- One\n- Two\n\n> The insight.\n`;
  const sections = (html) => [...html.matchAll(/<section\b[^>]*class="([^"]*)"/g)].map((m) => m[1].split(/\s+/));
  for (const size of ['square', 'portrait', 'story', 'mobile']) {
    const { html } = e.render(deck(size));
    const s = sections(html);
    assert.equal(s.length, 2, `${size}: ${s.length} slides`);
    assert.ok(s[0].includes('bar') && s[1].includes('list'), `${size}: ${JSON.stringify(s)}`);
    assert.doesNotMatch(html, /lat-pane/, `${size}: a pane survived the split`);
    // Both pages carry the masthead; the coda closes the last page only; the speaker note
    // stays with the first page; the markers and the layout comment are gone.
    assert.equal((html.match(/The title\./g) || []).length, 2);
    assert.equal((html.match(/The insight\./g) || []).length, 1);
    assert.ok(html.lastIndexOf('The insight.') > html.lastIndexOf('<section'));
    assert.equal((html.match(/speaker note/g) || []).length, 1);
    assert.doesNotMatch(html, /pane: bar|panes: 40\/60/);
  }
  // A spot `_class` the author wrote rides on every page, beside the pane's component.
  const s = sections(e.render(deck('portrait', '<!-- @meta{class=align-top} -->\n\n')).html);
  assert.ok(s.every((c) => c.includes('align-top')) && s[0].includes('bar') && s[1].includes('list'), JSON.stringify(s));
  // A 16:9 deck (and 4:3 and 4K, all `wide`) keeps the panes.
  for (const size of ['hd', 'standard', '4K']) {
    const { html } = e.render(deck(size));
    assert.equal(sections(html).length, 1, size);
    assert.match(html, /<lat-pane class="bar/, size);
  }
});

test('lint does not budget panes on a deck that splits them', () => {
  const { lintText } = require('../../../lib/authoring/lint');
  const md = (size) => `---\nsize: ${size}\n---\n\n## T\n\n<!-- @meta{panes=stack} -->\n<!-- @meta{pane=kpi} -->\n\n1. 42%\n   - Margin\n\n<!-- @meta{pane=list} -->\n\n${Array.from({ length: 20 }, (_, i) => `- Point ${i}`).join('\n')}\n`;
  const panesRules = (size) => lintText(md(size)).filter((f) => f.rule.startsWith('pane-') && f.rule !== 'pane-syntax').map((f) => f.rule);
  assert.deepEqual(panesRules('portrait'), []);
  // At 16:9 the same slide splits too (a kpi row does not stack, nor fits 50% side by side), and
  // its 20-item list, now a slide of its own, is past a list slide's capacity.
  assert.deepEqual(panesRules('hd'), ['pane-arrange', 'pane-overflow']);
});

test('the source-side slide map splits a panes slide exactly where the engine does', () => {
  const { slideClassSpans } = require('../../../lib/core/slide-class-spans');
  const e = engine();
  const deck = (size, layout = '') => `---\nsize: ${size}\n---\n\n## T\n\n${layout}<!-- @meta{pane=bar} -->\n\n- A \`4\`\n\n<!-- @meta{pane=list} -->\n\n- One\n`;
  const classes = (html) => [...html.matchAll(/<section\b[^>]*class="([^"]*)"/g)].map((m) => m[1].split(/\s+/));
  for (const [size, layout] of [['portrait', ''], ['hd', '<!-- @meta{panes=25/75} -->\n'], ['hd', '']]) {
    const src = deck(size, layout);
    const spans = slideClassSpans(src).spans;
    const rendered = classes(e.render(src).html);
    assert.equal(spans.length, rendered.length, `${size} ${layout}`);
    spans.forEach((sp, i) => {
      for (const c of sp.slideClass.split(/\s+/).filter(Boolean)) assert.ok(rendered[i].includes(c), `${size}: span ${i} '${c}' not on ${rendered[i]}`);
    });
  }
  // Code never sits side by side, and a list needs 60% to stack: at 16:9 this slide splits too,
  // and the source-side map says so.
  const both = '## T\n\n<!-- @meta{pane=code} -->\n\n```js\nconst x = 1;\n```\n\n<!-- @meta{pane=list} -->\n\n- One\n- Two\n';
  assert.equal(classes(e.render(both).html).length, 2);
  assert.deepEqual(slideClassSpans(both).spans.map((sp) => sp.slideClass), ['code', 'list']);
});

test('a split page carries the whole slide\'s spot directives, wherever they were written, and never a component', () => {
  const { slideClassSpans } = require('../../../lib/core/slide-class-spans');
  const e = engine();
  const classes = (html) => [...html.matchAll(/<section\b[^>]*class="([^"]*)"/g)].map((m) => m[1].split(/\s+/));
  const footers = (html) => [...html.matchAll(/<section\b[\s\S]*?<\/section>/g)].map((m) => (m[0].match(/<footer>([^<]*)<\/footer>/) || [])[1]);
  const pair = '<!-- @meta{pane=bar} -->\n\n- A `4`\n- B `7`\n\n<!-- @meta{pane=list} -->\n\n- One\n- Two\n';
  const cases = {
    // A spot `_class` and `_footer` under the LAST pane belong to the slide: both pages take them,
    // and neither replaces a page's component.
    'spot after the markers': [`## T\n\n${pair}\n<!-- @meta{class=dark} -->\n<!-- @meta{footer=FOOTX} -->\n`, [['bar', 'dark'], ['list', 'dark']]],
    // A component class written on the slide never runs on a page: each page is its pane's.
    'component in the spot class': [`<!-- @meta{layout=glossary, class=dark} -->\n\n## T\n\n${pair}`, [['bar', 'dark'], ['list', 'dark']]],
    // A third marker folds into the second page, as the carve folds it into the second pane.
    'three markers': [`## T\n\n${pair}\n<!-- @meta{pane=table} -->\n\n- Three\n`, [['bar'], ['list']]],
  };
  for (const [name, [body, want]] of Object.entries(cases)) {
    const src = `---\nsize: portrait\n---\n\n${body}`;
    const { html } = e.render(src);
    const rendered = classes(html);
    assert.equal(rendered.length, 2, `${name}: ${JSON.stringify(rendered)}`);
    want.forEach((w, i) => {
      for (const c of w) assert.ok(rendered[i].includes(c), `${name}: page ${i} lacks '${c}': ${rendered[i]}`);
    });
    assert.ok(!rendered.flat().includes('glossary') && !rendered.flat().includes('table'), `${name}: ${JSON.stringify(rendered)}`);
    assert.doesNotMatch(html, /Three/.test(body) ? /pane: table/ : /$^/, name);
    if (/Three/.test(body)) assert.match(html.slice(html.lastIndexOf('<section')), /Three/, `${name}: the third pane's content left the last page`);
    if (/FOOTX/.test(body)) assert.deepEqual(footers(html), ['FOOTX', 'FOOTX'], name);
    assert.deepEqual(slideClassSpans(src).spans.map((sp) => sp.slideClass.split(/\s+/)), want, `${name}: the source-side map`);
  }
});

// ── Author and package CSS reach a pane (the pane-follow-ups PR) ─────────────────────────────
// A component this repo does not ship — an installed package, a Studio saved component — is a
// component when a pane IS one. Without it, `section.<pkg> li` styled a <pkg> slide and silently
// skipped a <pkg> pane.
const paneCss = require('../../../lib/core/pane-css.js');
const { scanWork } = require('../../helpers/work-count');

test('paneComponents reads each real pane\'s component (its first class), not a quoted one', () => {
  const html = '<lat-pane class="my-card form"></lat-pane><lat-pane class="list form"></lat-pane><!-- <lat-pane class="ghost form"> -->';
  assert.deepEqual(paneCss.paneComponents(html), ['list', 'my-card']);
  assert.deepEqual(paneCss.paneComponents('<section>no panes</section>'), []);
});

test('a package component\'s rule is twinned for its pane; a modifier every pane carries is not', () => {
  const classes = ['form', 'my-card'];
  const css = 'section.my-card li { color: red } section.form { padding: 0 } section.other li { a: b }';
  const wide = widenForPanes(css, classes, ['my-card']);
  assert.match(wide, /section\.my-card li, section lat-pane\.my-card li\{/);
  assert.match(wide, /section\.form \{ padding: 0 \}/); // never twinned: `form` is no pane's component
  assert.doesNotMatch(wide, /lat-pane\.other/);
  // Without the pane's component the package rule is left alone — the bug this closes.
  assert.equal(widenForPanes('section.my-card li { a: b }', classes), 'section.my-card li { a: b }');
});

test('widenStyleBlocks widens a document\'s <style> blocks and re-sanitizes what it writes (#22)', () => {
  const doc = '<section><style>section.my-card li { a: b }</style><lat-pane class="my-card form"></lat-pane></section>';
  const out = paneCss.widenStyleBlocks(doc, ['form', 'my-card'], ['my-card']);
  assert.match(out, /<style>section\.my-card li, section lat-pane\.my-card li\{ a: b \}<\/style>/);
  // A block that needs no twin is left byte for byte, and a document with no pane is untouched.
  assert.equal(paneCss.widenStyleBlocks('<style>p{}</style>', ['form'], []), '<style>p{}</style>');
  const plain = '<section><style>section.my-card li{}</style></section>';
  assert.equal(paneCss.widenStyleBlocks(plain, ['my-card'], ['my-card']), plain);
});

test('an installed package component\'s CSS, embedded in the deck, reaches a pane of it', () => {
  const { embedComponentsInMarkdown } = require('../../../lib/layout/bridge.js');
  const deck = embedComponentsInMarkdown(
    '---\ntheme: indaco\n---\n\n## T\n\n<!-- @meta{pane=my-card} -->\n\n- one\n- two\n\n<!-- @meta{pane=list} -->\n\n- x\n',
    [{ name: 'my-card', css: 'section.my-card li { letter-spacing: 1px; }' }],
  );
  const html = render(deck);
  assert.match(html, /<lat-pane class="my-card/);
  assert.match(html, /section\.my-card li, section lat-pane\.my-card li\{/);
});

test('widenStyleBlocks reads only real style elements: a comment or a raw-text element is text', () => {
  const lp = '<lat-pane class="bar form"></lat-pane>';
  // What a comment hides stays hidden: nothing inside it is copied into live markup.
  const hidden = `<!-- <style>section.bar <img src=x onerror=1> --> {color:red}</style> -->${lp}`;
  assert.equal(paneCss.widenStyleBlocks(hidden, ['bar', 'form'], []), hidden);
  const raw = `<textarea><style>section.bar li{}</style></textarea>${lp}`;
  assert.equal(paneCss.widenStyleBlocks(raw, ['bar', 'form'], []), raw);
  // A real block after a comment that merely mentions `<style>` is still widened.
  assert.match(paneCss.widenStyleBlocks(`<!-- a <style> -->x<style>section.bar li{a:b}</style>${lp}`, ['bar', 'form'], []),
    /<style>section\.bar li, section lat-pane\.bar li\{a:b\}<\/style>/);
});

test('widenStyleBlocks is linear: 20k unclosed <style openers do not rescan the document', () => {
  const doc = `<lat-pane class="bar form"></lat-pane>${'a <style>'.repeat(20000)}`;
  // Counted, not timed (HARD RULE #32). The walk searches each character about twice. A walk that goes on after an
  // unclosed `<style>` searches to the end once per opener: 20,000 times per character here.
  const { result, scanned } = scanWork(() => paneCss.widenStyleBlocks(doc, ['bar'], []));
  assert.equal(result, doc);
  assert.ok(scanned <= 4 * doc.length, `${scanned} characters searched on ${doc.length}`);
});

test('a modifier written as a pane\'s component is not a component (its slide rules stay off the pane)', () => {
  assert.deepEqual(paneCss.paneComponents('<lat-pane class="print form"></lat-pane><lat-pane class="finish-halo form"></lat-pane><lat-pane class="my-card form"></lat-pane>'), ['my-card']);
});

test('widenStyleBlocks slices the document it scans: a length-changing lower-case before a <style> costs nothing', () => {
  // `'İ'.toLowerCase()` is two code units; offsets from a lower-cased copy shifted every slice.
  const doc = '<p>İİİİ</p><style>section.list > .cell-stage > ul { a: b }</style><lat-pane class="list form"></lat-pane>';
  assert.match(paneCss.widenStyleBlocks(doc, ['form', 'list'], ['list']), /<p>İİİİ<\/p><style>section\.list > \.cell-stage > ul, section lat-pane\.list > \.cell-stage > ul\{ a: b \}<\/style>/);
});

test('a pane carries no footer Cell or page number of its own — the host slide owns them (#2826 regression)', () => {
  const html = render(`---\npagination: true\n---\n\n${DECK}`);
  const paneHtml = [...html.matchAll(/<lat-pane\b[\s\S]*?<\/lat-pane>/g)].map((m) => m[0]);
  assert.ok(paneHtml.length >= 2, 'the deck renders its panes');
  for (const p of paneHtml) {
    assert.doesNotMatch(p, /cell-footer|lat-pagination/, 'a pane minted its own page number');
  }
  assert.equal(count(html, /class="lat-pagination"/g), 1, 'one page number: the host slide\'s');
});

test('dropFooter cuts the engine\'s footer Cell, not a `cell-footer` an author wrote in a comment', () => {
  const md = `---\npagination: true\n---\n\n## T\n\n<!-- @meta{panes=50/50} -->\n\n<!-- @meta{pane=list} -->\n\n- one <!-- <div class="cell-footer"> -->\n- two\n- three\n\n<!-- @meta{pane=table} -->\n\n| A | B |\n|---|---|\n| 1 | 2 |\n`;
  const html = render(md);
  const list = html.match(/<lat-pane class="list form"[\s\S]*?<\/lat-pane>/)[0];
  assert.match(list, /<li>two<\/li>/);
  assert.match(list, /<li>three<\/li>/);
  assert.doesNotMatch(list, /lat-pagination/);
});

test('the pane spine is a switch: a deck-wide no-spine reaches every pane slide, and with-spine beats it', () => {
  const slide = (cls) => `<!-- @meta{class=${cls}} -->\n\n### Left\n\nOne.\n\n### Right\n\nTwo.\n`;
  const rule = (md) => (render(md).match(/data-rule="(\w+)"/) || [])[1] || 'drawn';
  assert.equal(rule(slide('columns')), 'drawn');
  assert.equal(rule(slide('columns no-spine')), 'none');
  assert.equal(rule(slide('columns no-spine with-spine')), 'drawn', 'with-X beats no-X on one slide');
  assert.equal(rule(`---\nclass: no-spine\n---\n\n${slide('columns')}`), 'none', 'the deck class reaches the slide');
  assert.equal(rule(`---\nclass: no-spine\n---\n\n${slide('columns with-spine')}`), 'drawn', 'the slide brings it back');
});

test('classLayout decides the spine exactly as the switch spine does (it restates switchOn to stay require-free)', () => {
  const { classLayout } = require('../../../lib/core/pane-spec.js');
  const { switchOn } = require('../../../lib/core/switches');
  const cases = [[[], 'columns'], [['no-spine'], 'columns'], [[], 'columns no-spine'], [['no-spine'], 'columns with-spine'],
    [[], 'columns no-spine with-spine'], [['silent'], 'columns'], [[], 'rows silent no-spine']];
  for (const [deck, own] of cases) {
    const off = / no-spine\b|^no-spine/.test(classLayout(own, deck).spec);
    assert.equal(off, !switchOn('spine', [...deck, ...own.split(' ')]), `${deck} + ${own}`);
  }
});

test('a deck-wide no-spine reaches the alias layout too, and the marker\'s own with-spine beats it', () => {
  const alias = (words) => `<!-- @meta{panes="${words}"} -->\n\n<!-- @meta{pane=content} -->\n\nOne.\n\n<!-- @meta{pane=content} -->\n\nTwo.\n`;
  const rule = (md) => (render(md).match(/data-rule="(\w+)"/) || [])[1] || 'drawn';
  assert.equal(rule(alias('40/60')), 'drawn');
  assert.equal(rule(`---\nclass: no-spine\n---\n\n${alias('40/60')}`), 'none');
  assert.equal(rule(`---\nclass: no-spine\n---\n\n${alias('40/60 with-spine')}`), 'drawn');
});

test('the alias marker follows the switch rule too: with-spine beats no-spine in either order', () => {
  const { parseLayout } = require('../../../lib/core/pane-spec.js');
  assert.equal(parseLayout('40/60 with-spine no-spine').rule, true);
  assert.equal(parseLayout('40/60 no-spine with-spine').rule, true);
  assert.equal(parseLayout('40/60 no-spine').rule, false);
});

// ── A reference link in a pane resolves like one anywhere else (followups.d/4136, retired by this fix) ──
// markdown-it gathers a deck's link reference definitions (`[x]: url`) into `env.references` while it parses the whole
// deck. A pane's body is rendered on its own (lib/engine/index.js `renderPane`), and its source holds no definition,
// because markdown-it emits no token for one, so the carve has nothing to copy. The pane's render and its head
// (`paneHeadHtml`) therefore read the deck's definitions. Before that, a pane printed the brackets as text, wherever the
// definition was written: in the same pane, before the panes, or on another slide.
const REF_HREF = 'https://example.com/doc';
// A kept link also carries its real address and the safe new-tab attributes (content-policy.js `linkSafeAttrs`), so the
// count reads the address and the words, whatever attributes follow.
const refLinks = (html, text) => (html.match(new RegExp(`<a href="${REF_HREF.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>${text}</a>`, 'g')) || []).length;
const rawRefs = (html) => (html.match(/\[[^\]<]*\]\[x\]/g) || []).length;
const refDeck = (body, front = '') => `---\ntheme: indaco\n${front}---\n\n${body}\n`;
const REF_PANES = (left) => `<!-- @meta{columns} -->\n\n# Panes\n\n### Left\n\n${left}\n\n### Right\n\nPlain text.`;

test('a reference link renders its href outside a pane and inside one, from a definition anywhere in the deck', () => {
  const placements = {
    'on the pane slide, after the panes': `# Outside\n\nSee [out][x].\n\n---\n\n${REF_PANES('See [in][x].')}\n\n[x]: ${REF_HREF}`,
    'in the same pane': `# Outside\n\nSee [out][x].\n\n---\n\n${REF_PANES(`See [in][x].\n\n[x]: ${REF_HREF}`)}`,
    'on an earlier slide': `# Outside\n\nSee [out][x].\n\n[x]: ${REF_HREF}\n\n---\n\n${REF_PANES('See [in][x].')}`,
    'on a later slide': `# Outside\n\nSee [out][x].\n\n---\n\n${REF_PANES('See [in][x].')}\n\n---\n\n# Notes\n\n[x]: ${REF_HREF}`,
  };
  for (const [where, body] of Object.entries(placements)) {
    const html = render(refDeck(body));
    assert.equal(refLinks(html, 'out'), 1, `outside a pane, definition ${where}`);
    assert.equal(refLinks(html, 'in'), 1, `inside a pane, definition ${where}`);
    assert.equal(rawRefs(html), 0, `no brackets left as text, definition ${where}`);
  }
});

test("a pane's title reads the deck's definitions too, on the wide slide and on a split page", () => {
  const body = `<!-- @meta{columns} -->\n\n# Panes\n\n### Read [the doc][x]\n\nBody [one][x].\n\n### Right\n\nPlain text.\n\n[x]: ${REF_HREF}`;
  for (const front of ['', 'size: portrait\n']) {
    const html = render(refDeck(body, front));
    assert.equal(refLinks(html, 'the doc'), 1, `the pane title links (${front || 'wide'})`);
    assert.equal(refLinks(html, 'one'), 1, `the pane body links (${front || 'wide'})`);
    assert.equal(rawRefs(html), 0);
  }
});

test('the first definition of a label wins inside a pane as it does on a slide', () => {
  // markdown-it keeps the FIRST definition of a label in the deck; a pane's own render must not let a later one win.
  const body = `# One\n\n[x]: ${REF_HREF}\n\nSee [out][x].\n\n---\n\n${REF_PANES('See [in][x].')}\n\n---\n\n# Two\n\n[x]: https://example.com/other`;
  const html = render(refDeck(body));
  assert.equal(refLinks(html, 'out'), 1);
  assert.equal(refLinks(html, 'in'), 1);
  assert.doesNotMatch(html, /example\.com\/other/);
});

test('an undefined label stays text in a pane, as on a slide: nothing is invented', () => {
  const html = render(refDeck(REF_PANES('See [in][nope].')));
  assert.match(html, /See \[in\]\[nope\]\./);
  assert.doesNotMatch(html, /<a href=[^>]*>in<\/a>/);
});
