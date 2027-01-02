import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installWholePage } from './whole-page.js';

const second = (n: number) => vi.advanceTimersByTimeAsync(n * 1000);

/** A page that is still coming in. */
function page(heights = {}) {
	const doc = document.implementation.createHTMLDocument();
	let state = 'loading';
	Object.defineProperty(doc, 'readyState', { get: () => state });
	const files: object[] = [];
	const win = {
		document: doc,
		location: { reload: vi.fn() },
		performance: { getEntriesByType: () => files },
		setInterval,
		clearInterval,
		innerHeight: 800,
		visualViewport: { scale: 1, offsetTop: 0 },
		...heights,
		getComputedStyle: () => ({ visibility: 'visible', bottom: '12px' }),
	};
	installWholePage(win as unknown as Window & typeof globalThis);
	return {
		root: doc.documentElement,
		view: win.visualViewport,
		reload: win.location.reload,
		line: () => doc.querySelector('[role=alert]'),
		more: () => doc.body.append('more'),
		file: () => files.push({}),
		mark: (kind: 'alone' | 'parsed') => doc.body.insertAdjacentHTML('beforeend', `<i id="page-end" class="${kind}" hidden></i>`),
		parsed: () => void (state = 'interactive'),
	};
}

describe('installWholePage', () => {
	beforeEach(() => void vi.useFakeTimers());
	afterEach(() => void vi.useRealTimers());

	// The line keeps the house look when the style sheet never came, so what it falls back to must be what the sheet says.
	it.each(['light', 'dark'])('falls back to the palette of the site, in %s', async (mode) => {
		const p = page();
		p.root.setAttribute('data-mode', mode);
		await second(9);
		const sheet = readFileSync('src/styles/feybon-tokens.generated.css', 'utf8').split('\n').find((l) => l.startsWith(`html[data-palette="cuoio"][data-mode="${mode}"]`));
		const used = [...(p.line()?.outerHTML.matchAll(/var\(--([a-z-]+),(#\w+)\)/g) ?? [])];
		expect(new Set(used.map(([, name]) => name))).toEqual(new Set(['bg', 'text-heading', 'border', 'accent', 'on-accent']));
		for (const [, name, value] of used) expect(sheet).toContain(`--${name}:${value};`);
	});

	it('shows one line once nothing new came for 8 s, and only its button reloads', async () => {
		const p = page();
		await second(8);
		expect(p.line()).toBeNull();
		await second(1);
		expect(p.line()?.textContent).toBe('Part of this page is missing. Reload if it stays that way. Reload');
		const line = p.line();
		await second(300);
		expect(p.line()).toBe(line);
		expect(p.reload).not.toHaveBeenCalled();
		p.line()?.querySelector('button')?.click();
		expect(p.reload).toHaveBeenCalledOnce();
	});

	it('stays away once closed', async () => {
		const p = page();
		await second(9);
		p.line()?.querySelectorAll('button')[1]?.click();
		p.more();
		await second(300);
		expect(p.line()).toBeNull();
		expect(p.reload).not.toHaveBeenCalled();
	});

	// A screen 800 px high, the card 62 px high and 12 px from its foot, and buttons at these heights.
	const rect = (top: number, height: number) => ({ left: 0, right: 300, width: 300, top, height, bottom: top + height }) as DOMRect;
	const among = async (tops: number[], heights = {}, long = 800) => {
		const p = page(heights);
		const body = p.root.ownerDocument.body;
		Object.defineProperty(p.root, 'clientHeight', { value: 800 });
		Object.defineProperty(body, 'scrollHeight', { value: long });
		let scrolled = 0;
		// What iPhone Safari takes off every height, the card's too, while the page is pinched larger.
		let shifted = 0;
		const at = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
			if (this === p.root || this === body) return rect(-scrolled - shifted, 800);
			const top = this.dataset.top;
			return top ? rect(Number(top) - scrolled - shifted, 44) : rect(726 - shifted - (Number.parseFloat(this.style.marginBottom) || 0), 62);
		});
		body.insertAdjacentHTML('beforeend', tops.map((top) => `<button data-top="${top}">Next</button>`).join(''));
		const card = () => p.line() as HTMLElement;
		const room = () => (p.root.lastElementChild as HTMLElement).style.top;
		const seen: string[] = [];
		await second(12);
		// Scrolled into the room, or to where a button no longer lies under it: nothing may change, or the page would jump every second.
		for (const y of [0, 86, 40, 0]) {
			scrolled = y;
			await second(1);
			seen.push(`${card().style.marginBottom || '0px'} ${room()}`);
		}
		// A little larger, and five times with its foot in view: nearly all of the page is above that.
		for (const [y, scale, offsetTop] of [[0, 1.27, 81], [86, 1.27, 81], [0, 5, 640], [86, 5, 640]]) {
			scrolled = long > 800 || room() ? y : 0;
			shifted = offsetTop;
			Object.assign(p.view, { scale, offsetTop });
			await second(3);
			seen.push(`${card().style.marginBottom || '0px'} ${room()}`);
		}
		at.mockRestore();
		return { seen: [...new Set(seen)], close: () => card().querySelectorAll('button')[1]?.click(), root: p.root };
	};

	it('stands clear of a button that would lie under it, and of its bar', async () => {
		expect((await among([700])).seen).toEqual(['109px ']);
	});

	it('stands clear of it on a page pinched larger too, which says it is less high than it is', async () => {
		expect((await among([700], { innerHeight: 615 })).seen).toEqual(['109px ']);
	});

	it.each([
		['where no place is free', Array.from({ length: 16 }, (_, i) => i * 50), 800, '885px'],
		['on a page that scrolls', [700], 3000, '3085px'],
	])('stays at the foot %s, and the page gets room at its end until the card is closed', async (_, tops, long, room) => {
		const { seen, close, root } = await among(tops, {}, long);
		expect(seen).toEqual([`0px ${room}`]);
		close();
		expect(root.lastElementChild).toBe(root.ownerDocument.body);
	});

	it('shows the line, and finds no fault, on a page cut off in its head, which has no body yet', async () => {
		const p = page();
		p.root.ownerDocument.body.remove();
		// A throw in the timer would end this wait.
		await second(20);
		expect(p.line()).not.toBeNull();
	});

	it('says nothing on a page that keeps arriving, however slowly, or whose files do', async () => {
		for (const what of ['more', 'file'] as const) {
			const p = page();
			for (let i = 0; i < 20; i++) {
				await second(7);
				p[what]();
				expect(p.line(), what).toBeNull();
			}
		}
	});

	it('waits longer on a slow line, where a browser shows nothing of a big tag until all of it is there', async () => {
		const p = page();
		for (let i = 0; i < 10; i++) {
			await second(1);
			p.more();
		}
		await second(54);
		expect(p.line()).toBeNull();
		await second(5);
		expect(p.line()).not.toBeNull();
	});

	it('says nothing on a whole page', async () => {
		const p = page();
		p.mark('parsed');
		p.parsed();
		await second(60);
		expect(p.line()).toBeNull();
	});

	it('takes the line away when the end comes in after all', async () => {
		const p = page();
		await second(9);
		expect(p.line()).not.toBeNull();
		p.mark('parsed');
		await second(1);
		expect(p.line(), 'its last scripts still wait').not.toBeNull();
		p.parsed();
		await second(1);
		expect(p.line()).toBeNull();
	});

	it('says nothing on a page that works alone from its mark on, though its end never comes', async () => {
		const p = page();
		p.mark('alone');
		await second(300);
		expect(p.line()).toBeNull();
	});
});
