import { afterEach, describe, expect, it } from 'vitest';
import { liftToastsOver, TOAST_LIFT_VAR, toastLift } from './toast-lift';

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
