import { fireEvent, render } from '@testing-library/react';
import * as React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { type ComposeHandle, ComposeView } from './ComposeView';

// THE SLIDE'S TITLE IN COMPOSE (design/editorial.md §One title per slide, one heading per pane). A slide that draws a title
// (its `##`) is edited where it is drawn, and shows no field. A slide that draws none shows its title in the spot a drawn one
// would take, labeled "Title · not shown": the recorded `title=`, else the fill rule's suggestion, which is never written
// until the author types. An empty slide shows no field, so a blank deck's first letter does not move.

const QUOTE = '<!-- @meta{layout=quote} -->\n\n> The signal was always there.\n\n— Mara Okafor, artistic director';
const PANES = '<!-- @meta{columns} -->\n\n### Before\n\n- 1,240 tickets\n\n### After\n\n- 610 tickets';
const DECK = ['## A titled slide\n\nBody.', QUOTE, PANES].join('\n\n---\n\n');

function mount(source = DECK, onChange = vi.fn()) {
	const ref = React.createRef<ComposeHandle>();
	const view = render(<ComposeView ref={ref} source={source} onChange={onChange} />);
	const handle = ref.current;
	if (!handle) throw new Error('no Compose handle');
	return { handle, onChange, view };
}

const fields = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('.cs-slide-title')];
const inputOf = (field: HTMLElement) => field.querySelector('input') as HTMLInputElement;

describe('ComposeView — the slide title', () => {
	it('reads a heading as the title, and suggests one for a slide without', async () => {
		const { handle } = mount();
		expect(await handle.titleOf(0)).toEqual({ heading: true, recorded: '', guess: null });
		expect(await handle.titleOf(1)).toEqual({ heading: false, recorded: '', guess: 'Mara Okafor, artistic director' });
		// A pane's `###` is that pane's heading, never the slide's title: the fill rule's last step names it.
		expect(await handle.titleOf(2)).toEqual({ heading: false, recorded: '', guess: 'Columns · slide 3' });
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
		expect(await handle.setTitle(1, 'Customer voice')).toBe(false);
		expect(await handle.setTitle(1, '   ')).toBe(true);
		expect(await handle.titleOf(1)).toEqual({ heading: false, recorded: '', guess: 'Mara Okafor, artistic director' });
	});

	it('shows a "Title · not shown" field only on a slide that draws no title', async () => {
		const { view, handle } = mount();
		await handle.titleOf(1); // the lint core, for the suggestion
		await vi.waitFor(() => expect(fields(view.container)).toHaveLength(2));
		const [quote, panes] = fields(view.container);
		expect(quote.textContent).toContain('Title · not shown');
		await vi.waitFor(() => expect(inputOf(quote).value).toBe('Mara Okafor, artistic director'));
		expect(quote.hasAttribute('data-guess')).toBe(true);
		expect(inputOf(panes).value).toBe('Columns · slide 3');
	});

	it('shows no field on an empty slide, or on a plain slide, which takes its title as a typed ##', () => {
		expect(fields(mount('\n').view.container)).toHaveLength(0);
		expect(fields(mount('Just a line of text.').view.container)).toHaveLength(0);
		// A plain slide that already holds a recorded title shows it, so it can be edited.
		expect(fields(mount('<!-- @meta{title=Kept} -->\n\nJust a line of text.').view.container)).toHaveLength(1);
	});

	it('never writes an untouched suggestion; typing writes after a pause, and Escape puts the field back', async () => {
		const { view, handle, onChange } = mount();
		await handle.titleOf(1);
		await vi.waitFor(() => expect(inputOf(fields(view.container)[0]).value).toBe('Mara Okafor, artistic director'));
		const input = inputOf(fields(view.container)[0]);
		input.focus();
		fireEvent.blur(input);
		expect(onChange).not.toHaveBeenCalled();
		input.focus();
		fireEvent.input(input, { target: { value: 'Audiences remember feeling' } });
		await vi.waitFor(() => expect(onChange.mock.calls.at(-1)?.[0] as string).toContain('title=Audiences remember feeling'), { timeout: 2000 });
		expect(await handle.titleOf(1)).toEqual({ heading: false, recorded: 'Audiences remember feeling', guess: null });
		// Escape restores what the field held at focus: the record had no title, so the title comes back out.
		fireEvent.input(input, { target: { value: 'Something else' } });
		fireEvent.keyDown(input, { key: 'Escape' });
		await vi.waitFor(async () => expect(await handle.titleOf(1)).toEqual({ heading: false, recorded: '', guess: 'Mara Okafor, artistic director' }));
	});
});
