// @vitest-environment jsdom
// After a failed start (stale-deploy-recovery.js, THE NEXT PAGE'S START) Astro may import the app only once every startup file
// the page names is here, and a lost one is asked for again first.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installStaleDeployRecovery } from './stale-deploy-recovery.js';

const FILES = ['/_astro/a.1.js', '/_astro/b.2.js'];

function page(opts: { bring?: (file: string) => boolean; supports?: boolean; links?: string[]; onLine?: boolean; failedBefore?: boolean | string; renderer?: string; blocked?: boolean; waitForStart?: boolean; worker?: boolean; desktop?: boolean } = {}) {
	document.head.innerHTML = (opts.links ?? FILES).map((f) => `<link rel="modulepreload" href="${f}">`).join('');
	document.body.innerHTML = `<astro-island component-url="/_astro/StudioIsland.1.js" ${opts.renderer ? `renderer-url="${opts.renderer}"` : ''} ssr></astro-island>`;
	sessionStorage.clear();
	const guard = typeof opts.failedBefore === 'string' ? opts.failedBefore : opts.failedBefore !== false && `${Date.now()} 1`;
	if (guard) sessionStorage.setItem('feybon:stale-deploy-swap:/studio/#start/_astro/StudioIsland.1.js', guard);
	const links = [...document.head.querySelectorAll('link')];
	for (const l of links) Object.defineProperty(l, 'relList', { value: { supports: () => opts.supports ?? true } });
	/** What the page asked for again, each with a link of its own. `bring` says whether it comes. */
	const again: string[] = [];
	const append = document.head.append.bind(document.head);
	vi.spyOn(document.head, 'append').mockImplementation((...nodes) => {
		append(...nodes);
		const link = nodes[0] as HTMLLinkElement;
		const file = link.getAttribute('href') ?? '';
		again.push(file);
		queueMicrotask(() => link.dispatchEvent(new Event((opts.bring?.(file) ?? true) ? 'load' : 'error')));
	});
	const fetch = vi.fn();
	const win = {
		document: new Proxy(document, {
			get: (d, k) => {
				if (k === 'readyState') return 'loading';
				const v = Reflect.get(d, k);
				return typeof v === 'function' ? v.bind(d) : v;
			},
		}),
		MutationObserver,
		location: { href: 'https://feybon.test/studio/', origin: 'https://feybon.test' },
		navigator: { onLine: opts.onLine ?? true, ...(opts.worker === false ? {} : { serviceWorker: { controller: null } }) },
		...(opts.desktop ? { __TAURI_INTERNALS__: {} } : {}),
		get sessionStorage() {
			if (opts.blocked) throw new DOMException('no storage', 'SecurityError');
			return sessionStorage;
		},
		setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
		fetch,
		addEventListener: () => {},
	} as unknown as Window & { Astro?: { only?: (load: unknown) => Promise<unknown> } };
	installStaleDeployRecovery(win, { island: 'StudioIsland', waitForStart: opts.waitForStart ?? true });
	const started = vi.fn();
	const astro = (win.Astro ??= {});
	expect(astro.only, 'Astro waits for its own script while this is unset').toBeUndefined();
	astro.only = async (load) => started(load);
	const say = (i: number, type: 'load' | 'error') => links[i].dispatchEvent(new Event(type));
	return { astro, started, fetch, again, say };
}
const soon = () => vi.advanceTimersByTimeAsync(0);

describe('after a failed start, the next one waits for the files the page names', () => {
	beforeEach(() => void vi.useFakeTimers());
	afterEach(() => {
		// Ends each page's watch for scripts, or it would take the next test's.
		document.dispatchEvent(new Event('DOMContentLoaded'));
		vi.useRealTimers();
		vi.restoreAllMocks();
		document.head.innerHTML = '';
	});

	it('starts once every file is here, also one that came before Astro asked, and asks for nothing itself', async () => {
		const p = page();
		p.say(0, 'load');
		void p.astro.only?.('app');
		await soon();
		expect(p.started).not.toHaveBeenCalled();
		p.say(1, 'load');
		await soon();
		expect(p.started).toHaveBeenCalledExactlyOnceWith('app');
		expect([p.again, p.fetch.mock.calls]).toEqual([[], []]);
	});

	it('holds nothing for a failed start more than 10 minutes ago', async () => {
		const p = page({ failedBefore: `${Date.now() - 600_001} 1` });
		const script = document.head.appendChild(Object.assign(document.createElement('script'), { type: 'module', src: '/_astro/page.3.js' }));
		void p.astro.only?.('app');
		await soon();
		expect(script.type).toBe('module');
		expect(p.started).toHaveBeenCalledOnce();
	});

	it('forgets the failed starts of every build once the app has started, and nothing else', async () => {
		page();
		const other = 'feybon:stale-deploy-swap:/studio/#start/_astro/StudioIsland.0.js';
		sessionStorage.setItem(other, `${Date.now()} 2`);
		sessionStorage.setItem('feybon:stale-deploy-swap:/playground/#start/_astro/P.1.js', 'x');
		sessionStorage.setItem('feybon:stale-deploy-swap:/studio/#lazy', 'x');
		document.querySelector('astro-island')?.dispatchEvent(new Event('astro:hydrate', { bubbles: true }));
		expect(Object.keys(sessionStorage).sort()).toEqual(['feybon:stale-deploy-swap:/playground/#start/_astro/P.1.js', 'feybon:stale-deploy-swap:/studio/#lazy']);
	});

	it('asks again for a lost file, once for all islands, before any of them starts', async () => {
		let tries = 0;
		const p = page({ bring: () => ++tries >= 3 });
		p.say(0, 'load');
		p.say(1, 'error');
		void p.astro.only?.('app');
		void p.astro.only?.('overlay');
		await vi.advanceTimersByTimeAsync(250);
		expect(p.started).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(100);
		expect(p.started).toHaveBeenCalledTimes(2);
		expect(p.again).toEqual([FILES[1], FILES[1], FILES[1]]);
	});

	it('asks about 20 times in all when the server refuses 180 files, then lets the start go on', async () => {
		const p = page({ links: Array.from({ length: 180 }, (_, i) => `/_astro/f${i}.js`), bring: () => false });
		for (let i = 0; i < 180; i++) p.say(i, 'error');
		void p.astro.only?.('app');
		await soon();
		expect(p.again.length).toBeLessThanOrEqual(20);
		await vi.advanceTimersByTimeAsync(200);
		expect(p.started).toHaveBeenCalledOnce();
		expect(p.again.length).toBeLessThanOrEqual(20);
	});

	it('forgets the failed start once a start works, so a later reload waits for nothing', () => {
		page();
		expect(sessionStorage).toHaveLength(1);
		document.body.append(document.createElement('astro-island'));
		document.body.lastElementChild?.dispatchEvent(new CustomEvent('astro:hydrate'));
		expect(sessionStorage, 'another island says nothing about the app').toHaveLength(1);
		document.querySelector('astro-island')?.dispatchEvent(new CustomEvent('astro:hydrate'));
		expect(sessionStorage).toHaveLength(0);
	});

	it.each([[true, 'text/held'], [false, 'module']])('keeps the page’s own module scripts back after a failed start only (failed before: %s)', async (failedBefore, type) => {
		const p = page({ failedBefore });
		const script = Object.assign(document.createElement('script'), { type: 'module', src: '/_astro/page.4.js' });
		document.body.append(script);
		await soon();
		expect(script.type).toBe(type);
		document.dispatchEvent(new Event('DOMContentLoaded'));
		await soon();
		expect(document.querySelector('script')?.type).toBe(type);
		p.say(0, 'load');
		p.say(1, 'load');
		await soon();
		expect(document.querySelector('script')).toMatchObject({ type: 'module', src: script.src });
		expect(document.querySelectorAll('script')).toHaveLength(1);
		script.remove();
	});

	it('waits for the renderer too, which no link names', async () => {
		let tries = 0;
		const p = page({ renderer: '/_astro/client.3.js', bring: () => ++tries >= 2 });
		p.say(0, 'load');
		p.say(1, 'load');
		void p.astro.only?.('app');
		await soon();
		expect(p.started).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(100);
		expect(p.started).toHaveBeenCalledOnce();
		expect(p.again).toEqual(['/_astro/client.3.js', '/_astro/client.3.js']);
	});

	it('lets the start go on when the file stays lost, and at once when offline', async () => {
		const gone = page({ bring: () => false });
		gone.say(0, 'load');
		gone.say(1, 'error');
		void gone.astro.only?.('app');
		await vi.advanceTimersByTimeAsync(1600);
		expect(gone.again).toHaveLength(5);
		expect(gone.started).toHaveBeenCalledOnce();
		const offline = page({ onLine: false });
		offline.say(0, 'error');
		offline.say(1, 'error');
		void offline.astro.only?.('app');
		await soon();
		expect(offline.started).toHaveBeenCalledOnce();
		expect(offline.again).toEqual([]);
	});

	it('holds no longer than 20 s for a file that never answers', async () => {
		const p = page();
		void p.astro.only?.('app');
		await vi.advanceTimersByTimeAsync(19_900);
		expect(p.started).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(200);
		expect(p.started).toHaveBeenCalledOnce();
	});

	it('holds nothing where the browser ignores preload links, or the page names none', async () => {
		for (const p of [page({ supports: false }), page({ links: [] })]) {
			void p.astro.only?.('app');
			await soon();
			expect(p.started).toHaveBeenCalledOnce();
		}
	});

	it('holds nothing on a first try', async () => {
		const p = page({ failedBefore: false });
		void p.astro.only?.('app');
		await soon();
		expect(p.started).toHaveBeenCalledOnce();
	});

	// An app's built-in browser on an iPhone, for one: no worker will ask again there, and a reload can get lost.
	it('never waits on a first try in Studio Desktop: its files are part of the app', async () => {
		const p = page({ failedBefore: false, worker: false, desktop: true });
		void p.astro.only?.('app');
		await soon();
		expect(p.started).toHaveBeenCalledOnce();
	});

	// Blocked storage means no worker either, and no reload: nothing could count it.
	it.each([
		['offers no service worker', { worker: false }],
		['blocks storage', { blocked: true }],
	])('waits on a first try as well where the browser %s', async (_, how) => {
		const p = page({ failedBefore: false, ...how });
		const script = document.createElement('script');
		script.type = 'module';
		script.src = '/_astro/page.3.js';
		document.head.appendChild(script);
		await soon();
		expect(script.type).toBe('text/held');
		void p.astro.only?.('app');
		p.say(0, 'error');
		await soon();
		expect(p.again).toEqual([FILES[0]]);
		expect(p.started).not.toHaveBeenCalled();
		p.say(1, 'load');
		await soon();
		expect(p.started).toHaveBeenCalledOnce();
	});

	it('leaves a page that did not ask for it alone', async () => {
		const p = page({ waitForStart: false });
		void p.astro.only?.('app');
		await soon();
		expect(p.started).toHaveBeenCalledOnce();
	});
});
