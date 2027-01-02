/*
 * Feybon docs-site service worker — installability + offline cache.
 *
 * Deliberately hand-rolled and dependency-free (no Workbox / vite-plugin-pwa):
 * the site deploys as a static bundle, and a RUNTIME-caching worker needs no
 * per-build precache manifest. The one thing it reads from the build is a list of the
 * site's files, to know which stored ones are old (`evictLeftovers`).
 * See engineering/decisions/2026-07-02-docs-pwa.md for the strategy choice.
 *
 * Strategies (GET only; anything else passes straight through):
 *   • Navigations (HTML)      network-first, cache fallback, then /offline/. A server
 *     that stays silent for PAGE_WAIT_MS counts as no network for the Studio, if it is saved whole.
 *     Fresh content always wins when online — a deploy needs no SW version bump.
 *     Query-stringed navigations are served but never cached: Cache Storage
 *     ignores Cache-Control, and the OpenRouter OAuth callback (?code=…) — or
 *     any future secret-bearing URL — must not be persisted to disk. The one
 *     exception is `?deck=<id>` alone, stored under the bare path.
 *   • Content-hashed assets  cache-first — IMMUTABLE (the hash IS the version; a byte
 *     change ships under a NEW path). Two families: our /playground/v/<hash>/ bundle
 *     (engine, runtime, theme CSS, KaTeX, Mermaid) AND Astro's own /_astro/ build chunks
 *     (the docs pages' JS/CSS). No revalidation — this is the bulk of the cache, and
 *     re-fetching it on every reload was pure waste (the reload storm #storage surfaced).
 *   • The Studio catalog JSON  network-first, cache fallback offline (FRESH_DATA).
 *   • Other same-origin assets  stale-while-revalidate (a page's inline image, the
 *     manifest, favicon — things that CAN change at a stable url).
 *     Heavy downloadables (.pdf/.pptx/.zip) are never cached — they'd blow the
 *     storage quota for artifacts the browser download manager already handles.
 *     That skip applies to BOTH branches: /gallery.pdf opens as a top-level
 *     navigation, not a subresource.
 *   • Google Fonts            stylesheet SWR; .woff2 cache-first (immutable).
 *   • Any other cross-origin  untouched (OpenRouter API calls, GitHub, …).
 *
 * VERSION only needs a bump when a caching-STRATEGY change could make an EXISTING
 * cached entry WRONG to serve (old caches are dropped on activate); content freshness
 * never depends on it. Switching versioned assets from SWR to cache-first (2026-07-21)
 * is bump-EXEMPT: it only changes HOW already-valid IMMUTABLE entries are served — none
 * becomes wrong — and a bump would force a needless one-time full re-download of the
 * whole cache (the very storm this reduces).
 *
 * 2026-08-02: the /drawing-board/ and /workbench/ routes were DELETED, and the first
 * attempt at retiring their cached pages bumped VERSION to v2. That was the wrong tool and
 * rested on a false premise: /_astro/ chunks are served CACHE-FIRST and are NOT
 * version-evicted (see the dispatch comment below), so an offline visitor's cached
 * /drawing-board/ would have kept WORKING, not failed half-evicted. A VERSION bump drops all
 * three caches — up to 60 pages + 800 assets + 40 fonts — to retire TWO page entries, which
 * is exactly the re-download storm the 2026-07-21 note above declined to cause. RETIRE THE
 * TWO ENTRIES DIRECTLY instead (see `activate`), and leave VERSION alone.
 */

const VERSION = 'v1';
const PAGES = `feybon-${VERSION}-pages`;
const ASSETS = `feybon-${VERSION}-assets`;
const FONTS = `feybon-${VERSION}-fonts`;
const ALL_CACHES = [PAGES, ASSETS, FONTS];

// A DIRECTORY page, not /offline.html: Cloudflare Pages 308-redirects
// *.html to the pretty URL, and a redirected response can't be replayed for
// a navigation (redirect mode 'manual') — the fallback would break on the
// PR-preview host. /offline/ serves 200 on every host we deploy to.
const OFFLINE_URL = '/offline/';
// Routes deleted from the site. Their cached pages are dropped on activate (above), so an offline
// visitor never gets a shell for a page that no longer ships. /studio/ left feybon.com for the
// Studio's own origin (src/lib/discovery.mjs RETIRED_ROUTES): a copy cached here would keep a
// second Studio, with its own storage, alive offline. On feybon.studio the Studio is `/`, so this
// drops nothing there that it still serves.
const RETIRED_PAGES = ['/studio/', '/drawing-board/', '/workbench/'];
// Never runtime-cache these: large, download-manager territory.
const SKIP_EXTENSIONS = /\.(pdf|pptx|zip)$/i;
// Per-cache entry caps. PAGES and FONTS trim first stored, first out. ASSETS evicts only files the live site no longer has
// (`evictLeftovers`), so its cap says when to clean up, not how much a user may keep. A Studio user holds about 460 files
// (measured 2026-12-27) and a crawl of every page 217 (2026-09-26), so 800 leaves room for a few hundred leftovers, which a
// tab still open on an older deploy may need.
const CAP = { [PAGES]: 60, [ASSETS]: 800, [FONTS]: 40 };
// Every file the live site has, written into each published copy by scripts/site-files.mjs. ROOM: how far under its cap a
// full ASSETS is cleaned, so that the next leftover does not mean the next fetch of the list.
const SITE_FILES = '/_site-files.json';
const ROOM = 100;
// The most ASSETS may hold while no list says what is old (a network that blocks it, a broken deploy). The browser's own eviction
// is no backstop for that: short of space, it deletes a whole site's storage at once, the person's decks too. About 70 MB
// at the 21 KB a stored file averages, and several deploys that rename every script.
const CEILING = 3200;
// Content-hashed asset path: `/…/playground/v/<hash>/<suffix>`. The engine
// bundle, runtime, every theme CSS, fonts, KaTeX and Mermaid all live here
// (asset-version.mjs). Capture <suffix> so a fresh-hash copy can evict every
// OLDER-hash copy of the SAME logical asset — otherwise each deploy's versions
// accumulate until the ASSETS cache is full (`evictLeftovers` is the only other bound, and
// `activate` can't help: it runs on a SW-strategy VERSION bump, not per deploy).
const VERSIONED = /\/playground\/v\/[0-9a-f]{8,}\/(.+)$/;
// The ESM engine's shared chunks are named by their own content hash (`esm/chunk-<hash>.js`), so a
// new deploy never caches the SAME suffix again and the eviction above would never reach an old one.
// A fresh copy of any `esm/` file therefore also evicts every older-hash-dir chunk: those belong to an
// engine the origin no longer serves (engineering/decisions/2026-10-14-engine-spine.md).
const isEngineChunk = (suffix) => /^esm\/chunk-[A-Za-z0-9_-]+\.js$/.test(suffix);
const HASH_DIR = /\/playground\/v\/([0-9a-f]{8,})\//;
const sameHashDir = (a, b) => a.match(HASH_DIR)?.[1] === b.match(HASH_DIR)?.[1];

/** Save the offline page, then the two fonts it names, so it opens in our own type. A font that fails costs only the look. */
async function saveOffline() {
	const pages = await caches.open(PAGES);
	await pages.add(OFFLINE_URL);
	try {
		const html = await (await pages.match(OFFLINE_URL)).text();
		const assets = await caches.open(ASSETS);
		const fonts = [...html.matchAll(/href="(\/_astro\/[^"]+\.woff2)"/g)].map((m) => m[1]);
		// Each on its own: one that fails leaves the other, and the page falls back to the device's fonts.
		await Promise.allSettled(fonts.map(async (font) => (await assets.match(font)) || assets.add(font)));
	} catch {
		// The page falls back to the device's own fonts.
	}
}

self.addEventListener('install', (event) => {
	event.waitUntil(
		saveOffline().then(() => self.skipWaiting()),
	);
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		Promise.all([
			// Only THIS worker's stale caches: the `feybon-` prefix, minus the current set. The origin's Cache
			// Storage also holds caches other code owns, chiefly the on-device models (`transformers-cache` for the
			// ~80 MB voice, `webllm/model-cache`), and deleting "everything not current" wiped them on every worker
			// update (engineering/decisions/2026-10-29-studio-activity-audit.md §5).
			caches
				.keys()
				.then((keys) => Promise.all(keys.filter((k) => k.startsWith('feybon-') && !ALL_CACHES.includes(k)).map((k) => caches.delete(k)))),
			// Re-stash the offline fallback: install runs once per worker VERSION,
			// but storage pressure can evict the entry in between. Best-effort —
			// an activate while offline must not reject the whole event.
			saveOffline().catch(() => {}),
			// Retire the pages of routes that no longer exist. A deploy never purges the
			// runtime page cache, so without this an offline visitor keeps being served a
			// cached /drawing-board/ or /workbench/ instead of the redirect. Targeted, so it
			// costs those two entries rather than the whole cache a VERSION bump would drop.
			// Safe to re-run and safe when absent; drop entries here as routes retire.
			caches
				.open(PAGES)
				.then((cache) => Promise.all(RETIRED_PAGES.map((u) => cache.delete(u))))
				.catch(() => {}),
		]).then(() => self.clients.claim()),
	);
});

/**
 * Cache a successful, non-opaque response, then join the cache's next sweep (version eviction
 * and the cap, below). Redirected navigations never land here: their redirect arrives as an
 * opaqueredirect (ok === false), which the guard skips — the browser replays the redirect
 * itself, so an unreplayable response can't enter the cache.
 */
async function put(cacheName, request, response) {
	if (!response?.ok) return;
	const url = typeof request === 'string' ? request : request.url;
	const seq = ++putSeq;
	putOrder.set(url, seq);
	try {
		const cache = await caches.open(cacheName);
		await cache.put(request, response);
		storedHere.add(url);
	} catch (e) {
		// Nothing was stored (a quota error, say), so nothing will sweep it: drop its number here.
		if (putOrder.get(url) === seq) putOrder.delete(url);
		throw e;
	}
	return sweep(cacheName, { url, seq });
}

// ONE SWEEP PER BURST OF PUTS, NOT ONE PER PUT. A cold load puts every asset it fetches: on a fresh
// profile the Studio's first visit puts about 417 into ASSETS. When each put listed the whole
// cache, that was ~417 listings of a cache growing to ~417 entries. WebKit runs a cache's
// operations one after another, so the listings queued ahead of the next page's `caches.match`:
// in the iPhone Simulator, reading the caches right after a 4K photo import waited 83 s, and a
// reload made then never fired `load` within safaridriver's 180 s (#4296, the present probes'
// fresh-profile arm). Each put now stores its entry and joins one shared sweep per cache: puts
// that land while a sweep runs join the next one, so a burst lists the cache a handful of times.
// A single put still sweeps at once, as before. Each put's waitUntil holds the sweep it joined,
// so the worker stays alive until its entry was swept.
//
// A sweep can list an entry whose own put has not joined a sweep yet. Each put is numbered when it
// starts (`putOrder`), and an entry evicts only siblings put BEFORE it, so a newer copy in the listing
// is never dropped by an older one: it evicts the older ones in its own sweep.
const sweeps = new Map();
const putOrder = new Map();
let putSeq = 0;
function sweep(cacheName, entry) {
	let s = sweeps.get(cacheName);
	if (!s) sweeps.set(cacheName, (s = { fresh: [], running: null, next: null }));
	s.fresh.push(entry);
	if (!s.next) {
		const after = s.running ? s.running.catch(() => {}) : Promise.resolve();
		s.next = after.then(() => {
			const fresh = s.fresh;
			s.fresh = [];
			s.next = null;
			s.running = sweepCache(cacheName, fresh);
			return s.running;
		});
	}
	return s.next;
}

/** Version eviction for every entry the burst put, in put order, then the cap: one listing. */
async function sweepCache(cacheName, fresh) {
	try {
		await sweepEntries(cacheName, fresh);
	} finally {
		// A swept entry needs no number: anything put later is numbered higher, and an unnumbered entry
		// counts as older. A re-put of the same URL during the sweep keeps its own, newer number. In a
		// `finally`, so a sweep that fails (a delete rejected) does not keep its batch's numbers forever.
		for (const { url, seq } of fresh) if (putOrder.get(url) === seq) putOrder.delete(url);
	}
}

async function sweepEntries(cacheName, fresh) {
	const cache = await caches.open(cacheName);
	// VERSION EVICTION: a content-hashed asset supersedes every OTHER-hash copy of
	// the same logical asset (same <suffix>). This bounds the versioned-asset footprint
	// to ~one deploy's worth no matter how many deploys the browser has seen, so
	// Cache Storage can't bloat with dead engine bundles / theme sheets across the
	// lifetime a returning user actually spans. Runs before the cap so the cap
	// is a backstop for un-versioned entries, not the only bound on versioned ones.
	//
	// "DEAD WEIGHT" IS NOT ALWAYS TRUE, AND THAT IS THE WHOLE COST OF THIS BLOCK. This
	// comment used to justify the drop with "the live page only ever references the CURRENT
	// deploy's hash, so a stale-hash sibling is dead weight", and used to close with "online,
	// its evicted hash is a miss → re-fetched". A page that was open when a deploy landed
	// references the PREVIOUS hash — it was baked in at build time (asset-version.mjs) — so
	// for that tab the sibling is the only copy it can use, and re-fetching it is not
	// available: sync-playground-assets.mjs deletes the WHOLE v/ tree each build, so a deploy
	// publishes exactly one hash dir, and because both our deploy targets publish a complete
	// snapshot of the build output rather than rsyncing additively, every predecessor 404s at
	// the ORIGIN. Measured across a simulated deploy: all six probed assets under the previous
	// hash returned 404.
	//
	// WHAT ACTUALLY SURVIVES A DEPLOY, precisely, because the two wrong sentences above came
	// from getting this backwards. Anything the tab already loaded and parsed is in memory and
	// unaffected. Anything still in THIS cache is also fine while it lasts: these families are
	// cache-first, so a hit is served with no network call at all. The break is any request
	// that REACHES the network under the old hash, and there are two ways to get there —
	//   • never cached: a lazily-fetched asset the tab had not needed yet. Theme CSS is
	//     fetched per palette on first use (docs/src/lib/theme-fetch.ts), so switching to a
	//     palette this tab had never selected is the common one. That is the reported
	//     `theme <name> (404)`, and it happens with or without a service worker.
	//   • evicted right here: LAST-WRITER-WINS across tabs. The "current" hash is whichever a
	//     put() saw most recently, not a globally-pinned deploy, so a second tab on the new
	//     deploy caching the same suffix drops the straddling tab's copy — turning a warm-cache
	//     asset that WOULD have survived into a 404. Cache-first means it is never silently
	//     re-cached the way SWR did, so the loss is permanent for that tab.
	// Either way `theme-fetch.ts` caches the 404 negatively, so the palette stays broken for
	// the life of the page. Whether a deploy should retain previous hash dirs, or the fetcher
	// should re-resolve a stale base, is open:
	// engineering/decisions/2026-09-15-playground-asset-retention.md.
	//
	// ONE LISTING SERVES EVERY PASS. `cache.keys()` on a full cache (~700 entries) costs about
	// 7 ms in Chromium (far more in WebKit, above), and listing again for the cap made each
	// versioned put 18 ms instead of 11.5 (#1930). Every pass reads this listing minus what the
	// passes before it deleted, which is what a second listing would return when no other put runs
	// meanwhile. A put that lands mid-sweep is swept by the next one; the cap is coarse by design.
	//
	// Each fresh entry evicts only what was put before it, so the last writer still wins when two
	// hashes of one asset arrive in one burst (two tabs straddling a deploy), as it did one put at a
	// time, whatever order the sweep takes them in. An entry already evicted by a newer one is
	// skipped: the newer one is swept by now, so it reads as older and would be evicted in turn.
	let keys = await cache.keys();
	const older = (key, seq) => !((putOrder.get(key.url) ?? 0) > seq);
	for (const { url, seq } of fresh) {
		const cur = new URL(url).pathname.match(VERSIONED);
		if (!cur || !keys.some((key) => key.url === url)) continue;
		const kept = [];
		for (const key of keys) {
			const stale = key.url === url ? null : new URL(key.url).pathname.match(VERSIONED);
			if (stale && older(key, seq) && (stale[1] === cur[1] || (isEngineChunk(stale[1]) && cur[1].startsWith('esm/') && !sameHashDir(key.url, url)))) await forget(cache, key);
			else kept.push(key);
		}
		keys = kept;
	}

	let excess = keys.length - (CAP[cacheName] || 100);
	if (cacheName === ASSETS) {
		if (excess > 0) await evictLeftovers(cache, keys, excess + ROOM);
		return;
	}
	for (const key of keys) {
		if (excess <= 0) break;
		// The offline fallback is exempt: it is the FIRST-inserted pages entry,
		// so a plain FIFO trim would evict it exactly for the heavy users most
		// likely to hit an unvisited page offline.
		if (new URL(key.url).pathname === OFFLINE_URL) continue;
		await forget(cache, key);
		excess--;
	}
}

/**
 * A full ASSETS evicts LEFTOVERS, oldest first: files the live site no longer has. First-stored-first-out evicted files still
 * in use: one that no deploy changed (a shared library, a font, an engine file) is as old as any leftover, and losing it
 * broke the Studio offline (#4607). So a file on the list is never evicted, even when the live files alone pass the cap.
 *
 * THE LIST SPEAKS ONLY FOR FILES OLDER THAN ITSELF. A CDN can answer with the last deploy's list for some minutes, and a file
 * the new deploy brought is not on it. That file left the server after the list did, so it stays. One case gets past this:
 * a revert brings back old files, whose stored copies are older than the reverted deploy's list, until the CDN lets it go.
 *
 * NO LIST, or one that says nothing about a file's age: nothing is evicted, up to CEILING, and a later sweep tries again.
 * Past it the first stored go: with a list, those not on it; without one, live or not.
 */
async function evictLeftovers(cache, keys, count) {
	const list = await siteFiles();
	let overCeiling = keys.length - CEILING;
	for (const key of keys) {
		if (count <= 0) break;
		if (list?.files.has(siteFile(key.url))) continue;
		const leftover = list && leftServerAt(await cache.match(key)) < list.at;
		if (!leftover && overCeiling <= 0) continue;
		await forget(cache, key);
		count--;
		overCeiling--;
	}
}
/** The live site's files, and when that list left the server. Null when it cannot be read. */
async function siteFiles() {
	try {
		const res = await fetch(SITE_FILES, { cache: 'no-cache' });
		const files = new Set(await res.json());
		return files.size ? { files, at: leftServerAt(res) } : null;
	} catch {
		return null;
	}
}
/** When a response left the server, by the server's clock. A CDN's copy says in `Age` how long it was held. NaN when unsaid. */
const leftServerAt = (res) => Date.parse(res?.headers.get('date')) - 1000 * (res?.headers.get('age') ?? 0);
/** The file on the site a URL names, as the list spells it. */
const siteFile = (url) => decodeURIComponent(new URL(url).pathname).slice(1).replace(/(^|\/)$/, '$1index.html');

// THE PAGE A CHECK BROUGHT OPENS WITHOUT A SECOND REQUEST. Before a page replaces itself (src/lib/stale-deploy-recovery.js) it
// reads the new page to its end, to check it, and then opens that address. Asked for again, the page could break off halfway,
// and then nothing on it runs: 3 of 60 first visits with 1 request in 10 lost stayed stuck that way (#4772). So the answer waits
// here for the next page load, which gets it if it asks for that very address (it adds the part after the `#`, which a check never
// has) and drops it if not. If the browser stops the worker in between, the page comes over the network as before.
// A redirected answer is a failed check to the page. It gets a plain failure, because Firefox never settles a fetch that a worker
// answers with one, and the page would not try again.
let heldPage = null;
async function holdPage(request) {
	const response = await fetch(request);
	if (response.redirected) return Response.error();
	if (response.ok) heldPage = { url: request.url, response: response.clone() };
	return response;
}

// A SERVER THAT TAKES THE REQUEST AND NEVER ANSWERS. On a dead connection (a train, a lost line that still looks open) no request
// fails, so a person who has the page saved looked at a blank one for as long as the browser waits, minutes. After PAGE_WAIT_MS
// without a first word the saved copy opens. The late answer is thrown away: shown, it would replace a page in use; stored, it
// would be the next offline start, whose own files were never fetched. But if it is another version, the next open waits for the
// server however long it takes, so on a slow line a person sees the older one once and not each time (`newerCame`).
//
// ONLY THE STUDIO, AND ONLY WITH ITS OWN FILES. A slow line can be alive, and a server that was published again no longer has the
// old page's files: without them the page opened with no engine, where waiting showed the new one. What is stored does not say
// by itself that a page can start (a visit can end before its engine arrives), so the Studio says it, once it has drawn a slide
// (`noteStarted`). Every other page keeps waiting, as does one the recovery asks for (`__fresh`,
// src/lib/stale-deploy-recovery.js): it is there to get away from the saved copy.
const PAGE_WAIT_MS = 5000;
/** The saved page once the server has been silent too long. Never settles when there is none to open. */
async function savedWhenSilent(request, late) {
	await new Promise((resolve) => setTimeout(resolve, PAGE_WAIT_MS));
	const saved = !late.answered && (await savedWhole(request).catch(() => null));
	if (!saved || late.answered) return new Promise(() => {});
	late.opened = true;
	return saved;
}
/** The saved copy of a page, if it has started before and its own files are still saved. */
async function savedWhole(request) {
	if (new URL(request.url).searchParams.has('__fresh')) return null;
	const saved = await caches.match(request, { ignoreSearch: true });
	return saved && (await canStart(request.url, await saved.clone().text())) ? saved : null;
}
/** The scripts and styles a page names, by path. Their names change with what is in them, so the list also says which page it is. */
const pageFiles = (html) => [...new Set([...html.matchAll(/(?:src|href)="(\/_astro\/[^"]+\.(?:js|css))"/g)].map((m) => m[1]))];
/** Where the note of a start is kept: in the engine's own directory, so a newer version's note replaces it (`sweepEntries`). */
const startNote = (url, engine) => new URL(`/playground/v/${engine}/started${new URL(url).pathname}`, url).href;
/**
 * The Studio drew a slide: note that this page starts, if the saved copy is this page. `files` is what the page has in it. A file the
 * browser took from its own cache never came through this worker (Firefox, after a first visit), so it is stored now.
 */
async function noteStarted(url, { engine, files }) {
	const saved = await (await caches.open(PAGES)).match(url, { ignoreSearch: true });
	const html = saved ? await saved.text() : '';
	const own = pageFiles(html);
	if (serverMovedOn || html.match(HASH_DIR)?.[1] !== engine || !own.every((file) => files.includes(file))) return;
	const assets = await caches.open(ASSETS);
	for (const file of own) {
		const at = new URL(file, url).href;
		if (await assets.match(at)) continue;
		const answer = await fetch(at);
		if (!answer.ok) return;
		await put(ASSETS, at, answer);
	}
	const note = startNote(url, engine);
	const engineFiles = (await assets.keys()).map((key) => new URL(key.url).pathname).filter((path) => path.match(HASH_DIR)?.[1] === engine && !path.includes('/started/'));
	const text = JSON.stringify({ own, engineFiles });
	if ((await (await assets.match(note))?.text()) !== text) await put(ASSETS, note, new Response(text));
	if (serverMovedOn) await assets.delete(note); // a script was gone while this was written (`fileGone`)
}
self.addEventListener('message', (event) => {
	if (event.data?.type === 'studio-started') event.waitUntil(noteStarted(event.source.url, event.data).catch(() => {}));
});
/** Whether a saved page can start from what is stored: it did so before, and every file it had then is still here. */
async function canStart(url, html) {
	const engine = html.match(HASH_DIR)?.[1];
	const assets = await caches.open(ASSETS);
	const note = engine && (await assets.match(startNote(url, engine)));
	if (!note) return false;
	const { own, engineFiles } = JSON.parse(await note.text());
	if (`${own}` !== `${pageFiles(html)}`) return false;
	const stored = new Set((await assets.keys()).map((key) => new URL(key.url).pathname));
	return [...own, ...engineFiles].every((file) => stored.has(file));
}
/**
 * The server answers, and a script of the page in use is gone from it: another version is out. A part that was never stored (Present
 * on a phone that fetches nothing ahead) can't open in this page any more, so its Reload has to bring the new one: no saved page
 * opens on silence until a page has started again. Only a script says so. The Studio also asks for files that may not exist, such
 * as the dark half of a palette that has none (src/lib/theme-fetch.ts).
 */
let serverMovedOn = false;
async function fileGone(url) {
	if (!serverMovedOn && /\.m?js$/.test(new URL(url).pathname)) await forgetStarts();
}
/** The late answer to a page that was opened from what is saved: whether it names another engine or other files. */
async function newerCame(answer, saved) {
	const files = (html) => `${html.match(HASH_DIR)?.[1]} ${pageFiles(html)}`;
	if (answer.ok && files(await answer.text()) !== files(await saved.text())) await forgetStarts();
}
async function forgetStarts() {
	serverMovedOn = true;
	const assets = await caches.open(ASSETS);
	for (const key of await assets.keys()) if (key.url.includes('/started/')) await assets.delete(key);
}

/** Network-first: fresh page when online, cached copy (or offline page) when not, or when the server stays silent. */
async function networkFirst(event) {
	const held = heldPage;
	heldPage = null;
	if (held && held.url === event.request.url.split('#')[0]) return held.response;
	const late = { answered: false, opened: false };
	const ask = fetch(event.request).finally(() => (late.answered = true));
	try {
		const response = await Promise.race([ask, savedWhenSilent(event.request, late)]);
		if (late.opened) {
			const saved = response.clone();
			event.waitUntil(ask.then((answer) => newerCame(answer, saved)).catch(() => {}));
			return response;
		}
		serverMovedOn &&= !response.ok; // a page of the server's own: what it starts with is there
		// Never persist a query-stringed URL (see the header: OAuth ?code=…). `?deck=<id>` alone is the Studio tab's own deck
		// (2026-12-20-studio-deck-in-the-url.md): the page is the same, so it is stored under the bare path, as a refresh of
		// the offline copy. Skipping it would freeze that copy, since every Studio tab now carries the param.
		const url = new URL(event.request.url);
		const onlyDeck = /^\?deck=[^&]*$/.test(url.search);
		if (!url.search || onlyDeck) {
			event.waitUntil(put(PAGES, onlyDeck ? url.origin + url.pathname : event.request, response.clone()));
		}
		return response;
	} catch {
		// ignoreSearch: a query-stringed URL was deliberately not cached, but
		// its base page may be — /studio/?code=… offline still gets /studio/.
		const cached = await caches.match(event.request, { ignoreSearch: true });
		return cached || caches.match(OFFLINE_URL);
	}
}

/**
 * Network-first for a same-origin DATA file whose name never changes but whose bytes change
 * with every deploy: the Studio's layout catalog and its modifier vocabulary. Stale-while-
 * revalidate served the PREVIOUS deploy's catalog on the first open after a deploy, so the
 * add-slide gallery searched a catalog without the layouts just shipped (owner, 2026-11-23).
 * Online it is always the current file; offline it falls back to the last good copy, so the
 * Studio still opens with a gallery. Only `ok` responses are stored.
 */
const FRESH_DATA = /\/studio\/(component-catalog|modifier-vocab)\.json$/;
async function networkFirstData(event, cacheName) {
	try {
		const response = await fetch(event.request);
		if (response.ok) event.waitUntil(put(cacheName, event.request, response.clone()));
		return response;
	} catch {
		return (await caches.match(event.request)) || Response.error();
	}
}

/**
 * Stale-while-revalidate: cached copy now, refreshed copy for next time.
 * Deliberately NOT async: the revalidation must be handed to event.waitUntil()
 * while the fetch event is still being dispatched — on a cache hit respondWith
 * settles immediately, and a waitUntil() called after that throws
 * InvalidStateError, leaving the cache write without lifetime protection.
 */
function staleWhileRevalidate(event, cacheName) {
	const refresh = fetch(event.request);
	event.waitUntil(
		refresh.then((response) => put(cacheName, event.request, response.clone())).catch(() => {}),
	);
	// Double miss (nothing cached AND network down) rejects respondWith — a
	// deliberate network error, the same outcome as having no worker at all.
	// A cold visit's writes are queued (`coldWrites`): a read would wait behind them, so answer from the network.
	const network = () => refresh.then((r) => (r.ok ? r : cachedOr(event.request, r)), (e) => cachedOr(event.request, e));
	return readsCache(event.request).then((read) => (read ? caches.match(event.request).then((cached) => cached || refresh) : network()));
}

// NO READ WAITS BEHIND A COLD VISIT'S WRITES. WebKit runs Cache Storage operations one after another, so a
// `caches.match` asked while puts are queued starts only after they finish. On a first visit every cache-first
// request misses and queues a put; when each next request asked the cache first, a chain of module imports paid the
// whole queue at every level, and in the iOS Simulator the Studio's island did not load within 150 s (the
// ios-safari-chat-storage-iphone suite, 2026-12-21; #4296 is the same queue seen from a reload). While any put a
// cache-first MISS started is still under way (`coldWrites`), the cache is cold and a read could only wait, so
// cache-first and stale-while-revalidate go straight to the network and fall back to the cache only when it fails.
// Only a miss's put counts: a warm load revalidates its SWR assets on every visit, and counting those would send
// cached immutable chunks back to the network (the reload storm cache-first exists to stop). Ordered by
// src/lib/sw-cold-reads.test.ts, against a fake that serializes as WebKit does.
// A URL the cache holds is a hit worth reading even then: only a request for something it does not hold skips the cache
// (a module chain on a first visit asks only for new URLs). `storedHere` is what this worker knows the cache holds: one
// listing of each cache-first cache, then every put it makes and every eviction it sweeps. The listing starts at this
// worker's first cache-first miss, after that miss's own read and before its put, so a request that waits for it never
// waits behind a cache-first put (a navigation's or a revalidation's put, written as before, can be ahead of it). A
// warm visit with no miss never lists at all (a listing is slow in WebKit, #4296). With no cold write under way, a
// request reads the cache at once, as it did before this rule. An entry the browser evicted under storage pressure
// stays in the set and reads as a plain miss, which falls through to the network.
let coldWrites = 0;
const storedHere = new Set();
let listed = null;
function listOnce() {
	listed ??= Promise.all([ASSETS, FONTS].map((name) => caches.open(name).then((cache) => cache.keys())))
		.then((lists) => {
			for (const keys of lists) for (const key of keys) storedHere.add(key.url);
		})
		.catch(() => {});
	return listed;
}
/** Whether to read the cache before the network: always with no cold write under way, else only for a URL it holds. */
async function readsCache(request) {
	if (!coldWrites) return true;
	await listOnce();
	return storedHere.has(request.url);
}
async function forget(cache, key) {
	storedHere.delete(key.url);
	await cache.delete(key);
}
function coldPut(cacheName, request, response) {
	coldWrites++;
	return put(cacheName, request, response).finally(() => coldWrites--);
}
/** A request that skipped the cache and got no usable answer (offline, or an old deploy's 404): the cached copy, if any. */
async function cachedOr(request, answer) {
	const cached = await caches.match(request);
	if (cached) return cached;
	if (typeof answer?.ok === 'boolean') return answer; // a Response: the network's own answer
	throw answer;
}

/** Cache-first: for immutable bytes (gstatic .woff2 files never change in place). */
async function cacheFirst(event, cacheName) {
	const read = await readsCache(event.request);
	if (read) {
		const cached = await caches.match(event.request);
		if (cached) return cached;
	}
	// A miss: the cache is being written from here on, so learn what it already holds, ahead of this miss's put.
	listOnce();
	let response;
	try {
		response = await fetch(event.request);
	} catch (e) {
		if (read) throw e;
		return cachedOr(event.request, e);
	}
	if (response.status === 404 && cacheName === ASSETS) event.waitUntil(fileGone(event.request.url));
	if (!read && !response.ok) return cachedOr(event.request, response);
	event.waitUntil(coldPut(cacheName, event.request, response.clone()));
	return response;
}

// A SECOND TRY COMES UNDER A NEW ADDRESS, because a browser remembers a failed import: `?astro-retry=<time>` for an island
// (Astro), `?retry=<n>` for the engine (src/lib/load-engine.ts). No cache holds that address, so offline the second try failed
// as well, and the Studio stayed without its slide with every file it needed stored here. The network still answers first: the
// stored copy may be the very file that failed. Only when the network has no good answer does the stored copy serve.
// A good answer for the engine is stored, under the plain address: the first try failed, so nothing else may have stored it.
// Under the retry's address it would count as a newer version, and evict the plain copy (`sweepEntries`). Workers before
// 2026-12-29 did store it so, and such a copy answers at once, as it did for them. A copy of an island's second try is never asked for again:
// its address holds the time. So that one asks the network without reading the cache, which may be the very thing that failed. Only JavaScript is stored: a sign-in page of
// some network, answered with a 200, would replace the good copy.
const RETRY_PARAMS = ['astro-retry', 'retry'];
// THE ENGINE'S SECOND FOLDER. A new address for `engine.js` alone does not help when one of the 50 files it imports was
// lost: those keep their addresses, and Safari remembers that one failed until the page goes. So the engine is asked for
// again as `/playground/r<n>/v/<hash>/...` (src/lib/engine-module.ts), where every file it imports is new to the page too. Only this
// worker knows the folder: it answers from the stored plain copy, or the network's, and stores under the plain address alone.
// `r<n>e<m>` is for a file lost once the engine runs, a chart's for one: there the files the engine imported are the engine's own
// modules, from its folder `m`, so the chart registers with that engine.
const SECOND_FOLDER = /^\/playground\/r\d+(?:e(\d+))?\/v\//;
async function plainCopy(event, plain) {
	const stored = await caches.match(plain);
	if (stored) return stored;
	const answer = await fetch(plain);
	if (answer.ok && /javascript/.test(answer.headers.get('content-type'))) event.waitUntil(coldPut(ASSETS, plain, answer.clone()));
	return answer;
}
async function fromSecondFolder(event, url) {
	const path = url.pathname.replace(SECOND_FOLDER, '/playground/v/');
	const engine = SECOND_FOLDER.exec(url.pathname)[1];
	const file = path.slice(path.lastIndexOf('/') + 1);
	if (engine && file.startsWith('chunk-')) {
		const { entries } = await (await plainCopy(event, new URL('chunks.json', url.origin + path).href)).json();
		if (entries['engine.js'].includes(file)) {
			const running = engine === '0' ? path : path.replace('/v/', `/r${engine}/v/`);
			return new Response(`export * from ${JSON.stringify(running)};`, { headers: { 'content-type': 'text/javascript' } });
		}
	}
	const answer = await plainCopy(event, new URL(path, url).href);
	// An answer of its own: the browser takes a module's address from its answer, and the plain one would lead its imports
	// back to the first folder.
	return new Response(answer.body, { status: answer.status, statusText: answer.statusText, headers: answer.headers });
}
async function secondTry(event, url) {
	const engine = url.searchParams.has('retry');
	const ownCopy = () => (engine ? caches.match(event.request) : undefined);
	if (engine && (await readsCache(event.request))) {
		const own = await ownCopy();
		if (own) return own;
	}
	for (const param of RETRY_PARAMS) url.searchParams.delete(param);
	let answer;
	try {
		answer = await fetch(event.request);
		if (answer.status === 404) event.waitUntil(fileGone(url));
		if (answer.ok) {
			if (VERSIONED.test(url.pathname) && /javascript/.test(answer.headers.get('content-type'))) event.waitUntil(coldPut(ASSETS, url.href, answer.clone()));
			return answer;
		}
	} catch (e) {
		answer = e;
	}
	return (await ownCopy()) || cachedOr(url.href, answer);
}

self.addEventListener('fetch', (event) => {
	const { request } = event;
	if (request.method !== 'GET') return;
	// Range requests (media seeks) can't be satisfied from a full-body cache entry.
	if (request.headers.has('range')) return;

	const url = new URL(request.url);
	if (!url.protocol.startsWith('http')) return;
	// The stale-deploy probe (src/lib/stale-deploy-recovery.js) asks the origin for a fresh page
	// under a one-off `?__fresh=` URL, then opens that URL. Caching the answer would only fill the
	// cache with dead entries, so it is held in memory for that one page load (`heldPage`).
	if (url.searchParams.has('__fresh') && request.mode !== 'navigate') {
		if (url.origin === self.location.origin) event.respondWith(holdPage(request));
		return;
	}
	// A request that explicitly bypasses caches (that probe's `cache: 'reload'` refresh of the
	// page's own URL, for one) must not be answered from ours: stale-while-revalidate would hand
	// back the old copy and file a page under ASSETS.
	if (request.cache === 'reload' || request.cache === 'no-store') return;

	if (request.mode === 'navigate') {
		// Downloadables opened as top-level navigations (the gallery-PDF link)
		// must bypass the pages cache too, not just the asset branch.
		if (SKIP_EXTENSIONS.test(url.pathname)) return;
		event.respondWith(networkFirst(event));
		return;
	}

	if (url.origin === self.location.origin) {
		if (SECOND_FOLDER.test(url.pathname)) {
			event.respondWith(fromSecondFolder(event, url));
			return;
		}
		if (SKIP_EXTENSIONS.test(url.pathname)) return;
		// Content-hashed assets are IMMUTABLE: the hash IS the version, so a byte change ships
		// under a NEW path (→ a cache miss → fetched fresh). Two families qualify — OUR
		// playground bundle under /playground/v/<hash>/ (engine, runtime, themes, KaTeX,
		// Mermaid), and Astro's OWN build chunks under /_astro/ (Astro emits ONLY content-
		// hashed, immutable assets there — its long-cache dir; the docs pages' JS/CSS). For
		// both, stale-while-revalidate would re-fetch + re-`put` every one on EVERY reload for
		// nothing — the revalidation storm the storage overlay surfaced on a warm (100+ entry)
		// cache. Serve them cache-first, like the immutable gstatic .woff2: read the saved copy,
		// no network.
		//
		// EVICTION differs per family. A /playground/v/ put runs `put`'s version-eviction
		// (reaps older-hash siblings by suffix) on the cache MISS a new deploy produces — once
		// per new asset. `/_astro/` names do NOT match VERSIONED, so an old deploy's files stay until ASSETS is full, and
		// then `evictLeftovers` clears the ones the live site no longer has.
		//
		// `/_astro/` is trusted as all-immutable — an unenforced Astro invariant (it emits only
		// content-hashed assets there). If a future Astro/integration drops a STABLE-named file
		// under /_astro/, cache-first would pin it until eviction; revisit this match then.
		if (FRESH_DATA.test(url.pathname)) {
			event.respondWith(networkFirstData(event, ASSETS));
			return;
		}
		if (VERSIONED.test(url.pathname) || url.pathname.startsWith('/_astro/')) {
			event.respondWith(RETRY_PARAMS.some((param) => url.searchParams.has(param)) ? secondTry(event, url) : cacheFirst(event, ASSETS));
			return;
		}
		event.respondWith(staleWhileRevalidate(event, ASSETS));
		return;
	}

	if (url.hostname === 'fonts.gstatic.com') {
		event.respondWith(cacheFirst(event, FONTS));
		return;
	}
	if (url.hostname === 'fonts.googleapis.com') {
		event.respondWith(staleWhileRevalidate(event, FONTS));
		return;
	}
	// Any other cross-origin request passes through untouched.
});
