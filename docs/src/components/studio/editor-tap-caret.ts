import type { Extension } from '@codemirror/state';
import { EditorView, ViewPlugin } from '@codemirror/view';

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

/** The parts of CodeMirror that hold its caret back on Android, and the page's selection as it last read it. Not in its types. */
type Inside = {
	inputState: { androidSelection: number; endAndroidSelection(): void; androidSelectionNeedsFlush: boolean };
	observer: { selectionRange: Pick<Selection, 'anchorNode' | 'anchorOffset' | 'focusNode' | 'focusOffset'> };
};

// A REDRAW ENDS ANDROID'S PAUSE (#4812). On Android Chrome, CodeMirror (6.44) stops writing its caret to the page for a second after a
// tap where the caret already is, or after a selection's handle was dragged, so as not to break off a drag. If the line is redrawn in
// that second, the page's caret falls to the start of the line, and CodeMirror takes that for the person's own move: what is typed next
// goes in there. So whatever can redraw a line ends the pause: a change to the text, the person's or another's, and an effect, which is how
// a lint mark arrives. A plugin hears of it before CodeMirror draws, and the caret is then written as usual, only if the page's differs.
// Two things leave the pause alone: a selection that only moves, and a move of the page's selection that CodeMirror has not read yet, a
// handle's last step, which its own caret would undo. 6.44.4 mends the tap and not the drag.
const redrawEndsPause = ViewPlugin.define((view) => ({
	update(u) {
		const { inputState: input, observer } = view as unknown as Inside;
		if (!(input.androidSelection > -1) || !(u.docChanged || u.transactions.some((tr) => tr.effects.length))) return;
		const page = view.contentDOM.ownerDocument.getSelection();
		const read = observer.selectionRange;
		if (page && (page.anchorNode !== read.anchorNode || page.anchorOffset !== read.anchorOffset || page.focusNode !== read.focusNode || page.focusOffset !== read.focusOffset)) return;
		// Nothing left to write when the pause ends: this update writes the caret itself.
		input.androidSelectionNeedsFlush = false;
		input.endAndroidSelection();
	},
}));

/** A click this soon after a touch ends is a tap. CodeMirror leaves a mouse press to the browser for 2 s after a touch starts. */
export const TOUCH_MS = 2000;

/** The editors' extension. A mouse click is CodeMirror's own to read, so only a click that follows a touch counts. */
export function tapKeepsCaret(): Extension {
	let touchedAt = Number.NEGATIVE_INFINITY;
	const heard = EditorView.domEventObservers({
		touchend() {
			touchedAt = Date.now();
		},
		click(_e, view) {
			if (Date.now() - touchedAt > TOUCH_MS || view.composing || !view.hasFocus) return;
			view.contentDOM.ownerDocument.dispatchEvent(new Event('selectionchange'));
		},
	});
	return [heard, redrawEndsPause];
}
