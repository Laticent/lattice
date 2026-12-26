// @vitest-environment node
// The Play claim's decisions, one commit at a time, in the order Present's effects saw them.
import { describe, expect, it } from 'vitest';
import { type PlayClaim, type PlayClaimState, playClaimStep } from './present-play-claim';

const T2 = { slide: 2 };
const T2b = { slide: 2, projected: true };
const T3 = { slide: 3 };
const state = (s: Partial<PlayClaimState<object>>): PlayClaimState<object> => ({ narrationIdx: 1, clamped: 1, track: T2b, playing: false, autoplay: true, handOff: false, ...s });

describe('the Play claim', () => {
	it('outlives the effects of a commit made before the press, and replays once the move lands (CI 2026-12-24)', () => {
		// The commits the instrumented nightly logged, in order: Next and Play in one task, a projection landing just before.
		const want: PlayClaim<object> = { idx: 1, track: T2b, live: false };
		// The projection's commit: its effects run after the press, before the press's own commit. Autoplay is still off.
		expect(playClaimStep(want, state({ autoplay: false }))).toBe('wait');
		// The press's commit: autoplay on, the slide index moved, the held read of slide 2 running.
		expect(playClaimStep(want, state({ clamped: 2, playing: true }))).toBe('wait');
		// Slide 3's record and reader: the old read is still marked playing in this commit.
		expect(playClaimStep(want, state({ narrationIdx: 2, clamped: 2, track: T3, playing: true }))).toBe('wait');
		// The rebuild's teardown lands: nothing plays, so the Play starts again on what is up.
		expect(playClaimStep(want, state({ narrationIdx: 2, clamped: 2, track: T3 }))).toBe('replay');
	});

	it('is cleared by a pause once it has seen autoplay on', () => {
		const want: PlayClaim<object> = { idx: 1, track: T2, live: false };
		expect(playClaimStep(want, state({ clamped: 2, track: T2, playing: true }))).toBe('wait');
		expect(playClaimStep(want, state({ clamped: 2, track: T2, autoplay: false }))).toBe('clear');
	});

	it('clears when the read it asked for is running on its own slide', () => {
		const want: PlayClaim<object> = { idx: 1, track: T2, live: false };
		expect(playClaimStep(want, state({ track: T2, playing: true }))).toBe('clear');
	});

	it('replays on the same slide when its track was rebuilt under the press (a projection landing)', () => {
		const want: PlayClaim<object> = { idx: 1, track: T2, live: false };
		expect(playClaimStep(want, state({ track: T2b, playing: true }))).toBe('wait');
		expect(playClaimStep(want, state({ track: T2b }))).toBe('replay');
	});

	it('leaves the start to a hand-off or a beat that is about to make it', () => {
		const want: PlayClaim<object> = { idx: 1, track: T2, live: false };
		expect(playClaimStep(want, state({ narrationIdx: 2, clamped: 2, track: T3, handOff: true }))).toBe('wait');
		expect(playClaimStep(want, state({ narrationIdx: 2, clamped: 2, track: T3 }))).toBe('replay');
	});
});
