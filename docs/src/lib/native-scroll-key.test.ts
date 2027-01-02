import { beforeEach, describe, expect, it } from 'vitest';
import { isNativeScrollKey, keyScrollsDocument } from './native-scroll-key';

/** A frame's document, 1000 px long in a window of 400, scrolled to `top`. */
let frame: Document;
function at(top: number) {
	Object.defineProperty(frame, 'scrollingElement', { value: { scrollTop: top, clientHeight: 400, scrollHeight: 1000 }, configurable: true });
}
function press(key: string, init: KeyboardEventInit = {}, on: Element = frame.body) {
	let got = { native: false, scrolls: false };
	on.addEventListener('keydown', (e) => void (got = { native: isNativeScrollKey(e as KeyboardEvent), scrolls: keyScrollsDocument(e as KeyboardEvent) }), { once: true });
	on.dispatchEvent(new KeyboardEvent('keydown', { key, ...init }));
	return got;
}

describe('keyScrollsDocument', () => {
	beforeEach(() => {
		frame = document.implementation.createHTMLDocument();
		at(300);
	});

	it('is true for every key the browser scrolls for, Shift+Space included', () => {
		for (const key of ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']) expect(press(key).scrolls, key).toBe(true);
		expect(press(' ', { shiftKey: true }).scrolls).toBe(true);
		expect(press('a')).toEqual({ native: false, scrolls: false });
	});

	it('is false where there is no room that way', () => {
		at(0);
		expect(press(' ', { shiftKey: true }).scrolls).toBe(false);
		expect(press('ArrowUp').scrolls).toBe(false);
		expect(press(' ').scrolls).toBe(true);
		at(600);
		expect(press(' ').scrolls).toBe(false);
		expect(press('ArrowDown').scrolls).toBe(false);
		expect(press(' ', { shiftKey: true }).scrolls).toBe(true);
	});

	it('is false for a key that something else takes', () => {
		const button = frame.body.appendChild(frame.createElement('button'));
		expect(press(' ', {}, button)).toEqual({ native: true, scrolls: false });
		expect(press('ArrowDown', { altKey: true }).scrolls).toBe(false);
	});

	it('is false for a key on the page outside the frame', () => {
		expect(press(' ', {}, document.body)).toEqual({ native: false, scrolls: false });
	});
});
