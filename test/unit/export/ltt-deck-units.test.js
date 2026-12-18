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

// Each slide's audio layer holds that slide's clips and no other's. This guards the contract the
// 2026-12-12 rewrite of deckLtt must keep; it does not reproduce that day's failure, which only
// WebKit showed: a closure in the per-slide loop stayed bound to slide 1 after the loop awaited,
// and slide 1 collected the clips of slides 14 to 30. Node runs V8, where that never happened, so
// the proof for it is the loaded webkit-phone run of share-narration-rate-limit.spec.ts. The deck
// has the same shape (30 slides of 12 sentences); a missing clip and an extra one are covered too.
test('every slide keeps exactly its own clips, in cue order, across a 30-slide deck', async () => {
	const { deckLtt } = await import('../../../lib/core/ltt-deck.mjs');
	const { buildTrack, ENGINE_HASH } = await import('@laticent/cadenza');
	const { validateLtt } = await import('@laticent/battuta');
	const slides = Array.from({ length: 30 }, (_, s) => {
		const text = Array.from({ length: 12 }, (_, k) => `Point ${k + 1} of slide ${s + 1} holds.`).join(' ');
		const clips = Array.from({ length: 12 }, (_, k) => ({ src: `#lp-audio/${s}/${k}`, clip: `sha256:${'ab'.repeat(32)}` }));
		return { text, track: buildTrack(text), clips };
	});
	slides[4].clips[3] = null; // a sentence with no audio leaves its cue silent
	slides[7].clips.push({ src: '#lp-audio/7/12', clip: `sha256:${'ab'.repeat(32)}` }); // one past the last cue is dropped
	const ltt = await deckLtt({
		id: 't',
		slides,
		slideCount: 30,
		isSection: () => false,
		beats: { slide: 1400, section: 2200 },
		inputs: { pace: 'moderate' },
		voice: { model: 'm', voice: 'v', speed: 1 },
		engine: ENGINE_HASH,
		sha256Hex: async (s) => createHash('sha256').update(s).digest('hex'),
	});
	ltt.segments.forEach((seg, s) => {
		assert.equal(seg.track.cues.length, 12, `slide ${s + 1} has its 12 sentences`);
		const want = Array.from({ length: 12 }, (_, k) => k).filter((k) => !(s === 4 && k === 3));
		assert.deepEqual(seg.audio.clips.map((c) => c.cue), want, `slide ${s + 1}'s clips run in cue order`);
		assert.deepEqual(seg.audio.clips.map((c) => c.src), want.map((k) => `#lp-audio/${s}/${k}`), `slide ${s + 1} holds only its own clips`);
	});
	assert.deepEqual(validateLtt(ltt), []);
});
