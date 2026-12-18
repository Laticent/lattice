/**
 * The player REBUILDS the engine's texture defs from the shared kernel instead of passing them through the
 * slide-HTML guard (engineering/decisions/2026-12-12-a11y-dark-side.md). The guard drops a `<style>`, and a
 * scheme-aware set keeps its dark arm in one: before the rebuild, onyx, concrete and the a11y palettes kept
 * light texture chips under the player's dark toggle. Rebuilding ships no input markup (HARD RULE #22): set
 * names are kept only if the kernel knows them. Any other body-level SVG keeps the guard.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildPlayerHtml } = require('../../../lib/export/html-player.js');

const doc = (defs) => `<!doctype html><html><head><meta charset="utf-8"><title>T</title><style>section{color:red}</style></head>
<body>${defs}<section data-lattice-slide="1" id="1"><h1>One</h1></section></body></html>`;

const engineDefs = '<svg width="0" height="0" aria-hidden="true" style="position:absolute" class="latt-a11y-defs" '
	+ 'data-latt-tex-sets="latt-a11y-dual-tex latt-evil-tex"><defs>'
	+ '<style>.planted{fill:red}</style><pattern id="latt-evil-tex-1"><rect width="8" height="8" fill="red"/></pattern>'
	+ '</defs></svg>';

test('texture defs are rebuilt with their scheme-aware <style>, from known set names only', async () => {
	const { html } = await buildPlayerHtml({ docHtml: doc(engineDefs), source: '# One\n', now: 0 });
	assert.match(html, /\.latt-a11y-dual-tex-r1\{fill:light-dark\(#e8e8e8,#2e2e2e\)\}/, 'the dark arm survives');
	assert.match(html, /<pattern id="latt-a11y-dual-tex-12"/);
	assert.match(html, /data-latt-tex-sets="latt-a11y-dual-tex"/, 'an unknown set name is dropped');
	assert.doesNotMatch(html, /latt-evil-tex|\.planted/, 'nothing from the input defs ships');
});

test('any other body-level SVG still goes through the slide-HTML guard', async () => {
	const other = '<svg class="author-art"><script>alert(1)</script><circle r="4"/></svg>';
	const { html } = await buildPlayerHtml({ docHtml: doc(other), source: '# One\n', now: 0 });
	assert.match(html, /class="author-art"/);
	assert.doesNotMatch(html, /alert\(1\)/);
});
