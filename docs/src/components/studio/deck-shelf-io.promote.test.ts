// @vitest-environment jsdom
// #4314: pending edits are promoted when the page is shown again, never as it hides. A promotion is a readwrite on the
// vault index's `meta` store; started as an iOS page hid, it never finished, and the next page's vault open hung on it.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { promoteOnReturn } from './deck-shelf-io';

let state: 'visible' | 'hidden' = 'visible';
Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
const set = (s: 'visible' | 'hidden') => {
	state = s;
	document.dispatchEvent(new Event('visibilitychange'));
};

describe('promotion waits for the page to be shown (#4314)', () => {
	let stop: () => void = () => {};
	afterEach(() => {
		stop();
		state = 'visible';
	});

	it('hiding the page, and leaving it (pagehide), promote nothing', () => {
		const promote = vi.fn();
		stop = promoteOnReturn(document, promote);
		set('hidden');
		window.dispatchEvent(new Event('pagehide'));
		expect(promote).not.toHaveBeenCalled();
	});

	it('showing the page again promotes', () => {
		const promote = vi.fn();
		stop = promoteOnReturn(document, promote);
		set('hidden');
		set('visible');
		expect(promote).toHaveBeenCalledTimes(1);
	});
});
