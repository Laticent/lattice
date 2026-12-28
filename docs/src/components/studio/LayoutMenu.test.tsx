// THE LAYOUT MENU HOLDS ITS QUESTION THROUGH A RENDER WHERE COMPOSE CANNOT READ THE SLIDE (LayoutMenu.tsx, LayoutMenuHost).
//
// The menu's rows come from Compose (`layoutOf`), recomputed whenever the deck's slides change, a save's echo included. For a
// render where Compose cannot read the slide (its view rebuilding, a resync), `layoutOf` is null. The host used to close the
// menu for that render and open it again on the next, and the menu treats every open as a new visit: the open "Replace this
// slide's text?" question vanished under the author's finger (a Gecko e2e run, once in 251).
import { act, fireEvent, render, screen } from '@testing-library/react';
import type * as React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { buildDeckIndex, updateDeckIndex } from '@/lib/deck-outline';
import { type UnitId, unitIndexOf } from '@/lib/fuoco/outline';
import type { ComposeHandle } from './ComposeView';
import { LayoutMenuHost } from './LayoutMenu';
import type { LayoutEntry } from './SlidePicker';

// The previews are frames; this test is about the menu's state, so they draw nothing.
vi.mock('./preview-pool', () => ({
	PreviewPool: ({ children }: { children: React.ReactNode }) => <>{children}</>,
	PooledThumbFace: () => null,
}));

const STATS = '<!-- @meta{layout=stats} -->\n\n## By the numbers.\n\n1. 80\n   - components\n';
const components = [
	{ name: 'stats', bucket: 'evidence', lead: 'A row of figures.', variants: [], related: [{ name: 'chart-bar', when: 'bars for one series' }], skeleton: STATS },
	{ name: 'chart-bar', bucket: 'chart', lead: 'Bars.', variants: [], skeleton: '<!-- @meta{class=chart-bar} -->\n\n## Bars\n' },
] as unknown as LayoutEntry[];

const TWIN = '## Same\n\nThe same words.';
const textOf = (slides: string[]) => slides.join('\n\n---\n\n');

/** `list` is the deck, and the menu is open on slide `slideIndex` of it. */
function setup(list = [STATS], slideIndex = 0) {
	let readable = true;
	let deck = buildDeckIndex(textOf(list));
	/** What Compose shows, while it holds a co-editor's change back. */
	let composed: typeof deck | undefined;
	const info = { current: 'stats', fit: (n: string) => (n === 'chart-bar' ? 'fresh' : 'keeps'), original: {} };
	const handle = {
		slideAt: (id: UnitId) => unitIndexOf(composed ?? deck, id),
		layoutOf: vi.fn(() => (readable ? info : null)),
		starterEditable: () => true,
		applyLayout: vi.fn(() => true),
		restoreLayout: vi.fn(() => true),
	} as unknown as ComposeHandle;
	const compose = { current: handle };
	const anchor = document.createElement('button');
	document.body.append(anchor);
	const req = { slideIndex, anchor };
	const props = { req, onDone: vi.fn(), compose, components, frontMatter: '', axes: {}, phone: false, preview: { options: {} as never } };
	const view = render(<LayoutMenuHost {...props} deck={deck} />);
	return {
		/** The deck arrives again (a save's echo: same text, a new object), with Compose able to read the slide or not. */
		echo(canRead: boolean) {
			readable = canRead;
			act(() => view.rerender(<LayoutMenuHost {...props} deck={{ ...deck }} />));
		},
		slides(list: string[]) {
			deck = updateDeckIndex(deck, textOf(list));
			act(() => view.rerender(<LayoutMenuHost {...props} deck={deck} />));
		},
		/** From here on Compose keeps the slides it shows. */
		holdCompose() {
			composed = deck;
		},
		pick() {
			fireEvent.click(screen.getByRole('button', { name: /^chart-bar/ }));
			fireEvent.click(screen.getByRole('button', { name: 'Replace text' }));
		},
		applyLayout: handle.applyLayout,
		onDone: props.onDone,
	};
}

describe('the layout menu in a live session', () => {
	it.each([
		['one is added above', [STATS, TWIN], 0, ['# Theirs', STATS, TWIN], 1],
		['one is added above, and the next slide reads the same', ['# One', TWIN, TWIN], 1, ['# Theirs', '# One', TWIN, TWIN], 2],
		['another one moves past it', ['# One', STATS, TWIN], 1, [STATS, '# One', TWIN], 0],
		['its own words become those of the next slide', ['# One', STATS, TWIN], 1, ['# One', TWIN, TWIN], 1],
	])('stays with its slide when %s', (_, was, index, is, at) => {
		const deck = setup(was, index);
		deck.slides(is);
		deck.pick();
		expect(deck.applyLayout).toHaveBeenCalledWith(at, expect.anything());
	});
	it('picks on the slide Compose shows, while Compose holds a slide added above back', () => {
		const deck = setup(['# One', STATS, '# Three'], 1);
		deck.holdCompose();
		deck.slides(['# Theirs', '# One', STATS, '# Three']);
		deck.pick();
		expect(deck.applyLayout).toHaveBeenCalledWith(1, expect.anything());
	});
	it.each([
		['deleted', ['# One', '# Three']],
		['deleted while the next one is edited', ['# One', '# Three\n\nEdited.']],
		['deleted while another one is added', ['# One', '# Three', '# Theirs']],
	])('closes when its slide is %s, and picks nothing on another one', (_, is) => {
		const deck = setup(['# One', STATS, '# Three'], 1);
		deck.slides(is);
		expect(deck.onDone).toHaveBeenCalled();
		deck.pick();
		expect(deck.applyLayout).not.toHaveBeenCalled();
	});
});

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
