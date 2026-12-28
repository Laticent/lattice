// THE LAYOUT MENU HOLDS ITS QUESTION THROUGH A RENDER WHERE COMPOSE CANNOT READ THE SLIDE (LayoutMenu.tsx, LayoutMenuHost).
//
// The menu's rows come from Compose (`layoutOf`), recomputed whenever the deck's slides change, a save's echo included. For a
// render where Compose cannot read the slide (its view rebuilding, a resync), `layoutOf` is null. The host used to close the
// menu for that render and open it again on the next, and the menu treats every open as a new visit: the open "Replace this
// slide's text?" question vanished under the author's finger (a Gecko e2e run, once in 251).
import { act, fireEvent, render, screen } from '@testing-library/react';
import type * as React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { type HeldSlide, heldAt, holdSlide } from '@/lib/compose/held-slide';
import { buildDeckIndex, updateDeckIndex } from '@/lib/deck-outline';
import { notifyAction } from '@/lib/notify';
import type { ComposeHandle } from './ComposeView';
import { LayoutMenuHost } from './LayoutMenu';
import type { LayoutEntry } from './SlidePicker';

vi.mock('@/lib/notify', async (load) => ({ ...(await load<typeof import('@/lib/notify')>()), notifyAction: vi.fn() }));
// The previews are frames; this test is about the menu's state, so they draw nothing.
vi.mock('./preview-pool', () => ({
	PreviewPool: ({ children }: { children: React.ReactNode }) => <>{children}</>,
	PooledThumbFace: () => null,
}));

const STATS = '<!-- @meta{layout=stats} -->\n\n## By the numbers.\n\n1. 80\n   - components\n';
const components = [
	{ name: 'stats', bucket: 'evidence', lead: 'A row of figures.', variants: ['four'], related: [{ name: 'chart-bar', when: 'bars for one series' }], skeleton: STATS },
	{ name: 'chart-bar', bucket: 'chart', lead: 'Bars.', variants: [], skeleton: '<!-- @meta{class=chart-bar} -->\n\n## Bars\n' },
] as unknown as LayoutEntry[];

const TWIN = '## Same\n\nThe same words.';
const textOf = (slides: string[]) => slides.join('\n\n---\n\n');

/** `list` is the deck, and the menu is open on slide `slideIndex` of it. */
function setup(list = [STATS], slideIndex = 0, /** The deck by the time the menu is drawn. */ by = list) {
	let readable = true;
	let deck = buildDeckIndex(textOf(list));
	/** What Compose shows, while it holds a co-editor's change back. */
	let composed: typeof deck | undefined;
	const info = { current: 'stats', fit: (n: string) => (n === 'chart-bar' ? 'fresh' : 'keeps'), original: {} };
	const handle = {
		slideAt: (slide: HeldSlide) => heldAt({ ...slide }, composed ?? deck),
		layoutOf: vi.fn(() => (readable ? info : null)),
		starterEditable: () => true,
		applyLayout: vi.fn(() => true),
		restoreLayout: vi.fn(() => true),
	} as unknown as ComposeHandle;
	const compose = { current: handle };
	const anchor = document.createElement('button');
	document.body.append(anchor);
	const req = { slideIndex, slide: holdSlide(deck, slideIndex), anchor };
	deck = updateDeckIndex(deck, textOf(by));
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
		layoutOf: handle.layoutOf,
		restoreLayout: handle.restoreLayout,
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
	describe('while Compose holds a slide added above back', () => {
		const setupHeld = () => {
			const deck = setup(['# One', STATS, '# Three'], 1);
			deck.holdCompose();
			deck.slides(['# Theirs', '# One', STATS, '# Three']);
			return deck;
		};
		it('reads and changes the slide Compose shows', () => {
			const deck = setupHeld();
			expect(deck.layoutOf).toHaveBeenLastCalledWith(1);
			deck.pick();
			expect(deck.applyLayout).toHaveBeenLastCalledWith(1, expect.anything());
			fireEvent.click(screen.getByRole('button', { name: 'four' }));
			expect(deck.applyLayout).toHaveBeenLastCalledWith(1, { tokens: ['stats', 'four'], skeleton: null });
		});
		it('undoes the visit on the slide Compose shows', () => {
			const deck = setupHeld();
			deck.slides(['# Theirs', '# One', STATS.replace('80', '81'), '# Three']);
			fireEvent.click(screen.getByRole('button', { name: 'Done' }));
			const [, undo] = vi.mocked(notifyAction).mock.calls.at(-1) ?? [];
			undo?.onClick();
			expect(deck.restoreLayout).toHaveBeenCalledWith(1, expect.anything());
		});
	});
	it('opens on the slide Compose named, when the deck has another at that number by then', () => {
		const deck = setup(['# One', STATS, '# Three'], 1, ['# Theirs', '# One', STATS, '# Three']);
		deck.pick();
		expect(deck.applyLayout).toHaveBeenCalledWith(2, expect.anything());
	});
	it('stays open while a co-editor types a code block above, and then picks on its slide', () => {
		const deck = setup(['# One', STATS, '# Three'], 1);
		deck.slides(['# One\n\n```js\nx', STATS, '# Three']);
		deck.slides(['# One\n\n```js\nx\n```', STATS, '# Three']);
		expect(deck.onDone).not.toHaveBeenCalled();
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

describe('the layout menu on a deleted slide', () => {
	it.each([
		['the next one starts with its words', '# Two', '# Two more', ['# One', '# Two more']],
		['it was blank', '', '# Three', ['# One', '# Three']],
	])('closes when %s', (_, mine, next, is) => {
		const deck = setup(['# One', mine, next], 1);
		deck.slides(is);
		expect(deck.onDone).toHaveBeenCalled();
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
