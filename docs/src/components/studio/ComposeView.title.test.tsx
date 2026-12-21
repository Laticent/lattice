import { fireEvent, render } from '@testing-library/react';
import * as React from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { PaneCatalogRow } from '@/lib/compose/pane-needs';
import { type ComposeHandle, ComposeView, titlelessComponents } from './ComposeView';

// THE SLIDE'S TITLE IN COMPOSE (design/editorial.md §One title per slide, one heading per pane). A slide that draws a title
// (its `##`) is edited where it is drawn, and shows no field. A slide that draws none shows its title in the spot a drawn one
// would take, labeled "Title · not shown": the recorded `title=`, else the fill rule's suggestion, which is never written
// until the author types. An empty slide shows no field, so a blank deck's first letter does not move.

const QUOTE = '<!-- @meta{layout=quote} -->\n\n> The signal was always there.\n\n— Mara Okafor, artistic director';
const PANES = '<!-- @meta{columns} -->\n\n### Before\n\n- 1,240 tickets\n\n### After\n\n- 610 tickets';
const DECK = ['## A titled slide\n\nBody.', QUOTE, PANES].join('\n\n---\n\n');

// The catalog rows the field reads (the real ones come from the Studio's fetch): a component whose slot is the slide's `h2`
// draws a title; `quote` has none.
const CATALOG: PaneCatalogRow[] = [
	{ name: 'content', slots: { heading: { selector: 'h2' } } },
	{ name: 'columns', slots: { heading: { selector: 'h2' }, pane: { selector: 'lat-pane' } } },
	{ name: 'image', slots: { heading: { selector: 'h1, h2' }, image: { selector: '.lattice-bg' } } },
	{ name: 'quote', slots: { quotation: { selector: 'blockquote > p' }, attribution: { selector: 'blockquote + p' } } },
];

function mount(source = DECK, onChange = vi.fn()) {
	const ref = React.createRef<ComposeHandle>();
	const view = render(<ComposeView ref={ref} source={source} onChange={onChange} paneCatalog={CATALOG} />);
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

	it("boxes a slide's drawn title and labels it Title, as a pane's heading is labeled Heading", () => {
		const { view } = mount();
		const boxed = [...view.container.querySelectorAll<HTMLElement>('.cs-slide-heading')];
		expect(boxed.map((h) => [h.tagName, h.getAttribute('data-pane-label'), h.textContent])).toEqual([['H2', 'Title', 'A titled slide']]);
		const panes = mount(`<!-- @meta{columns} -->\n\n## Tickets halved\n\n### Before\n\n- 1,240\n\n### After\n\n- 610`).view.container;
		expect([...panes.querySelectorAll('.cs-slide-heading')].map((h) => h.textContent)).toEqual(['Tickets halved']);
		expect([...panes.querySelectorAll('.cs-pane-title')].map((h) => h.getAttribute('data-pane-label'))).toEqual(['Heading', 'Heading']);
	});

	it('reads which components draw no title from the catalog', () => {
		expect([...titlelessComponents(CATALOG)]).toEqual(['quote']);
		expect([...titlelessComponents([])]).toEqual([]);
	});

	it('shows a "Title · not shown" field only on a slide whose component draws no title', async () => {
		const { view, handle } = mount();
		await handle.titleOf(1); // the suggestion is synchronous now (lib/authoring/title-guess.mjs)
		// The quote only: the columns slide draws its `##` slot, so its title is typed in place.
		await vi.waitFor(() => expect(fields(view.container)).toHaveLength(1));
		const [quote] = fields(view.container);
		expect(quote.textContent).toContain('Title · not shown');
		await vi.waitFor(() => expect(inputOf(quote).value).toBe('Mara Okafor, artistic director'));
		expect(quote.hasAttribute('data-guess')).toBe(true);
		// An image slide draws a title too.
		expect(fields(mount('<!-- @meta{image} -->\n\nJust a line.').view.container)).toHaveLength(0);
	});

	it('keeps the field under the caret while its words are cleared, and lets it go on blur', async () => {
		const { view, onChange } = mount('<!-- @meta{title=Kept} -->\n\nJust a line of text.');
		const field = fields(view.container)[0];
		const input = inputOf(field);
		input.focus();
		fireEvent.input(input, { target: { value: '' } });
		await vi.waitFor(() => expect(onChange.mock.calls.at(-1)?.[0] as string).not.toContain('title='), { timeout: 2000 });
		expect(fields(view.container)).toHaveLength(1);
		expect(input.isConnected).toBe(true);
		fireEvent.blur(input);
		await vi.waitFor(() => expect(fields(view.container)).toHaveLength(0));
	});

	it("updates a suggestion's slide number when a slide is added above it", async () => {
		const FENCE = '<!-- @meta{big-number} -->\n\n```mermaid\nflowchart LR\n  A --> B\n```';
		const ref = React.createRef<ComposeHandle>();
		const cat = [...CATALOG, { name: 'big-number', slots: { number: { selector: 'ul > li:first-child' } } }];
		const view = render(<ComposeView ref={ref} source={['## One', FENCE].join('\n\n---\n\n')} onChange={vi.fn()} paneCatalog={cat} />);
		await ref.current?.titleOf(1);
		await vi.waitFor(() => expect(inputOf(fields(view.container)[0]).value).toBe('Big number · slide 2'));
		ref.current?.applyHistory(['## Zero', '## One', FENCE].join('\n\n---\n\n'));
		await vi.waitFor(() => expect(inputOf(fields(view.container)[0]).value).toBe('Big number · slide 3'));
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
