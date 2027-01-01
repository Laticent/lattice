import * as React from 'react';
import { noticesRecorded } from '@/lib/notify';

/** The seen flag: written only when the reader dismisses the tip or navigates. */
export const PRESENT_HINT_KEY = 'feybon-present-hint';
/**
 * How long the tip stays once it is on screen: 5 s. Reading time, not a toast's dwell (owner, 2026-12-18: "5 seconds
 * or whatever the science says"). Adults read about 238 words a minute (Brysbaert 2019, a meta-analysis of 190 studies);
 * at a slower 200, the longest wording (11 words, "Swipe or use ← → to move · controls reveal as you go") takes 3.3 s,
 * plus about 1 s to notice something new appeared: 4.3 s, rounded up to 5 s.
 */
export const HINT_DWELL_MS = 5000;
/** The tip's fade out, matched to its `duration-[240ms]` class in PresentOverlay (e2e/present-hint.spec.ts reads the
 *  transition and holds the two equal): 80% of its 300 ms fade-in, since an exit runs faster than its entry
 *  (engineering/motion.md §3 and rule 2). Still a fade, so it reads as leaving, not cut. */
export const HINT_FADE_MS = 240;
/** The fade-in's wait and length, matched to the tip's `[animation-delay:500ms]` and `animation-duration-300` classes. */
export const HINT_FADE_IN_MS = 500 + 300;
/** When the tip starts to leave, from its mount: the fade-in, then the full 5 s fully visible (the card grader's
 *  finding: counted from the mount, the fade-in ate 0.8 s of the reading time). */
export const HINT_LEAVE_AT_MS = HINT_FADE_IN_MS + HINT_DWELL_MS;

/**
 * The tip row's visibility: gone while it fades; in immersive, up only while the floating chrome is away (the tip
 * says how to call it back); otherwise up.
 */
export function hintFadeClass(leaving: boolean, immersive: boolean, chromeHidden: boolean): string {
	if (leaving) return 'opacity-0';
	return immersive && !chromeHidden ? 'invisible opacity-0' : 'opacity-100';
}

/**
 * Present's first-run gesture tip ("Swipe or use ← → to move · controls reveal as you go"): teach the bloom and the
 * gestures, then get out of the way.
 *
 * It fades in, stays fully visible for `HINT_DWELL_MS` (5 s), then fades out over `HINT_FADE_MS` and unmounts (owner,
 * 2026-12-18: "fade in so it gets noticed, fade out so it goes away quietly"). The fades are opacity only, so they stay
 * under Reduce Motion, where a dissolve is the motion iOS keeps; cutting them there made the tip vanish cold.
 *
 * A timeout HIDES it and writes nothing. Only the X or a navigation (`dismissHint`) writes the seen flag, so "seen"
 * still means seen (#1301 review: the first auto-fade wrote the flag when the tip APPEARED, so a reader who looked away
 * or reloaded lost it forever). A reader who never navigates gets it again, briefly, on the next Present; the first
 * swipe retires it for good, since a swipe proves the gesture was learned.
 *
 * Off while notices are recorded (every unit test and e2e spec, lib/notify.ts `noticesRecorded`), so it never floats
 * over a test's next click; a test about the tip opts back in the way a toast test does.
 *
 * `hintBand`: the band the tip stands in is held for the rest of the open, not just while the pill is up. Released, it
 * let the slide jump 24 px at 390 px the moment the pill left (measured 2026-12-18). The coach pill's band is keyed on
 * its session for the same reason.
 */
export function usePresentHint(open: boolean): {
	showHint: boolean;
	hintLeaving: boolean;
	hintBand: boolean;
	dismissHint: () => void;
	/** Tell the hook whether the tip is on screen now (false in immersive while the chrome is up). */
	noteVisible: (visible: boolean) => void;
} {
	const [showHint, setShowHint] = React.useState(false);
	const [hintLeaving, setHintLeaving] = React.useState(false);
	const [hintBand, setHintBand] = React.useState(false);
	// Not seen until PresentOverlay says so: a Present that opens immersive starts with the chrome up and the tip hidden.
	const [visible, noteVisible] = React.useState(false);
	React.useEffect(() => {
		setHintLeaving(false);
		setHintBand(false);
		if (!open) {
			setShowHint(false);
			return;
		}
		if (noticesRecorded()) return;
		// A tour is talking, in a bar of its own. The tip waits for a Present the user opens.
		if (document.querySelector('.vetrina-controls')) return;
		// Default to "seen" so a broken or blocked localStorage never nags (the empty catch leaves it true).
		let seen = true;
		try {
			seen = !!window.localStorage.getItem(PRESENT_HINT_KEY);
		} catch {}
		if (seen) return;
		setShowHint(true);
		setHintBand(true);
	}, [open]);
	// THE DWELL STARTS WHEN THE TIP IS FIRST SEEN, not when Present opens. In immersive the tip shows only while the
	// floating chrome is away (`hintFadeClass`), and the chrome stays up for its first 2.8 s: a clock started at open
	// left the tip about 3 s, or none if the pointer kept the chrome up (the card grader's finding, 2026-12-18). Once
	// started it runs to the end, even if the chrome comes back over it; a close, a dismissal or an unmount clears it.
	const timers = React.useRef<number[]>([]);
	const stop = React.useCallback(() => {
		for (const t of timers.current) window.clearTimeout(t);
		timers.current = [];
	}, []);
	React.useEffect(() => {
		if (!showHint) stop();
	}, [showHint, stop]);
	React.useEffect(() => stop, [stop]);
	React.useEffect(() => {
		if (!showHint || !visible || timers.current.length) return;
		timers.current = [window.setTimeout(() => setHintLeaving(true), HINT_LEAVE_AT_MS), window.setTimeout(() => setShowHint(false), HINT_LEAVE_AT_MS + HINT_FADE_MS)];
	}, [showHint, visible]);
	const dismissHint = React.useCallback(() => {
		setShowHint(false);
		try {
			window.localStorage.setItem(PRESENT_HINT_KEY, '1');
		} catch {}
	}, []);
	return { showHint, hintLeaving, hintBand, dismissHint, noteVisible };
}
