// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TOUR_LINES } from './lines';
import { disposeTourVoice, prepareTourVoice, tourVoiceReady } from './tour-voice';

// The page keeps one narrator for every tour. A clip list that failed once (a dropped request at the press) must be
// asked for again at the next start; remembering the failure left every replay silent until a reload.
describe('the tour voice after a dropped request', () => {
	afterEach(() => {
		disposeTourVoice();
		vi.unstubAllGlobals();
	});

	it('asks for the clip list again at the next start', async () => {
		let online = false;
		vi.stubGlobal('fetch', vi.fn(async (url: string) => {
			if (!online) throw new TypeError('Failed to fetch');
			return { ok: true, json: async () => ({ lines: [{ text: TOUR_LINES.hello, file: 'h.mp3' }] }), arrayBuffer: async () => new ArrayBuffer(8), url };
		}));
		await tourVoiceReady();
		expect(prepareTourVoice().has(TOUR_LINES.hello)).toBe(false);
		await tourVoiceReady();
		online = true;
		await tourVoiceReady();
		expect(prepareTourVoice().has(TOUR_LINES.hello)).toBe(true);
	});
});
