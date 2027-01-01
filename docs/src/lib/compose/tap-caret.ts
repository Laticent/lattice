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
 * SOME TAPS HAVE NO MOUSE EVENTS. With the keyboard up, iOS can answer a finger's tap with its text gesture alone: the touch events
 * come, then the caret moves, and there is no `mousedown` and no `click` (a real finger on both Simulators, 2027-01-01; one that
 * WebDriver makes always has them). So a tap in a focused editor is followed from its `touchend` in the same way, for `GESTURE_MS`.
 * A `mousedown` that does come takes over.
 *
 * Everything else a finger does is left to the browser too: a caret it put in the tapped line, a tap outside every line, a double tap,
 * a selection, a press and hold, a drag, a tap that stops a scroll, and a tap that ends an input method's composition.
 */
export function tapCaretPlugin(): Plugin {
	let fingers = 0;
	let composing = false;
	let second = false;
	let touchedAt = Number.NEGATIVE_INFINITY;
	/** Where and when the last finger lifted. */
	let up: Touched | null = null;
	let scrolledAt = Number.NEGATIVE_INFINITY;
	/** Where and when the finger landed, when it may be a tap in a focused editor. */
	let down: Touched | null = null;
	/** Looks at the last tap's caret, when the tap itself could not. */
	let later: ((view: EditorView) => void) | null = null;
	let drop = () => {};
	/** Where the caret stood when that look began. ProseMirror can still be reading that place. */
	let stoodAt: number | null = null;
	let press: { event: MouseEvent; focused: boolean; caret: Caret | null } | null = null;
	const wait = (view: EditorView, e: Event, at: Tapped | null, ms: number) => {
		if (!at) return;
		const { doc } = view.state;
		const stood = caretIn(view);
		stoodAt = stood && view.posAtDOM(stood.node, stood.offset);
		const look = () => later?.(view);
		// The event can still be telling of a move before the tap.
		const moved = () => {
			const caret = caretIn(view);
			if (!caret || !same(stood, caret)) look();
		};
		const page = view.dom.ownerDocument;
		const timer = setTimeout(look, ms);
		// Ahead of ProseMirror's own reading, so the wrong slide never comes on show.
		page.addEventListener('selectionchange', moved, true);
		later = () => {
			forget();
			const caret = caretIn(view);
			if (caret && view.hasFocus() && !view.composing && view.state.doc === doc && !e.defaultPrevented) keepCaretInTappedLine(view, at, caret);
		};
		drop = () => {
			clearTimeout(timer);
			page.removeEventListener('selectionchange', moved, true);
		};
	};
	const forget = () => {
		drop();
		later = null;
	};
	const scrolled = (view: EditorView, e: Event) => {
		if ((e.target as Node).contains(view.dom)) scrolledAt = Date.now();
	};
	return new Plugin({
		view: (view) => {
			const page = view.dom.ownerDocument;
			const onScroll = (e: Event) => scrolled(view, e);
			page.addEventListener('scroll', onScroll, { capture: true, passive: true });
			// A touch anywhere, a button outside the editor included, ends the wait.
			page.addEventListener('touchstart', forget, { capture: true, passive: true });
			return {
				// Something else moved the caret, such as a button that goes to another slide.
				update(now, before) {
					const { selection } = now.state;
					if (!selection.eq(before.selection) && selection.head !== stoodAt) forget();
				},
				destroy() {
					forget();
					page.removeEventListener('scroll', onScroll, true);
					page.removeEventListener('touchstart', forget, true);
				},
			};
		},
		props: {
			handleDOMEvents: {
				touchstart(view, e) {
					forget();
					const now = Date.now();
					const first = e.touches.length === 1;
					// Two fingers are never a tap, and stay so until all have lifted.
					fingers = first ? 1 : Math.max(fingers, e.touches.length);
					// Read now: prosemirror-view ends the composition on this same touch, after this handler.
					if (first) composing = view.composing;
					const here = { x: e.touches[0].clientX, y: e.touches[0].clientY, at: now };
					second = isSecond(up, here);
					const tap = first && !composing && !second && now - scrolledAt > STOP_MS;
					down = tap && view.hasFocus() && caretIn(view) ? here : null;
					touchedAt = Number.NEGATIVE_INFINITY;
					return false;
				},
				touchend(view, e) {
					touchedAt = Date.now();
					const { clientX: x, clientY: y } = e.changedTouches[0];
					up = { x, y, at: touchedAt };
					if (down && fingers === 1 && up.at - down.at < HOLD_MS && apart(up, down) < DRAG_PX) wait(view, e, tappedAt(view, e.target, x, y), GESTURE_MS);
					down = null;
					return false;
				},
				touchcancel() {
					touchedAt = Number.NEGATIVE_INFINITY;
					down = null;
					return false;
				},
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
					const tapped = fingers === 1 && !second && Date.now() - touchedAt < TAP_MS && isSingle(e);
					press = null;
					// A press that something in Compose answered, such as a list marker's chip, moved no caret.
					if (!was || was.event.defaultPrevented || !tapped || composing || view.composing || !view.hasFocus()) return false;
					const caret = caretIn(view);
					if (!caret) return false;
					const at = tappedAt(view, e.target, e.clientX, e.clientY);
					if (was.focused && same(was.caret, caret)) wait(view, e, at, LATE_MS);
					else if (at) keepCaretInTappedLine(view, at, caret);
					return false;
				},
			},
		},
	});
}

/** The mouse events of a tap follow its `touchend` within this. prosemirror-view uses the same 300 ms. */
const TAP_MS = 300;

/** A touch this soon and this near after another is a double tap's second. */
const DOUBLE_MS = 350;
const DOUBLE_PX = 45;

/** A touch this soon after the page last moved only stops its scroll. */
const STOP_MS = 100;

/** How long a tap waits for a caret that comes after its mouse events. One that comes later still is left as Safari put it. */
const LATE_MS = 200;

/** The same for a tap without mouse events: the text gesture first waits for a second tap. */
const GESTURE_MS = 600;

/** A finger that stays this long, or moves this far, is no tap. */
const HOLD_MS = 450;
const DRAG_PX = 10;

type Caret = { node: Node; offset: number };
type Touched = { x: number; y: number; at: number };
/** The position under the finger, the text block that holds it, where that block's top was, and how far down the block the finger was. */
type Tapped = { pos: number; block: number; top: number; down: number };

const same = (a: Caret | null, b: Caret) => a?.node === b.node && a.offset === b.offset;
const apart = (a: Touched, b: Touched) => Math.hypot(a.x - b.x, a.y - b.y);
const isSecond = (last: Touched | null, now: Touched) => !!last && now.at - last.at < DOUBLE_MS && apart(last, now) < DOUBLE_PX;
const isSingle = (e: MouseEvent) => e.detail < 2 && e.button === 0 && !e.shiftKey;

/** The page's caret, when it is in the editor and nothing is selected. */
function caretIn(view: EditorView): Caret | null {
	const page = view.dom.ownerDocument.getSelection();
	return page?.isCollapsed && page.anchorNode && view.dom.contains(page.anchorNode) ? { node: page.anchorNode, offset: page.anchorOffset } : null;
}

/** What a finger at this point of the screen is on, or null when that is no line of text. Read at the tap: the page can scroll after it. */
function tappedAt(view: EditorView, target: EventTarget | null, x: number, y: number): Tapped | null {
	if (!(target instanceof HTMLElement) || !target.isContentEditable || !view.dom.contains(target)) return null;
	const pos = view.posAtCoords({ left: x, top: y })?.pos;
	const block = pos == null ? null : textBlockAt(view.state.doc, pos);
	// The finger was on the block itself, not in the space beside it, which posAtCoords also answers for.
	if (pos == null || block == null || !view.nodeDOM(block)?.contains(target)) return null;
	const top = topOf(view, block);
	return { pos, block, top, down: y - top };
}

const topOf = (view: EditorView, block: number) => (view.nodeDOM(block) as Element).getBoundingClientRect().top;

function keepCaretInTappedLine(view: EditorView, at: Tapped, caret: Caret): void {
	const now = view.posAtDOM(caret.node, caret.offset);
	const top = topOf(view, at.block);
	if (textBlockAt(view.state.doc, now) === at.block && onLineOf(view, now, at.pos, top + at.down)) return;
	// Safari can also have scrolled to its caret: the tapped line comes back under the finger.
	if (Math.abs(top - at.top) > 1) paneOf(view.dom)?.scrollBy({ top: top - at.top, behavior: 'instant' });
	const { node, offset } = view.domAtPos(at.pos);
	view.dom.ownerDocument.getSelection()?.collapse(node, offset);
	takePendingSelection(view);
}

/** Whether a caret at `pos` is on the line of text where `tapped` is drawn nearest to the height `y`. Where a line wraps, one position is
 *  drawn on two lines. */
function onLineOf(view: EditorView, pos: number, tapped: number, y: number): boolean {
	const middles = (p: number) => [-1, 1].map((side) => view.coordsAtPos(p, side)).map(({ top, bottom }) => ({ at: (top + bottom) / 2, half: (bottom - top) / 2 }));
	const line = middles(tapped).reduce((a, b) => (Math.abs(b.at - y) < Math.abs(a.at - y) ? b : a));
	return middles(pos).some((m) => Math.abs(m.at - line.at) < line.half);
}

/** The pane that scrolls the editor, or null when nothing does. */
function paneOf(el: Element | null): Element | null {
	for (let p = el; p; p = p.parentElement) if (p.scrollHeight > p.clientHeight && /auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
	return null;
}

/** Where the text block that holds `pos` starts, or null where there is none. */
function textBlockAt(doc: PMNode, pos: number): number | null {
	const $pos = doc.resolve(pos);
	return $pos.parent.isTextblock ? $pos.before() : null;
}
