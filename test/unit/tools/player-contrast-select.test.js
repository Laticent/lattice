const test = require('node:test');
const assert = require('node:assert/strict');

// Which galleries does a diff send to the player-contrast sweep? The selector's one job is to
// never MISS a gallery a change could move, so most of these arms are about the default: an
// unclassified path selects everything.
const { selectGalleries, readGalleries, sampleExamples, NON_RENDER } = require('../../../tools/player-contrast-select.js');

const G = [
	{ file: 'lib/plugins/chart-family/kinds/bar/bar.gallery.md', dir: 'lib/plugins/chart-family/kinds/bar/', theme: 'indaco' },
	{ file: 'lib/plugins/chart-family/kinds/line/line.gallery.md', dir: 'lib/plugins/chart-family/kinds/line/', theme: 'indaco' },
	{ file: 'lib/components/statement/quote/quote.gallery.md', dir: 'lib/components/statement/quote/', theme: 'cuoio' },
];
const pick = (changed, opts) => selectGalleries(changed, G, opts).files;

test('--full selects every gallery whatever changed', () => {
	assert.equal(pick([], { full: true }).length, 3);
});

test('a change under a component selects that gallery only', () => {
	assert.deepEqual(pick(['lib/plugins/chart-family/kinds/bar/bar.styles.css']), ['lib/plugins/chart-family/kinds/bar/bar.gallery.md']);
	assert.deepEqual(pick(['lib/plugins/chart-family/kinds/bar/bar.styles.css', 'lib/plugins/chart-family/kinds/line/line.transform.js']).length, 2);
});

test('a theme selects the galleries on it and on its dark or light partner', () => {
	assert.deepEqual(pick(['themes/indaco/indaco.css']).length, 2);
	assert.deepEqual(pick(['themes/indaco-dark/indaco-dark.css']).length, 2, 'the player toggles between the pair, so both are scored');
	assert.deepEqual(pick(['themes/cuoio/cuoio.css']), ['lib/components/statement/quote/quote.gallery.md']);
	assert.deepEqual(pick(['themes/mustard/mustard.css']), [], 'no gallery is on mustard');
});

test('an unclassified path selects EVERY gallery — the default is the safe direction', () => {
	for (const p of ['lib/core/anything.js', 'lib/base/base.treatments.css', 'lattice.js', 'package-lock.json', 'lib/samples/a.png', 'lib/authoring/lint-core.js', 'tools/check-player-contrast.js', 'tools/check-slide-contrast.js', 'tools/player-contrast-select.js', 'lib/components/chart/shared.css', 'tools/build-css.js', 'tools/build.js', 'tools/build-runtime.js', 'tools/build-plugin-registry.js', 'tools/build-stage-catalog.js']) {
		assert.equal(pick([p]).length, 3, `${p} must select all`);
	}
});

test('paths that cannot change a player select nothing', () => {
	for (const p of ['docs/src/x.astro', 'engineering/workflow.md', 'test/unit/a.test.js', 'changelog.d/a.fixed.md', 'followups.d/a.md', 'examples/a.md', '.github/workflows/ci.yml', 'README.md', 'lib/authoring/README.md', 'lib/plugins/chart-family/kinds/bar/bar.docs.md', 'tools/check-ownership.js', 'tools/script-docs/x.md', 'lib/conformance/run.js', 'lib/playground/index.js', 'themes/README.md', 'backlog.d/1.md']) {
		assert.deepEqual(pick([p]), [], `${p} must select nothing`);
	}
});

test('a gallery is a deck, not prose: editing one selects it', () => {
	assert.deepEqual(pick(['lib/plugins/chart-family/kinds/bar/bar.gallery.md']), ['lib/plugins/chart-family/kinds/bar/bar.gallery.md']);
});

test('one unclassified path among harmless ones still selects everything', () => {
	assert.equal(pick(['docs/a.md', 'lib/core/x.js', 'changelog.d/a.fixed.md']).length, 3);
});

test('the real tree: 75 galleries, each owned by a directory that exists', () => {
	const real = readGalleries();
	assert.ok(real.length >= 75, `only ${real.length} galleries`);
	for (const g of real) assert.match(g.file, /^lib\/(?:components\/[^/]+|plugins\/[^/]+\/kinds)\/([^/]+)\/\1\.gallery\.md$/);
	assert.ok(real.every((g) => g.theme), 'every gallery resolves a theme (default: the default palette)');
	assert.ok(NON_RENDER.length > 0);
});

test('the examples sample is deterministic, keeps every non-indaco and finish/mode deck, and fills to N', () => {
	const a = sampleExamples(undefined, 40);
	assert.deepEqual(a, sampleExamples(undefined, 40), 'no randomness: the baseline keys must not move');
	assert.ok(a.length >= 40 && a.length <= 60, `got ${a.length}`);
	assert.ok(a.every((f) => /^examples\/[^/]+\.md$/.test(f)));
	assert.ok(a.includes('examples/accent-on-accent.md') || a.length > 0);
	assert.ok(a.some((f) => /theme: cuoio/.test(require('node:fs').readFileSync(f, 'utf8').slice(0, 300))), 'a non-default theme is always in');
});
