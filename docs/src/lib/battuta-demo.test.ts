import { describe, expect, it } from 'vitest';
import { deckFtt } from '../../../lib/core/ftt-deck.mjs';
import { pack, positionAt, timeline, unpack, validateFtt } from './battuta/index';
import { BREAKS, buildDeck, clock, DECK_PACES, momentAt, SAMPLE_SLIDES, sizes, validateWith } from './battuta-demo';
import { buildTrack, ENGINE_HASH, PACE_PRESETS } from './cadenza/index';

describe('the FTT demo model', () => {
	it('writes the same file as Feybon\'s deck export (lib/core/ftt-deck.mjs) for the same narration', async () => {
		// The page says the file it shows is the one Feybon's export would write. Hold it to that: the
		// same slides, pace and engine through deckFtt must give back the demo's file, tails and hashes too.
		const hex = async (t: string) =>
			[...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, '0')).join('');
		const slides = [...SAMPLE_SLIDES, '   ', 'Close on the ask!'];
		for (const deckPace of DECK_PACES) {
			const beats = PACE_PRESETS[deckPace];
			const exported = await deckFtt({
				id: 'board.md',
				slides: slides.map((t) => ({ text: t.trim(), track: buildTrack(t.trim(), { pace: 'moderate' }) })),
				slideCount: slides.length,
				isSection: () => false,
				beats: { slide: beats.slide, section: beats.slide, leave: beats.leave },
				inputs: { pace: 'moderate', deckPace },
				engine: ENGINE_HASH,
				sha256Hex: hex,
			});
			expect(await buildDeck(slides, deckPace), deckPace).toEqual(exported);
		}
	});

	it('writes a valid, seekable deck file from the sample narration', async () => {
		const ftt = await buildDeck(SAMPLE_SLIDES);
		expect(validateFtt(ftt)).toEqual([]);
		expect(ftt.segments.map((s) => s.kind)).toEqual(['slide', 'slide', 'slide']);
		expect(ftt.segments.map((s) => ('hold' in s ? s.hold : -1))).toEqual([0, 1400, 1400]);
		expect(unpack(pack(ftt))).toEqual(ftt);
	});

	it('writes a silent slide as a hold, and a slower pace lengthens the file', async () => {
		const ftt = await buildDeck(['One line.', '   ', 'Two lines. Here.']);
		expect(ftt.segments[1]).toEqual({ id: 'd2', kind: 'hold', at: { slide: 2 }, hold: 1400 });
		const brisk = timeline(await buildDeck(SAMPLE_SLIDES, 'brisk')).duration;
		const deliberate = timeline(await buildDeck(SAMPLE_SLIDES, 'deliberate')).duration;
		expect(deliberate).toBeGreaterThan(brisk);
	});

	it('every break produces at least one plain sentence, and none throws', async () => {
		const ftt = await buildDeck(SAMPLE_SLIDES);
		for (const b of BREAKS) expect(validateWith(ftt, b.id).length, b.id).toBeGreaterThan(0);
		expect(validateWith(ftt, null)).toEqual([]);
		expect(validateWith(ftt, 'version')[0]).toContain('2.0');
	});

	it('packs smaller than canonical', async () => {
		const s = sizes(await buildDeck(SAMPLE_SLIDES));
		expect(s.packed).toBeLessThan(s.canonical);
	});

	it('places a moment on the right slide, in the phase positionAt reports', async () => {
		const ftt = await buildDeck(SAMPLE_SLIDES);
		const line = timeline(ftt);
		expect(momentAt(ftt, 0)).toMatchObject({ slide: 1, phase: 'cue', cueIndex: 0, wordIndex: 0 });
		const s2 = line.segments[1];
		expect(momentAt(ftt, s2.start + 10)).toMatchObject({ slide: 2, phase: 'hold', wordIndex: -1 });
		const mid = s2.start + 1400 + 50;
		expect(momentAt(ftt, mid)).toMatchObject({ slide: 2, phase: positionAt(ftt.segments[1], 1450).phase });
		expect(momentAt(ftt, line.duration + 999)).toMatchObject({ slide: 3, phase: 'end' });
	});

	it('formats a clock', () => {
		expect(clock(0)).toBe('0:00.0');
		expect(clock(62_340)).toBe('1:02.3');
	});
});
