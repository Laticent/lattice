/**
 * Unit: a reference-style link (`[text][x]`) inside a pane resolves as it does anywhere else on a slide
 * (followups.d/4136, retired by this fix).
 *
 * markdown-it gathers a deck's link reference definitions (`[x]: url`) into `env.references` while it parses the whole
 * deck. A pane's body is rendered on its own (lib/engine/index.js `renderPane`), and its source holds no definition,
 * because markdown-it emits no token for one, so the carve has nothing to copy. The pane's render and its head
 * (lib/core/panes.js `paneHeadHtml`) therefore read the deck's definitions. Before that, a pane printed the brackets
 * as text, wherever the definition was written: in the same pane, before the panes, or on another slide.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { themeEntries, themePath } = require('../../../lib/theme/files.js');
const { createEngine } = require('../../../lib/engine');

const ROOT = path.join(__dirname, '../../..');

function engine() {
  const e = createEngine();
  const dir = path.join(ROOT, 'themes');
  e.addThemes([
    { name: 'lattice', css: fs.readFileSync(path.join(ROOT, 'dist/lattice.css'), 'utf8') },
    ...themeEntries(dir)
      .filter((f) => f.endsWith('.css'))
      .map((f) => ({ name: f.replace(/\.css$/, ''), css: fs.readFileSync(themePath(dir, f), 'utf8') })),
  ]);
  return e;
}
const render = (md) => engine().render(md).html;
const HREF = 'https://example.com/doc';
const links = (html, text) => (html.match(new RegExp(`<a href="${HREF.replace(/\./g, '\\.')}">${text}</a>`, 'g')) || []).length;
const raw = (html) => (html.match(/\[[^\]<]*\]\[x\]/g) || []).length;
const deck = (body, front = '') => `---\ntheme: indaco\n${front}---\n\n${body}\n`;
const PANES = (left) => `<!-- @meta{columns} -->\n\n# Panes\n\n### Left\n\n${left}\n\n### Right\n\nPlain text.`;

test('a reference link renders its href outside a pane and inside one, from a definition anywhere in the deck', () => {
  const placements = {
    'on the pane slide, after the panes': `# Outside\n\nSee [out][x].\n\n---\n\n${PANES('See [in][x].')}\n\n[x]: ${HREF}`,
    'in the same pane': `# Outside\n\nSee [out][x].\n\n---\n\n${PANES(`See [in][x].\n\n[x]: ${HREF}`)}`,
    'on an earlier slide': `# Outside\n\nSee [out][x].\n\n[x]: ${HREF}\n\n---\n\n${PANES('See [in][x].')}`,
    'on a later slide': `# Outside\n\nSee [out][x].\n\n---\n\n${PANES('See [in][x].')}\n\n---\n\n# Notes\n\n[x]: ${HREF}`,
  };
  for (const [where, body] of Object.entries(placements)) {
    const html = render(deck(body));
    assert.equal(links(html, 'out'), 1, `outside a pane, definition ${where}`);
    assert.equal(links(html, 'in'), 1, `inside a pane, definition ${where}`);
    assert.equal(raw(html), 0, `no brackets left as text, definition ${where}`);
  }
});

test("a pane's title reads the deck's definitions too, on the wide slide and on a split page", () => {
  const body = `<!-- @meta{columns} -->\n\n# Panes\n\n### Read [the doc][x]\n\nBody [one][x].\n\n### Right\n\nPlain text.\n\n[x]: ${HREF}`;
  for (const front of ['', 'size: portrait\n']) {
    const html = render(deck(body, front));
    assert.equal(links(html, 'the doc'), 1, `the pane title links (${front || 'wide'})`);
    assert.equal(links(html, 'one'), 1, `the pane body links (${front || 'wide'})`);
    assert.equal(raw(html), 0);
  }
});

test('the first definition of a label wins inside a pane as it does on a slide', () => {
  // markdown-it keeps the FIRST definition of a label in the deck; a pane's own render must not let a later one win.
  const body = `# One\n\n[x]: ${HREF}\n\nSee [out][x].\n\n---\n\n${PANES('See [in][x].')}\n\n---\n\n# Two\n\n[x]: https://example.com/other`;
  const html = render(deck(body));
  assert.equal(links(html, 'out'), 1);
  assert.equal(links(html, 'in'), 1);
  assert.doesNotMatch(html, /example\.com\/other/);
});

test('an undefined label stays text in a pane, as on a slide: nothing is invented', () => {
  const html = render(deck(PANES('See [in][nope].')));
  assert.match(html, /See \[in\]\[nope\]\./);
  assert.doesNotMatch(html, /<a href=[^>]*>in<\/a>/);
});
