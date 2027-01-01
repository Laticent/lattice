import type { Node as PMNode } from 'prosemirror-model';
import { Plugin } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { takePendingSelection } from './pending-selection';

/**
 * A TAP LEAVES THE CARET IN THE LINE UNDER THE FINGER (#4675, #4747 part 2).
 *
 * Safari on a touch screen does not put a tap's caret at the point that was tapped. It moves it to the edge of a word
 * (WebKit, `wordBoundaryForPositionWithoutCrossingLine`), and where the point is neither inside a word nor at its end, such
 * as between a last word and its full stop, it goes on to the NEXT word. That can be in the next block. When WebKit finds no
 * next word, as past the note buttons under a slide's last line, it takes the end of everything editable: the last slide.
 * On an iPad Simulator a tap at the end of slide 1's text put the caret in slide 6, 39 of 39, and the words typed went there.
 *
 * So on the tap's `mouseup`, a caret Safari has put in another line goes to the tapped point. iOS sends the mouse events of a
 * tap in one task: nothing has been drawn, scrolled or read by ProseMirror yet.
 *
 * It is Safari's fault, not our markup's: on a bare page with two lines and no script, 24 of 78 taps left the line, on an iPad and on an
 * iPhone Simulator (2027-01-01). Buttons between the lines, a section around each or a <br> at the end changed nothing.
 *
 * A PRESS IN A FOCUSED EDITOR THAT MOVED NO CARET WAITS A MOMENT. There are two reasons for it, and `mouseup` cannot tell them apart:
 * the wrong place is where the caret already stood (a phone opens Compose focused, at the deck's end), or this is an iPhone that sets
 * the caret after `click`, with a text gesture of its own (code-edge.ts). Writing a caret before that gesture moves it twice, and can
 * open the Paste / Select menu. So the caret is looked at again when it moves, when a key is pressed, or after `LATE_MS`.
 *
 * Everything else a finger does is left to the browser too: a caret it put in the tapped line, a tap outside every line, a double tap,
 * a selection, a press and hold (Safari sends no click for it), and a tap that ends an input method's composition.
 */
export function tapCaretPlugin(): Plugin {
	let fingers = 0;
	let composing = false;
	let touchedAt = Number.NEGATIVE_INFINITY;
	/** Looks at the last tap's caret, when `mouseup` could not. */
	let later: ((view: EditorView) => void) | null = null;
	let drop = () => {};
	let press: { event: MouseEvent; focused: boolean; caret: Caret | null } | null = null;
	const count = (view: EditorView, e: TouchEvent) => {
		if (e.type === 'touchstart' && e.touches.length === 1) {
			fingers = 1;
			// Read now: prosemirror-view ends the composition on this same touch, after this handler.
			composing = view.composing;
		}
		// Two fingers are never a tap, and stay so until all have lifted.
		else fingers = Math.max(fingers, e.touches.length);
		touchedAt = e.type === 'touchend' ? Date.now() : Number.NEGATIVE_INFINITY;
		return false;
	};
	const wait = (view: EditorView, e: MouseEvent) => {
		const { doc } = view.state;
		const look = () => later?.(view);
		const page = view.dom.ownerDocument;
		const timer = setTimeout(look, LATE_MS);
		page.addEventListener('selectionchange', look);
		later = () => {
			forget();
			const caret = caretIn(view);
			if (caret && view.hasFocus() && !view.composing && view.state.doc === doc) keepCaretInTappedLine(view, e, caret);
		};
		drop = () => {
			clearTimeout(timer);
			page.removeEventListener('selectionchange', look);
		};
	};
	const forget = () => {
		drop();
		later = null;
	};
	return new Plugin({
		view: () => ({ destroy: forget }),
		props: {
			handleDOMEvents: {
				touchstart(view, e) {
					forget();
					return count(view, e);
				},
				touchend: count,
				touchcancel: count,
				keydown(view) {
					later?.(view);
					return false;
				},
				mousedown(view, event) {
					forget();
					press = { event, focused: view.hasFocus(), caret: caretIn(view) };
					return false;
				},
				mouseup(view, e) {
					const was = press;
					const tapped = fingers === 1 && Date.now() - touchedAt < TAP_MS && isSingle(e);
					press = null;
					touchedAt = Number.NEGATIVE_INFINITY;
					// A press that something in Compose answered, such as a list marker's chip, moved no caret.
					if (!was || was.event.defaultPrevented || !tapped || composing || view.composing || !view.hasFocus()) return false;
					const caret = caretIn(view);
					if (!caret) return false;
					if (was.focused && same(was.caret, caret)) wait(view, e);
					else keepCaretInTappedLine(view, e, caret);
					return false;
				},
			},
		},
	});
}

/** The mouse events of a tap follow its `touchend` within this. prosemirror-view uses the same 300 ms. */
const TAP_MS = 300;

/** How long a tap waits for a caret that comes after it. A late one that comes later still is left as Safari put it. */
const LATE_MS = 200;

type Caret = { node: Node; offset: number };

const same = (a: Caret | null, b: Caret) => a?.node === b.node && a.offset === b.offset;
const isSingle = (e: MouseEvent) => e.detail < 2 && e.button === 0 && !e.shiftKey;

/** The page's caret, when it is in the editor and nothing is selected. */
function caretIn(view: EditorView): Caret | null {
	const page = view.dom.ownerDocument.getSelection();
	return page?.isCollapsed && page.anchorNode && view.dom.contains(page.anchorNode) ? { node: page.anchorNode, offset: page.anchorOffset } : null;
}

function keepCaretInTappedLine(view: EditorView, e: MouseEvent, caret: Caret): void {
	const at = e.target instanceof Element ? e.target : null;
	if (!at || !(at as HTMLElement).isContentEditable || !view.dom.contains(at)) return;
	const tapped = view.posAtCoords({ left: e.clientX, top: e.clientY });
	if (!tapped) return;
	const block = textBlockAt(view.state.doc, tapped.pos);
	// The finger was on the block itself, not in the space beside it, which posAtCoords also answers for.
	if (block == null || !view.nodeDOM(block)?.contains(at)) return;
	const now = view.posAtDOM(caret.node, caret.offset);
	if (textBlockAt(view.state.doc, now) === block && drawnAt(view, now, e.clientY)) return;
	const { node, offset } = view.domAtPos(tapped.pos);
	view.dom.ownerDocument.getSelection()?.collapse(node, offset);
	takePendingSelection(view);
}

/** Whether a caret at `pos` is on the line of text drawn at height `y`. Where a line wraps, one position is drawn on two lines: both count. */
function drawnAt(view: EditorView, pos: number, y: number): boolean {
	return [-1, 1].some((side) => {
		const line = view.coordsAtPos(pos, side);
		// A finger between two lines belongs to the nearer one: half a line of room each way.
		const room = (line.bottom - line.top) / 2;
		return y > line.top - room && y < line.bottom + room;
	});
}

/** Where the text block that holds `pos` starts, or null where there is none. */
function textBlockAt(doc: PMNode, pos: number): number | null {
	const $pos = doc.resolve(pos);
	return $pos.parent.isTextblock ? $pos.before() : null;
}
