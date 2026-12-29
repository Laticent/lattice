import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { refocusStrip } from './gestures';

// After an action, keyboard focus follows the current slide in the strip, and never leaves a control the person moved to.
describe('refocusStrip', () => {
	const at = (id: string) => document.getElementById(id) as HTMLElement;
	const strip = () => at('strip');
	const makeCurrent = (id: string) => {
		for (const b of strip().querySelectorAll('[data-unit]')) b.setAttribute('aria-current', String(b.id === id));
	};
	beforeEach(() => {
		vi.useFakeTimers();
		document.body.innerHTML = '<nav id="strip"><button id="a" data-unit="0" aria-current="true"></button><button id="menu"></button><button id="b" data-unit="1"></button></nav><input id="field">';
	});
	afterEach(() => {
		vi.useRealTimers();
		document.body.innerHTML = '';
	});

	it('takes a dropped focus to the current slide, and follows an action that lands a little later', () => {
		refocusStrip(strip());
		vi.advanceTimersByTime(50);
		expect(document.activeElement).toBe(at('a'));
		makeCurrent('b');
		vi.advanceTimersByTime(400);
		expect(document.activeElement).toBe(at('b'));
	});

	it.each(['menu', 'field'])('leaves the focus on a control the person moved to meanwhile (%s)', (id) => {
		refocusStrip(strip());
		vi.advanceTimersByTime(50);
		at(id).focus();
		vi.advanceTimersByTime(1000);
		expect(document.activeElement).toBe(at(id));
	});
});
