// @vitest-environment jsdom
import { EditorView } from '@codemirror/view';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TOUCH_MS, tapKeepsCaret } from './editor-tap-caret';

// #4744: CodeMirror's refresh 10 ms after the focus wrote its old caret over the one a tap had just placed. jsdom fires its
// `selectionchange` late too, so stopping it here makes the order the busy phone had. docs/e2e/tap-keeps-caret.spec.ts
// does the same with a real tap in WebKit.
const DOC = '# T\n\n- one\n- two';
let view: EditorView;
const hold = (e: Event) => e.stopImmediatePropagation();

/** Focus the editor with the page's caret at `at` and the editor's own at 0, then let the delayed refresh run. */
function focusWithPageCaretAt(at: number, { touch }: { touch: boolean }) {
	view = new EditorView({ doc: DOC, extensions: [tapKeepsCaret()], parent: document.body });
	window.addEventListener('selectionchange', hold, true);
	if (touch) view.contentDOM.dispatchEvent(new Event('touchend', { bubbles: true }));
	view.contentDOM.focus();
	const { node, offset } = view.domAtPos(at);
	document.getSelection()?.collapse(node, offset);
	vi.advanceTimersByTime(50);
	return view.state.selection.main.head;
}

afterEach(() => {
	window.removeEventListener('selectionchange', hold, true);
	view.destroy();
	vi.useRealTimers();
});

describe('tapKeepsCaret', () => {
	it('takes the tapped caret before the refresh writes the old one back', () => {
		vi.useFakeTimers();
		expect(focusWithPageCaretAt(DOC.length, { touch: true })).toBe(DOC.length);
	});

	it("leaves a focus from the keyboard or from code to CodeMirror, which restores the editor's own caret", () => {
		vi.useFakeTimers();
		expect(focusWithPageCaretAt(DOC.length, { touch: false })).toBe(0);
	});

	it('forgets a touch that is too old to belong to this focus', () => {
		vi.useFakeTimers();
		view = new EditorView({ doc: DOC, extensions: [tapKeepsCaret()], parent: document.body });
		window.addEventListener('selectionchange', hold, true);
		view.contentDOM.dispatchEvent(new Event('touchend', { bubbles: true }));
		vi.advanceTimersByTime(TOUCH_MS + 1);
		view.contentDOM.focus();
		const { node, offset } = view.domAtPos(DOC.length);
		document.getSelection()?.collapse(node, offset);
		vi.advanceTimersByTime(50);
		expect(view.state.selection.main.head).toBe(0);
	});
});
