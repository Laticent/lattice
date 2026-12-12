import { Schema } from 'prosemirror-model';
import { EditorState, TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { afterEach, describe, expect, it } from 'vitest';
import { doubleClickCaretPlugin } from './double-click-caret';

const schema = new Schema({
	nodes: { doc: { content: 'paragraph+' }, paragraph: { content: 'text*', toDOM: () => ['p', 0] }, text: {} },
});
// Two paragraphs, "one two" and "three": 1 to 8 is inside the first, 9 is the gap between them, 10 to 15 the second.
const doc = schema.node('doc', null, [schema.node('paragraph', null, [schema.text('one two')]), schema.node('paragraph', null, [schema.text('three')])]);
let view: EditorView | null = null;
afterEach(() => {
	view?.destroy();
	view = null;
});
function mount(from: number, to = from): EditorView {
	const state = EditorState.create({ doc, plugins: [doubleClickCaretPlugin()], selection: TextSelection.create(doc, from, to) });
	view = new EditorView(document.createElement('div'), { state });
	return view;
}
/** What prosemirror-view does on a double click's mouseup: ask the `handleDoubleClick` props. */
function doubleClick(v: EditorView, pos: number): boolean {
	return v.someProp('handleDoubleClick', (f) => f(v, pos, new MouseEvent('mouseup'))) ?? false;
}

describe('doubleClickCaretPlugin', () => {
	it('puts the caret at a click that landed outside the selection, as a single click does', () => {
		const v = mount(12); // the caret in "three"
		expect(doubleClick(v, 3)).toBe(true);
		expect(v.state.selection.from).toBe(3);
		expect(v.state.selection.empty).toBe(true);
	});
	it('finds the nearest text for a click between blocks, where no word is', () => {
		const v = mount(12);
		expect(doubleClick(v, 9)).toBe(true); // the gap between the paragraphs
		expect(v.state.selection.empty).toBe(true);
		expect(v.state.selection.$from.parent.isTextblock).toBe(true);
		expect(v.state.selection.from).not.toBe(12);
	});
	it('leaves a word selection alone: a real double click on a word keeps its word', () => {
		const v = mount(5, 8); // "two", the word prosemirror-view selected
		expect(doubleClick(v, 6)).toBe(false);
		expect([v.state.selection.from, v.state.selection.to]).toEqual([5, 8]);
	});
	it('marks the move as a pointer move', () => {
		const v = mount(12);
		let pointer: unknown;
		v.setProps({
			dispatchTransaction: (tr) => {
				pointer = tr.getMeta('pointer');
				v.updateState(v.state.apply(tr));
			},
		});
		doubleClick(v, 3);
		expect(pointer).toBe(true);
	});
});
