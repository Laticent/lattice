/**
 * Unit: the VS Code preview harness gives a probe deck the kit's own closing tags, stylesheet link first.
 *
 * Since the theme stubs (engineering/decisions/2026-11-10-marp-vscode-theme-stubs.md) the palette arrives through the
 * deck's `<link rel="stylesheet" href="lattice-vscode-min.css">`. The harness appended only the three script tags, so
 * every probe deck previewed unthemed (empty tokens, gray Mermaid) while the click probe still passed. `kitTags` now
 * reads the tags off the kit's Sample-Deck.md and refuses a sample that lost the link or the runtime.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');

const SAMPLE = [
	'# Sample',
	'',
	'<!-- markdownlint-disable MD033 -->',
	'<link rel="stylesheet" href="lattice-vscode-min.css">',
	'<script src="mermaid-v11-min.js"></script>',
	'<script src="lattice-dagre-min.js"></script>',
	'<script src="lattice-runtime-min.js"></script>',
].join('\n');

test('the tags carry the stylesheet link, then the scripts, in the sample order', async () => {
	const { kitTags } = await import('../../../tools/vscode-preview-probe.mjs');
	assert.equal(
		kitTags(SAMPLE),
		'<link rel="stylesheet" href="lattice-vscode-min.css">\n<script src="mermaid-v11-min.js"></script>\n<script src="lattice-dagre-min.js"></script>\n<script src="lattice-runtime-min.js"></script>',
	);
});

test('the failing arm: a sample without the stylesheet link is refused, not previewed unthemed', async () => {
	const { kitTags } = await import('../../../tools/vscode-preview-probe.mjs');
	assert.throws(() => kitTags(SAMPLE.replace(/<link[^\n]*\n/, '')), /stylesheet link/);
});
