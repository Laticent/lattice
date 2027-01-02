// @vitest-environment jsdom
import { Schema } from 'prosemirror-model';
import { EditorState, TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tapCaretPlugin } from './tap-caret';

// Which taps the plugin answers, and which it leaves to the browser. Each test does what Safari does: the touch, the press, the caret in
// the wrong line, the release. jsdom has no layout, so the tapped position is given. docs/e2e/compose-tap-last-word.spec.ts has real taps.
const schema = new Schema({ nodes: { doc: { content: 'paragraph+' }, paragraph: { content: 'text*', toDOM: () => ['p', 0] }, text: {} } });
const p = (words: string) => schema.node('paragraph', null, [schema.text(words)]);
const END = 9; // "First one" ends at 10; 9 is before its last letter.
let view: EditorView;
let lines: HTMLElement[];

const touch = (type: string, fingers: number, clientX = 0) => {
	const e = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches: Array.from({ length: fingers }, () => ({ clientX, clientY: 0 })), changedTouches: [{ clientX, clientY: 0 }] });
	lines[0].dispatchEvent(e);
};
const mouse = (type: string, init: MouseEventInit = {}, on: Element = lines[0]) => on.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, detail: 1, ...init }));
/** Safari's wrong place: the end of the last line. */
const wrong = () => document.getSelection()?.collapse(lines[1].firstChild, 6);
const caret = () => {
	const s = document.getSelection() as Selection;
	return [lines.findIndex((l) => l.contains(s.anchorNode)), s.anchorOffset];
};

// What prosemirror-view calls on a mouse press and jsdom has not got.
(Selection.prototype as { modify?: () => void }).modify ??= () => {};
window.scrollBy = () => {};

beforeEach(() => {
	vi.useFakeTimers();
	view = new EditorView(document.body, { state: EditorState.create({ doc: schema.node('doc', null, [p('First one'), p('Second')]), plugins: [tapCaretPlugin()] }) });
	Object.defineProperty(view.dom, 'isContentEditable', { value: true });
	lines = [...view.dom.querySelectorAll('p')];
	for (const l of lines) Object.defineProperty(l, 'isContentEditable', { value: true });
	view.posAtCoords = () => ({ pos: END, inside: 0, affinity: 1 });
	view.coordsAtPos = () => ({ left: 0, right: 0, top: 0, bottom: 20 });
	view.focus();
});
afterEach(() => {
	view.destroy();
	vi.useRealTimers();
});

describe('a tap whose caret Safari put in another line', () => {
	it('goes back to the tapped letter, and ProseMirror knows it at once', () => {
		touch('touchstart', 1);
		touch('touchend', 0);
		mouse('mousedown');
		wrong();
		mouse('mouseup');
		expect(caret()).toEqual([0, END - 1]);
		expect(view.state.selection.head).toBe(END);
	});

	it('goes back when the tap gave the focus and Safari put the caret where it had been left', () => {
		wrong();
		view.dom.blur();
		wrong();
		touch('touchstart', 1);
		touch('touchend', 0);
		mouse('mousedown');
		view.dom.focus();
		wrong();
		mouse('mouseup');
		expect(caret()).toEqual([0, END - 1]);
	});

	it('is left where Safari put it inside the tapped line', () => {
		touch('touchstart', 1);
		touch('touchend', 0);
		mouse('mousedown');
		document.getSelection()?.collapse(lines[0].firstChild, 5);
		mouse('mouseup');
		expect(caret()).toEqual([0, 5]);
	});
});

describe('a tap in a paragraph of several lines', () => {
	// Tight lines, as in a title: each line's box reaches into the next line.
	it.each([2, 10, 17])('goes back to the tapped line when Safari put the caret in the next one, tapped %i px down', (clientY) => {
		view.coordsAtPos = (pos) => ({ left: 0, right: 0, top: pos < 5 ? 19 : 0, bottom: pos < 5 ? 39 : 20 });
		touch('touchstart', 1);
		touch('touchend', 0);
		mouse('mousedown', { clientY });
		document.getSelection()?.collapse(lines[0].firstChild, 1);
		mouse('mouseup', { clientY });
		expect(caret()).toEqual([0, END - 1]);
	});
});

describe('a tap with the editor focused, whose caret stands where it stood', () => {
	beforeEach(() => {
		wrong();
		touch('touchstart', 1);
		touch('touchend', 0);
		mouse('mousedown');
		mouse('mouseup');
		expect(caret()).toEqual([1, 6]);
	});

	it('goes to the tapped letter when nothing moves it', () => {
		vi.advanceTimersByTime(250);
		expect(caret()).toEqual([0, END - 1]);
		expect(view.state.selection.head).toBe(END);
	});

	it('goes there before the next key types', () => {
		lines[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'z', bubbles: true }));
		expect(caret()).toEqual([0, END - 1]);
	});

	it('is left where an iPhone then puts it, in the tapped line', () => {
		document.getSelection()?.collapse(lines[0].firstChild, 5);
		document.dispatchEvent(new Event('selectionchange'));
		vi.advanceTimersByTime(250);
		expect(caret()).toEqual([0, 5]);
	});

	it('comes back when an iPhone then puts it in another line', () => {
		document.getSelection()?.collapse(lines[1].firstChild, 0);
		document.dispatchEvent(new Event('selectionchange'));
		expect(caret()).toEqual([0, END - 1]);
	});

	it.each<[string, () => void]>([
		['another touch came', () => touch('touchstart', 1)],
		['the text changed', () => { view.dispatch(view.state.tr.insertText('x', 1)); wrong(); }],
		['the keyboard went away', () => { view.dom.blur(); wrong(); }],
		['text was selected', () => document.getSelection()?.setBaseAndExtent(lines[1].firstChild as Node, 0, lines[1].firstChild as Node, 6)],
	])('is left alone when %s', (_what, act) => {
		act();
		vi.advanceTimersByTime(250);
		expect(caret()[0]).toBe(1);
	});
});

// With the keyboard up, iOS can answer a tap with its text gesture alone: no mouse events, no click.
describe('a tap in the focused editor that sends no mouse events', () => {
	const gesture = () => {
		wrong();
		document.dispatchEvent(new Event('selectionchange'));
	};
	const tap = () => {
		touch('touchstart', 1);
		touch('touchend', 0);
	};
	beforeEach(() => document.getSelection()?.collapse(lines[0].firstChild, 2));

	it('goes back to the tapped letter when the gesture puts the caret in another line', () => {
		tap();
		vi.advanceTimersByTime(350);
		gesture();
		expect(caret()).toEqual([0, END - 1]);
		expect(view.state.selection.head).toBe(END);
	});

	it.each<[string, () => void]>([
		['in the end', () => vi.advanceTimersByTime(700)],
		['before the next key types', () => lines[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'z', bubbles: true }))],
	])('goes there %s when the wrong place is where the caret stood', (_what, then) => {
		wrong();
		tap();
		then();
		expect(caret()).toEqual([0, END - 1]);
	});

	it('comes back under the finger when the gesture also scrolled to its caret', () => {
		const pane = document.body;
		Object.defineProperty(pane, 'scrollHeight', { value: 900, configurable: true });
		pane.style.overflowY = 'auto';
		let top = 100;
		lines[0].getBoundingClientRect = () => ({ top }) as DOMRect;
		const by = vi.fn();
		pane.scrollBy = by;
		tap();
		top = -300;
		gesture();
		expect(by.mock.calls).toEqual([[{ top: -400, behavior: 'instant' }]]);
		expect(caret()).toEqual([0, END - 1]);
		pane.style.overflowY = '';
	});

	it.each<[string, () => void]>([
		['a touch outside the editor', () => void document.body.dispatchEvent(new Event('touchstart', { bubbles: true }))],
		['a button that moves the caret', () => view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 17)))],
	])('does not undo a move that follows %s', (_what, act) => {
		tap();
		vi.advanceTimersByTime(300);
		act();
		wrong();
		document.dispatchEvent(new Event('selectionchange'));
		vi.advanceTimersByTime(700);
		expect(caret()).toEqual([1, 6]);
	});

	it('goes back also when it follows another tap at once, elsewhere on the page', () => {
		touch('touchstart', 1, 200);
		touch('touchend', 0, 200);
		vi.advanceTimersByTime(100);
		tap();
		gesture();
		expect(caret()).toEqual([0, END - 1]);
	});

	it('is left where the gesture put it inside the tapped line', () => {
		tap();
		document.getSelection()?.collapse(lines[0].firstChild, 5);
		document.dispatchEvent(new Event('selectionchange'));
		vi.advanceTimersByTime(700);
		expect(caret()).toEqual([0, 5]);
	});

	it.each<[string, () => void]>([
		['a press and hold', () => { touch('touchstart', 1); vi.advanceTimersByTime(600); touch('touchend', 0); }],
		['a drag', () => { touch('touchstart', 1); touch('touchend', 0, 40); }],
		['a double tap', () => { tap(); vi.advanceTimersByTime(100); tap(); }],
		['a touch that stops a scroll', () => { view.dom.dispatchEvent(new Event('scroll')); vi.advanceTimersByTime(50); tap(); }],
		['two fingers', () => { touch('touchstart', 1); touch('touchstart', 2); touch('touchend', 1); touch('touchend', 0); }],
		['a touch something else answered', () => { lines[0].addEventListener('touchend', (e) => e.preventDefault()); tap(); }],
		['a tap while text is selected', () => { document.getSelection()?.setBaseAndExtent(lines[0].firstChild as Node, 0, lines[0].firstChild as Node, 5); tap(); }],
		['a tap while the editor is not focused', () => { view.dom.blur(); tap(); }],
	])('%s is left to the browser', (_what, act) => {
		act();
		gesture();
		vi.advanceTimersByTime(700);
		expect(caret()).toEqual([1, 6]);
	});
});

describe('left to the browser', () => {
	it('a tap that ended an input method\'s composition', () => {
		let on = true;
		Object.defineProperty(view, 'composing', { get: () => on });
		touch('touchstart', 1);
		on = false;
		touch('touchend', 0);
		mouse('mousedown');
		wrong();
		mouse('mouseup');
		expect(caret()).toEqual([1, 6]);
	});

	it.each<[string, () => void]>([
		['a mouse', () => { mouse('mousedown'); wrong(); mouse('mouseup'); }],
		['a press long after the finger lifted', () => { touch('touchstart', 1); touch('touchend', 0); vi.advanceTimersByTime(400); mouse('mousedown'); wrong(); mouse('mouseup'); }],
		['two fingers', () => { touch('touchstart', 1); touch('touchstart', 2); touch('touchend', 1); touch('touchend', 0); mouse('mousedown'); wrong(); mouse('mouseup'); }],
		['a touch the browser took for a scroll', () => { touch('touchstart', 1); touch('touchcancel', 0); mouse('mousedown'); wrong(); mouse('mouseup'); }],
		['the second tap of a double tap, when Safari does not count it', () => { touch('touchstart', 1); touch('touchend', 0); vi.advanceTimersByTime(100); touch('touchstart', 1); touch('touchend', 0); mouse('mousedown'); wrong(); mouse('mouseup'); }],
		['the second tap of a double tap', () => { touch('touchstart', 1); touch('touchend', 0); mouse('mousedown', { detail: 2 }); wrong(); mouse('mouseup', { detail: 2 }); }],
		['a press something else answered', () => { touch('touchstart', 1); touch('touchend', 0); lines[0].addEventListener('mousedown', (e) => e.preventDefault()); mouse('mousedown'); wrong(); mouse('mouseup'); }],
		['a tap outside every line', () => { touch('touchstart', 1); touch('touchend', 0); mouse('mousedown', {}, view.dom); wrong(); mouse('mouseup', {}, view.dom); }],
	])('%s', (_what, act) => {
		act();
		expect(caret()).toEqual([1, 6]);
	});

	it('selected text', () => {
		touch('touchstart', 1);
		touch('touchend', 0);
		mouse('mousedown');
		document.getSelection()?.setBaseAndExtent(lines[1].firstChild as Node, 0, lines[1].firstChild as Node, 6);
		mouse('mouseup');
		expect(document.getSelection()?.toString()).toBe('Second');
	});
});
