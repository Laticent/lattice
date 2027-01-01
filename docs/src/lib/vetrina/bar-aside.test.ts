// The bar steps aside: wherever a run points, the caption bar is not on top of it (README, "The bar steps aside").
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStage, type Stage } from './stage';
import { resolveTheme } from './theme';

const W = 390;
const H = 844;
const BAR = 58;
const box = (left: number, top: number, width: number, height: number) => new DOMRect(left, top, width, height);

let stage: Stage;
const bar = () => document.querySelector<HTMLElement>('.vetrina-caption') as HTMLElement;
/** Where the bar stands, from the styles that seat it: jsdom lays nothing out. */
const barBox = () => box(12, bar().style.top ? 14 : H - (edge() === 'low' ? 14 : 78) - BAR, W - 24, BAR);
const target = (r: DOMRect) => {
	const el = document.createElement('button');
	el.getBoundingClientRect = () => r;
	document.body.appendChild(el);
	return el;
};
const edge = () => (bar().style.top ? 'top' : bar().style.bottom.startsWith('max(14px') ? 'low' : 'bottom');

beforeEach(() => {
	Element.prototype.animate ??= (() => ({ finished: Promise.resolve(), cancel() {} })) as never; // jsdom has none
	vi.stubGlobal('innerWidth', W);
	vi.stubGlobal('innerHeight', H);
	stage = createStage({ root: document.body, onExit: () => {}, controls: { onContinue: () => {} }, theme: resolveTheme({ motion: 'still' }) });
	bar().getBoundingClientRect = barBox;
});
afterEach(() => {
	stage.destroy();
	document.body.replaceChildren();
	vi.unstubAllGlobals();
});

describe('the bar steps aside', () => {
	it('stands at the bottom, goes to the top for a control it would cover there, and comes back', async () => {
		await stage.point(target(box(20, 40, 80, 40)));
		expect(edge()).toBe('bottom');
		await stage.point(target(box(260, 720, 110, 40))); // a New slide button, under the bar
		expect(edge()).toBe('top');
		expect(document.documentElement.style.getPropertyValue('--vt-chrome-top')).toBe('72px');
		expect(document.documentElement.style.getPropertyValue('--vt-chrome-bottom')).toBe('0px');
		await stage.point(target(box(340, 20, 40, 40))); // the menu, under the bar at the top
		expect(edge()).toBe('bottom');
	});

	it('a gesture counts as pointing', async () => {
		await stage.gesture('circle', target(box(260, 720, 110, 40)));
		expect(edge()).toBe('top');
	});

	it('a whole pane cannot be cleared: the bar keeps off the spot the cursor stands on', async () => {
		await stage.point(target(box(0, 0, W, H)));
		expect(edge()).toBe('bottom');
		await stage.point(target(box(0, 700, W, 400))); // starts under the bar and runs off the screen
		expect(edge()).toBe('top');
	});

	it('a target the page scrolled right up to the bar is clear of it', async () => {
		await stage.point(target(box(20, H - 78 - BAR - 40, 80, 40)));
		expect(edge()).toBe('bottom');
	});

	it('goes right down to the bottom edge when neither usual place is clear', async () => {
		await stage.point(target(box(0, 60, W, 700)));
		expect(edge()).toBe('low');
		await stage.point(target(box(20, 300, 80, 40)));
		expect(edge()).toBe('bottom');
	});

	it('something beside the bar is not covered by it', async () => {
		bar().getBoundingClientRect = () => box(140, bar().style.top ? 14 : H - 78 - BAR, 110, BAR);
		await stage.point(target(box(300, 720, 60, 40)));
		expect(edge()).toBe('bottom');
	});

	it('for a tall panel the bar moves and the page does not scroll: lifting it would hide its head', async () => {
		const el = target(box(0, 130, W, 600));
		const scrolled: unknown[] = [];
		el.scrollIntoView = (o) => void scrolled.push((o as ScrollIntoViewOptions).block);
		await stage.point(el);
		expect(edge()).toBe('top');
		expect(scrolled).toEqual(['nearest']);
	});

	it('says where the cursor landed, and says nothing for a control that is not on screen', async () => {
		const at: unknown[] = [];
		const note = (e: Event) => at.push((e as CustomEvent).detail.target);
		window.addEventListener('vetrina:landed', note, true);
		const here = target(box(20, 40, 80, 40));
		await stage.point(here);
		await stage.point(target(box(0, 0, 0, 0)));
		window.removeEventListener('vetrina:landed', note, true);
		expect(at).toEqual([here]);
	});
});
