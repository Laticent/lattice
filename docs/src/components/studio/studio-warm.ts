import { isLiteDevice } from '@/lib/device-lite.js';
import { ensureDeviceTier } from '@/lib/device-tier';
import { pluginLibraryUrls } from '@/lib/ensure-plugin-libraries';
import typographyCore from '../../../../lib/core/resolve-typography.js';
import { CAPTURE_FRAME_FILE } from '../../../../lib/export/capture-frame-shell.mjs';
import { PLAYER_FRAME_FILE } from '../../../../lib/export/player-frame-shell.mjs';
import emojiFacesCore from '../../../../lib/fonts/emoji-faces.js';
import iconFacesCore from '../../../../lib/fonts/icon-faces.js';
import symbolFacesCore from '../../../../lib/fonts/symbol-faces.js';
import textFacesCore from '../../../../lib/fonts/text-faces.js';
import { drawnLibraryUrls } from '../../../../lib/plugins/drawn-library.mjs';
import type { Warmable } from './lazy-panel';

// The Studio's idle warm-up queue. StudioShell loads this module with `import()` after mount, so
// none of it rides the startup bundle.
//
// NO STATIC IMPORT of anything the startup bundle already has. A module both this chunk and the
// startup closure import gets split into a chunk of its own, which is then a startup chunk: the
// first cut imported `studio-panels` here and moved 3.2KB gz INTO startup to save 1.9KB. So
// StudioShell hands over what it already holds (`WarmUpInputs`); only type imports appear here.
//
// It fetches Compose, Present, the reading view and Foundry (StudioShell warms the six panels
// itself, at mount, so their warm-up never depends on this chunk arriving), because the service
// worker caches a chunk only once it has been fetched (`docs/public/sw.js` has no precache
// list): without the warm-up, a user who goes offline before opening one gets the chunk-load card
// — for Compose, a primary tab on a phone, over the whole Studio.
//
// Each surface warms its WHOLE on-demand path, not just its chunk: once open, Present's narration
// and the reading view load player-core and player-prune, and the KaTeX provider for a deck with
// math (fetched, not run, and only when the deck on screen at startup has math). The projections
// name those imports once and export the warm functions used here.
//
// Mermaid (856KB gz, more than Compose, Present and the reading view together) warms only for a
// browser that has shown a diagram or opened Foundry, and never under Save-Data. Fetched, not run,
// like KaTeX. A deck on screen with a diagram loads the bundle anyway (the diagram check), so what
// this adds is a diagram met LATER: another deck opened offline, or Foundry's Diagram specimen.
//
// The FONTS the preview frame has not loaded yet (#3076) go after every surface above, and only a backup's files after them (`backupWarms`). Since #3074 the frame waits only for the faces its
// visible slide uses, so the first emoji, the first code block, `finish: sketch` or a new weight fetched its file on
// that edit and the text swapped once from a fallback face. This puts every face the base sheet declares into the HTTP
// cache instead, one file per queue step (so `warmPanels` yields to the idle scheduler between files), at low fetch
// priority, after every warm-up above. The URLs are the frame's own: `theme-fetch.ts` rewrites the sheet's
// `url(fonts/<file>.woff2)` to `<themeBase>fonts/<file>.woff2`, and a `fetch` from this page uses the same mode
// (`cors`) and credentials (`same-origin`) as the srcdoc frame's font request, so the frame's later request is a cache
// hit, measured with a real Chromium in #3076. A `<link rel=preload as=font>` without `crossorigin` is a no-cors
// request, and the browser does not reuse it for a font load, which is the likely cause of the miss the #3074 spike saw.
// A plugin's faces (the math plugin's) are left out: the sheet carries them only once a deck uses the plugin, and
// the theme fetcher's `ensurePluginFaces` loads them then. Never under Save-Data: it is about 2.7MB, 2.2MB of it the emoji slices.
// Where the service worker controls the page (`docs/public/sw.js` serves `/playground/v/<hash>/` cache-first), these
// fetches land in its Cache Storage instead, and the frame's request is answered from there: the 2.7MB is then kept on
// the device until the next deploy renames the folder, and the fonts work offline. The worker's own network fetch on a
// miss does not carry `priority: 'low'`; the one-at-a-time idle queue is what keeps it off the startup path.
//
// Not warmed: the voice model (`read-aloud.ts`). Neural read-aloud needs its weights too, which are
// far larger, and without them the module offline does nothing the browser voice cannot.
//
// Compose, Present and the reading view warm for everyone EXCEPT under Save-Data: unlike the six
// panels, no visitor downloaded them at startup before, so these are new bytes, and Save-Data is a
// request not to spend them. Foundry warms only for a browser that has opened it before: a
// visitor who never opens the Foundry never pays for it, and one who does can still open it offline after
// a deploy renames its chunks. Measured costs per surface, and the trade a failed warm-up makes:
// engineering/decisions/2026-09-26-studio-panel-lazy-loading.md § Warming Present, Foundry and
// the reading view.

/**
 * A chunk the warm-up should fetch that is not a `LazyPanel` — a `React.lazy` surface such as
 * Present. Loads once; a failure is swallowed, because the surface's own `React.lazy` import is
 * what reports it, through its error boundary, when someone opens it.
 */
export function warmable(loader: () => Promise<unknown>): Warmable {
	let inflight: Promise<void> | null = null;
	return {
		load: () => {
			inflight ??= loader().then(
				() => {},
				() => {},
			);
			return inflight;
		},
	};
}

/**
 * Fetch every file a module's `import()`s need, without running them. When a file that another one imports fails,
 * WebKit never asks for it again on that page (measured, #4718), so warming with `import()` could break a click that would
 * have worked. A failed `fetch` leaves nothing behind.
 * The names come from the module's own built file, where the bundler writes them: only the build knows them. The dev server
 * writes none, and there the module's `load` runs instead.
 */
export async function warmFilesOf({ here, load }: { here: string; load: () => Promise<unknown> }): Promise<unknown> {
	const code = await fetch(here).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`${r.status} ${here}`))));
	const files = new Set([...code.matchAll(/["'`](?:\.\/|_astro\/)([\w.-]+\.(?:js|css))["'`]/g)].map((m) => new URL(m[1], here).href));
	if (!files.size) return load();
	// Read to the end, or the browser may not keep it. One that fails does not stop the rest.
	return Promise.all([...files].map((file) => fetch(file, { priority: 'low' }).then((r) => r.blob()).catch(() => {})));
}

// The venue clip notice (#2410) renders in a Suspense with no error boundary of its own, so a
// failed load reaches the Studio-wide boundary. It is 1.7KB gz, so it warms even under Save-Data.
const clipNoticeWarm = warmable(() => import('./ClipNotice'));
// The strip's and the palette's slide ops (add, duplicate, delete, move, hide, show) through Lente's `applyOps`
// (StudioShell `withDeckApply` loads them on the click): about 5 KB gzip, warmed even under Save-Data so the strip still
// works offline.
const deckApplyWarm = warmable(() => import('./deck-apply'));
// Backup and restore load on the click (BackupRestore.tsx), so offline the first of each failed (#4712): about 47 KB gzip.
// Warmed for everyone, Save-Data and LITE included, because the Settings and Library panels that offer them are, and
// because offline is when a copy of your decks matters most.
const backupWarm = warmable(() => import('./workspace-backup-warm').then(warmFilesOf));
// What a restore adds when the backup holds Library items, about 91 KB gzip more (174 KB on a LITE device), so it follows
// the surfaces' rule. Without it that restore stops before it writes anything.
const restoreLibraryWarm = warmable(() => import('./workspace-restore-warm').then(warmFilesOf));
// Last in the queue, so nothing the warm-up already stored for offline use arrives later. Ahead of Present, on slow 4G, a
// connection that dropped in the first half minute lost Present, where it worked before (#4718).
const backupWarms = (saveData: boolean): Warmable[] => (saveData ? [backupWarm] : [backupWarm, restoreLibraryWarm]);
const composeWarm = warmable(() => import('./ComposeView'));
const presentWarm = warmable(() => Promise.all([import('./PresentOverlay'), import('./narration-projection').then((m) => m.warmNarrationProjection())]));
const readArticleWarm = warmable(() => Promise.all([import('./ReadArticle'), import('./article-projection').then((m) => m.warmArticleProjection())]));
const foundryWarm = warmable(() => Promise.all([import('./Foundry'), import('./library/gallery-gate')]));
// One warm per plugin library script (the math plugin's typesetter today), by URL.
const libraryWarms = new Map<string, Warmable>();
let fontWarms: { base: string; queue: Warmable[] } | null = null;

type FaceList = ReadonlyArray<{ file: string; family?: string }>;
// The `typography:` sets' own faces are left out: a deck that picks a set fetches them when it renders,
// and warming them would cost every Studio session about 0.45 MB for a set most decks never name.
const SET_ONLY = new Set((typographyCore as { SET_ONLY_FAMILIES: readonly string[] }).SET_ONLY_FAMILIES);
/** Every face file the base sheet declares outside the plugins' fonts and the type sets, smallest-use-first: text, symbols, icons, then the emoji slices. */
export const WARM_FONT_FILES: ReadonlyArray<string> = [
	...(textFacesCore as { TEXT_FACES: FaceList }).TEXT_FACES.filter((f) => !SET_ONLY.has(f.family ?? '')),
	...(symbolFacesCore as { SYMBOL_SLICES: FaceList }).SYMBOL_SLICES,
	...(iconFacesCore as { ICON_FACES: FaceList }).ICON_FACES,
	...(emojiFacesCore as { EMOJI_SLICES: FaceList }).EMOJI_SLICES,
].map((f) => f.file);

/** One warmable per font file under `<themeBase>fonts/`, each fetched once at low priority and read to the end. */
function fontWarmsFor(themeBase: string, after: Promise<unknown>, quiet: () => Promise<unknown>): Warmable[] {
	if (fontWarms?.base === themeBase) return fontWarms.queue;
	const queue = WARM_FONT_FILES.map((file) =>
		warmable(async () => {
			// Belt and braces over StudioShell's gate: no font request may compete with the first slide.
			await after;
			// And a quiet moment before EACH file: no input, no source edit (a tour's typing included) for 2 s.
			await quiet();
			const res = await fetch(`${themeBase}fonts/${file}.woff2`, { priority: 'low' } as RequestInit);
			// Read the body, so the whole file lands in the cache rather than a cancelled stream.
			await res.blob();
		}),
	);
	fontWarms = { base: themeBase, queue };
	return queue;
}
let diagramLibWarm: Warmable | null = null;

// The export frames' shells, beside the engine: the capture shell (every export, the Read pane, Print) and the player's
// (the Webpage export). A frame loads each as a NAVIGATION, which the service worker serves network-first and caches
// only once loaded, so offline, before an export ever ran, the frame got the offline page instead
// (lib/export/capture-frame-shell.mjs). A fetch from the page lands them in the worker's cache, where the offline
// navigation's `caches.match` finds them. Under 1 KB each, so they warm even under Save-Data, like the clip notice.
let shellWarm: { base: string; warm: Warmable } | null = null;
function shellWarmFor(themeBase: string): Warmable {
	if (shellWarm?.base === themeBase) return shellWarm.warm;
	const engine = new URL('../', new URL(themeBase, window.location.href));
	const warm = warmable(() => Promise.all([CAPTURE_FRAME_FILE, PLAYER_FRAME_FILE].map((file) => fetch(new URL(file, engine)).then((r) => r.text()))));
	shellWarm = { base: themeBase, warm };
	return warm;
}

// The reading view renders the deck against the base sheet and the palette, fetched whole (share-export.ts
// `ensureTheme`). The preview of a default Cuoio light deck fetches neither: it draws from the build-precomposed sheet
// (#3645, single-slide-render.ts `prefetchTheme`). So nothing put them in the service worker's cache, and offline the
// reading view had no theme to render with ("This deck could not be turned into an article"). This fetches them
// through the same theme fetcher the view uses, so it reads the same files (feybon.css's build-prepared copy first)
// and finds them already in memory. After the first slide and a quiet moment, like the fonts: the base is ~560 KB.
let articleThemeWarm: { base: string; warm: Warmable } | null = null;
function articleThemeWarmFor(themeBase: string, after: Promise<unknown>, quiet: () => Promise<unknown>): Warmable {
	if (articleThemeWarm?.base === themeBase) return articleThemeWarm.warm;
	const warm = warmable(async () => {
		await after;
		await quiet();
		const [{ createThemeFetcher }, { currentPaletteMode }] = await Promise.all([import('@/lib/theme-fetch'), import('@/playground/single-slide-render')]);
		const { palette, mode } = currentPaletteMode();
		const themes = createThemeFetcher(themeBase);
		// The site's palette, and Cuoio: a deck's own `palette: cuoio` previews from the precomposed sheet too, whatever
		// the site palette is, so it is the one palette the preview never fetches. Any other deck palette is fetched
		// online by the preview itself. Not every palette ships a dark companion; `ensure` swallows that 404 the same way.
		const names = [...new Set(['feybon', palette, 'cuoio'])];
		await Promise.all([...names.map((n) => themes.fetch(n)), mode === 'dark' ? themes.fetch(`${palette}-dark`).catch(() => {}) : null]);
	});
	articleThemeWarm = { base: themeBase, warm };
	return warm;
}

// THE CHART KERNELS the deck on screen draws (#3893's Welcome deck, nightly 48636639299). The docs site's ESM engine carries no
// chart kernels; `render-engine.ts` loads the ones a deck names before it renders (`ensure-charts.ts`). The preview renders
// only the slide on screen, so a chart on slide 3 is never fetched online, and offline the reading view, which renders the
// whole deck in this page, threw a ChunkLoadError ("This deck could not be turned into an article"). This loads them the
// way that render will, through the same loader, so the files land in the service worker's cache. The deck on screen only,
// like the plugin libraries above: a deck opened later loads its own online. After the first slide, which has loaded the
// engine and whose own boot these must not compete with. Dynamic imports, for the static-import rule in the header.
let chartKernelWarm: { source: string; warm: Warmable } | null = null;
function chartKernelWarmFor(source: string, after: Promise<unknown>): Warmable {
	if (chartKernelWarm?.source === source) return chartKernelWarm.warm;
	const warm = warmable(async () => {
		await after;
		const PG = window.FeybonPlayground;
		if (!PG) return;
		const { ensureCalloutLayer, ensureCharts, ensurePositional } = await import('@/lib/ensure-charts');
		await Promise.all([ensureCharts(PG.chartsNeeded?.(source) ?? []), ensureCalloutLayer(PG.calloutsNeeded?.(source) ?? false), ensurePositional(PG.positionalNeeded?.(source) ?? false)]);
	});
	chartKernelWarm = { source, warm };
	return warm;
}

export type WarmUpInputs = {
	/** `lazy-panel.tsx` › warmPanels: the idle scheduling. */
	warmPanels: (queue: ReadonlyArray<Warmable>) => () => void;
	/** The deck on screen: the browser libraries its plugins use outside code warm from it
	 *  (`ensure-plugin-libraries.ts` › pluginLibraryUrls), so this chunk, not the startup one, asks the plugins. */
	source: string;
	/** The runtime's URL when this browser has shown a diagram or opened Foundry, else null: the
	 *  diagram library (the Mermaid plugin's payload) is staged beside it, and this warms that file. */
	diagramRuntimeUrl: string | null;
	/** Whether Foundry has been opened in this browser (`FOUNDRY_USED_KEY`). */
	foundryUsed: boolean;
	/** The page's `…/playground/v/<hash>/palettes/` URL, under which the frame loads `fonts/<file>.woff2`; null skips the fonts. */
	themeBase?: string | null;
	/** Resolves once the first slide is on screen (`first-slide.ts` › firstSlideShown). Passed in, not imported: a
	 *  static import of a startup module would split it into a chunk of its own (see the header). */
	firstSlide?: Promise<unknown>;
	/** Resolves at the next quiet moment (`first-slide.ts` › whenQuiet). Passed in for the same reason. */
	quiet?: () => Promise<unknown>;
	/** Is this a LITE device? Read after the tier is applied. Injected by tests, so the runner's own machine never decides. */
	lite?: () => boolean;
};

/** Start the warm-up. Returns a cancel function. */
/** Decide the device tier for this visit, after the first slide (device-capability-tiers.md, slice 1b). It rides this
 * chunk because the chunk already arrives after the first slide, so the profile code adds no startup bytes; the CPU probe
 * runs in a worker, at most once a day. A failure leaves the tier the page's inline boot script applied. */
function startTier(): void {
	try {
		ensureDeviceTier(window);
	} catch {}
}

/** Tell the service worker that this page starts from what is stored now: only then does it open the saved copy on a line that never
 *  answers (docs/public/sw.js, `noteStarted`). The proof is the engine, loaded, and a slide on screen: the first slide can be one the
 *  build drew, which needs no engine, and `firstSlideShown` also comes after a timeout. */
async function tellWorkerStarted(themeBase: string | null): Promise<void> {
	const drawn = () => window.FeybonPlayground && [...document.querySelectorAll('iframe')].some((f) => f.contentDocument?.querySelector('.feybon > section')?.getBoundingClientRect().height);
	for (let tries = 0; !drawn(); tries++) {
		if (tries === 60) return;
		await new Promise((resolve) => setTimeout(resolve, 1000));
	}
	const files = [...document.querySelectorAll('script[src], link[href]')].map((el) => el.getAttribute('src') ?? el.getAttribute('href'));
	navigator.serviceWorker?.controller?.postMessage({ type: 'studio-started', engine: themeBase?.match(/\/v\/([0-9a-f]+)\//)?.[1], files });
}

export function startStudioWarmUp({ warmPanels, source, diagramRuntimeUrl, foundryUsed, themeBase = null, firstSlide = Promise.resolve(), quiet = () => Promise.resolve(), lite: isLite = isLiteDevice }: WarmUpInputs): () => void {
	startTier();
	void tellWorkerStarted(themeBase);
	// A LITE device prefetches nothing on a guess (device-capability-tiers §4): Compose, Present, the reading view, Foundry
	// and the font faces load when first opened. That is Save-Data's list plus Foundry, which Save-Data keeps for a browser
	// that has opened it. Read after startTier(), which applies this visit's tier synchronously. The clip notice, deck-apply
	// and backup stay: they are small, and a first edit or a backup needs them.
	const lite = isLite();
	const saveData = lite || (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
	// Every plugin library the deck uses outside code (the math plugin's typesetter), beside the engine, so its first
	// render reads the script from cache. A deck that only quotes the syntax in code warms none.
	const libraries = pluginLibraryUrls(source, { outsideCode: true }).map((u) => {
		if (!libraryWarms.has(u)) libraryWarms.set(u, warmable(() => fetch(u)));
		return libraryWarms.get(u) as Warmable;
	});
	// Every runtime-drawn plugin's library (Mermaid's today), beside the runtime — the files the
	// preview frames' plugin host loads, so the first diagram reads them from cache.
	const diagramLibs = diagramRuntimeUrl ? drawnLibraryUrls(diagramRuntimeUrl) : [];
	if (diagramLibs.length) diagramLibWarm ??= warmable(() => Promise.all(diagramLibs.map((u) => fetch(u))));
	const surfaces = saveData
		? []
		: [composeWarm, presentWarm, readArticleWarm, chartKernelWarmFor(source, firstSlide), ...libraries, ...(diagramLibs.length && diagramLibWarm ? [diagramLibWarm] : [])];
	// The theme step waits for a quiet moment, as the fonts do, so it goes with them at the end: anywhere earlier it
	// would hold back every warm-up queued behind it while the author keeps typing.
	const theme = !saveData && themeBase ? [articleThemeWarmFor(themeBase, firstSlide, quiet)] : [];
	const fonts = !saveData && themeBase ? fontWarmsFor(themeBase, firstSlide, quiet) : [];
	const shells = themeBase ? [shellWarmFor(themeBase)] : [];
	return warmPanels([clipNoticeWarm, deckApplyWarm, ...shells, ...surfaces, ...(foundryUsed && !lite ? [foundryWarm] : []), ...theme, ...fonts, ...backupWarms(saveData)]);
}

/** The key's name before the view was renamed Fabricate → Foundry (2026-12-02). Read once and moved, so a
 *  browser that opened the view under its old name keeps its warm-up. */
export const LEGACY_FOUNDRY_USED_KEY = 'feybon-studio-fabricate-used';

/** Whether this browser has opened Foundry. Lives here, in the lazy warm-up chunk, because only the warm-up reads it:
 *  it costs the Studio's eager JS nothing. `key` is `FOUNDRY_USED_KEY`, passed in: importing studio-panels here
 *  reshuffled the shared chunks and grew the Studio's eager JS by about 1.7KB. Moves a value saved under the old key to the new one. */
export function readFoundryUsed(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>, key: string): boolean {
	if (storage.getItem(key) === '1') return true;
	if (storage.getItem(LEGACY_FOUNDRY_USED_KEY) !== '1') return false;
	try {
		storage.setItem(key, '1');
		storage.removeItem(LEGACY_FOUNDRY_USED_KEY);
	} catch {} // full or blocked storage: the old key still answers next time
	return true;
}
