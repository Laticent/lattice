import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

// A TAP KEEPS ITS CARET (#4744). A tap that gives the editor the focus moves the PAGE's caret at once, and CodeMirror hears
// of it later, from `selectionchange`: it leaves the mouse press after a touch to the browser. 10 ms after the focus,
// CodeMirror also refreshes its view, and that refresh writes its own caret, still the old one, back to the page. On a
// busy phone the refresh can come first, and what the person types then lands where the caret was before the tap, often
// the start of the deck. So on the tap's own `click`, this tells CodeMirror that the page's selection changed, without
// waiting for the browser to say so. If text in the page is still waiting to be read, CodeMirror skips the event and reads
// both on its next frame, as it does without this: the text is kept, and only then can the tap still lose the race.
//
// CodeMirror reads the caret itself, rather than being handed one in a transaction, for two reasons. It knows which side of
// a line wrap was tapped, and a transaction would drop text that is in the page but that it has not read yet.

/** A click this soon after a touch ends is a tap. CodeMirror leaves a mouse press to the browser for 2 s after a touch starts. */
export const TOUCH_MS = 2000;

/** The editors' extension. A mouse click is CodeMirror's own to read, so only a click that follows a touch counts. */
export function tapKeepsCaret(): Extension {
	let touchedAt = Number.NEGATIVE_INFINITY;
	return EditorView.domEventObservers({
		touchend() {
			touchedAt = Date.now();
		},
		click(_e, view) {
			if (Date.now() - touchedAt > TOUCH_MS || view.composing || !view.hasFocus) return;
			view.contentDOM.ownerDocument.dispatchEvent(new Event('selectionchange'));
		},
	});
}
