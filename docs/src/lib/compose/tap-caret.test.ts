// @vitest-environment jsdom
import { Schema } from 'prosemirror-model';
import { EditorState } from 'prosemirror-state';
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

const touch = (type: string, fingers: number) => {
	const e = new Event(type, { bubbles: true }) as Event & { touches: unknown[] };
	e.touches = Array.from({ length: fingers }, () => ({ clientX: 0, clientY: 0 }));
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
	it('goes back to the tapped line when Safari put the caret in the next one', () => {
		view.coordsAtPos = (pos) => ({ left: 0, right: 0, top: pos < 5 ? 40 : 0, bottom: pos < 5 ? 60 : 20 });
		touch('touchstart', 1);
		touch('touchend', 0);
		mouse('mousedown', { clientY: 10 });
		document.getSelection()?.collapse(lines[0].firstChild, 1);
		mouse('mouseup', { clientY: 10 });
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
