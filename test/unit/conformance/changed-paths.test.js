const test = require('node:test');
const assert = require('node:assert/strict');
const { classifyPath, NON_RENDER, matrixScope } = require('../../../lib/conformance/changed-paths');
const { selectGalleries } = require('../../../tools/player-contrast-select');

test('classifyPath: one answer for a component file, a theme, prose, a shared sheet and the rest', () => {
	assert.deepEqual(classifyPath('lib/components/inventory/actors/actors.styles.css'), { kind: 'component', name: 'actors' });
	assert.deepEqual(classifyPath('lib/components/inventory/actors/actors.gallery.md'), { kind: 'component', name: 'actors' });
	assert.deepEqual(classifyPath('lib/components/actors/actors.manifest.json'), { kind: 'component', name: 'actors' }, 'flat layout');
	assert.deepEqual(classifyPath('palettes/indaco/indaco.css'), { kind: 'theme', name: 'indaco' });
	assert.deepEqual(classifyPath('lib/components/inventory/actors/actors.docs.md'), { kind: 'non-render' }, 'prose cannot change a render');
	assert.deepEqual(classifyPath('engineering/decisions/x.md'), { kind: 'non-render' });
	assert.deepEqual(classifyPath('lib/plugins/chart-family/chart-family.styles.generated.css'), { kind: 'other' }, 'a shared folder is nobody\'s component');
	assert.deepEqual(classifyPath('lib/core/resolve-align.js'), { kind: 'other' });
});

test('the selector and the render tier read the same classification', () => {
	const galleries = [{ file: 'lib/components/inventory/actors/actors.gallery.md', dir: 'lib/components/inventory/actors/', theme: 'indaco' }];
	assert.deepEqual(selectGalleries(['lib/components/inventory/actors/actors.styles.css'], galleries).files, [galleries[0].file]);
	assert.equal(selectGalleries(['lib/core/resolve-align.js'], galleries).files.length, 1, 'an unclassified path selects every gallery');
	assert.ok(NON_RENDER.length > 0);
});

test('matrixScope: how deep the after-merge matrix runs (check-the-seam §6 C3)', () => {
	const refs = ['indaco', 'a11y-base'];
	assert.deepEqual(matrixScope([], refs), { scope: 'none', components: [] }, 'an empty diff runs nothing');
	assert.deepEqual(matrixScope(['engineering/decisions/x.md', 'docs/src/a.ts', ''], refs), { scope: 'none', components: [] }, 'prose and the site run nothing');
	assert.deepEqual(matrixScope(['palettes/onyx/onyx.css'], refs), { scope: 'none', components: [] }, 'the matrix never renders another theme');
	assert.deepEqual(
		matrixScope(['lib/components/inventory/actors/actors.styles.css', 'lib/plugins/chart-family/kinds/journey/journey.styles.css', 'lib/components/inventory/actors/actors.docs.md'], refs),
		{ scope: 'local', components: ['actors', 'journey'] },
		'component folders run those components, sorted; their prose is ignored',
	);
	for (const p of ['lib/core/resolve-align.js', 'lattice.js', 'tools/build-css.js', 'palettes/indaco/indaco.css', 'palettes/a11y-base/a11y-base.css',
		'tools/conformance-render.js', 'tools/lib/matrix-settings.js', 'tools/lib/modifier-probe.js', 'test/conformance/matrix-pages.json',
		'tools/check-venue-conformance.js', 'docs/src/lib/ordito/src/close.ts']) {
		assert.deepEqual(matrixScope([p], refs), { scope: 'shared', components: [] }, p);
	}
	assert.deepEqual(matrixScope(['lib/components/inventory/actors/actors.styles.css', 'lib/core/resolve-align.js'], refs), { scope: 'shared', components: [] }, 'shared wins over local');
	assert.deepEqual(matrixScope(['test/unit/x.test.js', 'tools/check-seam.js', 'docs/src/pages/index.astro'], refs), { scope: 'none', components: [] }, 'a test, another check script or the site renders nothing');
	for (const p of ['test/conformance/matrix-pages.json', 'tools/check-venue-conformance.js']) {
		assert.notEqual(classifyPath(p).kind, 'other', `${p}: classifyPath alone would not call it shared, so this rule is what makes it shared`);
	}
});

test('matrix-scope: a local diff keeps only catalog components; none left means none', () => {
	const { scopeFor } = require('../../../tools/matrix-scope');
	const known = new Set(['actors']);
	assert.deepEqual(scopeFor(['lib/components/inventory/actors/actors.styles.css', 'lib/components/inventory/gone/gone.styles.css'], known), { scope: 'local', components: ['actors'] });
	assert.deepEqual(scopeFor(['lib/components/inventory/gone/gone.styles.css'], known), { scope: 'none', components: [] }, 'a deleted component has no cell');
	assert.deepEqual(scopeFor(['tools/matrix-scope.js'], known), { scope: 'shared', components: [] }, 'the scope CLI is the matrix\'s own file');
});

test('docs/src/lib is render: the engine imports its workspace libraries, so every gallery is reselected', () => {
	assert.deepEqual(classifyPath('docs/src/lib/ordito/src/close.ts'), { kind: 'other' });
	assert.deepEqual(classifyPath('docs/src/pages/index.astro'), { kind: 'non-render' }, 'the rest of the site still renders nothing');
	const galleries = [{ file: 'lib/components/inventory/actors/actors.gallery.md', dir: 'lib/components/inventory/actors/', theme: 'indaco' }];
	assert.equal(selectGalleries(['docs/src/lib/ordito/src/close.ts'], galleries).files.length, 1, 'the player-contrast selector reopens every gallery');
});
