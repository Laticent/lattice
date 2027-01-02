// A FIELD THAT SAVES WHEN ITS AUTHOR LEAVES IT, ON A PAGE THAT GOES AWAY (#4929). Many Studio fields write on blur: a note, a
// deck's name, a term, a footer. A page that is reloaded or closed, or an app that is switched away on a phone, sends no blur,
// so what was typed since was lost. Here the field is told it was left, just before the deck's own save (use-local-save.ts)
// stores the text. Nothing is registered per field: a new field that saves on blur is covered.
//
// A desktop browser already blurs a field when its window loses the focus, so this is what fields see every day. It gives the focus
// back when the window returns, and so does this.

import * as React from 'react';
import { writeNote } from './use-turn-hold';

/** A field of the Studio's own. The editors (CodeMirror, Compose) save as they are typed in, and their blur means other things.
 *  The one field inside an editor that saves on leaving, a note opened in Compose, is asked to write instead (`writeNote`). */
const isField = (el: Element | null): el is HTMLInputElement | HTMLTextAreaElement =>
	(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && !el.closest('.cm-editor, [contenteditable="true"]');

/** What runs as the page goes, before any field is told it was left. */
const going = new Set<(away: boolean) => void>();

/** Run `run` when the page is hidden or goes away (`away`), and when it is shown again. In the capture phase: before the deck is stored. */
export function onHideOrShow(run: (away: boolean) => void): () => void {
	// A page that is closed says `pagehide` while it still counts as visible.
	const fn = (e: Event) => run(e.type === 'pagehide' || (e.type !== 'pageshow' && document.visibilityState === 'hidden'));
	going.add(run);
	document.addEventListener('visibilitychange', fn, true);
	window.addEventListener('pagehide', fn, true);
	window.addEventListener('pageshow', fn, true);
	return () => {
		going.delete(run);
		document.removeEventListener('visibilitychange', fn, true);
		window.removeEventListener('pagehide', fn, true);
		window.removeEventListener('pageshow', fn, true);
	};
}

/** Save what a field holds when its panel closes around it (Escape, a swipe): React drops the field with no blur. `save` must do
 *  nothing when the words are saved already. */
export function useSaveOnClose(save: () => unknown): void {
	const latest = React.useRef(save);
	latest.current = save;
	React.useEffect(
		() => () => {
			latest.current();
		},
		[],
	);
}

/**
 * Save the field being typed in whenever the page is hidden or goes away: tell it that it was left (React hears `onBlur` from
 * `focusout`). A field that the browser already told is told again. Firefox takes the focus away as its tab closes, and on a
 * busy machine it also cuts off the script that runs then, without an error: the save started and never finished (5 to 12 of
 * 100 closes). A field whose words are saved has nothing to do the second time.
 */
export function saveFieldsOnHide(): () => void {
	// The last field entered, until something else is. `input` too: the field told it was left still has the caret when the
	// page comes back.
	let field: Element | null = null;
	let told = false; // it was told it was left, and still has the caret
	const entered = (e: Event) => {
		field = e.target instanceof Element && isField(e.target) ? e.target : null;
		told = false;
	};
	const leave = () => {
		for (const run of going) run(true);
		writeNote(document.activeElement?.closest('.cs-comment-field') ?? null);
		told = !!field && field === document.activeElement;
		field?.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
	};
	/** The page is back, and the caret never left: a menu that opens only in a focused field needs to know. */
	const back = () => {
		if (!told || !field || field !== document.activeElement) return;
		field.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
	};
	const seen = () => (document.visibilityState === 'hidden' ? leave() : back());
	const on: [EventTarget, string, (e: Event) => void][] = [
		[document, 'focusin', entered],
		[document, 'input', entered],
		[document, 'visibilitychange', seen],
		[window, 'pagehide', leave],
		[window, 'pageshow', back],
	];
	for (const [at, name, fn] of on) at.addEventListener(name, fn, true);
	return () => {
		for (const [at, name, fn] of on) at.removeEventListener(name, fn, true);
	};
}
