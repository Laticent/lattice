import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The Studio's half of the worker's direct route: which scripts it reports, and when.
let pause: () => void = () => {};
vi.mock('./first-slide', () => ({
	afterFirstSlideAndPause: (fn: () => void) => {
		pause = fn;
		return () => {};
	},
}));

import { reportLoadedScripts } from './report-loaded';

const url = (path: string) => location.origin + path;
type Entry = { name: string; workerFinalRouterSource: string; workerStart: number };
const missed = (path: string): Entry => ({ name: url(path), workerFinalRouterSource: 'network', workerStart: 0 });
const fromStore = (path: string): Entry => ({ name: url(path), workerFinalRouterSource: 'cache', workerStart: 0 });
const beforeWorker = (path: string): Entry => ({ name: url(path), workerFinalRouterSource: '', workerStart: 0 });
const throughWorker = (path: string): Entry => ({ name: url(path), workerFinalRouterSource: '', workerStart: 12 });

let load: (...entries: Entry[]) => void;
let posted: string[][];
let sw: EventTarget & { controller: { postMessage: (m: { loaded: string[] }) => void } | null };

beforeEach(() => {
	posted = [];
	sw = Object.assign(new EventTarget(), { controller: { postMessage: (m: { loaded: string[] }) => void posted.push(m.loaded.map((u) => u.replace(location.origin, ''))) } });
	Object.defineProperty(navigator, 'serviceWorker', { value: sw, configurable: true });
	vi.stubGlobal('PerformanceResourceTiming', class {
		get workerFinalRouterSource() {
			return '';
		}
	});
	vi.stubGlobal('PerformanceObserver', class {
		constructor(seen: (list: { getEntries: () => Entry[] }) => void) {
			load = (...entries) => seen({ getEntries: () => entries });
		}
		observe() {}
	});
});
afterEach(() => {
	vi.unstubAllGlobals();
	Reflect.deleteProperty(navigator, 'serviceWorker');
});

describe('reportLoadedScripts', () => {
	it('reports what the store missed and what loaded before the worker, once the first slide is up and the user pauses', () => {
		reportLoadedScripts();
		load(missed('/_astro/new.1.js'), beforeWorker('/_astro/first.1.js'));
		expect(posted, 'nothing competes with startup').toEqual([]);
		pause();
		expect(posted).toEqual([['/_astro/new.1.js', '/_astro/first.1.js']]);
	});

	it('sends nothing on a repeat launch: every script came from the store or through the worker', () => {
		reportLoadedScripts();
		load(fromStore('/_astro/a.1.js'), throughWorker('/_astro/site.1.css'), { ...missed('/studio/component-catalog.json') }, { ...missed('/_astro/x.js'), name: 'https://elsewhere.test/_astro/x.js' });
		pause();
		window.dispatchEvent(new Event('pagehide'));
		expect(posted).toEqual([]);
	});

	it('reports a panel opened later as it loads', () => {
		reportLoadedScripts();
		pause();
		load(missed('/_astro/ShareSheet.1.js'));
		expect(posted).toEqual([['/_astro/ShareSheet.1.js']]);
	});

	it('sends what it has when the page closes before that pause, and not twice', () => {
		reportLoadedScripts();
		load(missed('/_astro/new.1.js'));
		window.dispatchEvent(new Event('pagehide'));
		pause();
		expect(posted).toEqual([['/_astro/new.1.js']]);
	});

	it('on a first visit, waits for the worker to take control', () => {
		const { controller } = sw;
		sw.controller = null;
		reportLoadedScripts();
		load(beforeWorker('/_astro/first.1.js'));
		pause();
		expect(posted).toEqual([]);
		sw.controller = controller;
		sw.dispatchEvent(new Event('controllerchange'));
		expect(posted).toEqual([['/_astro/first.1.js']]);
	});

	it('does nothing in a browser that cannot say who answered a request', () => {
		vi.stubGlobal('PerformanceResourceTiming', class {});
		load = () => {
			throw new Error('observed anyway');
		};
		pause = () => {};
		reportLoadedScripts();
		pause();
		expect(posted).toEqual([]);
	});
});
