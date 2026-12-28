// The Studio's single-slide frame asks for the LIVE pane sheet (`liveSheet: 'panes'`): the same
// for every slide of a deck, so a slide swap loads no new stylesheet (lib/engine/themes.js
// `cssFor`). Measured on the production Studio before the change: a median 134 ms a slide
// in Chromium and 304 ms on an iPhone WebKit profile for a pane deck, against 52 ms without panes,
// because each slide's sheet differed. Everyone else keeps the sheet for exactly their panes.
const test = require('node:test');
const assert = require('node:assert/strict');
const { stripCssComments } = require('../../../lib/core/css-comments.js');
const fs = require('node:fs');
const path = require('node:path');
const { createEngine } = require('../../../lib/engine');
const { themeEntries, themePath } = require('../../../lib/palette/files.js');

const ROOT = path.join(__dirname, '../../..');
function engine() {
  const e = createEngine();
  const dir = path.join(ROOT, 'palettes');
  e.addThemes([
    { name: 'feybon', css: fs.readFileSync(path.join(ROOT, 'dist/feybon.css'), 'utf8') },
    ...themeEntries(dir).filter((f) => f.endsWith('.css'))
      .map((f) => ({ name: f.replace(/\.css$/, ''), css: fs.readFileSync(themePath(dir, f), 'utf8') })),
  ]);
  return e;
}

const slide = (a, b) => [
  '---', 'palette: indaco', '---', '',
  '<!-- @meta{layout=columns} -->', '', '## Two panes', '',
  `<!-- @meta{pane=${a}} -->`, '', ...(a === 'table' ? ['| A | B |', '|---|---|', '| 1 | 2 |'] : ['- One `1`', '- Two `2`']), '',
  `<!-- @meta{pane=${b}} -->`, '', ...(b === 'table' ? ['| A | B |', '|---|---|', '| 1 | 2 |'] : ['- One `1`', '- Two `2`']), '',
].join('\n');

const live = { liveSheet: 'panes' };

test('the live sheet is the same for slides whose panes hold different components', () => {
  const e = engine();
  const one = e.render(slide('table', 'list'), 'indaco', live).css;
  const two = e.render(slide('bar', 'list'), 'indaco', live).css;
  assert.equal(one, two, 'the sheet does not depend on which layouts the slide holds');
  assert.ok(one.includes('fey-pane.bar') && one.includes('fey-pane.table'), 'it twins layouts the slide does not use');
});

test('without the option the sheet is for exactly the slide\'s own panes, preview or not', () => {
  const e = engine();
  const exact = e.render(slide('table', 'list'), 'indaco').css;
  const other = e.render(slide('bar', 'list'), 'indaco').css;
  assert.notEqual(exact, other, 'sheets still differ per pane set');
  assert.ok(!exact.includes('fey-pane.bar'), 'no twin for a layout the deck does not use');
  // The Studio's exports render with `preview: true` (lib/playground/index.js), so it must not widen.
  assert.equal(e.render(slide('table', 'list'), 'indaco', { preview: true }).css, exact, 'preview alone leaves the sheet exact');
  assert.ok(e.render(slide('table', 'list'), 'indaco', live).css.length > exact.length, 'the live sheet is the wider one');
});

test('a slide with no pane, in a deck that has them, gets the deck\'s one sheet', () => {
  const e = engine();
  const md = '---\npalette: indaco\n---\n\n## Plain\n\n- one\n- two\n';
  assert.equal(e.render(md, 'indaco', live).css, e.render(slide('table', 'list'), 'indaco', live).css);
});

test('a saved layout the engine does not ship is twinned from the theme that styles it', () => {
  const e = engine();
  e.addThemes([{ name: 'saved', css: "@import 'feybon';\nsection.my-card li { color: red }" }]);
  const card = '<fey-pane class="my-card form">\n\n- a\n\n</fey-pane>\n';
  assert.match(e.render(card, 'saved', live).css, /fey-pane\.my-card/);
  assert.doesNotMatch(e.render('# x\n', 'saved', live).css, /fey-pane\.my-card/, 'only a deck that uses it');
});

test('a deck without panes gets the plain sheet from a live render', () => {
  const e = engine();
  const md = '---\npalette: indaco\n---\n\n## Plain\n\n- one\n- two\n';
  // Without comments: a preview's sheet leaves out the engine's own (test/unit/engine/packed-base.test.js pins which).
  const rules = (opts) => stripCssComments(e.render(md, 'indaco', opts).css).replace(/\n+/g, '\n');
  assert.ok(rules({ liveSheet: 'plain' }) === rules());
});
