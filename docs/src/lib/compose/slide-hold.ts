import type { EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';

/**
 * A TAP ON ANOTHER SLIDE LEAVES THE TEXT WHERE IT IS, in a browser without `overflow-anchor` (#4926).
 *
 * There prosemirror-view (1.44.4, `storeScrollPos`) holds the scroll position itself: it remembers how high an element near the top of
 * the screen stands, draws the change, and scrolls until that element stands there again. On a phone that element is often the active
 * slide's bar, which is `position: sticky`. When another slide becomes active the old bar stops sticking, its place is far above, and
 * ProseMirror scrolled the pane after it: about 150 px on an iPhone (iOS 26.5), which put the tapped line under the keyboard.
 *
 * So for a caret that only moves to another slide, the slide it moves to is held instead. Safari 27 has `overflow-anchor` and needs none
 * of this.
 */
export function updateHoldingSlide(view: EditorView, next: EditorState, update: () => void): void {
	// ProseMirror's own test for the browser's support is this property, so an empty one of our own turns its hold off.
	const style = view.dom.style as { overflowAnchor?: string };
	const at = slideAt(next);
	if (style.overflowAnchor !== undefined || at === slideAt(view.state) || next.doc !== view.state.doc || scrolls(next) !== scrolls(view.state)) {
		update();
		return;
	}
	const slide = view.nodeDOM(at) as Element | null;
	const top = slide?.getBoundingClientRect().top;
	style.overflowAnchor = '';
	try {
		update();
	} finally {
		delete style.overflowAnchor;
	}
	if (slide?.isConnected && top !== undefined) scrollPane(view.dom, slide.getBoundingClientRect().top - top);
}

/** How many scrolls to the caret a state has asked for, as ProseMirror counts them: an appended transaction's too. */
const scrolls = (state: EditorState) => (state as unknown as { scrollToSelection: number }).scrollToSelection;

/** Where the slide that holds the caret starts. */
const slideAt = ({ selection: { $from } }: EditorState): number => ($from.depth ? $from.before(1) : $from.pos);

/** Scrolls the pane that holds `el` by `by` px, when that is a move one can see. */
export function scrollPane(el: Element, by: number): void {
	if (Math.abs(by) > 1) paneOf(el)?.scrollBy({ top: by, behavior: 'instant' });
}

/** The pane that scrolls `el`, or null when nothing does. */
function paneOf(el: Element | null): Element | null {
	for (let p = el; p; p = p.parentElement) if (p.scrollHeight > p.clientHeight && /auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
	return null;
}
