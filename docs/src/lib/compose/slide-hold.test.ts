// @vitest-environment jsdom
import { Schema } from 'prosemirror-model';
import { EditorState, Plugin, TextSelection, type Transaction } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { updateHoldingSlide } from './slide-hold';

const schema = new Schema({
	nodes: { doc: { content: 'slide+' }, slide: { content: 'p+', toDOM: () => ['section', 0] }, p: { content: 'text*', toDOM: () => ['p', 0] }, text: {} },
});
const slide = (...lines: string[]) => schema.node('slide', null, lines.map((t) => schema.node('p', null, [schema.text(t)])));

type Style = { overflowAnchor?: string };
/** A plugin that answers a marked transaction with a scroll of its own. */
const asksLater = new Plugin({ appendTransaction: (trs, _old, now) => (trs.some((tr) => tr.getMeta('later')) ? now.tr.scrollIntoView() : null) });
let view: EditorView;
/** What the property said while the view was being updated. */
let during: unknown[];
/** How far the update moves the second slide on screen. */
let shift: number;
const scrolled = vi.fn();

beforeEach(() => {
	during = [];
	shift = 0;
	scrolled.mockReset();
	const pane = document.body.appendChild(document.createElement('div'));
	pane.style.overflowY = 'auto';
	Object.defineProperties(pane, { scrollHeight: { value: 900 }, clientHeight: { value: 300 }, scrollBy: { value: scrolled } });
	view = new EditorView(pane, {
		state: EditorState.create({ doc: schema.node('doc', null, [slide('One', 'Two'), slide('Three')]), plugins: [asksLater] }),
		dispatchTransaction: (tr) => apply(tr),
	});
	// A browser without the property. jsdom has it.
	Object.defineProperty(view.dom, 'style', { value: {} });
	let updated = 0;
	(view.nodeDOM(12) as Element).getBoundingClientRect = () => ({ top: 200 + (updated ? shift : 0) }) as DOMRect;
	const apply = (tr: Transaction) => {
		const next = view.state.apply(tr);
		updateHoldingSlide(view, next, () => {
			during.push((view.dom.style as Style).overflowAnchor);
			view.updateState(next);
			updated++;
		});
	};
});
afterEach(() => {
	view.destroy();
	document.body.replaceChildren();
});

const caretTo = (pos: number, tr = view.state.tr) => tr.setSelection(TextSelection.create(tr.doc, pos));

describe('a caret that moves to another slide', () => {
	it("turns ProseMirror's own hold off for that one update", () => {
		view.dispatch(caretTo(14));
		expect(during).toEqual(['']);
		expect((view.dom.style as Style).overflowAnchor).toBeUndefined();
		expect(scrolled).not.toHaveBeenCalled();
	});
	it('holds the slide it moves to', () => {
		shift = -24;
		view.dispatch(caretTo(14));
		expect(scrolled).toHaveBeenCalledExactlyOnceWith({ top: -24, behavior: 'instant' });
	});
	it('puts the property back when the update throws', () => {
		const tr = caretTo(14);
		expect(() => updateHoldingSlide(view, view.state.apply(tr), () => { throw new Error('no'); })).toThrow('no');
		expect((view.dom.style as Style).overflowAnchor).toBeUndefined();
	});
});

describe('left to ProseMirror or the browser', () => {
	it.each([
		['a caret that stays on its slide', () => caretTo(7)],
		['an edit', () => caretTo(14, view.state.tr.insertText('x', 2)).insertText('y', 2)],
		['a move that asks for a scroll', () => caretTo(14).scrollIntoView()],
		['a move that a plugin answers with a scroll', () => caretTo(14).setMeta('later', true)],
	])('%s', (_what, tr) => {
		shift = -24;
		view.dispatch(tr());
		expect(during).toEqual([undefined]);
		expect(scrolled).not.toHaveBeenCalled();
	});
	it('a browser with overflow-anchor', () => {
		shift = -24;
		(view.dom.style as Style).overflowAnchor = 'auto';
		view.dispatch(caretTo(14));
		expect(during).toEqual(['auto']);
		expect(scrolled).not.toHaveBeenCalled();
	});
});
