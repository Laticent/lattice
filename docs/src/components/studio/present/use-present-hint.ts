import * as React from 'react';
import { ACTION_DURATION, noticesRecorded } from '@/lib/notify';

/** The seen flag: written only when the reader dismisses the tip or navigates. */
export const PRESENT_HINT_KEY = 'lattice-present-hint';
/** The tip's fade out, matched to its `duration-300` class in PresentOverlay. */
export const HINT_FADE_MS = 300;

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
 * It leaves on its own after `ACTION_DURATION` (6 s), the dwell of a toast that carries a button: this pill is one too
 * (its X), and the owner asked for it to go "after a few seconds … like toast" (2026-12-18). It fades over
 * `HINT_FADE_MS`, then unmounts.
 *
 * A timeout HIDES it and writes nothing. Only the X or a navigation (`dismissHint`) writes the seen flag, so "seen"
 * still means seen (#1301 review: the first auto-fade wrote the flag when the tip APPEARED, so a reader who looked away
 * or reloaded lost it forever). A reader who never navigates gets it again for 6 s on the next Present; the first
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
		timers.current = [window.setTimeout(() => setHintLeaving(true), ACTION_DURATION), window.setTimeout(() => setShowHint(false), ACTION_DURATION + HINT_FADE_MS)];
	}, [showHint, visible]);
	const dismissHint = React.useCallback(() => {
		setShowHint(false);
		try {
			window.localStorage.setItem(PRESENT_HINT_KEY, '1');
		} catch {}
	}, []);
	return { showHint, hintLeaving, hintBand, dismissHint, noteVisible };
}
