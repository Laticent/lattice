import { render } from '@testing-library/react';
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

// THE NOTES ROW: each slide Compose can write offers the notes it lacks, in one order, and a click writes that note at the slide's
// end, open. The browser half (focus, typing, the empty note taken back) is e2e/compose-notes-row.spec.ts.

const DECK = '## One\n\nBody one.\n\n<!-- @note{old note} -->\n\n---\n\n## Two\n\n- alpha\n- beta\n';
const adders = (view: EditorView, i: number) => [...view.dom.querySelectorAll('.cs-slide')[i].querySelectorAll('.cs-notes-add-btn')];

describe('ComposeView — the notes row', () => {
	it('offers each slide the notes it lacks, and a click writes one at the slide end', () => {
		render(<ComposeView source={DECK} onChange={() => {}} />);
		const view = liveView;
		if (!view) throw new Error('no live ProseMirror view');
		expect(adders(view, 0).map((b) => (b as HTMLElement).dataset.label)).toEqual(['+ say', '+ handout', '+ alt']);
		expect(adders(view, 1).map((b) => b.getAttribute('aria-label'))).toEqual(['Add a say note', 'Add a handout note', 'Add an alt note', 'Add a speaker note']);

		(adders(view, 1)[0] as HTMLButtonElement).click();
		const two = view.state.doc.child(1);
		const last = two.child(two.childCount - 1);
		expect(last.type.name).toBe('comment');
		expect(last.attrs.text).toBe('<!-- @say{} -->');
		expect(adders(view, 1).map((b) => (b as HTMLElement).dataset.label)).toEqual(['+ handout', '+ alt', '+ note']);
	});
});
