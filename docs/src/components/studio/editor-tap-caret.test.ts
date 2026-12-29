// @vitest-environment jsdom
import { EditorView } from '@codemirror/view';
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
