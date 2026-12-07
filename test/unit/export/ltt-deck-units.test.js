const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');

// The deck export writes LTT 1.0 (spec/LTT-1.0.md §The file): it names its unit, and every time is a whole
// number in it. A clip's encoder lead arrives as a fraction of a millisecond (narration-encode.mjs measures
// it from samples); it used to be written to a tenth of a millisecond, which the format refuses (#3878).

test('the deck export names its unit and writes a clip lead as a whole number of ms, and the file validates', async () => {
	const { deckLtt } = await import('../../../lib/core/ltt-deck.mjs');
	const { buildTrack, ENGINE_HASH } = await import('@laticent/cadenza');
	const { validateLtt } = await import('@laticent/battuta');
	const text = 'Revenue grew nine percent.';
	const clip = (leadMs) => ({ src: 'a.mp3', clip: `sha256:${'ab'.repeat(32)}`, leadMs });
	const ltt = await deckLtt({
		id: 't',
		slides: [{ text, track: buildTrack(text), clips: [clip(45.94)] }, { text, track: buildTrack(text), clips: [clip(0.3)] }],
		slideCount: 2,
		isSection: () => false,
		beats: { slide: 1400, section: 2200 },
		inputs: { pace: 'moderate' },
		voice: { model: 'm', voice: 'v', speed: 1 },
		engine: ENGINE_HASH,
		sha256Hex: async (s) => createHash('sha256').update(s).digest('hex'),
		now: 0,
	});
	assert.equal(ltt.unit, 'ms');
	assert.deepEqual(ltt.segments[0].audio.clips[0].lead, 46, '45.94 ms rounds to 46');
	assert.equal('lead' in ltt.segments[1].audio.clips[0], false, 'a lead that rounds to 0 is left out, as no lead');
	assert.equal('leadMs' in ltt.segments[0].audio.clips[0], false, 'no pre-1.0 key rides along');
	assert.deepEqual(validateLtt(ltt), []);
});
