import { render } from '@testing-library/react';
import type { EditorView } from 'prosemirror-view';
import * as React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Every ProseMirror view the component builds, and each document it is given, so a test can say WHEN the editor got
// a new text and WHICH view got it. (No other handle reaches the live view: see ComposeView.sync.test.tsx.)
const views: EditorView[] = [];
const updates: { view: number; text: string }[] = [];
vi.mock('prosemirror-view', async (importOriginal) => {
	const actual = await importOriginal<typeof import('prosemirror-view')>();
	class CapturingView extends actual.EditorView {
		constructor(...args: ConstructorParameters<typeof actual.EditorView>) {
			super(...args);
			views.push(this as unknown as EditorView);
		}
		override updateState(state: Parameters<typeof actual.EditorView.prototype.updateState>[0]) {
			updates.push({ view: views.indexOf(this as unknown as EditorView), text: state.doc.textContent });
			super.updateState(state);
		}
	}
	return { ...actual, EditorView: CapturingView };
});

import { ComposeView } from './ComposeView';

const deck = (body: string) => ['<!-- @meta{layout=content} -->\n\n# One\n\nbody one', `<!-- @meta{layout=content} -->\n\n# Two\n\n${body}`].join('\n\n---\n\n');

/** Reads the editor in its own layout effect. Placed after Compose, it runs after Compose's layout effects in the same commit. */
function Probe({ seen }: { seen: string[] }) {
	React.useLayoutEffect(() => {
		seen.push(views.at(-1)?.state.doc.textContent ?? '');
	});
	return null;
}

beforeEach(() => {
	views.length = 0;
	updates.length = 0;
});

describe('Compose takes in an outside change inside the commit that brings it (filo-live.spec.ts, the IME test)', () => {
	it("a co-editor's change is in the editor before any input event can reach it", () => {
		const seen: string[] = [];
		const ui = (src: string) => (
			<>
				<ComposeView source={src} onChange={() => {}} />
				<Probe seen={seen} />
			</>
		);
		const { rerender } = render(ui(deck('body two')));
		// Synced in a passive effect, the editor still showed "body two" at this point of the commit: a composition event
		// landing here made the editor emit without the hold, and the session lost the co-editor's change.
		rerender(ui(deck('body two CO-EDITOR')));
		expect(seen.at(-1)).toContain('CO-EDITOR');
	});

	it('a deck switch never feeds the new deck into the old view before the old view is torn down', () => {
		const { rerender } = render(<ComposeView source={deck('ALPHA')} resetKey="alpha" onChange={() => {}} />);
		expect(views).toHaveLength(1);
		updates.length = 0;
		rerender(<ComposeView source={deck('BETA')} resetKey="beta" onChange={() => {}} />);
		expect(views).toHaveLength(2);
		expect(
			updates.filter((u) => u.view === 0 && u.text.includes('BETA')),
			'the old deck view was given the new deck',
		).toEqual([]);
		expect(views[1].state.doc.textContent).toContain('BETA');
	});

	it("the first edit after a deck switch says it was made on the new deck's text", () => {
		// A live session takes an edit only on a text it knows: made on the old deck's, a guest's first key was refused.
		const onChange = vi.fn();
		const { rerender } = render(<ComposeView source={deck('ALPHA')} resetKey="alpha" onChange={onChange} />);
		rerender(<ComposeView source={deck('BETA')} resetKey="beta" onChange={onChange} />);
		const { state } = views[1];
		views[1].dispatch(state.tr.insertText('x', state.doc.content.size - 3));
		expect(onChange).toHaveBeenCalledTimes(1);
		expect(onChange.mock.calls[0][2]).toBe(deck('BETA'));
	});
});
