import type { Node as PMNode } from 'prosemirror-model';
import { Plugin } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { takePendingSelection } from './pending-selection';

/**
 * A TAP LEAVES THE CARET IN THE TEXT UNDER THE FINGER (#4675, #4747 part 2).
 *
 * Safari on a touch screen does not put a tap's caret at the point that was tapped. It moves it to the edge of a word
 * (WebKit, `wordBoundaryForPositionWithoutCrossingLine`), and where the point is neither inside a word nor at its end, such
 * as between a last word and its full stop, it goes on to the NEXT word. That can be in the next block. When WebKit finds no
 * next word, as past the note buttons under a slide's last line, it takes the end of everything editable: the last slide.
 * On an iPad Simulator a tap at the end of slide 1's text put the caret in slide 6, 39 of 39, and the words typed went there.
 *
 * So on the tap's `mouseup`, a caret that is in another text block goes to the tapped point. iOS sends the mouse events of a
 * tap in one task, after it has set the caret: nothing has been drawn, scrolled or read by ProseMirror yet.
 *
 * Everything else a finger does is left to the browser: a caret it put in the tapped block, a tap beside the text, a double
 * tap, a selection, a press and hold (Safari sends no click for it), and an input method that is composing.
 */
export function tapCaretPlugin(): Plugin {
	let fingers = 0;
	let touchedAt = Number.NEGATIVE_INFINITY;
	let press: MouseEvent | null = null;
	const count = (_view: EditorView, e: TouchEvent) => {
		// Two fingers are never a tap, and stay so until all have lifted.
		fingers = e.type === 'touchstart' && e.touches.length === 1 ? 1 : Math.max(fingers, e.touches.length);
		touchedAt = e.type === 'touchend' ? Date.now() : Number.NEGATIVE_INFINITY;
		return false;
	};
	return new Plugin({
		props: {
			handleDOMEvents: {
				touchstart: count,
				touchend: count,
				touchcancel: count,
				mousedown(_view, e) {
					press = e;
					return false;
				},
				mouseup(view, e) {
					// A press that something in Compose answered, such as a list marker's chip, moved no caret.
					const tap = press?.defaultPrevented === false && fingers === 1 && Date.now() - touchedAt < TAP_MS && e.detail < 2 && e.button === 0 && !e.shiftKey;
					press = null;
					touchedAt = Number.NEGATIVE_INFINITY;
					if (tap && !view.composing && view.hasFocus()) keepCaretInTappedBlock(view, e);
					return false;
				},
			},
		},
	});
}

/** The mouse events of a tap follow its `touchend` within this. prosemirror-view uses the same 300 ms. */
const TAP_MS = 300;

function keepCaretInTappedBlock(view: EditorView, e: MouseEvent): void {
	const page = view.dom.ownerDocument.getSelection();
	const at = e.target instanceof Element ? e.target : null;
	if (!page?.isCollapsed || !page.anchorNode || !at || !(at as HTMLElement).isContentEditable || !view.dom.contains(at)) return;
	const tapped = view.posAtCoords({ left: e.clientX, top: e.clientY });
	if (!tapped) return;
	const block = textBlockAt(view.state.doc, tapped.pos);
	// The finger was on the block itself, not in the space beside it, which posAtCoords also answers for.
	if (block == null || !view.nodeDOM(block)?.contains(at)) return;
	if (view.dom.contains(page.anchorNode) && textBlockAt(view.state.doc, view.posAtDOM(page.anchorNode, page.anchorOffset)) === block) return;
	const { node, offset } = view.domAtPos(tapped.pos);
	page.collapse(node, offset);
	takePendingSelection(view);
}

/** Where the text block that holds `pos` starts, or null where there is none. */
function textBlockAt(doc: PMNode, pos: number): number | null {
	const $pos = doc.resolve(pos);
	return $pos.parent.isTextblock ? $pos.before() : null;
}
