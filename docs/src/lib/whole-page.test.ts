import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installWholePage } from './whole-page.js';

const second = (n: number) => vi.advanceTimersByTimeAsync(n * 1000);

/** A page that is still coming in. */
function page() {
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
	};
	installWholePage(win as unknown as Window & typeof globalThis);
	return {
		root: doc.documentElement,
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
		expect(p.line()?.textContent).toBe('Part of this page is still missing. If nothing changes, reload it. Reload Close');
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
