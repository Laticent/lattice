// @vitest-environment jsdom
// #4314: pending edits are promoted when the page is shown again, never as it hides. A promotion is a readwrite on the
// vault index's `meta` store; started as an iOS page hid, it never finished, and the next page's vault open hung on it.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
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

// The helper above could pass while `hydrate` wired something else (the checker on #4314, F4): read the wiring itself.
describe('the shelf wires promotion to the page being shown, and to nothing on the way out (#4314)', () => {
	const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'deck-shelf-io.ts'), 'utf8');
	it('hydrate promotes through promoteOnReturn', () => {
		expect(src).toMatch(/promoteOnReturn\(document, /);
	});
	it('hydrate takes the device setup (`warm`) while the page is visible, so no save on the way out pays for it', () => {
		expect(src).toMatch(/visibilityState !== 'hidden'\) void shelfEngine\(\)\.then\(\(e\) => e\?\.warm\(\)\)/);
		expect(src).toMatch(/\n\t\twireShelfVisibility\(\);/);
	});
	it('Drive sync starts nothing on the way out: no pagehide flush, no flush on a hidden visibilitychange', () => {
		const drive = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'drive-sync.ts'), 'utf8');
		expect(drive).not.toMatch(/addEventListener\(\s*'pagehide'/);
		expect(drive).not.toMatch(/'hidden'\) void engine\?\.flush/);
		expect(drive).toMatch(/addEventListener\('visibilitychange', \(\) => void engine\?\.onVisibility\(\)\)/);
	});
	it('no pagehide listener, and no promotion on a hidden visibilitychange', () => {
		expect(src).not.toMatch(/addEventListener\(\s*'pagehide'/);
		expect(src).not.toMatch(/visibilityState === 'hidden'\) promote/);
	});
});
