// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { PROGRESS_TRACK_AXES, parseProgressTrack, progressTrackOptions, progressTrackValue } from './progress-track';

describe('progress-track (the `progress-track:` register)', () => {
	it('mirrors the engine register: every axis, word and order', async () => {
		const kernel = await import('../../../../lib/core/resolve-progress-track.js');
		const axes: readonly { axis: string; names: readonly string[] }[] = kernel.PROGRESS_TRACK_REGISTER.AXES;
		expect(PROGRESS_TRACK_AXES.map((a) => [a.axis, [...a.names]])).toEqual(axes.map((a) => [a.axis, [...a.names]]));
	});

	it('reads one word per axis, any order; ignores the unknown and a second word on an axis', () => {
		expect(parseProgressTrack('line edge')).toEqual({ style: 'line', placement: 'edge' });
		expect(parseProgressTrack('off, center')).toEqual({ show: 'off', placement: 'center' });
		expect(parseProgressTrack('left dots line')).toEqual({ style: 'dots' });
		expect(parseProgressTrack('')).toEqual({});
	});

	it('writes axis order and drops every default word, so an all-default rail has no line', () => {
		expect(progressTrackValue({ style: 'line', placement: 'edge' })).toBe('edge line');
		expect(progressTrackValue({ placement: 'right', style: 'dots', show: 'on' })).toBe('');
		expect(progressTrackValue({ show: 'off' })).toBe('off');
	});

	it('offers each axis its non-default words', () => {
		expect(progressTrackOptions('placement')).toEqual(['center', 'edge']);
		expect(progressTrackOptions('style')).toEqual(['line']);
	});
});
