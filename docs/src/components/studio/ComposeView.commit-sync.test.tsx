import { act, fireEvent, render, screen } from '@testing-library/react';
import type { EditorView } from 'prosemirror-view';
import * as React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Every ProseMirror view the component builds, and each document it is given, so a test can say WHEN the editor got
// a new text and WHICH view got it. (No other handle reaches the live view: see ComposeView.sync.test.tsx.)
const views: EditorView[] = [];
const updates: { view: number; text: string }[] = [];
/** Makes the next views fail to build, which leaves Compose on its plain-text fallback. */
const failBuild = { on: false };
vi.mock('prosemirror-view', async (importOriginal) => {
	const actual = await importOriginal<typeof import('prosemirror-view')>();
	class CapturingView extends actual.EditorView {
		constructor(...args: ConstructorParameters<typeof actual.EditorView>) {
			if (failBuild.on) throw new Error('no view');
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
	failBuild.on = false;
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
});

// THE STUDIO TAKES COMPOSE'S TYPING AS A TRANSITION (StudioShell.tsx setSourceFromCompose), so `source` can trail the editor:
// the author typed A then B, and a render carrying A commits after the editor already shows B. `latestValue` is the shell's
// newest text, as it is for the Markdown editor (editor-value-echo.test.tsx).
describe('Compose while `source` trails its typing', () => {
	const type = (text: string) => {
		const v = views.at(-1) as EditorView;
		v.dispatch(v.state.tr.insertText(text, v.state.doc.content.size - 2));
	};
	const shown = () => views.at(-1)?.state.doc.textContent ?? '';

	it('a render of text the author has typed past does not take the last keys back', () => {
		const emitted: string[] = [];
		const ui = (src: string) => <ComposeView source={src} latestValue={() => emitted.at(-1) ?? src} onChange={(s) => emitted.push(s)} />;
		const { rerender } = render(ui(deck('body two')));
		act(() => type('A'));
		act(() => type('B'));
		expect(emitted).toHaveLength(2);
		const both = shown();
		expect(both).toContain('A');
		expect(both).toContain('B');
		rerender(ui(emitted[0]));
		expect(shown(), 'the trailing render undid the last key').toBe(both);
		rerender(ui(emitted[1]));
		expect(shown()).toBe(both);
		// A real outside change after it still lands.
		const outside = emitted[1].replace('body one', 'body one OUTSIDE');
		emitted.push(outside);
		rerender(ui(outside));
		expect(shown()).toContain('OUTSIDE');
	});

	it('a view built while `source` trails starts from the newest text', () => {
		render(<ComposeView source={deck('body two')} latestValue={() => deck('body two NEWEST')} onChange={() => {}} />);
		expect(shown(), 'the view was seeded from the trailing render').toContain('NEWEST');
	});
});

// The shell renders `typing` behind the next key, so only a key's own edit may say it: anything else can be followed at once
// by a click that reads the rendered text (a note saved as a press takes its focus), or is a field React controls.
describe('what Compose calls typing', () => {
	const typed = () => {
		const metas: (boolean | undefined)[] = [];
		const texts: string[] = [];
		render(<ComposeView source={deck('body two')} onChange={(s, meta) => { texts.push(s); metas.push(meta?.typing); }} />);
		return { metas, texts, view: views.at(-1) };
	};

	it('an edit is typing only while the text surface has the focus', () => {
		const { metas, view } = typed();
		const v = view as EditorView;
		const focus = vi.spyOn(v, 'hasFocus');
		focus.mockReturnValue(true);
		act(() => v.dispatch(v.state.tr.insertText('A', v.state.doc.content.size - 2)));
		focus.mockReturnValue(false);
		act(() => v.dispatch(v.state.tr.insertText('B', v.state.doc.content.size - 2)));
		expect(metas).toEqual([true, undefined]);
	});

	it('the plain-text fallback never says typing: React puts a controlled field back to a value that trails it', () => {
		failBuild.on = true;
		const { metas, texts, view } = typed();
		expect(view).toBeUndefined();
		fireEvent.change(screen.getByRole('textbox', { name: 'Deck source' }), { target: { value: 'plain' } });
		expect(texts).toEqual(['plain']);
		expect(metas).toEqual([undefined]);
	});
});
