/**
 * "Is an authoring alarm PAINTED here?" — asked once, for every spec that asks it.
 *
 * WHY THIS EXISTS, and it is not DRY for its own sake. Three specs independently
 * asked the same question by counting ELEMENTS:
 *
 *   document.querySelectorAll('section.overflow, .overflow-tab, .illegible-tab').length === 0
 *
 * That was a correct reading of the old DOM, where a watcher CREATED a tab when a
 * slide rang and removed it when it stopped. It stopped being correct the moment
 * the marker's chrome became part of the rendered slide
 * (`lib/core/fit-berth.js`): every section now carries all three tabs, always,
 * EMPTY, and a class on the section is what reveals one. Counting elements now
 * answers "does this document have berths" — which is `true` for every slide ever
 * rendered — instead of "does a reader see an alarm".
 *
 * One spec caught the change; the other two would have gone on asserting a
 * property they no longer measured, in the direction that passes. So the
 * question moved here, phrased as the thing a reader can actually check.
 *
 * WHAT COUNTS AS PAINTED, and why it is not just "has text": these run in a real
 * browser, so they can ask the browser. A tab is only a signal if it BOTH says
 * something and is rendered — `display: none` under
 * `section:not(.clip-marked) > .marker-rail > .overflow-tab`, or suppressed outright at
 * `[data-feybon-overflow-marker="off"]`, is not something a reader sees no
 * matter what its text says. Both halves are required, because each alone has a
 * hole: text-only would flag a tab the level suppressed, and painted-only would
 * flag an empty berth if a stylesheet ever revealed one.
 *
 * The section CLASSES are counted too, and separately, because they are the
 * other half of the alarm — `.overflow` draws the ring and `.fit-culprit` draws
 * the culprit outline, neither of which is a tab. A caller that only counted
 * tabs would miss a ringed slide whose tab was empty.
 *
 * SELF-CONTAINED, with no closures and no module references, because Playwright
 * serializes it into the page: `frame.locator('body').evaluate(paintedMarkers)`.
 * That is also why the two-frame settle is INSIDE it rather than being a separate
 * `evaluate` the caller chains — a wrapper that awaited a settle and then called
 * this one would be a closure over a module-scope identifier, which does not
 * survive serialization. Every caller therefore reads post-paint by construction,
 * which is what the one caller that already settled by hand was doing anyway.
 */

export type PaintedMarkers = {
	/** Sections carrying a marker class — the ring, the type-floor alarm, the treatment flag. */
	rings: number;
	/** Marker tabs that both say something AND are rendered. */
	tabs: number;
	/** Cells outlined as the Fix-Me culprit. */
	culprits: number;
	/** Everything above — 0 means a reader sees no authoring alarm at all. */
	total: number;
	/** The resolved marker level of the first slide, so a caller can prove the watcher booted. */
	level: string | null;
	/** Slides present, so "zero alarms" over an empty document is distinguishable from a pass. */
	slides: number;
	/** The first slide's `data-class`, so a caller sweeping many frames can name the one that rang. */
	name: string;
};

/**
 * Runs IN THE PAGE. Pass it to `.evaluate()` — do not call it in the test process.
 *
 * Evaluated on an element inside a frame, it reads that frame's document. Evaluated on an `<iframe>` from the page that
 * holds it, it reads the frame's document from outside: the way to read a baked frame (the home page's slides,
 * scripts/bake-home-slides.mjs), which is sandboxed without scripts and so never runs an animation frame of its own.
 */
export async function paintedMarkers(node?: Element): Promise<PaintedMarkers> {
	const doc = node instanceof HTMLIFrameElement && node.contentDocument ? node.contentDocument : document;
	const view = doc.defaultView ?? window;
	// Two frames, so a sweep scheduled by the render that just landed has had its
	// chance to speak before this reads the DOM.
	await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
	const slides = doc.querySelectorAll('section[data-feybon-slide]');
	const rings = doc.querySelectorAll(
		'section.overflow, section.illegible, section.clip-marked, section.fit-marked',
	).length;
	const culprits = doc.querySelectorAll('.fit-culprit').length;
	const tabs = [...doc.querySelectorAll('.overflow-tab, .illegible-tab, .fixme-tab')].filter(
		(el) =>
			(el.textContent || '').trim() !== '' &&
			view.getComputedStyle(el).display !== 'none' &&
			el.getClientRects().length > 0,
	).length;
	return {
		rings,
		tabs,
		culprits,
		total: rings + tabs + culprits,
		level: slides[0]?.getAttribute('data-feybon-overflow-marker') ?? null,
		slides: slides.length,
		name: slides[0]?.getAttribute('data-class') ?? '?',
	};
}

/**
 * Wait until every live preview frame's authoring alarms are final.
 *
 * THE REPLACEMENT for the fixed `waitForTimeout(4500)` three specs used to carry, each with the same comment: "the
 * watcher re-measures once webfonts land, so a too-early read can miss a ring" (#1526).
 *
 * The hazard is a SEQUENCE — webfonts land, the watcher re-measures on a debounce, and only then is the marker set
 * final — so this waits for each step in turn, on its own signal (HARD RULE #32):
 *
 *   1. every frame's own `document.fonts.ready`, which is the actual font signal (the slide faces are vendored
 *      same-origin, so it resolves in-frame);
 *   2. the watcher's re-measure: a trailing debounce, which is a page timer inside each frame. The CALLER installs
 *      Playwright's clock before the page loads (`page.clock.install()`), and this steps that clock well past every
 *      debounce the runtime arms, in every frame at once, so the re-measure has run. Without that install the step cannot do
 *      this: a debounce armed before the clock is a real timer, which it does not move, and Playwright's late install can miss
 *      a frame and throw there (engineering/testing.md, "a first clock call after load"). So a caller that forgot it fails
 *      here every time, not once in a hundred runs under load;
 *   3. two frames in each preview, so what it wrote has been laid out.
 *
 * `fonts.ready` ALONE would be the wrong condition: it resolves BEFORE the re-measure it is supposed to be waiting for.
 * An earlier version stepped 120 ms at a time until two consecutive reads agreed, which is a sample of quiet, not the
 * re-measure itself.
 */
export async function markersSettled(page: import('@playwright/test').Page, frameSelector = 'iframe.live'): Promise<void> {
	// `__pwClock` is Playwright's own name for its clock in the page. If a new version renames it, every caller fails here at once.
	if (!(await page.evaluate(() => '__pwClock' in globalThis))) throw new Error('markersSettled: call page.clock.install() before the page loads');
	const n = await page.locator(frameSelector).count();
	const frames = () => Array.from({ length: n }, (_, i) => page.frameLocator(`${frameSelector} >> nth=${i}`).locator('body'));
	for (const body of frames()) {
		await body.evaluate((b) => b.ownerDocument.fonts.ready).catch(() => {}); // a frame that went away mid-sweep is not this helper's failure
	}
	await page.clock.runFor(3_000);
	for (const body of frames()) {
		await body.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))).catch(() => {});
	}
}
