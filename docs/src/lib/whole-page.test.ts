import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installWholePage } from './whole-page.js';

const WHOLE = '<html><i id="page-end" hidden></i></body></html>\n';
const second = (n: number) => vi.advanceTimersByTimeAsync(n * 1000);

/** A page that is still coming in. `copy` answers for the second copy: its text, or an error. `opened`: the address it was opened at. */
function page(copy: () => Promise<string>, opened = 'https://feybon.com/studio/?deck=a#live=b') {
	const doc = document.implementation.createHTMLDocument();
	const files: { name: string }[] = [];
	const win = {
		document: doc,
		location: { href: opened, toString: () => opened, replace: vi.fn() },
		history: { state: { kept: 1 }, replaceState: vi.fn() },
		performance: { getEntriesByType: (type: string) => (type === 'navigation' ? [{ name: opened }] : files) },
		// The browser lists the second copy among the files that came in.
		fetch: vi.fn(async (to: URL) => {
			files.push({ name: String(to) });
			return { text: copy };
		}),
		setInterval,
		setTimeout,
		clearInterval,
	};
	installWholePage(win as unknown as Window & typeof globalThis);
	return {
		win,
		opened: () => win.location.replace.mock.calls.map(([to]) => String(to)),
		line: () => doc.querySelector('[role=alert]'),
		more: () => doc.body.append('more'),
		file: () => files.push({ name: 'a.js' }),
		end: () => doc.body.insertAdjacentHTML('beforeend', '<i id="page-end" hidden></i>'),
	};
}

describe('installWholePage', () => {
	beforeEach(() => void vi.useFakeTimers({ now: 5 }));
	afterEach(() => void vi.useRealTimers());

	it('opens a second copy once nothing new came for 8 s, and keeps the address', async () => {
		const p = page(async () => WHOLE);
		await second(8);
		expect(p.win.fetch).not.toHaveBeenCalled();
		await second(3);
		expect(p.opened()).toEqual(['https://feybon.com/studio/?deck=a&__fresh=9005#live=b']);
		expect(p.line()).toBeNull();
	});

	it('leaves a page alone that keeps arriving, however slowly, or whose files do', async () => {
		for (const what of ['more', 'file'] as const) {
			const p = page(async () => WHOLE);
			for (let i = 0; i < 20; i++) {
				await second(7);
				p[what]();
			}
			expect(p.win.fetch, what).not.toHaveBeenCalled();
		}
	});

	it('waits longer on a slow line, where a browser shows nothing of a big tag until all of it is there', async () => {
		const p = page(async () => WHOLE);
		for (let i = 0; i < 10; i++) {
			await second(1);
			p.more();
		}
		await second(54);
		expect(p.win.fetch).not.toHaveBeenCalled();
		await second(5);
		expect(p.opened()).toHaveLength(1);
	});

	it('leaves a whole page alone, and takes the mark out of its address', async () => {
		const p = page(async () => WHOLE, 'https://feybon.com/?a=1&__fresh=7#b');
		p.end();
		await second(60);
		expect(p.win.fetch).not.toHaveBeenCalled();
		expect(p.win.history.replaceState).toHaveBeenCalledExactlyOnceWith({ kept: 1 }, '', new URL('https://feybon.com/?a=1#b'));
	});

	it('does nothing with the second copy when the first came to its end, or goes on, meanwhile', async () => {
		for (const what of ['end', 'more'] as const) {
			const p = page(() => new Promise((ok) => setTimeout(() => ok(WHOLE), 5000)));
			await second(10);
			p[what]();
			await second(5);
			expect(p.opened(), what).toEqual([]);
			expect(p.line(), what).toBeNull();
		}
	});

	it('shows the line when the second copy breaks off, with an error or without one', async () => {
		for (const copy of [async () => WHOLE.slice(0, 20), async () => Promise.reject(new Error('cut'))]) {
			const p = page(copy);
			await second(11);
			expect(p.line()?.textContent).toBe('Part of this page did not arrive. Reload');
			expect(p.opened()).toEqual([]);
			await second(60);
			expect(p.win.fetch, 'one second copy, not one every 8 s').toHaveBeenCalledOnce();
			p.line()?.querySelector('button')?.click();
			expect(p.opened(), 'Reload opens the marked address, so that page never opens another by itself').toEqual([expect.stringMatching(/^https:..feybon.com.studio.\?deck=a&__fresh=\d+#live=b$/)]);
		}
	});

	it('waits 30 s more for a server that holds both copies back, and takes the line away when the page is whole after all', async () => {
		const p = page(() => new Promise(() => {}));
		await second(38);
		expect(p.line()).toBeNull();
		await second(2);
		expect(p.line()).not.toBeNull();
		p.end();
		await second(1);
		expect(p.line()).toBeNull();
	});

	it('never opens another copy from a page that is one', async () => {
		const p = page(async () => WHOLE, 'https://feybon.com/studio/?__fresh=7');
		await second(60);
		expect(p.opened()).toEqual([]);
		expect(p.line()).not.toBeNull();
	});
});
