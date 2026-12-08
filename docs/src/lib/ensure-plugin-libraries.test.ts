// @vitest-environment-options { "url": "https://example.test/" }
import { afterEach, describe, expect, it, vi } from 'vitest';
import { STUDIO_ASSETS } from '../../../lib/plugins/assets.generated.mjs';
import { ensurePluginLibraries, ensurePluginLibrary, pluginLibrariesFor, pluginLibraryUrl, pluginLibraryUrls } from './ensure-plugin-libraries';

// The one library a plugin declares today, read from the table rather than named here: the loader names none either.
const ROW = STUDIO_ASSETS.find((a) => a.library) as { plugin: string; library: string; script: string };
const LIB = ROW.library;

afterEach(() => {
	document.head.innerHTML = '';
	window.__latticeLibraryReady = undefined;
	vi.restoreAllMocks();
});

const engineAt = (src: string) => {
	const s = document.createElement('script');
	s.src = src;
	s.setAttribute('data-lattice-engine', '');
	document.head.appendChild(s);
};

describe('pluginLibraryUrl', () => {
	it('is the declared script beside the engine this page loaded', () => {
		engineAt('https://example.test/playground/v/abc123/lattice-playground.js');
		expect(pluginLibraryUrl(LIB)).toBe(`https://example.test/playground/v/abc123/${ROW.script}`);
	});
	it('is null with no engine script, an engine of another name, or a library no plugin declares', () => {
		expect(pluginLibraryUrl(LIB)).toBeNull();
		engineAt('https://example.test/some-other-bundle.js');
		expect(pluginLibraryUrl(LIB)).toBeNull();
		expect(pluginLibraryUrl('no-such-library', 'https://example.test/')).toBeNull();
	});
});

describe('pluginLibrariesFor', () => {
	it('asks each plugin its own detect: math typed in prose needs the library, plain prose does not', () => {
		expect(pluginLibrariesFor('Euler: $e^{i\\pi}+1=0$')).toEqual([LIB]);
		expect(pluginLibrariesFor('No typed syntax at all.')).toEqual([]);
		expect(pluginLibrariesFor('')).toEqual([]);
	});
	it('outside code, asks the usedOutsideCode query: a deck that only quotes the syntax in code warms nothing', () => {
		const quoted = 'Write `$x$` for inline math.';
		expect(pluginLibrariesFor(quoted)).toEqual([LIB]);
		expect(pluginLibrariesFor(quoted, { outsideCode: true })).toEqual([]);
		expect(pluginLibraryUrls(quoted, { outsideCode: true }, 'https://example.test/')).toEqual([]);
		expect(pluginLibraryUrls('$x$', { outsideCode: true }, 'https://example.test/')).toEqual([`https://example.test/${ROW.script}`]);
	});
});

describe('ensurePluginLibrary', () => {
	it('resolves at once when the library is already ready', async () => {
		window.__latticeLibraryReady = { [LIB]: true };
		await expect(ensurePluginLibrary(LIB, `https://example.test/${ROW.script}`)).resolves.toBeUndefined();
		expect(document.querySelectorAll('script[data-lattice-plugin-library]').length).toBe(0);
	});

	it('injects a script tag and resolves once the library says it is ready', async () => {
		const url = `https://example.test/${ROW.script}`;
		const p = ensurePluginLibrary(LIB, url);
		const injected = document.querySelector<HTMLScriptElement>('script[data-lattice-plugin-library]');
		expect(injected?.src).toBe(url);
		window.__latticeLibraryReady = { [LIB]: true };
		injected?.dispatchEvent(new Event('load'));
		await expect(p).resolves.toBeUndefined();
	});

	it('refuses a URL off this origin, and one with a quote, before any <script> goes in', async () => {
		await expect(ensurePluginLibrary(LIB, 'https://elsewhere.test/x.js')).rejects.toThrow(/refused/);
		await expect(ensurePluginLibrary(LIB, 'https://example.test/x".js')).rejects.toThrow(/refused/);
		expect(document.querySelectorAll('script').length).toBe(0);
	});

	it('rejects on a script load error, and stops polling', async () => {
		vi.useFakeTimers();
		try {
			const p = ensurePluginLibrary(LIB, 'https://example.test/broken.js');
			document.querySelector<HTMLScriptElement>('script[data-lattice-plugin-library]')?.dispatchEvent(new Event('error'));
			await expect(p).rejects.toThrow(/failed to load/);
			expect(vi.getTimerCount()).toBe(0);
		} finally {
			vi.useRealTimers();
		}
	});

	it('stops polling once the load event resolves it', async () => {
		vi.useFakeTimers();
		try {
			const p = ensurePluginLibrary(LIB, 'https://example.test/loaded.js');
			window.__latticeLibraryReady = { [LIB]: true };
			document.querySelector<HTMLScriptElement>('script[data-lattice-plugin-library]')?.dispatchEvent(new Event('load'));
			await expect(p).resolves.toBeUndefined();
			expect(vi.getTimerCount()).toBe(0);
		} finally {
			vi.useRealTimers();
		}
	});
});

describe('ensurePluginLibraries', () => {
	it('loads nothing for a deck that uses no plugin library, and never throws for one that fails', async () => {
		await expect(ensurePluginLibraries('Plain prose.')).resolves.toBeUndefined();
		expect(document.querySelectorAll('script').length).toBe(0);
		await expect(ensurePluginLibraries('$x$')).resolves.toBeUndefined(); // no engine script: no URL, swallowed
	});
});
