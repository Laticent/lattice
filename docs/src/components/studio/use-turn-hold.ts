import * as React from 'react';
import { flushSync } from 'react-dom';
import { isTextField } from '@/components/ui/focus-return';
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

/** What a hardware keyboard does besides writing: these move, close or command, and sideways they are for the slide. */
const NOT_TEXT = /^(Tab|Escape|Arrow\w+|Home|End|Page\w+|F\d+)$/;
/** These take text away, which nobody should do unseen. */
const TAKES_AWAY = /^(Backspace|Delete)$/;

/** Close a menu that is open from inside `pane`. It is drawn in `body`, so hiding the pane leaves it over the slide. */
function closeMenusOf(pane: Element) {
	if (!pane.querySelector('[aria-haspopup][aria-expanded="true"]')) return;
	// Radix listens for it on the document. It goes no further, so no shortcut of the Studio's hears it.
	document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
}

/**
 * Whether the editor pane keeps the focus behind the slide: from the turn, if the person was in a text field of it, until the focus leaves or
 * the phone is upright. Everything else in the pane is hidden meanwhile (`data-pane-off="held"` in studio.astro).
 */
export function useTurnHold(sideways: boolean, pane: React.RefObject<HTMLElement | null>): boolean {
	const typedIn = React.useCallback(() => {
		const el = document.activeElement;
		return el instanceof HTMLElement && pane.current?.contains(el) && isTextField(el) ? el : null;
	}, [pane]);
	const [turn, setTurn] = React.useState({ sideways, held: false });
	// Settled during the render, so that the editor is never out of reach for a commit: that alone would take the focus from it.
	let held = turn.held;
	if (turn.sideways !== sideways) {
		held = sideways && typedIn() !== null;
		setTurn({ sideways, held });
	}
	React.useEffect(() => {
		if (sideways && pane.current) closeMenusOf(pane.current);
	}, [sideways, pane]);
	React.useLayoutEffect(() => {
		if (!held) return;
		let bringBack: (() => void) | null = null;
		let settled = false;
		let stopWaiting = () => {};
		const waitForQuiet = () => {
			settled = false;
			stopWaiting = whenTypingSettles(() => {
				settled = true;
				const field = typedIn();
				if (field && !bringBack) bringBack = sendKeyboardAway(field);
			});
		};
		waitForQuiet();
		const letGo = () => setTurn((t) => (t.held ? { ...t, held: false } : t));
		// The focus is read a moment later: between two fields of the pane it is on neither, and a page in the background keeps it.
		const left = () => setTimeout(() => !typedIn() && letGo());
		// Once the typing is over the phone's own keyboard is gone, so a key comes from a hardware one. Letters still go into the deck.
		const key = (e: KeyboardEvent) => {
			const field = typedIn();
			if (!settled || !e.isTrusted || !field) return;
			if (TAKES_AWAY.test(e.key)) {
				e.preventDefault();
				e.stopImmediatePropagation();
			} else if (NOT_TEXT.test(e.key) || e.metaKey || e.ctrlKey) {
				// The key acts as it does with the focus outside the editor.
				e.stopImmediatePropagation();
				field.blur();
				flushSync(letGo);
				const { key, code, shiftKey, altKey, metaKey, ctrlKey } = e;
				if (!document.body.dispatchEvent(new KeyboardEvent('keydown', { key, code, shiftKey, altKey, metaKey, ctrlKey, bubbles: true, cancelable: true }))) e.preventDefault();
			} else waitForQuiet();
		};
		const el = pane.current;
		el?.addEventListener('focusout', left);
		window.addEventListener('keydown', key, true);
		return () => {
			stopWaiting();
			el?.removeEventListener('focusout', left);
			window.removeEventListener('keydown', key, true);
			bringBack?.();
		};
	}, [held, typedIn, pane]);
	return held;
}
