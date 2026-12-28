import { EditorSelection, EditorState, type Extension, type SelectionRange, StateEffect } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

// A TAP KEEPS ITS CARET (#4744). A tap that gives the editor the focus moves the PAGE's caret at once, and CodeMirror hears
// of it later, from `selectionchange`: it leaves the mouse press after a touch to the browser. 10 ms after the focus,
// CodeMirror also refreshes its view, and that refresh writes its own caret, still the old one, back to the page. On a
// busy phone the refresh can come first, and what the person types then lands where the caret was before the tap, often
// the start of the deck. So just before that refresh, this takes the tapped caret into the editor's state.

/** A touch this recent may still have an unread caret: the window in which CodeMirror leaves a mouse press to the browser. */
export const TOUCH_MS = 2000;

const tappedCaret = StateEffect.define<SelectionRange>();

/** The page's selection as editor positions, or null when it is not wholly inside the editor's text. */
function pageSelection(view: EditorView): SelectionRange | null {
	const s = view.root instanceof Document ? view.root.getSelection() : null;
	if (!s?.rangeCount || !s.anchorNode || !s.focusNode) return null;
	if (!view.contentDOM.contains(s.anchorNode) || !view.contentDOM.contains(s.focusNode)) return null;
	return EditorSelection.range(view.posAtDOM(s.anchorNode, s.anchorOffset), view.posAtDOM(s.focusNode, s.focusOffset));
}

/**
 * The deck editor's extension. Only after a touch: when the focus comes from the keyboard or from code, the caret the
 * editor remembers is the right one, and CodeMirror restores it.
 */
export function tapKeepsCaret(): Extension {
	// One per editor: the extension is built with its view and dies with it.
	let touched: { view: EditorView; at: number } | null = null;
	return [
		EditorView.domEventObservers({
			touchend(_e, view) {
				touched = { view, at: Date.now() };
			},
		}),
		// Asked by CodeMirror right before that refresh. The effect makes the refresh a transaction, which can carry the caret.
		EditorView.focusChangeEffect.of((state, focusing) => {
			if (!focusing || !touched || Date.now() - touched.at > TOUCH_MS || touched.view.composing) return null;
			const page = pageSelection(touched.view);
			return page && !page.eq(state.selection.main) ? tappedCaret.of(page) : null;
		}),
		EditorState.transactionFilter.of((tr) => {
			const caret = tr.effects.find((e) => e.is(tappedCaret));
			return caret ? [tr, { selection: EditorSelection.single(caret.value.anchor, caret.value.head) }] : tr;
		}),
	];
}
