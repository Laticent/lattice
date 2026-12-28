// The device gate: the small, eager half of the decline (engineering/decisions/2026-11-12-device-capability-tiers.md §6, §7).
//
// It watches `html[data-device-tier]`. When it reads "unsupported", it loads the decline screen (decline-screen.ts, a lazy
// chunk) over the page; when the tier moves off it, the screen goes. A tab that chose "continue anyway" (sessionStorage is
// per tab) does not see the screen again: the gate turns the attribute to "lite" at once and shows the Lite banner instead.
//
// Owner's scope (§7.3): the Studio (and Present, which runs inside it) and the Playground; a missing FEATURE is now the
// site-wide notice's to say on every route (§6.2), so this gate's screen is for the hardware floor. The Studio decides its tier in
// its own warm-up after the first slide, or a little sooner when a first visit's slide asks about its glows (`answerGlows`);
// on the Playground the gate also applies a pin or the saved tier before the app runs, and starts the decision once the page is idle. Landing and docs pages carry no gate and serve everyone.
//
// Kept tiny on purpose: it is eager on both routes, so it reads a few stored strings and loads everything else on demand.

import { CONTINUE_KEY, OVERRIDE_KEY, TIER_KEY } from './device-tier-keys';

const TIERS = /^(full|lite|unsupported)$/;

/**
 * The site-wide old-browser check (old-browser-check.es5.js, in every page's <head>) marks <html data-old-browser> when a
 * required feature is missing and shows its own notice. That notice owns the feature decline on every route, because it
 * runs in browsers too old to parse this module: so the gate shows no screen of its own for such a browser. Its
 * "Continue anyway" sets CONTINUE_KEY too, and says so with this event, so the Studio then runs as LITE under its banner.
 */
export const OLD_BROWSER_CONTINUE_EVENT = 'feybon-old-browser-continue';

function continued(): boolean {
	// The site-wide notice marks the page when its reader continued, for a tab whose storage throws.
	if (document.documentElement.getAttribute('data-old-browser') === 'continued') return true;
	try {
		return sessionStorage.getItem(CONTINUE_KEY) === '1';
	} catch {
		return false;
	}
}

/**
 * Whether the site-wide notice is saying it: the page is marked, and the notice did not fail to load. `failed` (set by the
 * <head> check when /old-browser.js cannot load) gives the decline back to this gate, so a reader is never left with no
 * screen at all.
 */
function noticeOwnsIt(root: HTMLElement): boolean {
	const mark = root.getAttribute('data-old-browser');
	return mark !== null && mark !== 'failed';
}

function choseLite(): boolean {
	try {
		return localStorage.getItem(OVERRIDE_KEY) === 'lite';
	} catch {
		return false;
	}
}

type GlowHost = Window & { __feybonGlowGate?: () => boolean | Promise<boolean> };

const pageLoaded = () => new Promise<unknown>((resolve) => (document.readyState === 'complete' ? resolve(null) : addEventListener('load', resolve, { once: true })));

/** An idle moment; `fallback` is the wait in ms where the browser cannot tell (Safari). */
const whenIdle = (fallback = 1500) =>
	new Promise<void>((resolve) => {
		const idle = (window as Window & { requestIdleCallback?: (fn: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
		if (idle) idle(() => resolve(), { timeout: 4000 });
		else setTimeout(resolve, fallback);
	});

/** Start the page's one tier run (or join it) after `when` and an idle moment. */
const tierRun = (when: Promise<unknown>, probeAfter?: () => Promise<unknown>, fallback?: number) =>
	when
		.then(() => whenIdle(fallback))
		.then(() => import('./device-tier'))
		.then((m) => m.ensureDeviceTier(window, { probeAfter }));

export interface GateOptions {
	/** Also apply the saved tier and start the decision (the Playground). */
	decide?: boolean;
	/** Resolves when a first visit may spend main-thread time on reading the device: the Studio's first slide. Default: the page's load. */
	firstSlide?: Promise<unknown>;
	/** Resolves when the CPU probe may run, when a glow's question starts the decision: the Studio's pause after the first slide. Default: an idle moment. */
	probeAfter?: () => Promise<unknown>;
}

/**
 * Answer the slide frames' question "may I bake finish glows?" (lib/runtime/glow-bake-lazy.mjs `hostAllows`): each
 * picture is about 8 MB unpacked, so only FULL does. With a tier on the page the answer is ready. A first visit has none,
 * so the first frame that asks starts the decision, and waits for the signals and the GPU rank. It does not wait for the
 * CPU probe, which runs only after a pause.
 */
function answerGlows(root: HTMLElement, { firstSlide = pageLoaded(), probeAfter = () => whenIdle() }: GateOptions): void {
	// A tier on the page when the gate starts was saved or pinned. One that appears later is interim until the GPU rank is in.
	// A saved tier can be older than the person's choice of Lite, which the decision reads (with any `?tier=` pin above it).
	let known = root.hasAttribute('data-device-tier') && !choseLite();
	let deciding: Promise<boolean> | null = null;
	const isFull = () => root.getAttribute('data-device-tier') === 'full';
	(window as GlowHost).__feybonGlowGate = () => {
		if (known) return isFull();
		// 50 ms is the bake's own wait where the browser has no idle signal, so a glow is not held up by more.
		deciding ??= tierRun(firstSlide, probeAfter, 50)
			.then((run) => run.ranked)
			.then(
				() => {
					known = true;
					return isFull();
				},
				(e) => {
					deciding = null; // the module did not load: the slide keeps its CSS glow, and the next one asks again
					throw e;
				},
			);
		return deciding;
	};
}

/** Watch the tier and show or hide the decline, and answer for the glow bake. */
export function startDeviceGate(options: GateOptions = {}): () => void {
	const { decide = false } = options;
	const root = document.documentElement;
	if (decide && !root.hasAttribute('data-device-tier')) {
		try {
			let t = new URLSearchParams(location.search).get('tier');
			if (!t || !TIERS.test(t)) t = localStorage.getItem(TIER_KEY);
			if (t && TIERS.test(t)) root.setAttribute('data-device-tier', t);
		} catch {}
	}
	answerGlows(root, options);
	let shown = false;
	const check = () => {
		const tier = root.getAttribute('data-device-tier');
		if (tier === 'unsupported' && continued()) {
			root.setAttribute('data-device-tier', 'lite');
			return;
		}
		if (tier === 'unsupported' && !shown) {
			// An old browser already has the site-wide notice over the page; a second screen would only stack on it.
			if (noticeOwnsIt(root)) return;
			shown = true;
			void import('./decline-screen').then((m) => m.showDecline());
		} else if (shown && (tier !== 'unsupported' || noticeOwnsIt(root))) {
			// Off the tier, or the notice arrived late and cleared its "failed" mark: one screen, never two stacked.
			shown = false;
			void import('./decline-screen').then((m) => m.hideDecline());
		}
		// The banner follows the flag both ways: the runtime clears it once the browser is no longer declined.
		if (continued()) void import('./decline-screen').then((m) => m.showLiteBanner());
		else if (document.getElementById('feybon-device-banner')) void import('./decline-screen').then((m) => m.hideLiteBanner());
	};
	const watcher = new MutationObserver(check);
	watcher.observe(root, { attributes: true, attributeFilter: ['data-device-tier', 'data-old-browser'] });
	document.addEventListener(OLD_BROWSER_CONTINUE_EVENT, check);
	check();
	if (decide) void tierRun(pageLoaded());
	// The pages never stop the gate; a test does, so one test's gate cannot answer another's attribute or event.
	return () => {
		delete (window as GlowHost).__feybonGlowGate;
		watcher.disconnect();
		document.removeEventListener(OLD_BROWSER_CONTINUE_EVENT, check);
	};
}
