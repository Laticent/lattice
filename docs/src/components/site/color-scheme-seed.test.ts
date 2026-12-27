import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The toolbar tint (ColorSchemeSeed.astro) reads `--bg`, and the read resolves style for the whole page on the spot. It
// watches `style` on <html>, which is written for much else, so what is held here is how OFTEN it reads: never for a
// write that cannot have moved the color (engineering/decisions/2026-12-27-studio-open-freezes.md).
const astro = readFileSync(path.join(process.cwd(), 'src/components/site/ColorSchemeSeed.astro'), 'utf8');
const script = /<script is:inline>([\s\S]*?)<\/script>/.exec(astro)?.[1] ?? '';
const root = document.documentElement;
const toolbar = () => document.querySelector('meta[name="theme-color"]')?.getAttribute('content');
/** Mutation records are delivered as a microtask, so one turn later every observer has run. */
const delivered = () => new Promise<void>((r) => setTimeout(r));

describe('the browser toolbar tint', () => {
	let bg: string;
	let reads: number;
	const stops: Array<() => void> = [];
	beforeEach(async () => {
		document.head.innerHTML = '<meta name="color-scheme" content="light dark"><meta name="theme-color" content="#FFFFFF">';
		bg = 'rgb(1, 1, 1)';
		reads = 0;
		vi.stubGlobal('matchMedia', () => ({ matches: false }));
		vi.stubGlobal('getComputedStyle', () => {
			reads++;
			return { getPropertyValue: () => bg };
		});
		const RealObserver = MutationObserver;
		vi.stubGlobal(
			'MutationObserver',
			class extends RealObserver {
				constructor(cb: MutationCallback) {
					super(cb);
					stops.push(() => this.disconnect());
				}
			},
		);
		const add = window.addEventListener.bind(window);
		vi.spyOn(window, 'addEventListener').mockImplementation((type: string, fn: EventListenerOrEventListenerObject) => {
			add(type, fn);
			stops.push(() => window.removeEventListener(type, fn));
		});
		new Function(script)();
		await delivered();
	});
	afterEach(() => {
		for (const stop of stops.splice(0)) stop();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		root.removeAttribute('style');
		root.removeAttribute('data-palette');
		root.removeAttribute('data-mode');
	});

	it('does not read the page for a style write that cannot move the color', async () => {
		expect(toolbar()).toBe('rgb(1, 1, 1)');
		const before = reads;
		for (const [name, value] of [['--kb', '300px'], ['--vvh', '500px'], ['--dock-w', '320px']]) {
			root.style.setProperty(name, value);
			await delivered();
		}
		expect(reads - before).toBe(0);
	});

	it.each([
		['the palette', () => root.setAttribute('data-palette', 'onyx')],
		['the mode', () => root.setAttribute('data-mode', 'dark')],
		['the color scheme', () => (root.style.colorScheme = 'dark')],
		['the background itself', () => root.style.setProperty('--bg', '#222')],
	])('reads again when %s changes', async (_name, change) => {
		bg = 'rgb(2, 2, 2)';
		change();
		await delivered();
		expect(toolbar()).toBe('rgb(2, 2, 2)');
	});

	it('reads again on load, when a late stylesheet can have moved the color', () => {
		bg = 'rgb(3, 3, 3)';
		window.dispatchEvent(new Event('load'));
		expect(toolbar()).toBe('rgb(3, 3, 3)');
	});
});
