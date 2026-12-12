import { fireEvent, render } from '@testing-library/react';
import type { EditorView } from 'prosemirror-view';
import { describe, expect, it, vi } from 'vitest';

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

// THE TITLE ROW (engineering/decisions/2026-12-11-lente-deck-state-machine.md §3.4): a slide with no heading shows its
// title at the top of the slide editor, prefilled with a guess marked as one; Done writes `title=` into the slide's
// record and nothing is written before it. A slide with a heading shows no row: its heading is its title.

const QUOTE = '<!-- @meta{layout=quote} -->\n\n> The signal was always there.\n\n— Mara Okafor, artistic director';
const DECK = ['## A titled slide\n\nBody.', QUOTE].join('\n\n---\n\n');
const rowOf = (view: EditorView, slide: number) => view.dom.querySelectorAll('.cs-slide')[slide].querySelector(':scope > .cs-slide-bar .cs-sb-title') as HTMLElement;

describe('ComposeView — the title row', () => {
	it('hides on a slide with a heading and shows the guess, tagged, on one without', async () => {
		render(<ComposeView source={DECK} onChange={() => {}} />);
		const view = liveView;
		if (!view) throw new Error('no live ProseMirror view');
		expect(rowOf(view, 0).hidden).toBe(true);
		const row = rowOf(view, 1);
		expect(row.hidden).toBe(false);
		// The guess comes from the lint core, loaded on demand: the field fills in once it arrives.
		await vi.waitFor(() => expect((row.querySelector('input') as HTMLInputElement).value).toBe('Mara Okafor, artistic director'), { timeout: 15000 });
		expect((row.querySelector('.cs-title-tag') as HTMLElement).hidden).toBe(false);
	});

	it('writes nothing until Done, then writes the title into the record, never drawn', async () => {
		const onChange = vi.fn();
		render(<ComposeView source={DECK} onChange={onChange} />);
		const view = liveView;
		if (!view) throw new Error('no live ProseMirror view');
		const row = rowOf(view, 1);
		const input = row.querySelector('input') as HTMLInputElement;
		await vi.waitFor(() => expect(input.value).not.toBe(''), { timeout: 15000 });
		input.focus();
		fireEvent.input(input, { target: { value: 'Customer voice' } });
		expect(onChange).not.toHaveBeenCalled();
		fireEvent.click(row.querySelector('.cs-title-done') as HTMLButtonElement);
		// The writer (docs/src/components/studio/slide-title-edit.mjs) loads on the first Done, so the title lands when it arrives.
		await vi.waitFor(() => expect((view.state.doc.child(1).attrs.directives as string[]).join('\n')).toContain('title=Customer voice'), { timeout: 15000 });
		const dirs = view.state.doc.child(1).attrs.directives as string[];
		expect(dirs.join('\n')).toContain('layout=quote');
		// Saved: the field shows the recorded title, no longer a guess, and Done waits for a change.
		expect((rowOf(view, 1).querySelector('.cs-title-tag') as HTMLElement).hidden).toBe(true);
		expect((rowOf(view, 1).querySelector('.cs-title-done') as HTMLButtonElement).disabled).toBe(true);
	});
});
