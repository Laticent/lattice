import { describe, expect, it } from 'vitest';
import { voicePillLabel } from './voice-pill-label';

const heart = { label: 'Heart · on-device', loading: false };
const loading = { label: 'Loading voice… 42%', loading: true };
const none = { label: null, loading: false };

describe('voicePillLabel', () => {
	it('names the voice a first read is about to speak in, once it is ready and before the reader has chosen', () => {
		// The race: the voice turned ready before the reader set its rung. This read "Captions".
		expect(voicePillLabel({ rung: null, playing: true, selected: heart })).toBe('Heart · on-device');
	});

	it('shows the load while the voice warms, whatever the reader has chosen', () => {
		expect(voicePillLabel({ rung: null, playing: true, selected: loading })).toBe('Loading voice… 42%');
		expect(voicePillLabel({ rung: 'kokoro', playing: true, selected: loading })).toBe('Loading voice… 42%');
	});

	it('names the voice the reader chose', () => {
		expect(voicePillLabel({ rung: 'kokoro', playing: true, selected: heart })).toBe('Heart · on-device');
		expect(voicePillLabel({ rung: 'openrouter', playing: false, selected: none })).toBe('Voice');
	});

	it('says Captions when the read gave up on the voice, before any read, and when no voice is selected', () => {
		expect(voicePillLabel({ rung: 'silent', playing: true, selected: heart })).toBe('Captions');
		expect(voicePillLabel({ rung: null, playing: false, selected: heart })).toBe('Captions');
		expect(voicePillLabel({ rung: null, playing: true, selected: none })).toBe('Captions');
	});

	it('says Presenter for the room voice, and while a following member\'s first read has not chosen yet', () => {
		expect(voicePillLabel({ rung: 'room', playing: true, selected: heart })).toBe('Presenter');
		expect(voicePillLabel({ rung: null, playing: true, room: true, selected: heart })).toBe('Presenter');
	});
});
