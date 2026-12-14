import { render } from '@testing-library/react';
import * as React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { type ComposeHandle, ComposeView } from './ComposeView';

// THE SLIDE'S TITLE, as Compose reads and writes it for the layout menu (engineering/decisions/2026-12-11-lente-deck-state-machine.md
// §3.4; LayoutMenu.tsx draws the field). A slide with a heading has its heading as its title; one without gets a guess from its
// own words. Writing puts `title=` into the slide's record, never drawn. The field lived in a row on each slide's top edge until
// the owner moved it into the layout menu (2026-12-13), so no slide in Compose draws one now.

const QUOTE = '<!-- @meta{layout=quote} -->\n\n> The signal was always there.\n\n— Mara Okafor, artistic director';
const DECK = ['## A titled slide\n\nBody.', QUOTE].join('\n\n---\n\n');

function mount(onChange = vi.fn()) {
	const ref = React.createRef<ComposeHandle>();
	const view = render(<ComposeView ref={ref} source={DECK} onChange={onChange} />);
	const handle = ref.current;
	if (!handle) throw new Error('no Compose handle');
	return { handle, onChange, view };
}

describe('ComposeView — the slide title for the layout menu', () => {
	it('draws no title row on any slide', () => {
		const { view } = mount();
		expect(view.container.querySelector('.cs-sb-title, .cs-title-input')).toBeNull();
	});

	it('reads a heading as the title, and guesses one for a slide without', async () => {
		const { handle } = mount();
		expect(await handle.titleOf(0)).toEqual({ heading: true, recorded: '', guess: null });
		// The guess comes from the lint core, loaded on demand.
		expect(await handle.titleOf(1)).toEqual({ heading: false, recorded: '', guess: 'Mara Okafor, artistic director' });
		expect(await handle.titleOf(5)).toBeNull();
	});

	it('writes the title into the record, keeps the layout, and reads it back as recorded', async () => {
		const { handle, onChange } = mount();
		expect(await handle.setTitle(1, '  Customer   voice ')).toBe(true);
		await vi.waitFor(() => expect(onChange).toHaveBeenCalled());
		const src = onChange.mock.calls.at(-1)?.[0] as string;
		expect(src).toContain('title=Customer voice');
		expect(src).toContain('layout=quote');
		expect(await handle.titleOf(1)).toEqual({ heading: false, recorded: 'Customer voice', guess: null });
		// The same title again changes nothing.
		expect(await handle.setTitle(1, 'Customer voice')).toBe(false);
		// '' takes it back out (the menu's Escape), keeping the rest of the record.
		expect(await handle.setTitle(1, '   ')).toBe(true);
		expect(await handle.titleOf(1)).toEqual({ heading: false, recorded: '', guess: 'Mara Okafor, artistic director' });
		expect(onChange.mock.calls.at(-1)?.[0] as string).toContain('layout=quote');
	});
});
