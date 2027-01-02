import * as React from 'react';
import { flushSync } from 'react-dom';
import { isTextField } from '@/components/ui/focus-return';
import { whenTypingSettles } from '@/lib/typing-settles';
import { isIOSLike } from './ios-like';

// A PHONE TURNED WHILE SOMEONE TYPES (#4792). Sideways the phone shows the slide alone. The letters already on their way go to the element
// that has the focus, so the editor keeps the focus, hidden behind the slide, or iOS drops them: `main` lost 95 of 150 on the Simulator.
//
// Once the typing stops, the keyboard is sent away, and turned back upright it comes again with the caret where it was (the owner's call).
// `inputmode="none"` does both without letting go of the focus. That matters: letting go loses whatever comes after a pause that only
// looked like the end, and `focus()` alone does not bring the keyboard back on iOS. Measured on #4792, 2026-12-30.

/** Safari on iOS reads `inputmode` for certain only when a field gets the focus: changed later, the keyboard stayed over the slide in 18 of
 *  24 turns on the Simulator. Leaving the field and coming straight back changes nothing either. By way of another field it went 6 of 6.
 *  The events stop here, so a note isn't closed, no menu reacts and the editor does no blur work. */
function focusAgain(field: HTMLElement) {
	const caret = field.isContentEditable ? getSelection() : null;
	const { anchorNode = null, anchorOffset = 0, focusNode = null, focusOffset = 0 } = caret ?? {};
	const other = document.createElement('input');
	other.setAttribute('inputmode', 'none');
	other.setAttribute('aria-hidden', 'true');
	other.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;font-size:16px;opacity:0;';
	const unheard = (e: Event) => e.stopImmediatePropagation();
	const types = ['focus', 'blur', 'focusin', 'focusout'];
	for (const type of types) window.addEventListener(type, unheard, true);
	// Behind the slide, an editor without the focus is hidden (studio.astro), and a hidden one can't take it back.
	const { visibility } = field.style;
	field.style.visibility = 'visible';
	document.body.append(other);
	try {
		other.focus({ preventScroll: true });
		field.focus({ preventScroll: true });
		if (anchorNode && focusNode) caret?.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset);
	} finally {
		field.style.visibility = visibility;
		other.remove();
		for (const type of types) window.removeEventListener(type, unheard, true);
	}
}

/** Send the software keyboard away from the field that has the focus, and leave it the focus. Returns what brings the keyboard back. */
function sendKeyboardAway(field: HTMLElement, composing: () => boolean): () => void {
	const was = field.getAttribute('inputmode');
	field.setAttribute('inputmode', 'none');
	let stopWaiting = () => {};
	const later = () => {
		stopWaiting = whenTypingSettles(again);
	};
	const again = () => {
		// A word an input method is still composing would be cut off.
		if (composing()) field.addEventListener('compositionend', later, { once: true });
		else if (field === document.activeElement) focusAgain(field);
	};
	if (isIOSLike()) again();
	return () => {
		field.removeEventListener('compositionend', later);
		stopWaiting();
		if (was === null) field.removeAttribute('inputmode');
		else field.setAttribute('inputmode', was);
	};
}

/** Compose's note field writes to the deck only when it is left. Held, it isn't left, so ask it to write: a reload would lose the note.
 *  An empty note would close instead, and take the focus with it. */
function writeNote(field: Element | null) {
	if (field instanceof HTMLTextAreaElement && field.value.trim()) field.dispatchEvent(new CustomEvent('cs-note-commit', { detail: { dirty: false } }));
}

/** What a hardware keyboard does besides writing: these move, close or command, and sideways they are for the slide. */
const NOT_TEXT = /^(Tab|Escape|Arrow\w+|Home|End|Page\w+|F\d+)$/;
/** These take text away, which nobody should do unseen. */
const TAKES_AWAY = /^(Backspace|Delete)$/;
/** Pressed alone these do nothing: the key they go with decides. */
const MODIFIER = /^(Shift|Control|Alt\w*|Meta|CapsLock)$/;

/** Whether text is selected in `field`: the next letter would replace it. */
function selectsText(field: Element): boolean {
	if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) return field.selectionStart !== field.selectionEnd;
	return getSelection()?.isCollapsed === false;
}

/** What a key of a hardware keyboard may do to the held field: write in it, nothing, or act on the slide as if the field had no focus. */
function keyUse(e: KeyboardEvent, field: Element): 'write' | 'nothing' | 'slide' {
	if (TAKES_AWAY.test(e.key)) return 'nothing';
	const command = e.metaKey || (e.ctrlKey && !e.altKey); // Ctrl with Alt is AltGr, which writes
	return command || NOT_TEXT.test(e.key) || selectsText(field) ? 'slide' : 'write';
}

/** Close a menu that is open from inside `pane`. It is drawn in `body`, so hiding the pane leaves it over the slide. A sheet is the Studio's
 *  own and stays: only what hangs from its button goes. */
function closeMenusOf(pane: Element) {
	const hangs = (button: Element) => document.getElementById(button.getAttribute('aria-controls') ?? '')?.closest('[data-radix-popper-content-wrapper]');
	if (![...pane.querySelectorAll('[aria-haspopup][aria-expanded="true"]')].some(hangs)) return;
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
	const composing = React.useRef(false);
	React.useEffect(() => {
		const el = pane.current;
		const read = (e: Event) => {
			composing.current = e.type === 'compositionstart';
		};
		const types = ['compositionstart', 'compositionend', 'focusout'];
		for (const type of types) el?.addEventListener(type, read);
		return () => {
			for (const type of types) el?.removeEventListener(type, read);
		};
	}, [pane]);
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
				writeNote(field);
				if (field && !bringBack) bringBack = sendKeyboardAway(field, () => composing.current);
			});
		};
		writeNote(typedIn());
		waitForQuiet();
		const letGo = () => setTurn((t) => (t.held ? { ...t, held: false } : t));
		// The focus is read a moment later: between two fields of the pane it is on neither, and a page in the background keeps it.
		const left = () => setTimeout(() => !typedIn() && letGo());
		// Once the typing is over the phone's own keyboard is gone, so a key comes from a hardware one. Letters still go into the deck.
		const key = (e: KeyboardEvent) => {
			const field = typedIn();
			if (!settled || !e.isTrusted || !field || MODIFIER.test(e.key)) return;
			const use = keyUse(e, field);
			if (use === 'write') return waitForQuiet();
			e.stopImmediatePropagation();
			if (use === 'nothing') e.preventDefault();
			else {
				field.blur();
				flushSync(letGo);
				const { key, code, shiftKey, altKey, metaKey, ctrlKey } = e;
				if (!document.body.dispatchEvent(new KeyboardEvent('keydown', { key, code, shiftKey, altKey, metaKey, ctrlKey, bubbles: true, cancelable: true }))) e.preventDefault();
			}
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
