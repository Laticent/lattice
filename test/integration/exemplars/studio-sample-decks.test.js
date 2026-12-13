/**
 * The Studio's sample decks render with no clipped slide (#3876).
 *
 * The Studio ships four decks a newcomer opens before writing a word (docs/src/components/studio/decks.ts):
 * the welcome deck, "Q3 Board Review", "FY27 Product Strategy" and "Your first deck, in the Studio.". They
 * showcase the engine, so a clipped slide in one is the product failing in front of its first audience.
 * One did: the Q3 Board kpi slide
 * asked for four metrics, an eyebrow and two pills a row, and the export cut its fourth metric off.
 *
 * The overflow corpus sweep (tools/check-overflow-corpus.js) cannot see these decks: they live in a TS
 * module, not a .md file, and the sweep is on-demand rather than a gate. This test is the gate. It loads
 * the module the way the Studio does (bundled, here by esbuild), writes each deck's source, and reads the
 * clipped pages with the sweep's own oracle (`probe`), so the two can never disagree about what "clipped"
 * means. Every deck must report none.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '../../..');

async function sampleDecks() {
	const esbuild = require('esbuild');
	const out = await esbuild.build({
		entryPoints: [path.join(ROOT, 'docs/src/components/studio/decks.ts')],
		bundle: true,
		format: 'esm',
		platform: 'neutral',
		write: false,
		tsconfigRaw: '{}',
	});
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-decks-'));
	const file = path.join(dir, 'decks.mjs');
	fs.writeFileSync(file, out.outputFiles[0].text);
	try {
		return await import(file);
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
}

test('every sample deck the Studio ships renders with no clipped slide', async () => {
	const { DECKS, deckSource } = await sampleDecks();
	assert.ok(DECKS.length >= 3, 'the sample decks are there to render');
	const { probe, WORK } = require('../../../tools/check-overflow-corpus.js');
	// The probe takes a path relative to the repo root, as the corpus does.
	const dir = path.join(ROOT, '.scratch', `studio-sample-decks-${process.pid}`);
	fs.mkdirSync(dir, { recursive: true });
	try {
		// A positive control first: a deck that clips on purpose must come back with its pages, so a change
		// to the emulator's OVERFLOW wording cannot turn this test into one that passes on nothing.
		const control = await probe('examples/overflow-fix-me.md');
		assert.ok(control.pages?.length > 0, `the overflow oracle read no clipped page from examples/overflow-fix-me.md: ${JSON.stringify(control)}`);
		for (const deck of DECKS) {
			const rel = path.relative(ROOT, path.join(dir, `${deck.id}.md`));
			fs.writeFileSync(path.join(ROOT, rel), deckSource(deck));
			const { pages, error } = await probe(rel);
			assert.equal(error, undefined, `${deck.title}: the render failed: ${error}`);
			assert.deepEqual(pages, [], `${deck.title} clips page(s) ${pages.join(', ')} — a sample deck must fit (lib/components/<bucket>/<name>/<name>.docs.md has each layout's budget)`);
		}
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
		fs.rmSync(WORK, { recursive: true, force: true });
	}
});
