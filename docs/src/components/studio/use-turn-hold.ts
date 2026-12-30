import * as React from 'react';
import { whenTypingSettles } from '@/lib/typing-settles';

// A PHONE TURNED WHILE SOMEONE TYPES (#4792). Sideways the phone shows the slide alone. The letters already on their way go to the element
// that has the focus, so the editor keeps the focus, hidden behind the slide, or iOS drops them: `main` lost 95 of 150 on the Simulator.
//
// Once the typing stops, the keyboard is sent away, and turned back upright it comes again with the caret where it was (the owner's call).
// `inputmode="none"` does both without letting go of the focus. That matters: letting go loses whatever comes after a pause that only
// looked like the end, and `focus()` alone does not bring the keyboard back on iOS. Measured on #4792, 2026-12-30.

/** Send the software keyboard away from the field that has the focus, and leave it the focus. Returns what brings the keyboard back. */
function sendKeyboardAway(field: Element): () => void {
	const was = field.getAttribute('inputmode');
	field.setAttribute('inputmode', 'none');
	return () => {
		if (was === null) field.removeAttribute('inputmode');
		else field.setAttribute('inputmode', was);
	};
}

/** Whether the editor pane keeps the focus behind the slide: from the turn, if the person was in it, until the focus leaves or the phone is upright. */
export function useTurnHold(sideways: boolean, pane: React.RefObject<HTMLElement | null>): boolean {
	const inPane = React.useCallback(() => !!pane.current?.contains(document.activeElement), [pane]);
	const [turn, setTurn] = React.useState({ sideways, held: false });
	// Settled during the render, so that the editor is never out of reach for a commit: that alone would take the focus from it.
	let held = turn.held;
	if (turn.sideways !== sideways) {
		held = sideways && inPane();
		setTurn({ sideways, held });
	}
	React.useLayoutEffect(() => {
		if (!held) return;
		let bringBack: (() => void) | null = null;
		const stopWaiting = whenTypingSettles(() => {
			const field = document.activeElement;
			if (field && inPane()) bringBack = sendKeyboardAway(field);
		});
		// The focus is read a moment later: between two fields of the pane it is on neither, and a page in the background keeps it.
		const left = () => setTimeout(() => !inPane() && setTurn((t) => (t.held ? { ...t, held: false } : t)));
		const el = pane.current;
		el?.addEventListener('focusout', left);
		return () => {
			stopWaiting();
			el?.removeEventListener('focusout', left);
			bringBack?.();
		};
	}, [held, inPane, pane]);
	return held;
}
