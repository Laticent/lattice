// THE LAYOUT MENU HOLDS ITS QUESTION THROUGH A RENDER WHERE COMPOSE CANNOT READ THE SLIDE (LayoutMenu.tsx, LayoutMenuHost).
//
// The menu's rows come from Compose (`layoutOf`), recomputed whenever the deck's slides change, a save's echo included. For a
// render where Compose cannot read the slide (its view rebuilding, a resync), `layoutOf` is null. The host used to close the
// menu for that render and open it again on the next, and the menu treats every open as a new visit: the open "Replace this
// slide's text?" question vanished under the author's finger (a Gecko e2e run, once in 251).
import { act, fireEvent, render, screen } from '@testing-library/react';
import type * as React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { notifyAction } from '@/lib/notify';
import type { ComposeHandle } from './ComposeView';
import { LayoutMenuHost } from './LayoutMenu';
import type { ComponentEntry } from './SlidePicker';

vi.mock('@/lib/notify', () => ({ notify: vi.fn(), notifyAction: vi.fn() }));

// The previews are frames; this test is about the menu's state, so they draw nothing.
vi.mock('./preview-pool', () => ({
	PreviewPool: ({ children }: { children: React.ReactNode }) => <>{children}</>,
	PooledThumbFace: () => null,
}));

const STATS = '<!-- @meta{layout=stats} -->\n\n## By the numbers.\n\n1. 80\n   - components\n';
const components = [
	{ name: 'stats', bucket: 'evidence', purpose: 'A row of figures.', variants: [], related: [{ name: 'chart-bar', when: 'bars for one series' }], skeleton: STATS },
	{ name: 'chart-bar', bucket: 'chart', purpose: 'Bars.', variants: [], skeleton: '<!-- @meta{class=chart-bar} -->\n\n## Bars\n' },
] as unknown as ComponentEntry[];

function setup() {
	let readable = true;
	const info = { current: 'stats', fit: (n: string) => (n === 'chart-bar' ? 'fresh' : 'keeps'), original: {} };
	const handle = {
		layoutOf: vi.fn(() => (readable ? info : null)),
		starterEditable: () => true,
		applyLayout: vi.fn(() => true),
		restoreLayout: vi.fn(() => true),
		titleOf: vi.fn(async () => ({ heading: true, recorded: '', guess: null })),
		setTitle: vi.fn(async () => false),
	} as unknown as ComposeHandle;
	const compose = { current: handle };
	const anchor = document.createElement('button');
	document.body.append(anchor);
	const req = { slideIndex: 0, anchor };
	const props = { req, onDone: vi.fn(), compose, components, frontMatter: '', axes: {}, phone: false, preview: { options: {} as never } };
	const view = render(<LayoutMenuHost {...props} slides={[STATS]} />);
	return {
		/** The deck's slides arrive again (a save's echo: same text, a new array), with Compose able to read the slide or not. */
		echo(canRead: boolean) {
			readable = canRead;
			act(() => view.rerender(<LayoutMenuHost {...props} slides={[STATS]} />));
		},
	};
}

describe('the layout menu keeps its open question through a render where the slide is unreadable', () => {
	it('a save’s echo while Compose rebuilds its view leaves "Replace text" standing', () => {
		const deck = setup();
		fireEvent.click(screen.getByRole('button', { name: /^chart-bar/ }));
		expect(screen.getByRole('button', { name: 'Replace text' })).toBeTruthy();
		deck.echo(false);
		deck.echo(true);
		expect(screen.getByRole('button', { name: 'Replace text' })).toBeTruthy();
	});
});

// THE TITLE FIELD (lente §3.4; moved here from a row on the slide's top edge, owner 2026-12-13): a slide with no heading names
// itself in the menu. The guess is tagged; typed words apply live (owner, 2026-12-14); a slide with a heading shows no field.
describe('the layout menu’s title field', () => {
	function open(title: { heading: boolean; recorded: string; guess: string | null }) {
		const info = { current: 'stats', fit: () => 'keeps', original: {} };
		const setTitle = vi.fn(async () => true);
		const handle = {
			layoutOf: () => info,
			starterEditable: () => true,
			applyLayout: vi.fn(() => true),
			restoreLayout: vi.fn(() => true),
			titleOf: vi.fn(async () => title),
			setTitle,
		} as unknown as ComposeHandle;
		const anchor = document.createElement('button');
		document.body.append(anchor);
		render(<LayoutMenuHost req={{ slideIndex: 0, anchor }} onDone={vi.fn()} compose={{ current: handle }} slides={[STATS]} components={components} frontMatter="" axes={{}} phone={false} preview={{ options: {} as never }} />);
		return { setTitle };
	}

	it('shows the guess, tagged, and writes typed words live, after a pause', async () => {
		const { setTitle } = open({ heading: false, recorded: '', guess: 'By the numbers' });
		const field = (await screen.findByRole('textbox', { name: 'Title' })) as HTMLInputElement;
		expect(field.value).toBe('By the numbers');
		expect(screen.getByText('Guess')).toBeTruthy();
		expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
		vi.useFakeTimers();
		try {
			fireEvent.change(field, { target: { value: 'Figures that matter' } });
			expect(screen.queryByText('Guess')).toBeNull();
			expect(setTitle).not.toHaveBeenCalled();
			act(() => vi.advanceTimersByTime(400));
			expect(setTitle).toHaveBeenCalledWith(0, 'Figures that matter');
		} finally {
			vi.useRealTimers();
		}
	});

	it('a write that lands while the author keeps typing leaves the newer words in the field', async () => {
		const { setTitle } = open({ heading: false, recorded: '', guess: 'By the numbers' });
		let land: (ok: boolean) => void = () => {};
		setTitle.mockImplementationOnce(() => new Promise<boolean>((r) => (land = r)));
		const field = (await screen.findByRole('textbox', { name: 'Title' })) as HTMLInputElement;
		vi.useFakeTimers();
		try {
			fireEvent.change(field, { target: { value: 'Figures' } });
			act(() => vi.advanceTimersByTime(400));
			expect(setTitle).toHaveBeenCalledWith(0, 'Figures');
			fireEvent.change(field, { target: { value: 'Figures and more' } });
			await act(async () => land(true));
			expect(field.value).toBe('Figures and more');
			act(() => vi.advanceTimersByTime(400));
			expect(setTitle).toHaveBeenLastCalledWith(0, 'Figures and more');
		} finally {
			vi.useRealTimers();
		}
	});

	it('Enter writes at once; a recorded title waits for a change', async () => {
		const { setTitle } = open({ heading: false, recorded: 'Figures', guess: null });
		const field = (await screen.findByRole('textbox', { name: 'Title' })) as HTMLInputElement;
		expect(field.value).toBe('Figures');
		fireEvent.keyDown(field, { key: 'Enter' });
		expect(setTitle).not.toHaveBeenCalled();
		fireEvent.change(field, { target: { value: 'Figures, 2026' } });
		fireEvent.keyDown(field, { key: 'Enter' });
		expect(setTitle).toHaveBeenCalledWith(0, 'Figures, 2026');
	});

	it('Escape in the field puts back just the field, written or not, and keeps the menu open', async () => {
		const { setTitle } = open({ heading: false, recorded: 'Figures', guess: null });
		const field = (await screen.findByRole('textbox', { name: 'Title' })) as HTMLInputElement;
		fireEvent.change(field, { target: { value: 'Figures, 2026' } });
		fireEvent.keyDown(field, { key: 'Enter' });
		expect(setTitle).toHaveBeenLastCalledWith(0, 'Figures, 2026');
		await act(async () => {});
		fireEvent.keyDown(field, { key: 'Escape' });
		expect(field.value).toBe('Figures');
		expect(setTitle).toHaveBeenLastCalledWith(0, 'Figures');
		expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();
		// Typed but not yet written: the field alone goes back, nothing is written.
		setTitle.mockClear();
		fireEvent.change(field, { target: { value: 'Other' } });
		fireEvent.keyDown(field, { key: 'Escape' });
		expect(field.value).toBe('Figures');
		expect(setTitle).not.toHaveBeenCalled();
	});

	it('Escape takes a title back out of a slide that had none', async () => {
		const { setTitle } = open({ heading: false, recorded: '', guess: 'By the numbers' });
		const field = (await screen.findByRole('textbox', { name: 'Title' })) as HTMLInputElement;
		fireEvent.change(field, { target: { value: 'Figures' } });
		fireEvent.keyDown(field, { key: 'Enter' });
		await act(async () => {});
		fireEvent.keyDown(field, { key: 'Escape' });
		expect(field.value).toBe('By the numbers');
		expect(setTitle).toHaveBeenLastCalledWith(0, '');
	});

	it('a close keeps an edited title, and never writes an untouched guess', async () => {
		const first = open({ heading: false, recorded: '', guess: 'By the numbers' });
		await screen.findByRole('textbox', { name: 'Title' });
		fireEvent.click(screen.getByRole('button', { name: 'Done' }));
		expect(first.setTitle).not.toHaveBeenCalled();
	});

	it('Done writes the words the author typed', async () => {
		const { setTitle } = open({ heading: false, recorded: '', guess: 'By the numbers' });
		const field = await screen.findByRole('textbox', { name: 'Title' });
		fireEvent.change(field, { target: { value: 'Figures that matter' } });
		fireEvent.click(screen.getByRole('button', { name: 'Done' }));
		expect(setTitle).toHaveBeenCalledWith(0, 'Figures that matter');
	});

	it('shows no field on a slide with a heading', async () => {
		open({ heading: true, recorded: '', guess: null });
		await screen.findByRole('button', { name: 'Done' });
		await act(async () => {});
		expect(screen.queryByRole('textbox', { name: 'Title' })).toBeNull();
	});
});

describe('the close toast after a title-only visit', () => {
	it('says the slide is titled, not that it has a new layout', async () => {
		const info = { current: 'stats', fit: () => 'keeps', original: {} };
		const handle = {
			layoutOf: () => info,
			starterEditable: () => true,
			applyLayout: vi.fn(() => true),
			restoreLayout: vi.fn(() => true),
			titleOf: vi.fn(async () => ({ heading: false, recorded: '', guess: null })),
			setTitle: vi.fn(async () => true),
		} as unknown as ComposeHandle;
		const anchor = document.createElement('button');
		document.body.append(anchor);
		const props = { req: { slideIndex: 0, anchor }, onDone: vi.fn(), compose: { current: handle }, components, frontMatter: '', axes: {}, phone: false, preview: { options: {} as never } };
		const view = render(<LayoutMenuHost {...props} slides={[STATS]} />);
		const field = await screen.findByRole('textbox', { name: 'Title' });
		fireEvent.change(field, { target: { value: 'Figures' } });
		await act(async () => fireEvent.keyDown(field, { key: 'Enter' }));
		const titled = STATS.replace('layout=stats', 'layout=stats, title=Figures');
		view.rerender(<LayoutMenuHost {...props} slides={[titled]} />);
		fireEvent.click(screen.getByRole('button', { name: 'Done' }));
		expect(notifyAction).toHaveBeenCalledWith('Slide 1 is titled “Figures”.', expect.anything());
	});

	it('a close that writes typed words says so once the write lands, and its Undo puts the slide back', async () => {
		vi.mocked(notifyAction).mockClear();
		const info = { current: 'stats', fit: () => 'keeps', original: {} };
		const restoreLayout = vi.fn(() => true);
		const handle = {
			layoutOf: () => info,
			starterEditable: () => true,
			applyLayout: vi.fn(() => true),
			restoreLayout,
			titleOf: vi.fn(async () => ({ heading: false, recorded: '', guess: 'By the numbers' })),
			setTitle: vi.fn(async () => true),
		} as unknown as ComposeHandle;
		const anchor = document.createElement('button');
		document.body.append(anchor);
		render(<LayoutMenuHost req={{ slideIndex: 0, anchor }} onDone={vi.fn()} compose={{ current: handle }} slides={[STATS]} components={components} frontMatter="" axes={{}} phone={false} preview={{ options: {} as never }} />);
		const field = await screen.findByRole('textbox', { name: 'Title' });
		fireEvent.change(field, { target: { value: 'Figures' } });
		// Done, with the slides prop never updated: the host reads the slide from Compose after the write.
		fireEvent.click(screen.getByRole('button', { name: 'Done' }));
		await vi.waitFor(() => expect(notifyAction).toHaveBeenCalledWith('Slide 1 is titled “Figures”.', expect.anything()));
		const [, action] = vi.mocked(notifyAction).mock.calls[0] as unknown as [string, { onClick: () => void }];
		action.onClick();
		expect(restoreLayout).toHaveBeenCalledWith(0, info.original);
	});
});
