// The bar steps aside: wherever a run points, the caption bar is not on top of it (README, "The bar steps aside").
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { inputSeam } from './guard';
import { createStage, type Stage } from './stage';
import { resolveTheme } from './theme';

const W = 390;
const H = 844;
const BAR = 58;
const box = (left: number, top: number, width: number, height: number) => new DOMRect(left, top, width, height);

let stage: Stage;
const bar = () => document.querySelector<HTMLElement>('.vetrina-caption') as HTMLElement;
/** Where the bar stands, from the styles that seat it: jsdom lays nothing out. */
const barBox = () => box(12, (bar().style.top ? 14 : H - (edge() === 'low' ? 14 : 78) - BAR) + moved(), W - 24, BAR);
const moved = () => Number.parseFloat(bar().style.getPropertyValue('translate').split(' ')[1] ?? '0');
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

	describe("the app's own controls", () => {
		const own = (...boxes: DOMRect[]) => {
			stage.destroy();
			const els = boxes.map(target);
			stage = createStage({ root: document.body, onExit: () => {}, controls: { onContinue: () => {} }, theme: resolveTheme({ motion: 'still', keepClear: () => els }) });
			bar().getBoundingClientRect = barBox;
		};
		const bottom = () => bar().getBoundingClientRect().bottom;

		it('it stands 12px above them, one over the other, and stays there from target to target', async () => {
			own(box(230, 715, 144, 44), box(0, 766, W, 48)); // New slide, over the strip of slides
			await stage.point(target(box(20, 300, 80, 40)));
			expect([edge(), bottom()]).toEqual(['bottom', 703]);
			expect(document.documentElement.style.getPropertyValue('--vt-chrome-bottom')).toBe(`${H - 703 + BAR}px`);
			await stage.point(target(box(230, 715, 144, 44))); // New slide itself is clear of it now
			expect([edge(), bottom()]).toEqual(['bottom', 703]);
		});

		it('fades in where it lands each time it moves, also when it keeps its edge', async () => {
			const toast: DOMRect[] = [];
			stage.destroy();
			stage = createStage({ root: document.body, onExit: () => {}, controls: { onContinue: () => {} }, theme: resolveTheme({ motion: 'full', keepClear: () => toast.map(target) }) });
			bar().getBoundingClientRect = barBox;
			const fades = vi.fn(() => ({ finished: Promise.resolve(), cancel() {} }));
			bar().animate = fades as never;
			const el = target(box(20, 300, 80, 40));
			await stage.point(el);
			expect(fades).toHaveBeenCalledTimes(0);
			toast.push(box(12, 700, W - 24, 60));
			await stage.point(el);
			expect(fades).toHaveBeenCalledTimes(1);
			await stage.point(el);
			expect(fades).toHaveBeenCalledTimes(1);
			toast.pop();
			await stage.point(el);
			expect([bottom(), fades.mock.calls.length]).toEqual([H - 78, 2]);
		});

		it('touching one is not clear of it', async () => {
			own(box(0, H - 78, W, 48));
			await stage.point(target(box(20, 300, 80, 40)));
			expect(bottom()).toBe(H - 78 - 12);
		});

		it('at the top it stands below the rows there', async () => {
			own(box(0, 0, W, 54), box(0, 54, W, 48));
			await stage.point(target(box(20, 720, 80, 40)));
			expect([edge(), bar().getBoundingClientRect().top]).toEqual(['top', 114]);
		});

		it('one beside it, or not on the page, does not move it', async () => {
			own(box(380, 715, 8, 44), box(0, 0, 0, 0));
			await stage.point(target(box(20, 300, 80, 40)));
			expect(bottom()).toBe(H - 78);
		});

		it('controls too tall to clear send it to the other edge, and what it points at comes first', async () => {
			own(box(0, 500, W, 320));
			await stage.point(target(box(20, 300, 80, 40)));
			expect(edge()).toBe('top');
			await stage.point(target(box(340, 20, 40, 40)));
			expect(edge()).not.toBe('top');
		});
	});

	it('stays put under a finger on Stop, so the press is not lost, and steps aside after it', async () => {
		const press = (type: string) => document.querySelector('.vetrina-exit')?.dispatchEvent(new MouseEvent(type, { bubbles: true }));
		const covered = target(box(260, 720, 110, 40));
		press('pointerdown');
		await stage.point(covered);
		expect(edge()).toBe('bottom');
		press('pointerup');
		await stage.point(covered); // the click of a tap comes a moment after the finger is up
		expect(edge()).toBe('bottom');
		press('click');
		await vi.waitFor(() => expect(edge()).toBe('top'));
	});

	it('steps aside after a press that never became a click', async () => {
		document.querySelector('.vetrina-exit')?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
		await stage.point(target(box(260, 720, 110, 40)));
		expect(edge()).toBe('bottom');
		window.dispatchEvent(new MouseEvent('pointercancel'));
		await vi.waitFor(() => expect(edge()).toBe('top'));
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

describe('a press on the bar’s buttons', () => {
	const exits = vi.fn();
	const stop = () => document.querySelector('.vetrina-exit') as HTMLElement;
	const at = (type: string, x = 20, pointerId = 1) => stop().dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, clientX: x, clientY: 20, detail: type === 'click' ? 1 : 0 }), { pointerId }));
	const late = () => vi.advanceTimersByTimeAsync(500);
	afterEach(() => {
		vi.useRealTimers();
		inputSeam.reset();
	});
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
		exits.mockClear();
		stage.destroy();
		stage = createStage({ root: document.body, onExit: exits, controls: { onContinue: () => {} }, theme: resolveTheme({ motion: 'still' }) });
	});

	it('counts once, whether its click comes or not', async () => {
		at('pointerdown');
		at('pointerup');
		expect(exits).not.toHaveBeenCalled(); // the click is still due
		await vi.advanceTimersByTimeAsync(400);
		expect(exits).toHaveBeenCalledTimes(1);
		inputSeam.trusted = () => true; // the browser's own click
		at('click'); // later than it should have been
		expect(exits).toHaveBeenCalledTimes(1);
		stage.destroy();
		exits.mockClear();
		stage = createStage({ root: document.body, onExit: exits, controls: { onContinue: () => {} }, theme: resolveTheme({ motion: 'still' }) });
		at('pointerdown');
		at('pointerup');
		at('click');
		await late();
		expect(exits).toHaveBeenCalledTimes(1);
	});

	it('a click that comes after all does not press what stands there once the tour is gone', async () => {
		const app = document.createElement('button');
		document.body.append(app);
		const pressed = vi.fn();
		app.addEventListener('click', pressed);
		exits.mockImplementationOnce(() => stage.destroy());
		at('pointerdown');
		at('pointerup');
		await late();
		expect(exits).toHaveBeenCalledTimes(1);
		inputSeam.trusted = () => true; // the browser's own click
		const click = () => app.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
		click();
		expect(pressed).not.toHaveBeenCalled();
		click(); // only that one
		expect(pressed).toHaveBeenCalledTimes(1);
	});

	it("the tour's own press right after Play gets through, when the phone left out the click on Play", async () => {
		const app = document.createElement('button');
		document.body.append(app);
		const pressed = vi.fn();
		app.addEventListener('click', pressed);
		at('pointerdown');
		at('pointerup');
		await late();
		app.click();
		expect(pressed).toHaveBeenCalledTimes(1);
	});

	it('a press that went up somewhere else does not decide what a later key does', () => {
		const did: string[] = [];
		stage.destroy();
		stage = createStage({ root: document.body, onExit: exits, controls: { onContinue: () => did.push('play'), onPause: () => did.push('pause') }, theme: resolveTheme({ motion: 'still' }) });
		document.querySelector('.vetrina-pause')?.dispatchEvent(Object.assign(new MouseEvent('pointerdown', { bubbles: true }), { pointerId: 1 }));
		stage.setPaused?.(true, { canContinue: true });
		document.querySelector<HTMLElement>('.vetrina-continue')?.click(); // Enter: a click with no finger behind it
		expect(did).toEqual(['play']);
	});

	it('does what the button said when the finger came down, and a quick second press counts', async () => {
		const did: string[] = [];
		stage.destroy();
		stage = createStage({ root: document.body, onExit: exits, controls: { onContinue: () => did.push('play'), onPause: () => did.push('pause') }, theme: resolveTheme({ motion: 'still' }) });
		const toggle = () => document.querySelector('.vetrina-pause, .vetrina-continue') as HTMLElement;
		const on = (type: string) => toggle().dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, clientX: 5, clientY: 5, detail: 1 }), { pointerId: 1 }));
		stage.setPaused?.(true, { canContinue: true });
		on('pointerdown');
		stage.setPaused?.(false); // the page came back and the run went on, under the finger
		on('pointerup');
		on('click');
		expect(did).toEqual([]);
		on('pointerdown'); // Pause, and the phone leaves out its click
		on('pointerup');
		await vi.advanceTimersByTimeAsync(400);
		expect(did).toEqual(['pause']);
		stage.setPaused?.(true, { canContinue: true });
		await vi.advanceTimersByTimeAsync(100);
		on('pointerdown');
		on('pointerup');
		on('click');
		expect(did).toEqual(['pause', 'play']);
	});

	it('does not count when the finger slid off, or the browser took the touch over', async () => {
		at('pointerdown');
		at('pointerup', 80);
		at('pointerdown');
		at('pointercancel');
		at('pointerup');
		await late();
		expect(exits).not.toHaveBeenCalled();
	});
});
