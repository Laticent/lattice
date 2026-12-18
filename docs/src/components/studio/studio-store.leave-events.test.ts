// @vitest-environment jsdom
// #4314: the page events that decide whether a save goes to the vault now or waits in a leave note. Wired as
// studio-store loads, ahead of the shell's own flush on the same events, so that flush already sees the page as hidden.
import { afterEach, describe, expect, it } from 'vitest';
import { pageHiddenForTests, setPageHiddenForTests } from './studio-store';

let state: 'visible' | 'hidden' = 'visible';
Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
const show = (s: 'visible' | 'hidden') => {
	state = s;
	document.dispatchEvent(new Event('visibilitychange'));
};

describe('the page events behind leave notes (#4314)', () => {
	afterEach(() => {
		state = 'visible';
		setPageHiddenForTests(false);
	});

	it('a hidden visibilitychange marks the page hidden, and a visible one clears it', () => {
		show('hidden');
		expect(pageHiddenForTests()).toBe(true);
		show('visible');
		expect(pageHiddenForTests()).toBe(false);
	});

	it('pagehide marks the page hidden even with no visibilitychange before it', () => {
		window.dispatchEvent(new Event('pagehide'));
		expect(pageHiddenForTests()).toBe(true);
	});

	it('a page restored from the back/forward cache is shown again: pageshow reads the visibility, never stays hidden', () => {
		window.dispatchEvent(Object.assign(new Event('pagehide'), { persisted: true }));
		expect(pageHiddenForTests()).toBe(true);
		window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
		expect(pageHiddenForTests()).toBe(false);
	});

	it('a listener added after the module loads (the shell\'s flush) already sees the page as hidden', () => {
		let seen: boolean | null = null;
		document.addEventListener('visibilitychange', () => (seen = pageHiddenForTests()), { once: true });
		show('hidden');
		expect(seen).toBe(true);
	});
});
