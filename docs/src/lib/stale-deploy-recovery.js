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
// So when Astro gives up on the island because a script did not load, the page asks for every startup file it names and for the
// page itself, every 3 s for a minute and every 30 s after that, for ten. It leaves for the page that can start: this one,
// when all its files are here, or another build's, when that one's files are. A new page is the only way on: WebKit
// remembers a failed import until the page goes.
//   - A replace, not `location.reload()`: a reload may ask the server about each script again, and that server may still lack
//     it. The files just fetched are in the browser's cache, and the new page starts from them. (Not in Safari's private
//     browsing, which keeps nothing between pages: there the new page asks the server again.)
//   - Not while the server is off. The service worker can answer for every file, so the page itself is asked for too, and
//     the worker (public/sw.js) never answers a `no-store` request, nor a `__fresh` one, from what it stored. Only the server can.
//   - The page that check brings is the one that opens: the worker holds it, so the new page cannot break off halfway.
//   - This build again, only once in an hour: a release that never starts must not reload for ever. The hour is longer than
//     the ten minutes of looking on purpose: when both were ten minutes, the last look of each page found the limit over.
//   - ONE SERVER CAN ANSWER WITH BOTH BUILDS IN TURN. Measured on feybon.studio, 2027-01-02: old, new, old, new, old page
//     within 9 s, 6 to 15 s after a publish. So another build counts only after three looks in a row that found it, and two
//     more for each move of the last hour, because a move can still land on the old page. Five moves at most.
//
// WHEN A PART DID NOT LOAD. An old page can start from files the browser kept and then miss the next one, as it did that day:
// the editor was a 404, and the whole Studio was the card "couldn't load part of the app". Nothing can be typed there, so the
// Studio calls `__feybonPartFailed(words)` and the page waits in the same way, for the files it asked for by then. The Studio
// calls it once the last save is in the vault. The first look comes 3 s later, so a card nobody could read does not flash by.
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
	}

	function islandOf() {
		for (const el of doc.querySelectorAll('astro-island[component-url]')) {
			if (el.getAttribute('component-url').includes(`/${opts.island}.`)) return el;
		}
		return null;
	}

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
	const guardKeyOf = (tag) => GUARD_PREFIX + new URL(loc.href).pathname + tag;
	function swappedWithin(tag, ms) {
		try {
			return Date.now() - (Number(win.sessionStorage.getItem(guardKeyOf(tag))) || 0) < ms;
		} catch (_) {
			return true; // no storage, no guard: never risk a reload loop
		}
	}

	function note(key, value) {
		try {
			win.sessionStorage.setItem(key, value);
			return true;
		} catch (_) {
			return false;
		}
	}

	/** The server's page under a one-off address: that address, and the page's HTML, empty when it is not this app's. */
	function askPage() {
		const fresh = new URL(loc.href);
		fresh.searchParams.set(PARAM, String(Date.now()));
		return win
			.fetch(fresh.pathname + fresh.search, { cache: 'no-store', credentials: 'same-origin' })
			// A redirect, or a page that is not this app (a captive portal answers 200 with its own sign-in
			// page), says nothing about this site's deploy: never swap onto it.
			.then((r) => (r.ok && !r.redirected ? r.text() : ''))
			.then((html) => [fresh, html?.includes(`/${opts.island}.`) ? html : '']);
	}

	let leaving = false;
	function go(fresh) {
		// Two questions can be open at once (a failed preload and a failed start): only one leaves.
		if (!leaving) loc.replace(fresh.pathname + fresh.search + fresh.hash);
		leaving = true;
		return true;
	}

	// Resolves true when it is swapping onto the fresh page, false when it is not. `beforeSwap`, when
	// given, runs once the page is known stale and must settle first: the app makes its work durable
	// there. If it rejects, nothing swaps.
	function swapIfStale(tag, isStale, beforeSwap) {
		const guardKey = guardKeyOf(tag);
		if (swappedWithin(tag, GUARD_MS)) return Promise.resolve(false);
		return askPage()
			.then(([fresh, html]) => {
				// No answer, not this page, or the live page still names what this page loaded: not stale.
				if (!html || !isStale(html) || !note(guardKey, String(Date.now()))) return false;
				// Replace the stale copy in the browser cache, so the next plain visit to this
				// URL inside the ten minutes gets the new page rather than another swap.
				const plain = new URL(loc.href);
				plain.searchParams.delete(PARAM);
				const refresh = win.fetch(plain.pathname + plain.search, { cache: 'reload', credentials: 'same-origin' }).catch(() => {});
				const ready = typeof beforeSwap === 'function' ? Promise.resolve().then(beforeSwap) : Promise.resolve();
				return Promise.all([ready, refresh]).then(
					() => go(fresh),
					() => false,
				);
			})
			.catch(() => false);
	}

	win.addEventListener('error', onError, true);

	// The moves to another build in the last hour, as times. Without storage: null, and no move.
	const MOVES = guardKeyOf('#moves');
	function movesLately() {
		try {
			return JSON.parse(win.sessionStorage.getItem(MOVES) || '[]').filter((t) => Date.now() - t < 3600000);
		} catch (_) {
			return null;
		}
	}

	let standing = false;
	/** Look until a page can start, this one or another build's, and go there. Says whether it looks. */
	function standBy(words, first) {
		const el = islandOf();
		if (standing) return true;
		if (!el || !movesLately()) return false;
		standing = true;
		const main = new URL(el.getAttribute('component-url'), loc.href).pathname;
		const guard = guardKeyOf('#same' + main);
		let others = 0; // looks in a row that found another build
		const own = [main, el.getAttribute('renderer-url')];
		for (const link of doc.querySelectorAll('link[rel=modulepreload]')) own.push(link.getAttribute('href'));
		// Chromium and Firefox name the file that failed.
		const named = /\/_astro\/[\w.-]+\.js/.exec(words);
		if (named) own.push(named[0]);
		const here = new Set();
		const asked = new Set();
		// The first look takes what this browser already holds. Later ones ask the server, whatever a cache made of its 404.
		const bring = (files) =>
			Promise.all(
				[...new Set(files)].map((file) => {
					if (!file || here.has(file)) return null;
					const cache = asked.has(file) ? 'no-cache' : 'default';
					asked.add(file);
					return win
						.fetch(file, { cache })
						// Read to the end, or the browser may not keep it.
						.then((r) => r.blob().then(() => r.ok && /javascript/.test(r.headers.get('content-type')) && here.add(file)))
						.catch(() => {});
				}),
			).then(() => files.every((file) => !file || here.has(file)));
		const say = (state) => doc.documentElement.setAttribute('data-start-wait', state);
		// Looks, not clock time: a phone that slept still gets all of them. Without a network none is used up.
		let looks = 0;
		const look = () => {
			if (win.navigator.onLine !== false) looks++;
			(win.navigator.onLine === false
				? Promise.resolve(false)
				: bring(own).then((whole) =>
						askPage().then(([fresh, html]) => {
							if (html.includes(main)) {
								others = 0;
								return whole && !swappedWithin('#same' + main, 3600000) && note(guard, String(Date.now())) && go(fresh);
							}
							const files = html.match(/\/_astro\/[\w.-]+\.js(?=")/g);
							const moves = movesLately();
							if (!files || !moves || ++others < 3 + 2 * moves.length || moves.length > 4) return false;
							return bring(files).then((all) => all && note(MOVES, JSON.stringify([...moves, Date.now()])) && go(fresh));
						}),
					)
			)
				.catch(() => false)
				.then((going) => {
					if (going) return;
					// 20 waits of 3 s, then 18 of 30 s: ten minutes.
					if (looks > 38) say('stopped');
					else win.setTimeout(look, looks < 21 ? 3000 : 30000);
				});
		};
		say('waiting');
		if (first) win.setTimeout(look, first);
		else look();
		return true;
	}

	function onStartFailed(ev) {
		const words = ev.detail?.error?.message;
		// Only a script that did not load (each browser's words for it, chunk-load.ts). One that throws would throw again.
		if (ev.target !== islandOf() || !/dynamically imported module|importing a module script/i.test(words)) return;
		if (win.navigator.onLine !== false) standBy(words, 0);
	}
	if (opts.waitForStart) {
		win.addEventListener('astro:hydration-error', onStartFailed);
		win.__feybonPartFailed = (words) => standBy(words, 3000);
	}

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
