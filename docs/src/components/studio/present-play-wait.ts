/**
 * PLAY WAITS FOR THE FULL READING (PresentOverlay; owner, 2026-12-31, issue #4824).
 *
 * Present opens on a quick reading of the slide's Markdown; the full one, which knows which sentence is which heading,
 * item or row, lands a moment later. A slide already being read never takes it, because swapping the text restarts the
 * read. So a Play pressed first lit the wrong bullet, drew other marks, or put the hand on the wrong text for that slide.
 *
 * A start that comes too early is held instead, and shown in the transport. It is released when the slide's reading is
 * final, or after `PLAY_WAIT_MS`: then it plays on the quick reading, and that slide keeps it to its end.
 *
 * `press` is the presenter's Play: nothing has begun, so taking it back leaves no trace (the greeting is still unused).
 * `slide` is a slide the running deck was about to read (a view changed during play): taking it back pauses the deck.
 */
export type PlayWait = 'press' | 'slide';

/** The longest a start is held, from the press. Measured waits: about 1 s on a normal line, 3 to 5 s on a slow one. */
export const PLAY_WAIT_MS = 6000;

export interface ReadingState {
	/** The full reading has landed for the slides being presented. */
	landed: boolean;
	/** The record the reader holds is the full reading of the slide on screen. */
	adopted: boolean;
	/** The record is for the slide on screen. A move commits the index one render before the record. */
	arrived: boolean;
	/** The full reading is not coming for these slides (it failed), or it has been waited for once already. */
	stopWaiting: boolean;
	/** The slide is read from its own line (`@say`) or its chart, which the full reading does not change. */
	ownWords: boolean;
}

/**
 * Is the reading final, so a start may go now?
 *
 * Once the full reading has landed, a move takes it by itself, so the gap before the record arrives is the play claim's
 * (present-play-claim.ts), not a wait.
 */
export function readingIsFinal(s: ReadingState): boolean {
	if (s.landed) return s.adopted || !s.arrived;
	return s.stopWaiting || s.ownWords;
}

/** Which text the slide on screen is read from, for `data-narration`: the quick reading, or the full one once taken. */
export function textRead(landed: boolean, adopted: boolean): 'flatten' | 'landed' | 'projected' {
	if (!landed) return 'flatten';
	return adopted ? 'projected' : 'landed';
}
