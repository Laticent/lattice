import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import DesignDemo from './DesignDemo';
import { MEMO_LINES } from './memo-figures';
import { DESIGN_EXPAND_ID, designSlide } from './room-decks';
import SlideExpand from './SlideExpand';
import { MemoToSlide } from './sections';
import { lookupExpand } from './slide-expand-bus';

// What the two stubs below hand a test: the callback each preview fires once its slide is in, by the
// preview's label, and the work the island has left for the browser's next idle moment.
const h = vi.hoisted(() => ({ firstRender: new Map<string, () => void>(), idle: [] as (() => void)[], cancelled: 0 }));

// The engine bridge is stubbed: these tests assert the scene's own work (the frame and the switch
// the page renders, which slide the island draws and shows for the radio that is checked, what
// expanding opens), not the separately tested render. The stub keeps the deck it was given, so a test
// can read which slide a layer holds.
vi.mock('@/components/DeckPreview', () => ({
	default: (props: { 'aria-label'?: string; sample?: string; onFirstRender?: () => void }) => {
		if (props['aria-label'] && props.onFirstRender) h.firstRender.set(props['aria-label'], props.onFirstRender);
		return <div role="img" aria-label={props['aria-label']} data-sample={props.sample} />;
	},
}));
// The browser's idle moment comes when a test says so, never after a wait.
vi.mock('./when-idle', () => ({
	whenIdle: (fn: () => void) => {
		h.idle.push(fn);
		return () => {
			h.cancelled += 1;
			h.idle = h.idle.filter((x) => x !== fn);
		};
	},
}));
beforeEach(() => {
	h.firstRender.clear();
	h.idle = [];
	h.cancelled = 0;
});

// No bake base: the island takes the live path, where the stub above stands in for the engine.
const DATA = { themeBase: '/palettes/', runtimeUrl: '/runtime.js', engineUrl: '/engine.js', dagreUrl: '/dagre.js', bakeBase: '' };

const scene = () =>
	render(
		<>
			<MemoToSlide>
				<DesignDemo data={DATA} />
			</MemoToSlide>
			<SlideExpand data={DATA} />
		</>,
	);

const layers = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('[data-bake-id]')];
/** Each layer as [bake id, on show, kept from assistive tech]. */
const state = (root: HTMLElement) => layers(root).map((l) => [l.dataset.bakeId, l.hasAttribute('data-on'), l.hasAttribute('inert')]);
/** The deck each layer has drawn, or null for a layer still empty. */
const drawn = (root: HTMLElement) => layers(root).map((l) => l.querySelector('[data-sample]')?.getAttribute('data-sample') ?? null);
const [WATERFALL, BARS, TABLE] = [designSlide('waterfall'), designSlide('bar, class=row'), designSlide('list-tabular, class=metric')];
/** The preview of this layout says its slide is in. */
const slideIn = (layout: string) => {
	const fire = h.firstRender.get(`The memo as one slide, in the ${layout} layout`);
	if (!fire) throw new Error(`no ${layout} preview is waiting to say its slide is in`);
	act(() => fire());
};
/** The browser goes idle: the work the island left for that moment runs. */
const browserIdle = () =>
	act(() => {
		for (const fn of h.idle.splice(0)) fn();
	});

describe('the Thursday scene, as the page renders it', () => {
	it('is a whole frame without the island: its caption, three labeled radios with the waterfall chosen, a line for no script and one for a script that did not load', () => {
		const { container } = render(<MemoToSlide>{null}</MemoToSlide>);
		const frame = container.querySelector('.ds-frame') as HTMLElement;
		expect(frame.hasAttribute('data-ready')).toBe(false);
		expect(frame.querySelector('.live-frame-title')?.textContent).toBe('After · one slide');
		const group = within(frame.querySelector('.live-frame-tools') as HTMLElement).getByRole('radiogroup', { name: 'Slide layout' });
		const radios = within(group).getAllByRole<HTMLInputElement>('radio');
		expect(radios.map((r) => r.labels?.[0]?.textContent)).toEqual(['Waterfall', 'Bars', 'Table']);
		expect(radios.map((r) => r.checked)).toEqual([true, false, false]);
		// One group: the browser moves between them with the arrow keys and keeps one tab stop.
		expect(new Set(radios.map((r) => r.name)).size).toBe(1);
		expect(radios.every((r) => r.type === 'radio' && r.name !== '')).toBe(true);
		// React draws what a noscript holds on the server only, and the server is where the page is drawn.
		expect(renderToStaticMarkup(<MemoToSlide>{null}</MemoToSlide>)).toContain('<noscript><p class="ds-off">Turn on JavaScript to see the slide.</p></noscript>');
		// The line for a script that did not arrive sits after the island's place: the stylesheet shows it
		// for an empty island only (landing.css `.ds-failed`; home-design-switch.spec.ts proves it in a browser).
		const stage = frame.querySelector('.ds-stage') as HTMLElement;
		expect([...stage.children].map((el) => el.className || el.tagName.toLowerCase())).toEqual(['ds-off ds-failed', 'noscript']);
		expect(stage.querySelector('.ds-failed')?.textContent).toBe('The slide has not loaded. Reload the page to see it.');
	});

	// The memo and the slide are one set of numbers: the prose names every figure the slide draws.
	it('names every figure of the slide in the memo beside it', () => {
		const { container } = render(<MemoToSlide>{null}</MemoToSlide>);
		const memo = container.querySelector('figure p')?.textContent ?? '';
		for (const [, figure] of MEMO_LINES) expect(memo).toContain(figure.replace(/^[+−]/, ''));
	});
});

describe('the layout switch', () => {
	it('marks the frame ready once its slide is in, and shows the slide of the radio that is checked', () => {
		const { container } = scene();
		const frame = container.querySelector('.ds-frame') as HTMLElement;
		// The island is in and its slide is not: there is nothing to switch or expand yet.
		expect(drawn(container)).toEqual([WATERFALL, null, null]);
		expect(frame.hasAttribute('data-ready')).toBe(false);
		slideIn('waterfall');
		expect(frame.hasAttribute('data-ready')).toBe(true);
		expect(screen.getAllByRole<HTMLInputElement>('radio').map((r) => r.checked)).toEqual([true, false, false]);
		expect(state(container).map(([id, on]) => on && id).filter(Boolean)).toEqual(['design-waterfall']);
	});

	// The browser puts a reader's choice back on the way back to the page, before the island is in.
	it('takes up the choice the radios already hold when it loads', async () => {
		const user = userEvent.setup();
		// The page alone, with Bars checked, as a browser restores it.
		const { container, rerender } = render(<MemoToSlide>{null}</MemoToSlide>);
		await user.click(screen.getByRole('radio', { name: 'Bars' }));
		expect(layers(container)).toHaveLength(0);
		rerender(
			<MemoToSlide>
				<DesignDemo data={DATA} />
			</MemoToSlide>,
		);
		expect(state(container)).toEqual([
			['design-waterfall', false, true],
			['design-bars', true, false],
			['design-table', false, true],
		]);
		// The one on show is the one drawn first.
		expect(drawn(container)).toEqual([null, BARS, null]);
		expect(lookupExpand(DESIGN_EXPAND_ID)).toMatchObject({ title: 'After · one slide · Bars', bakeId: 'design-bars' });
	});

	// Three frames at once kept the slide a reader sees waiting on the two they do not.
	it('draws the slide on show first, and the other two once it is in and the browser is idle', () => {
		const { container } = scene();
		expect(drawn(container)).toEqual([WATERFALL, null, null]);
		expect(h.idle).toHaveLength(0);
		// The slide is in: the other two wait for an idle moment, asked for once.
		slideIn('waterfall');
		slideIn('waterfall');
		expect(drawn(container)).toEqual([WATERFALL, null, null]);
		expect(h.idle).toHaveLength(1);
		browserIdle();
		// Each layer holds its own layout of the one slide.
		expect(drawn(container)).toEqual([WATERFALL, BARS, TABLE]);
		expect(state(container)).toEqual([
			['design-waterfall', true, false],
			['design-bars', false, true],
			['design-table', false, true],
		]);
	});

	// A reader about to switch does not wait for an idle moment.
	it.each([
		['a press in the frame', () => fireEvent.pointerDown(screen.getByText('Bars'))],
		['focus in the frame', () => act(() => screen.getByRole('radio', { name: 'Waterfall' }).focus())],
		['a choice', () => fireEvent.click(screen.getByRole('radio', { name: 'Bars' }))],
	])('draws all three at the first sign of a switch: %s', (_sign, sign) => {
		const { container } = scene();
		expect(drawn(container)).toEqual([WATERFALL, null, null]);
		sign();
		expect(drawn(container)).toEqual([WATERFALL, BARS, TABLE]);
		expect(h.idle).toHaveLength(0);
	});

	it('shows one slide, keeps the other two from assistive tech, and keeps a slide drawn once it is', async () => {
		const user = userEvent.setup();
		const { container } = scene();
		expect(state(container)).toEqual([
			['design-waterfall', true, false],
			['design-bars', false, true],
			['design-table', false, true],
		]);
		await user.click(screen.getByRole('radio', { name: 'Table' }));
		expect(state(container)).toEqual([
			['design-waterfall', false, true],
			['design-bars', false, true],
			['design-table', true, false],
		]);
		expect(screen.getAllByRole<HTMLInputElement>('radio').map((r) => r.checked)).toEqual([false, false, true]);
		// The one that left the stage stays drawn, so going back to it loads nothing.
		expect(drawn(container)).toEqual([WATERFALL, BARS, TABLE]);
		await user.click(screen.getByRole('radio', { name: 'Waterfall' }));
		expect(drawn(container)).toEqual([WATERFALL, BARS, TABLE]);
	});

	it('expands the layout on show, from the frame’s own button', async () => {
		const user = userEvent.setup();
		scene();
		expect(lookupExpand(DESIGN_EXPAND_ID)).toMatchObject({ title: 'After · one slide · Waterfall', bakeId: 'design-waterfall', sample: designSlide('waterfall') });
		await user.click(screen.getByRole('radio', { name: 'Bars' }));
		expect(lookupExpand(DESIGN_EXPAND_ID)).toMatchObject({ title: 'After · one slide · Bars', bakeId: 'design-bars', sample: designSlide('bar, class=row') });
		await user.click(screen.getByRole('button', { name: 'Expand the slide: After · one slide' }));
		const dialog = await screen.findByRole('dialog', { name: 'After · one slide · Bars' });
		expect(dialog.querySelector('[data-sample]')?.getAttribute('data-sample')).toBe(designSlide('bar, class=row'));
	});

	it('says when an arrow key moved the choice, for the ring WebKit leaves out, and a pointer takes it back', async () => {
		const user = userEvent.setup();
		const { container } = scene();
		const frame = container.querySelector('.ds-frame') as HTMLElement;
		expect(frame.hasAttribute('data-keys')).toBe(false);
		// Not every key in the switch: only the arrows move the choice.
		screen.getByRole('radio', { name: 'Waterfall' }).focus();
		await user.keyboard('a');
		expect(frame.hasAttribute('data-keys')).toBe(false);
		await user.keyboard('{ArrowRight}');
		expect(frame.hasAttribute('data-keys')).toBe(true);
		await user.click(screen.getByRole('radio', { name: 'Table' }));
		expect(frame.hasAttribute('data-keys')).toBe(false);
		// An arrow elsewhere in the frame is not the switch's.
		screen.getByRole('button', { name: /^Expand the slide/ }).focus();
		await user.keyboard('{ArrowRight}');
		expect(frame.hasAttribute('data-keys')).toBe(false);
	});

	it('leaves the frame as the page rendered it when the island goes', async () => {
		const user = userEvent.setup();
		const { container, rerender } = render(
			<MemoToSlide>
				<DesignDemo data={DATA} />
			</MemoToSlide>,
		);
		const frame = container.querySelector('.ds-frame') as HTMLElement;
		// Its slide is in, and the other two are waiting for an idle moment that will come too late.
		slideIn('waterfall');
		expect([h.idle.length, h.cancelled]).toEqual([1, 0]);
		screen.getByRole('radio', { name: 'Waterfall' }).focus();
		await user.keyboard('{ArrowRight}');
		expect(['data-ready', 'data-keys'].map((a) => frame.hasAttribute(a))).toEqual([true, true]);
		rerender(<MemoToSlide>{null}</MemoToSlide>);
		await waitFor(() => expect(['data-ready', 'data-keys'].map((a) => frame.hasAttribute(a))).toEqual([false, false]));
		expect(layers(container)).toHaveLength(0);
		expect(lookupExpand(DESIGN_EXPAND_ID)).toBeNull();
		// The idle work it asked for is called off.
		expect([h.idle.length, h.cancelled]).toEqual([0, 1]);
	});
});
