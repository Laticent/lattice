/**
 * A slide's title that it does not draw (`title=` in its record) is its accessible name: the engine writes it as the
 * section's aria-label (lib/engine/slides.js), which screen readers announce and the player's article uses as the
 * slide's heading. A pane's `title=` names that pane and never becomes the slide's name (lib/core/meta-internal.mjs
 * `expandInternal`). design/editorial.md §One title per slide, one heading per pane.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { render } = require('../../../lib/engine');

const sectionsOf = async (deck) => {
	const out = await render(`---\npalette: indaco\n---\n\n${deck}`, {});
	const html = typeof out === 'string' ? out : out.html;
	return [...html.matchAll(/<section[^>]*>/g)].map((m) => (m[0].match(/aria-label="([^"]*)"/) || [null, null])[1]);
};

test("a slide's record title becomes its section's aria-label; nothing else does", async () => {
	const labels = await sectionsOf('<!-- @meta{quote, title=Customer voice} -->\n\n> A quote.\n\n— Jane Doe\n\n---\n\n## A drawn title\n\nBody.');
	assert.deepEqual(labels, ['Customer voice', null]);
});

test("a pane's record title names the pane, never the slide", async () => {
	const deck = '<!-- @meta{columns} -->\n\n## Two panes\n\n<!-- @meta{pane=list, title=Pane only} -->\n\n- a\n\n<!-- @meta{pane=list} -->\n\n### B\n\n- b';
	assert.deepEqual(await sectionsOf(deck), [null]);
});

test('a carried record does not carry its title to the slides after it', async () => {
	const labels = await sectionsOf('<!-- @meta{quote, carry, title=Customer voice} -->\n\n> A quote.\n\n---\n\n> Another quote.');
	assert.deepEqual(labels, ['Customer voice', null]);
});

test('the title is escaped like any attribute value', async () => {
	const [label] = await sectionsOf('<!-- @meta{quote, title="Q&A: \\"live\\" <now>"} -->\n\n> A quote.');
	assert.ok(label && !label.includes('<') && !label.includes('"'), label);
});

test("a front-matter title names the deck, never a slide", async () => {
	const out = await render('---\npalette: indaco\ntitle: Board Review Q3\n---\n\n## Revenue grew\n\nBody.\n\n---\n\n<!-- @meta{quote} -->\n\n> A quote.', {});
	const html = typeof out === 'string' ? out : out.html;
	assert.doesNotMatch(html, /aria-label="Board Review Q3"/);
});

test('a slide that draws its title is named by it, not by its record title', async () => {
	const labels = await sectionsOf('<!-- @meta{title=Record only} -->\n\n## Drawn heading\n\nBody.');
	assert.deepEqual(labels, [null]);
});
