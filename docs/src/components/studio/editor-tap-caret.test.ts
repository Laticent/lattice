// @vitest-environment jsdom
import { StateEffect, StateField } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView } from '@codemirror/view';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TOUCH_MS, tapKeepsCaret } from './editor-tap-caret';

// #4744: CodeMirror's refresh 10 ms after the focus wrote its old caret over the one a tap had just placed. Holding the
// browser's own `selectionchange` back here (the extension's is not trusted, so it passes) makes the order the busy phone had. docs/e2e/tap-keeps-caret.spec.ts does it with a real tap.
const DOC = '# T\n\n- one\n- two';
let view: EditorView;
const hold = (e: Event) => {
	if (e.isTrusted) e.stopImmediatePropagation();
};
const fire = (type: string) => view.contentDOM.dispatchEvent(new MouseEvent(type, { bubbles: true }));
const caret = () => view.state.selection.main.head;

/** What the browser does for a tap at `at`: the focus and the page's caret, then the click. */
function press(at: number) {
	view.contentDOM.focus();
	const { node, offset } = view.domAtPos(at);
	document.getSelection()?.collapse(node, offset);
	fire('click');
}

beforeEach(() => {
	vi.useFakeTimers();
	window.addEventListener('selectionchange', hold, true);
	view = new EditorView({ doc: DOC, extensions: [tapKeepsCaret()], parent: document.body });
});
afterEach(() => {
	window.removeEventListener('selectionchange', hold, true);
	view.destroy();
	vi.useRealTimers();
});

describe('tapKeepsCaret', () => {
	it('keeps the tapped caret through the refresh that wrote the old one back', () => {
		fire('touchend');
		press(DOC.length);
		vi.advanceTimersByTime(50);
		expect(caret()).toBe(DOC.length);
	});

	it('leaves a click with no recent touch to CodeMirror', () => {
		press(DOC.length);
		expect(caret()).toBe(0);
		fire('touchend');
		vi.advanceTimersByTime(TOUCH_MS + 1);
		press(DOC.length);
		expect(caret()).toBe(0);
	});

	it('applies an edit made right after the tap, before the refresh, and maps the caret through it', () => {
		fire('touchend');
		press(DOC.length);
		view.dispatch({ changes: { from: 0, to: 5 } });
		vi.advanceTimersByTime(50);
		expect(view.state.doc.toString()).toBe(DOC.slice(5));
		expect(caret()).toBe(DOC.length - 5);
	});

	it('leaves a jump made right after the tap where it went', () => {
		fire('touchend');
		press(DOC.length);
		view.dispatch({ selection: { anchor: 3 } });
		vi.advanceTimersByTime(50);
		expect(caret()).toBe(3);
	});
});

// #4812: what redraws a line while CodeMirror holds its caret back on Android. The pause is started by hand: CodeMirror starts it only on
// Android, and heeds it everywhere. docs/e2e/tap-keeps-caret.spec.ts has the real touches.
describe("Android's pause", () => {
	const mark = StateEffect.define<{ from: number; to: number }>();
	const marks = StateField.define<DecorationSet>({
		create: () => Decoration.none,
		update: (set, tr) => tr.effects.reduce((s, e) => (e.is(mark) ? Decoration.set(Decoration.mark({ class: 'm' }).range(e.value.from, e.value.to)) : s), set.map(tr.changes)),
		provide: (f) => EditorView.decorations.from(f),
	});
	const input = () => (view as unknown as { inputState: { androidSelection: number; scheduleAndroidSelectionEnd(): void } }).inputState;
	const line = DOC.indexOf('- one');
	/** The page's own selection, as places in the document. */
	const page = () => {
		const s = document.getSelection() as Selection;
		return [view.posAtDOM(s.anchorNode as Node, s.anchorOffset), view.posAtDOM(s.focusNode as Node, s.focusOffset)];
	};
	beforeEach(() => {
		view.destroy();
		view = new EditorView({ doc: DOC, extensions: [marks, tapKeepsCaret()], parent: document.body });
		view.focus();
		view.dispatch({ selection: { anchor: line + 2, head: line + 5 } });
		vi.advanceTimersByTime(50);
		input().scheduleAndroidSelectionEnd();
		expect(page()).toEqual([line + 2, line + 5]);
	});

	it.each([
		['a mark drawn on the line', () => view.dispatch({ effects: mark.of({ from: line + 1, to: line + 4 }) }), [line + 2, line + 5]],
		["another person's edit earlier in the line", () => view.dispatch({ changes: { from: line + 1, insert: 'x' } }), [line + 3, line + 6]],
		['text typed over the selection', () => view.dispatch({ changes: { from: line + 2, to: line + 5, insert: 'a' }, selection: { anchor: line + 3 }, userEvent: 'input.type' }), [line + 3, line + 3]],
	])('%s leaves the page and the editor with the same selection', (_what, redraw, expected) => {
		redraw();
		expect(page()).toEqual(expected);
		expect(input().androidSelection).toBe(-1);
	});

	it('is left alone while a move of a handle is still unread, so that the move is kept', () => {
		const { node, offset } = view.domAtPos(line + 4);
		const start = view.domAtPos(line + 2);
		document.getSelection()?.setBaseAndExtent(start.node, start.offset, node, offset);
		view.dispatch({ effects: mark.of({ from: DOC.length - 2, to: DOC.length }) });
		expect(page()).toEqual([line + 2, line + 4]);
		expect(input().androidSelection).not.toBe(-1);
	});

	it('is still kept where the extension looks for it', () => {
		expect(input()).toMatchObject({ androidSelectionNeedsFlush: false });
		expect((view as unknown as { observer: { selectionRange: object } }).observer.selectionRange).toMatchObject({ anchorOffset: expect.any(Number), focusOffset: expect.any(Number) });
	});

	it('is left alone by a selection that only moves', () => {
		view.dispatch({ selection: { anchor: line + 2, head: line + 4 } });
		expect(input().androidSelection).not.toBe(-1);
		expect(page()).toEqual([line + 2, line + 5]);
	});
});
