import { EditorSelection, type Extension, type SelectionRange } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

// A TAP KEEPS ITS CARET (#4744). A tap that gives the editor the focus moves the PAGE's caret at once, and CodeMirror hears
// of it later, from `selectionchange`: it leaves the mouse press after a touch to the browser. 10 ms after the focus,
// CodeMirror also refreshes its view, and that refresh writes its own caret, still the old one, back to the page. On a
// busy phone the refresh can come first, and what the person types then lands where the caret was before the tap, often
// the start of the deck. So the tap's own `click`, which the browser sends in the same burst as the focus, takes the
// caret into the editor's state. The `selectionchange` that follows then finds nothing left to do.

/** A click this soon after a touch is a tap: the window in which CodeMirror leaves a mouse press to the browser. */
export const TOUCH_MS = 2000;

/** The page's selection as editor positions, or null when it is not wholly inside the editor's text. */
function pageSelection(view: EditorView): SelectionRange | null {
	const s = view.root instanceof Document ? view.root.getSelection() : null;
	if (!s?.rangeCount || !s.anchorNode || !s.focusNode) return null;
	if (!view.contentDOM.contains(s.anchorNode) || !view.contentDOM.contains(s.focusNode)) return null;
	return EditorSelection.range(view.posAtDOM(s.anchorNode, s.anchorOffset), view.posAtDOM(s.focusNode, s.focusOffset));
}

/** The editors' extension. A mouse click is CodeMirror's own to read, so only a click that follows a touch counts. */
export function tapKeepsCaret(): Extension {
	let touchedAt = Number.NEGATIVE_INFINITY;
	return EditorView.domEventObservers({
		touchend() {
			touchedAt = Date.now();
		},
		click(_e, view) {
			if (Date.now() - touchedAt > TOUCH_MS || view.composing || !view.hasFocus) return;
			const page = pageSelection(view);
			const own = view.state.selection.main;
			if (page && (page.anchor !== own.anchor || page.head !== own.head)) view.dispatch({ selection: { anchor: page.anchor, head: page.head }, userEvent: 'select.pointer' });
		},
	});
}
