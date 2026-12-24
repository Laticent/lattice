/**
 * THE PLAY CLAIM: what Present does with a Play pressed in the navigation gap (PresentOverlay `togglePresentation`).
 *
 * A move commits the slide index one render before the narration record and the reader rebuilt for it, so a Play
 * pressed in that gap starts the slide being left, and the rebuild tears that read down with no finish. The press
 * leaves a claim naming the record and track it was for; after each commit Present asks `playClaimStep` what to do.
 *
 * `autoplay` off clears the claim, because the presenter paused, but only once the claim has seen autoplay on. Before
 * that, `autoplay` off means the Play's own commit has not landed yet: the effects of an EARLIER commit (a projection
 * landing just before the click, flushed by React ahead of the click's render) can run after the press. Clearing there
 * dropped the claim, the move's rebuild then tore the read down, and nothing started it again: no caption, the button
 * back on Play (present-play-gap.spec.ts, about 1 run in 20 on a loaded CI runner, 2026-12-24).
 */

export interface PlayClaim<T> {
	/** The narration record (slide index) the Play was for. */
	readonly idx: number;
	/** The track the reader held when it was pressed. */
	readonly track: T;
	/** Set once a commit has shown autoplay on since the press. */
	live: boolean;
}

export interface PlayClaimState<T> {
	/** The slide the narration record and reader were built for. */
	narrationIdx: number;
	/** The slide on screen. */
	clamped: number;
	track: T;
	playing: boolean;
	autoplay: boolean;
	/** Something else is about to start the slide: autoplay's hand-off or a beat. */
	handOff: boolean;
}

/** `clear` drops the claim, `wait` keeps it for a later commit, `replay` drops it and plays what is up now. */
export type PlayClaimStep = 'clear' | 'wait' | 'replay';

export function playClaimStep<T>(want: PlayClaim<T>, s: PlayClaimState<T>): PlayClaimStep {
	if (s.autoplay) want.live = true;
	else return want.live ? 'clear' : 'wait';
	const same = s.narrationIdx === want.idx && s.track === want.track;
	// A read running on the claimed track, on the slide it was for: the Play took.
	if (s.playing && same && want.idx === s.clamped) return 'clear';
	// `playing` can still be the torn-down read's on the commit the new record lands (the rebuild's own setPlaying(false)
	// is in that same commit), so wait for it to drop.
	if (same || s.narrationIdx !== s.clamped || s.playing || s.handOff) return 'wait';
	return 'replay';
}
