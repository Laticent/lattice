import { render } from '@testing-library/react';
import { TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { describe, expect, it, vi } from 'vitest';

// The live ProseMirror view the component builds (the same capture ComposeView.sync.test.tsx uses).
let liveView: EditorView | null = null;
vi.mock('prosemirror-view', async (importOriginal) => {
	const actual = await importOriginal<typeof import('prosemirror-view')>();
	class CapturingView extends actual.EditorView {
		constructor(...args: ConstructorParameters<typeof actual.EditorView>) {
			super(...args);
			liveView = this as unknown as EditorView;
		}
	}
	return { ...actual, EditorView: CapturingView };
});

import { ComposeView } from './ComposeView';

// THE SLIDE TOOLBAR IS ONE SET OF BUTTONS ON EVERY SLIDE (owner, 2026-12-07: a stable width). The six styles are always
// there, in one order; the ones the block under the caret cannot take are disabled, and a table's or a fence's controls
// draw over them in the same cell, so the group never changes what it holds. The width itself is a browser measure:
// e2e/compose-toolbar-steady.spec.ts pins it across slides at three widths.

const DECK = ['<!-- @meta{layout=title} -->\n\n# One\n\n`EYEBROW`\n\nbody one', '- alpha\n- beta\n\n| A | B |\n|---|---|\n| 1 | 2 |'].join('\n\n---\n\n');
const ORDER = ['H1 heading', 'H2 section', '·e· eyebrow', '·s· subtitle', 'Key insight', 'Below-note'];

function caretIn(view: EditorView, slide: number, selector: string) {
	const el = view.dom.querySelectorAll('.cs-slide')[slide].querySelector(selector) as Node;
	const pos = view.posAtDOM(el, 0);
	view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(pos))));
}
const group = (view: EditorView, slide: number) => view.dom.querySelectorAll('.cs-slide')[slide].querySelector(':scope > .cs-slide-bar .cs-sb-format') as HTMLElement;
const names = (g: HTMLElement) => [...g.querySelectorAll('.cs-fmt-chips > .cs-fmt-btn')].map((b) => b.getAttribute('aria-label'));

describe('ComposeView — the slide toolbar holds one set of buttons', () => {
	it('shows all six styles in one order on every slide, disabling those the block cannot take', () => {
		render(<ComposeView source={DECK} onChange={() => {}} />);
		const view = liveView;
		if (!view) throw new Error('no live ProseMirror view');
		caretIn(view, 0, 'h1');
		const g0 = group(view, 0);
		expect(names(g0)).toEqual(ORDER);
		const h1 = g0.querySelector('[data-reg="h1"]') as HTMLButtonElement;
		expect(h1.getAttribute('aria-pressed'), 'the heading is H1').toBe('true');
		expect(h1.disabled).toBe(false);

		// A list item takes no style: the six stay, all disabled, none pressed.
		caretIn(view, 1, 'li p');
		const g1 = group(view, 1);
		expect(names(g1)).toEqual(ORDER);
		expect([...g1.querySelectorAll<HTMLButtonElement>('.cs-fmt-btn')].every((b) => b.disabled)).toBe(true);
		expect(g0.childElementCount, 'the slide that lost the caret drops its buttons').toBe(0);
	});

	it('draws a table\'s controls over the hidden styles, and gives them back when the caret leaves', () => {
		render(<ComposeView source={DECK} onChange={() => {}} />);
		const view = liveView;
		if (!view) throw new Error('no live ProseMirror view');
		caretIn(view, 1, 'td');
		const g = group(view, 1);
		expect(g.dataset.island).toBe('table');
		expect(names(g), 'the styles stay in the group under the island').toEqual(ORDER);
		expect(g.querySelector(':scope > .cs-tblc-slot')).not.toBeNull();
		caretIn(view, 1, 'li p');
		expect(g.dataset.island).toBeUndefined();
		expect(g.querySelector(':scope > .cs-tblc-slot')).toBeNull();
		expect(names(g)).toEqual(ORDER);
	});
});
