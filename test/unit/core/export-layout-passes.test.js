/**
 * Unit: the layout passes an export bakes are one ordered list for both hosts (lib/core/export-layout-passes.js).
 *
 * The CLI baked the card-tag equalizer, the split cover's lift and the split run's placement into its export page; the
 * Studio's Webpage export ran only the equalizer, so a split page's `--run-offset` reached the CLI's file and not the
 * Studio's (docs/e2e/player-host-parity.spec.ts, the `auto-split` and `cover-paginate` corpus decks).
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { EXPORT_LAYOUT_PASSES, runExportLayoutPasses, EXPORT_LAYOUT_PASSES_SRC } = require('../../../lib/core/export-layout-passes.js');
const { equalizeCardTags } = require('../../../lib/core/card-tag-equalize.js');
const { liftCoverText } = require('../../../lib/core/cover-lift.js');
const { settleRunPlacement } = require('../../../lib/core/run-placement.js');

const ROOT = path.join(__dirname, '..', '..', '..');

test('the list is the three passes, in the order the CLI ran them', () => {
	assert.deepEqual(EXPORT_LAYOUT_PASSES, [equalizeCardTags, liftCoverText, settleRunPlacement]);
});

test('the injectable source carries every pass, in order', () => {
	const at = EXPORT_LAYOUT_PASSES.map((pass) => EXPORT_LAYOUT_PASSES_SRC.indexOf(pass.toString()));
	assert.ok(at.every((i) => i >= 0), 'each pass is in the source');
	assert.deepEqual([...at].sort((a, b) => a - b), at, 'in list order');
	assert.equal(typeof new Function('document', `return ${EXPORT_LAYOUT_PASSES_SRC}`), 'function');
});

test('runExportLayoutPasses runs every pass on a document with no slides and writes nothing', () => {
	const doc = { querySelectorAll: () => [], querySelector: () => null, defaultView: null };
	assert.equal(runExportLayoutPasses(doc), 0);
});

test('both hosts take the list, not a hand-picked pass (the failing arm: the Studio ran the equalizer alone)', () => {
	const cli = fs.readFileSync(path.join(ROOT, 'lattice.js'), 'utf8');
	const studio = fs.readFileSync(path.join(ROOT, 'docs/src/components/studio/export/deck-export.js'), 'utf8');
	assert.match(cli, /EXPORT_LAYOUT_PASSES_SRC/);
	assert.doesNotMatch(cli, /\$\{LIFT_COVER_TEXT_SRC\}|\$\{SETTLE_RUN_PLACEMENT_SRC\}/);
	assert.match(studio, /if \(playerBake\) runExportLayoutPasses\(doc\);/);
	assert.doesNotMatch(studio, /if \(playerBake\) equalizeCardTags\(doc\);/);
});
