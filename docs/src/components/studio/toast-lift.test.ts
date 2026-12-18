import { afterEach, describe, expect, it } from 'vitest';
import { keyboardLift, liftToastsOver, TOAST_LIFT_VAR, toastLift } from './toast-lift';

// The slide strip lifts the Studio's toasts by what it covers at the bottom of the window (#3782 A5).
describe('toastLift', () => {
	it('is the distance from the strip row to the bottom of the window', () => {
		expect(toastLift({ top: 820, height: 49, width: 777 }, 900)).toBe(80);
		expect(toastLift({ top: 1100.4, height: 49, width: 442 }, 1180)).toBe(80);
	});

	it('lifts nothing for a strip that is mounted but hidden, or not at the bottom', () => {
		expect(toastLift({ top: 0, height: 0, width: 0 }, 844)).toBeNull();
		expect(toastLift({ top: 900, height: 49, width: 777 }, 900)).toBeNull();
	});
});

describe('liftToastsOver', () => {
	const root = () => document.documentElement.style.getPropertyValue(TOAST_LIFT_VAR);
	const box = (rect: { top: number; height: number; width: number }) => {
		const el = document.createElement('div');
		el.getBoundingClientRect = () => ({ ...rect, left: 0, right: rect.width, bottom: rect.top + rect.height, x: 0, y: rect.top, toJSON: () => rect }) as DOMRect;
		return el;
	};
	afterEach(() => document.documentElement.style.removeProperty(TOAST_LIFT_VAR));

	it('publishes the lift on the root and takes it back on stop', () => {
		const stop = liftToastsOver(box({ top: window.innerHeight - 80, height: 49, width: 400 }));
		expect(root()).toBe('80px');
		stop();
		expect(root()).toBe('');
	});

	it('takes the lift back while a sheet covers the strip, and gives it again when the sheet goes', async () => {
		const row = box({ top: window.innerHeight - 80, height: 49, width: 400 });
		const behind = document.createElement('div');
		behind.append(row);
		document.body.append(behind);
		const stop = liftToastsOver(row);
		expect(root()).toBe('80px');
		behind.setAttribute('aria-hidden', 'true');
		await Promise.resolve();
		expect(root()).toBe('');
		behind.removeAttribute('aria-hidden');
		await Promise.resolve();
		expect(root()).toBe('80px');
		stop();
		behind.remove();
	});

	it('rises over a door floating above the strip, and comes down when it goes', async () => {
		const stack = box({ top: window.innerHeight - 80, height: 80, width: 400 });
		const stop = liftToastsOver(stack);
		expect(root()).toBe('80px');
		const door = box({ top: window.innerHeight - 140, height: 44, width: 104 });
		stack.append(door);
		await Promise.resolve();
		expect(root()).toBe('140px');
		door.remove();
		await Promise.resolve();
		expect(root()).toBe('80px');
		stop();
	});

	it('reads coverage from the strip, which a sheet marks, not from the stack around it', async () => {
		const stack = box({ top: window.innerHeight - 80, height: 80, width: 400 });
		const row = document.createElement('div');
		const strip = document.createElement('nav');
		row.append(strip);
		stack.append(row);
		document.body.append(stack);
		const stop = liftToastsOver(stack, strip);
		expect(root()).toBe('80px');
		row.setAttribute('aria-hidden', 'true');
		await Promise.resolve();
		expect(root()).toBe('');
		stop();
		stack.remove();
	});

	it('publishes nothing for a hidden strip', () => {
		const stop = liftToastsOver(box({ top: 0, height: 0, width: 0 }));
		expect(root()).toBe('');
		stop();
	});
});

// More than one thing sits at the bottom: the strip stack, a floating New slide door with no strip under it (a phone's
// edit pane), the keyboard. One token carries the tallest, so a toast clears them all.
describe('the lift is the tallest of its sources', () => {
	const root = () => document.documentElement.style.getPropertyValue(TOAST_LIFT_VAR);
	const box = (top: number, height: number) => {
		const el = document.createElement('div');
		el.getBoundingClientRect = () => ({ top, height, width: 100, left: 0, right: 100, bottom: top + height, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
		return el;
	};
	afterEach(() => document.documentElement.style.removeProperty(TOAST_LIFT_VAR));

	it('publishes the highest, and falls back to the next when it stops', () => {
		const strip = liftToastsOver(box(window.innerHeight - 80, 80));
		const door = liftToastsOver(box(window.innerHeight - 60, 44));
		expect(root()).toBe('80px');
		strip();
		expect(root()).toBe('60px');
		door();
		expect(root()).toBe('');
	});
});

describe('keyboardLift', () => {
	it('is the height the keyboard covers at the bottom of the window', () => {
		expect(keyboardLift(844, { height: 508, offsetTop: 0, scale: 1 })).toBe(336);
		// The page scrolled under the keyboard: the visual viewport moved down, the covered band did not grow.
		expect(keyboardLift(844, { height: 508, offsetTop: 40, scale: 1 })).toBe(296);
	});

	it('is nothing with no keyboard, and nothing for a pinch zoom, which also shrinks the visual viewport', () => {
		expect(keyboardLift(844, { height: 844, offsetTop: 0, scale: 1 })).toBeNull();
		expect(keyboardLift(844, { height: 422, offsetTop: 0, scale: 2 })).toBeNull();
	});
});

describe('a lift that holds only at some widths', () => {
	afterEach(() => document.documentElement.style.removeProperty(TOAST_LIFT_VAR));
	it('lifts while its media query matches, and not otherwise', () => {
		const mm = window.matchMedia;
		const el = document.createElement('div');
		el.getBoundingClientRect = () => ({ top: window.innerHeight - 90, height: 90, width: 390, left: 0, right: 390, bottom: window.innerHeight, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
		try {
			window.matchMedia = ((q: string) => ({ matches: false, media: q })) as unknown as typeof window.matchMedia;
			const wide = liftToastsOver(el, el, { when: '(max-width: 600px)' });
			expect(document.documentElement.style.getPropertyValue(TOAST_LIFT_VAR)).toBe('');
			wide();
			window.matchMedia = ((q: string) => ({ matches: true, media: q })) as unknown as typeof window.matchMedia;
			const phone = liftToastsOver(el, el, { when: '(max-width: 600px)' });
			expect(document.documentElement.style.getPropertyValue(TOAST_LIFT_VAR)).toBe('90px');
			phone();
		} finally {
			window.matchMedia = mm;
		}
	});
});
