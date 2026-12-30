// Recover an app page that booted from a STALE copy of its own HTML.
//
// THE FAILURE. feybon.com is GitHub Pages, which serves every page with
// `Cache-Control: max-age=600` (not configurable) and publishes each deploy as a complete
// snapshot, so the previous build's `/_astro/<name>.<hash>.js` chunks stop existing the moment
// a deploy lands. For up to ten minutes after that, a browser (or the CDN) can hand out the
// OLD page, which names chunks that are gone. Astro's island loader catches the failed
// `import()` and only logs it (`[astro-island] Error hydrating …`), so the island never
// mounts. On the Studio that leaves the pre-paint shell up forever: the 8s backstop that would
// clear it lives in the very bundle that failed to load. Measured in WebKit with the island
// chunk answering 404: the shell is still up after 18s, matching the owner's iPhone recording.
// A reload fixes it, which is why it reads as random.
//
// `docs/src/lib/chunk-load.ts` handles the same 404 AFTER the app is up (a lazy panel). It
// cannot help here: it ships inside the bundle that did not arrive. So this runs as an inline
// script in <head>, before any module, and needs nothing from the build.
//
// WHAT IT DOES. It watches for a failed same-origin `/_astro/*.js` load (a modulepreload link
// or a script) while the app's island has not hydrated. Then it asks the origin for a fresh
// copy of the page under a cache-busting query (no browser cache, no CDN cache). If the fresh
// page no longer names the missing chunk, this page was stale: it refreshes the browser's
// cached copy and swaps to the fresh page once. If the fresh page still names it, the deploy
// itself is broken or not complete yet (WHEN THE START FAILED, below), or the visitor is offline, and a swap would fix
// nothing, so it does nothing. A per-tab guard allows one swap a minute for a given page and chunk, so it cannot
// loop, and with no sessionStorage to hold that guard it does not swap at all.
//
// It reacts only to links and scripts the PARSER inserted, i.e. the ones named in the page's
// own HTML. Vite's preload helper also adds modulepreload links at run time; those chunks are
// never in the HTML, so the fresh-page comparison could not tell a stale page from a network
// blip on one of them.
//
// AFTER HYDRATION. The same deploy also strands a tab that is already up: it runs fine on the
// bundle it booted with until it lazy-loads something for the first time (a chart kernel under
// `/playground/v/<hash>/esm/`, a Studio panel under `/_astro/`), and that file is gone. Measured
// on 2026-12-05 against feybon.com: the engine directory served at 15:08 UTC on 2026-12-04 answered
// 404 for every file six hours and four deploys later, and a Studio booted from that deploy showed
// "This preview couldn't render" on its first heatmap, in Chromium and WebKit alike. A failed
// `import()` stays failed for the page's lifetime, so only a new page recovers. For that case the
// script leaves one hook on the window, `__feybonStaleDeploy(markers)`, which the app calls when a
// lazy load fails on a host where a reload loses nothing. It asks the origin for the live page
// the same way, and swaps only when that page no longer names this page's island bundle or one of
// the `markers` the caller passes (the engine directory it loaded from). If they are all still
// there, this tab is current and the failure is the network's, so it answers false and the app
// shows its card. It shares the per-tab guard (at most one swap a minute), asks one probe at a
// time, remembers a "current" answer for a minute, and never swaps onto a page that is not this
// app (a redirect, a captive portal's sign-in page).
//
// WHEN THE START FAILED (#4651, the Studio only: `waitForStart`). A publish has a gap the other way round: for some seconds
// the host serves the NEW page while one of its scripts is still a 404. Measured on feybon.studio, 2026-12-28: 404s from 10
// to 21 s after a publish, and one first visit in 127 that never started, because Astro's one second try came too early too.
// So when Astro gives up on the island because a script did not load, the page asks for every startup file it names, every
// 3 s (twice sooner after a lost request), for up to a minute. When all are here it replaces itself with `?__fresh=`. A new
// page is the only way on: WebKit remembers a failed import until the page goes.
//   - A replace, not `location.reload()`: a reload may ask the server about each script again, and that server may still lack
//     it. The files just fetched are in the browser's cache, and the new page starts from them. (Not in Safari's private
//     browsing, which keeps nothing between pages: there the new page asks the server again.)
//   - Not while the server is off. The service worker can answer for every file, so the page itself is asked for first, and
//     the worker (public/sw.js) never answers a `reload` request or a `__fresh` check from its store. Only the server can.
//   - WITH THE SERVICE WORKER IN CHARGE THE NEW PAGE CANNOT GET LOST ON THE WAY: the worker hands the browser the answer the
//     page just got (`heldPage`). Without one the browser asks the server once more, because feybon.studio sends its pages
//     with `max-age=0, must-revalidate`.
//   - At most twice for a build and a tab until 10 minutes have passed, then no more waiting either: a release that never
//     starts must not reload for ever. The second time only if the service worker is in charge, or a lost page
//     could leave a browser error where the placeholders and Reload were. By build, because the new page can come from a
//     server that still has the old one, which may need its own wait. The count lives in sessionStorage; without it, no reload.
//   - The last look comes after the minute is over, so a phone that slept through the wait still gets its files. If one is
//     still missing then, the page may be an old one after all: the first answer can have come from a server not yet updated.
// THE NEXT PAGE'S START (#4772). It can lose a file too, and then only another new page helps. So after a failed start the new
// page does not let Astro import the app until every startup file it names in a preload link is here, and it asks again for a
// file that got lost. Not on a first try: holding made a start without losses 180 ms slower in WebKit, which otherwise works
// through the files as they come in. Unless no service worker can run (an app’s built-in browser on an iPhone, for one, or blocked
// storage): nothing else asks again there, and the reload is a request that can get lost as well. In 7 of 7 starts that stayed dead without a worker it did.
//   - Astro has no hook for this. Its inline script assigns `Astro.only`, the function that starts a `client:only` island, so
//     that property is defined here first and wraps what Astro assigns.
//   - Also the renderer, which every start needs and no link names.
//   - The page's own module scripts wait as well. Two of them share a file with the app, and when one lost it, WebKit had
//     already remembered that failure for the app's import: 1 in 40 starts stayed dead. The browser lets this observer see a
//     script tag before it starts the script, so its type is changed, and put back in a copy once the files are here.
//   - It holds the start for 20 s at most, then lets it go on as before. So it does after 5 tries for a file, 1.5 s.
// `<html data-start-wait="waiting|stopped">` says where the wait stands, a signal a test can wait on.
//
// The function is SELF-CONTAINED on purpose: the Astro component inlines it with
// `Function.prototype.toString`, so it must not touch anything outside its own body.

/** The query parameter the swap adds, and the boot strips again before the app reads the URL. */
export const FRESH_PARAM = '__fresh';

/**
 * @param {Window} win
 * @param {{ island: string, waitForStart?: boolean }} opts `island` is the component name in the island's
 *   `component-url` (e.g. `StudioIsland`), used to tell whether the app has mounted. `waitForStart`: see WHEN THE START FAILED.
 *   Only for a page where nothing can be typed before the app has mounted.
 */
export function installStaleDeployRecovery(win, opts) {
	const PARAM = '__fresh';
	const GUARD_PREFIX = 'feybon:stale-deploy-swap:';
	const GUARD_MS = 60000;
	const START_MS = 600000;
	const START_TRIES = 2;
	const doc = win.document;
	const loc = win.location;

	// A swap lands on `?__fresh=<n>`. Drop it before the app reads the URL, keeping any other
	// parameters (`?new=1`, a deck link) intact.
	try {
		const here = new URL(loc.href);
		if (here.searchParams.has(PARAM)) {
			here.searchParams.delete(PARAM);
			win.history.replaceState(win.history.state, '', here.pathname + here.search + here.hash);
		}
	} catch (_) {}

	// Parser-inserted <link>/<script> elements, collected while the document is still loading.
	// Module scripts (and so Vite's preload helper) run only after parsing ends, so nothing
	// they add lands in this set.
	const parsed = new WeakSet();
	if (doc.readyState === 'loading' && typeof win.MutationObserver === 'function') {
		const mo = new win.MutationObserver((records) => {
			for (const r of records) for (const n of r.addedNodes) if (n.tagName === 'LINK' || n.tagName === 'SCRIPT') parsed.add(n);
		});
		mo.observe(doc.documentElement, { childList: true, subtree: true });
		doc.addEventListener('readystatechange', () => {
			if (doc.readyState === 'loading') return;
			for (const r of mo.takeRecords()) for (const n of r.addedNodes) if (n.tagName === 'LINK' || n.tagName === 'SCRIPT') parsed.add(n);
			mo.disconnect();
		});
		if (opts.waitForStart) holdStart();
	}

	function holdStart() {
		// This start worked, so its page is a good one: the next reload is a first try again. The counts of other builds go too, or
		// a release that never started would hold every start of the next one in this tab.
		doc.addEventListener(
			'astro:hydrate',
			(ev) => {
				if (ev.target !== islandOf()) return;
				try {
					for (const key of startGuards()) win.sessionStorage.removeItem(key);
				} catch (_) {}
			},
			true,
		);
		const arrived = new WeakMap();
		const note = (ev) => {
			if (ev.target?.rel === 'modulepreload') arrived.set(ev.target, ev.type === 'load');
		};
		// On the document: a file's `load` event never reaches the window.
		doc.addEventListener('load', note, true);
		doc.addEventListener('error', note, true);
		const heard = (link) =>
			new Promise((ok) => {
				link.addEventListener('load', () => ok(true), { once: true });
				link.addEventListener('error', () => ok(false), { once: true });
			});
		// Ten files at a time, and after ten failed tries in a row no more: that is a server that refuses, which a link's error
		// event cannot tell from a lost file.
		const lanes = Array(10).fill(Promise.resolve());
		let turn = 0;
		let failed = 0;
		const bring = (file) => {
			const lane = turn++ % lanes.length;
			lanes[lane] = lanes[lane].then(() => askAgain(file));
			return lanes[lane];
		};
		// With a new link, not a fetch: WebKit does not give an import what a fetch brought, and asks once more.
		const askAgain = async (file) => {
			for (const ms of [0, 100, 200, 400, 800]) {
				if (win.navigator.onLine === false || failed >= lanes.length) return;
				if (ms) await new Promise((r) => win.setTimeout(r, ms));
				const link = doc.createElement('link');
				link.rel = 'modulepreload';
				link.href = file;
				const here = heard(link);
				doc.head.append(link);
				if (await here) {
					failed = 0;
					return;
				}
				failed++;
			}
		};
		const filesHere = () => {
			const links = [...doc.querySelectorAll('link[rel=modulepreload]')];
			// An old Safari ignores these links and never says a word about them.
			if (!links[0]?.relList?.supports?.('modulepreload')) return Promise.resolve();
			const all = links.map(async (link) => (arrived.has(link) ? arrived.get(link) : await heard(link)) || bring(link.getAttribute('href')));
			// Astro imports this one beside the app, and no link names it.
			const renderer = islandOf()?.getAttribute('renderer-url');
			if (renderer) all.push(bring(renderer));
			return Promise.race([Promise.all(all), new Promise((r) => win.setTimeout(r, 20000))]);
		};
		let here;
		let only;
		const held = [];
		// No service worker will ever ask again for a lost file here, so the first page does (see THE NEXT PAGE'S START).
		const alone = noWorker();
		if (alone || failedBefore()) {
			const hold = new win.MutationObserver((records) => {
				for (const { addedNodes } of records)
					for (const n of addedNodes)
						if (n.tagName === 'SCRIPT' && n.type === 'module' && n.src) {
							n.type = 'text/held';
							held.push(n);
						}
			});
			hold.observe(doc.documentElement, { childList: true, subtree: true });
			doc.addEventListener('DOMContentLoaded', () => {
				hold.disconnect();
				(here ??= filesHere()).then(() => {
					for (const old of held) {
						const script = doc.createElement('script');
						for (const { name, value } of old.attributes) script.setAttribute(name, value);
						script.type = 'module';
						script.async = false;
						if (parsed.has(old)) parsed.add(script);
						old.replaceWith(script);
					}
				});
			});
		}
		win.Astro = win.Astro || {};
		Object.defineProperty(win.Astro, 'only', {
			configurable: true,
			enumerable: true,
			get: () => only,
			set: (start) => {
				only = async (...args) => {
					const tried = startsTried(startTag());
					if (alone || (tried && Number.isFinite(tried))) await (here ??= filesHere());
					return start(...args);
				};
			},
		});
	}

	function islandOf() {
		for (const el of doc.querySelectorAll('astro-island[component-url]')) {
			if (el.getAttribute('component-url').includes(`/${opts.island}.`)) return el;
		}
		return null;
	}

	const startTag = () => {
		const el = islandOf();
		return `#start${el ? new URL(el.getAttribute('component-url'), loc.href).pathname : ''}`;
	};

	function hydrated() {
		const el = islandOf();
		return !!el && !el.hasAttribute('ssr');
	}

	let fired = false;
	function onError(ev) {
		if (fired) return;
		const el = ev?.target;
		if (!el?.tagName || !parsed.has(el)) return;
		const tag = el.tagName.toUpperCase();
		const raw = tag === 'LINK' ? el.getAttribute('href') : tag === 'SCRIPT' ? el.getAttribute('src') : null;
		if (!raw) return;
		let url;
		try {
			url = new URL(raw, loc.href);
		} catch (_) {
			return;
		}
		if (url.origin !== loc.origin || !/^\/_astro\/[^/]+\.js$/.test(url.pathname)) return;
		// Once the app is up, a missing chunk is a lazy load, and chunk-load.ts owns that.
		if (hydrated()) return;
		if (win.navigator.onLine === false) return;
		fired = true;
		swapIfStale(url.pathname, (html) => !html.includes(url.pathname));
	}

	// Keyed by page and chunk, so recovering the Playground never blocks the Studio.
	// Declared, not a const: `holdStart` above runs before this line.
	function guardKeyOf(tag) {
		return GUARD_PREFIX + new URL(loc.href).pathname + tag;
	}
	function swappedWithin(tag, ms) {
		try {
			return Date.now() - (Number(win.sessionStorage.getItem(guardKeyOf(tag))) || 0) < ms;
		} catch (_) {
			return true; // no storage, no guard: never risk a reload loop
		}
	}

	// Whether no service worker can run here. A browser that blocks storage refuses to register one, and throws at these names.
	// Not Studio Desktop: it has none either, but its files are part of the app, so none gets lost.
	function noWorker() {
		if (win.__TAURI_INTERNALS__) return false;
		try {
			return !win.navigator.serviceWorker || !win.sessionStorage;
		} catch (_) {
			return true;
		}
	}

	// How often a failed start of this build has already put a new page in this tab (see WHEN THE START FAILED). Infinite when
	// that cannot be stored: then no page replaces itself.
	function startsTried(tag) {
		try {
			const [at, n] = (win.sessionStorage.getItem(guardKeyOf(tag)) || '0 0').split(' ');
			return Date.now() - Number(at) < START_MS ? Number(n) || 1 : 0;
		} catch (_) {
			return Number.POSITIVE_INFINITY;
		}
	}

	// The second reload only where the page cannot get lost: a service worker is in charge, and will hold a copy.
	function mayReload(tag) {
		const tried = startsTried(tag);
		if (!tried) return true;
		return tried < START_TRIES && !!win.navigator.serviceWorker?.controller;
	}
	// Whether a start failed, asked before the island is in the page, so for any build.
	function failedBefore() {
		try {
			return startGuards().some((key) => startsTried(key.slice(guardKeyOf('').length)));
		} catch (_) {
			return false;
		}
	}
	function startGuards() {
		return Object.keys(win.sessionStorage).filter((key) => key.startsWith(guardKeyOf('#start')));
	}

	let leaving = false;
	// Resolves true when it is swapping onto the fresh page, false when it is not. `beforeSwap`, when
	// given, runs once the page is known stale and must settle first: the app makes its work durable
	// there. If it rejects, nothing swaps.
	function swapIfStale(tag, isStale, beforeSwap) {
		const guardKey = guardKeyOf(tag);
		const isStart = tag.startsWith('#start');
		if (isStart ? !mayReload(tag) : swappedWithin(tag, GUARD_MS)) return Promise.resolve(false);
		const fresh = new URL(loc.href);
		fresh.searchParams.set(PARAM, String(Date.now()));
		return win
			.fetch(fresh.pathname + fresh.search, { cache: isStart ? 'reload' : 'no-store', credentials: 'same-origin' })
			// A redirect, or a page that is not this app (a captive portal answers 200 with its own sign-in
			// page), says nothing about this site's deploy: never swap onto it.
			.then((r) => (r.ok && !r.redirected ? r.text() : ''))
			.then((html) => {
				// No answer, not this page, or the live page still names what this page loaded: not stale.
				if (!html?.includes(`/${opts.island}.`) || !isStale(html)) return false;
				try {
					win.sessionStorage.setItem(guardKey, isStart ? `${Date.now()} ${startsTried(tag) + 1}` : String(Date.now()));
				} catch (_) {
					return false;
				}
				// Replace the stale copy in the browser cache, so the next plain visit to this
				// URL inside the ten minutes gets the new page rather than another swap. Not after a failed start, whose
				// page was the right one: that would only leave more time for the connection to drop before the swap.
				const plain = new URL(loc.href);
				plain.searchParams.delete(PARAM);
				const refresh = isStart || win.fetch(plain.pathname + plain.search, { cache: 'reload', credentials: 'same-origin' }).catch(() => {});
				const ready = typeof beforeSwap === 'function' ? Promise.resolve().then(beforeSwap) : Promise.resolve();
				return Promise.all([ready, refresh]).then(
					() => {
						// Two questions can be open at once (a failed preload and a failed start): only one leaves.
						if (!leaving) loc.replace(fresh.pathname + fresh.search + fresh.hash);
						leaving = true;
						return true;
					},
					() => false,
				);
			})
			.catch(() => false);
	}

	win.addEventListener('error', onError, true);

	function onStartFailed(ev) {
		const el = islandOf();
		// Only a script that did not load (each browser's words for it, chunk-load.ts). One that throws would throw again.
		if (!el || ev.target !== el || !/dynamically imported module|importing a module script/i.test(ev.detail?.error?.message)) return;
		const main = new URL(el.getAttribute('component-url'), loc.href).pathname;
		const tag = startTag();
		if (win.navigator.onLine === false || !mayReload(tag)) return;
		const until = Date.now() + 60000;
		const say = (state) => doc.documentElement.setAttribute('data-start-wait', state);
		const missing = new Set([main, el.getAttribute('renderer-url')]);
		for (const link of doc.querySelectorAll('link[rel=modulepreload]')) missing.add(link.getAttribute('href'));
		// The first look takes what this browser already holds. Later ones ask the server, whatever a cache made of its 404.
		let cache = 'default';
		// A 404 needs the publish to go on, so 3 s. A lost request can be asked for at once, twice, before that is worth it too.
		let quick = 2;
		const look = () => {
			const last = Date.now() >= until;
			let lost = false;
			const asked = [...missing].map((file) =>
				win
					.fetch(file, { cache })
					// Read to the end, or the browser may not keep it.
					.then((r) => r.blob().then(() => r.ok && /javascript/.test(r.headers.get('content-type')) && missing.delete(file)))
					.catch(() => {
						lost = true;
					}),
			);
			cache = 'no-cache';
			Promise.all(asked)
				.then(() => !missing.size && swapIfStale(tag, (html) => html.includes(main)))
				.then((going) => going || (last && swapIfStale(main, (html) => !html.includes(main))))
				.then((going) => {
					if (going) return;
					if (last) say('stopped');
					else win.setTimeout(look, lost && quick-- > 0 ? 300 : 3000);
				});
		};
		say('waiting');
		look();
	}
	if (opts.waitForStart) win.addEventListener('astro:hydration-error', onStartFailed);

	// The post-hydration hook (see AFTER HYDRATION above). `markers` are same-origin paths this page
	// loaded from, such as the engine directory `/playground/v/<hash>/`. Its verdict lands on
	// `<html data-stale-deploy="current|swapping">` once decided, a signal a test can wait on.
	// One probe at a time, and a "current" verdict holds for a minute: a kernel that failed stays
	// failed for the page's lifetime, so every edit on its slide fails again and would otherwise
	// fetch the whole page each time (measured: 7 probes, 1.6 MB, in 6 keystrokes).
	let pending = null;
	let currentAt = 0;
	win.__feybonStaleDeploy = (markers, beforeSwap) => {
		if (pending) return pending;
		if (Date.now() - currentAt < GUARD_MS) return Promise.resolve(false);
		pending = probe(markers, beforeSwap).then((swapping) => {
			pending = null;
			if (!swapping) currentAt = Date.now();
			try {
				doc.documentElement.setAttribute('data-stale-deploy', swapping ? 'swapping' : 'current');
			} catch (_) {}
			return swapping;
		});
		return pending;
	};
	function probe(markers, beforeSwap) {
		if (win.navigator.onLine === false) return Promise.resolve(false);
		const island = islandOf();
		const own = [];
		try {
			if (island) own.push(new URL(island.getAttribute('component-url'), loc.href).pathname);
		} catch (_) {}
		for (const m of Array.isArray(markers) ? markers : []) if (typeof m === 'string' && m.charAt(0) === '/' && m.charAt(1) !== '/') own.push(m);
		if (!own.length) return Promise.resolve(false);
		return swapIfStale('#lazy', (html) => own.some((m) => !html.includes(m)), beforeSwap);
	}
}
