import { markersSettled, paintedMarkers } from './marker-chrome';
import { expect, test } from './studio-fixture';

/**
 * NO AUTHORING ALARM ON A READER-FACING DOCS PAGE.
 *
 * The docs site's live layout previews are built by the one shared builder
 * (`src/playground/single-slide-render.ts`), which injects `feybon-runtime.js` into each srcdoc frame.
 * The runtime's overflow watcher self-boots there in AUTHOR mode, so both engine alarms can paint
 * on a page someone is merely browsing:
 *   · the red `.overflow` ring + "Overflows" tab, and
 *   · the amber `.illegible` ring + a "Text too small · Npt" tab (§8 rule 8's type floor).
 *
 * Author mode is the right default for the surfaces where the reader can ACT — the Specimen has an
 * Edit face, the Studio is an editor — so this is deliberately NOT a behavior change. It is a
 * regression check on an exposure that was previously unmonitored: a layout sample drifting
 * dense enough to ring would put a QA badge on a marketing page, and the first to know would be a
 * prospective user. Nothing in the shipped previews trips either alarm today, verified against a
 * local build of the deployed bundle (including `radar` and `diagram`, whose galleries DO ring at
 * gallery size). One frame rings on purpose: the home page's venue scene, declared with
 * `data-alarm-demo` (see the assertion below).
 *
 * Not a GATE, though, and the distinction matters: these specs run in `studio-smoke`, which
 * `ci.yml` leaves OUT of the aggregate `ci` job, so a regression here goes red without blocking a
 * merge. Calling it a gate would be the same hollow claim the positive control below exists to
 * prevent.
 *
 * That control is load-bearing. Without it "zero alarms" could pass because the watcher never
 * booted — the hollow-gate failure this repo has already shipped once (§8 rule 9's cover gate keyed
 * on a class only one of six emitting paths used, so it asserted over an empty set and passed
 * trivially). It therefore proves the watcher runs in EVERY frame the assertions read, not merely
 * in one of them.
 */

// Only the landing page shows slide previews; every other marketing route is static prose, and
// probing them cost ~24s of a 60s budget to learn nothing. Which pages carry a preview is a property
// of the copy, not of this check, so the route list is still probed rather than assumed — the
// load-bearing assertion is the `inspected` count.
//
// BAKED FRAMES. The landing page's slides are the build's own drawings (scripts/bake-home-slides.mjs;
// engineering/decisions/2026-12-05-home-bake.md): the engine drew them, watcher and all, and the page
// shows the kept document in a script-less frame. So the alarms a reader can see are the ones the
// bake kept, and they are read here like a live frame's. A baked frame runs no watcher of its own, so
// the positive control below cannot inject into it; the bake runs that control on the live frame
// before it keeps the document, and stamps the document `data-feybon-watched` only if it passed.
const READER_ROUTES = ['/'];
// Every preview frame: a live one, or one the build drew (`data-baked`, docs/scripts/bake-home-slides.mjs).
const FRAME = 'iframe.live, iframe[data-baked]';
const LIVE = 'iframe.live';
// What a page that WILL show previews carries in its HTML before they mount: the island of each shell that loads
// them (`DemoLive` and `CloseScreensLive`, both in src/components/landing/LiveDemos.tsx). The island is in the
// HTML from the first byte; its frames, baked or live, attach later, after the shell's dynamic import and its render. That render is the slow step under load: in two failing
// traces the VenueDemo chunk loaded at 0.6-0.7 s and the frames' runtime at 9.7-10.5 s. This used to wait a fixed 8 s
// for a frame and read "no frame yet" as "no previews here", so 2 runs in 12 under 4 workers and CPU load inspected
// nothing. An island's absence is a real "none"; its presence means frames are coming, so wait for them.
// A ROUTE ADDED TO READER_ROUTES whose previews come from another shell needs that shell's island here, or the probe
// reads its page as "no previews" and skips it.
const PREVIEW_HOSTS = ['DemoLive', 'CloseScreensLive'].map((x) => `astro-island[component-export="${x}"]`).join(', ');

// Each slide these shells show sits in a host the page marks for the build (`data-bake-id`,
// docs/scripts/bake-home-slides.mjs), whether its frame is baked or live.
const SLIDE_HOST = '[data-bake-id]';

/** Wait for previews on this route; false when the page simply has none. */
async function previewsAppear(page: import('@playwright/test').Page): Promise<boolean> {
	const islands = page.locator(PREVIEW_HOSTS);
	if ((await islands.count()) === 0) return false;
	// EVERY PREVIEW, NOT THE ONES THAT HAPPEN TO HAVE LOADED. A demo below the fold loads when a reader nears it
	// (LiveDemos.tsx), and the Thursday scene draws the slide on show before its other two layouts (DesignDemo.tsx).
	// This probe never scrolled, so it read the frames that had loaded and passed over the rest without a word: six of
	// the home page's nine once #4224 added three. So bring each island into view, wait for its slide hosts, then for
	// every host on the page to hold its frame.
	for (const island of await islands.all()) {
		// An island has no box of its own (`display: contents`); its parent has.
		await island.evaluate((el) => (el.parentElement ?? el).scrollIntoView({ block: 'center' }));
		await expect(island.locator(SLIDE_HOST).first(), 'a preview island never drew its slide hosts').toBeAttached({ timeout: 30_000 });
	}
	const unframed = () => page.locator(SLIDE_HOST).evaluateAll((hosts, frame) => hosts.filter((h) => !h.querySelector(frame)).map((h) => h.getAttribute('data-bake-id')), FRAME);
	await expect.poll(unframed, { timeout: 30_000, message: 'these slide hosts never got a frame' }).toEqual([]);
	// A frame being attached is not a frame having rendered: the engine renders it a beat later, and under four
	// workers the control below once found NO frame with a slide yet (measured). Wait for every host's frame to render.
	const hosts = await page.locator(SLIDE_HOST).count();
	await expect.poll(async () => (await slideFrames(page)).length, { timeout: 30_000, message: `not every one of the page's ${hosts} slide hosts rendered a slide` }).toBe(hosts);
	// Font-gated: the watcher re-measures once webfonts land, so a too-early read can miss a
	// ring. `markersSettled` waits for that sequence — every frame's own `fonts.ready`, then
	// the marker set holding still across a frame — instead of guessing an interval that
	// covers both steps. See its header for why `fonts.ready` alone would be worse than the
	// fixed wait it replaces.
	await markersSettled(page, LIVE);
	return true;
}

/** Indices of the preview frames on the current page that actually rendered a slide. */
async function slideFrames(page: import('@playwright/test').Page): Promise<number[]> {
	const out: number[] = [];
	const n = await page.locator(FRAME).count();
	for (let i = 0; i < n; i += 1) {
		const frame = page.frameLocator(`${FRAME} >> nth=${i}`);
		const slides = await frame.locator('section[data-feybon-slide]').count().catch(() => 0);
		if (slides) out.push(i);
	}
	return out;
}

test('@smoke docs: no shipped preview paints an authoring alarm to a reader', async ({ page }) => {
	await page.clock.install(); // markersSettled steps it past the watcher's debounce
	let inspected = 0;
	let demos = 0;
	const visited: string[] = [];

	for (const route of READER_ROUTES) {
		// `load`, then the frames' own signals (previewsAppear), never `networkidle`: the landing page's baked frames (nine since #4224)
		// fetch the same webfonts at once, Chrome answers the repeats from its memory cache, and Playwright's in-flight count
		// can miss their end, so `networkidle` never came on 7 runs in 12 under load while Chrome reported every frame idle.
		await page.goto(route, { waitUntil: 'load' });
		if (!(await previewsAppear(page))) continue;
		visited.push(route);

		const frames = await slideFrames(page);
		// Every slide host the page marks is read: one whose preview had not loaded used to be skipped.
		expect(frames.length, `${route}: slide hosts that were not read`).toBe(await page.locator(SLIDE_HOST).count());
		for (const i of frames) {
			const frame = page.frameLocator(`${FRAME} >> nth=${i}`);
			inspected += 1;
			// COUNTED BY WHAT IS PAINTED, not by which elements exist. Every slide
			// carries all three marker tabs now — empty, hidden, part of the rendered
			// slide (lib/core/fit-berth.js), two of them inside the `.marker-rail`
			// capsule — so `querySelectorAll('.overflow-tab')` answers "does this
			// document have berths", which is true everywhere, and says nothing about
			// whether a reader sees an alarm. The painted-ness filter is depth-agnostic
			// on purpose: a segment inside a hidden rail has no client rects, so it is
			// excluded without this check needing to know the markup shape.
			// See ./marker-chrome.
			const host = page.locator(`${FRAME} >> nth=${i}`);
			const m = (await host.evaluate((f) => f.hasAttribute('data-baked'))) ? await host.evaluate(paintedMarkers) : await frame.locator('body').evaluate(paintedMarkers);
			// A DECLARED DEMONSTRATION. The home page's venue scene shows the author's view of a slide
			// too full for a conference screen, ring and tags included (plan
			// engineering/decisions/2026-12-04-home-story-plan.md §16.3; the owner kept it, #3807). Its
			// host carries `data-alarm-demo`, and there the alarm must be PAINTED: a scene that stopped
			// showing it would claim a warning the picture no longer makes. Undeclared frames keep zero.
			const demo = await page
				.locator(`${FRAME} >> nth=${i}`)
				.evaluate((el) => el.closest('[data-alarm-demo]')?.getAttribute('data-alarm-demo') ?? null);
			if (demo === 'overflow') {
				demos += 1;
				expect(m.rings, `${route} frame ${i}: the declared overflow demo is not ringed`).toBeGreaterThan(0);
				expect(m.tabs, `${route} frame ${i}: the declared overflow demo paints no tab`).toBeGreaterThan(0);
				continue;
			}
			expect(demo, `${route} frame ${i}: unknown data-alarm-demo value`).toBeNull();
			expect(m.rings, `${route} frame ${i}: ringed`).toBe(0);
			expect(m.tabs, `${route} frame ${i}: carries a painted authoring tab`).toBe(0);
			expect(m.culprits, `${route} frame ${i}: carries a Fix-Me outline`).toBe(0);
		}
	}

	expect(
		inspected,
		`no live preview frame rendered a slide on any of ${READER_ROUTES.join(', ')} (reached: ${visited.join(', ') || 'none'}) — nothing was actually checked`,
	).toBeGreaterThan(0);
	// The demonstration is the exception, not the rule: one declared frame, and at least one plain frame checked.
	expect(demos, 'the venue scene\'s declared overflow demo was not among the frames read').toBe(1);
	expect(inspected - demos, 'no undeclared preview frame was checked for alarms').toBeGreaterThan(0);
});

test('@smoke docs: EVERY inspected preview frame is really watched', async ({ page }) => {
	await page.clock.install(); // markersSettled steps it past the watcher's debounce
	// POSITIVE CONTROL, per frame. Inject a figure whose labels render far below the type floor into
	// each preview frame the test above reads, and require the watcher to react in ALL of them.
	// Proving one frame is watched would leave the rest free to be silent for the wrong reason.
	await page.goto('/', { waitUntil: 'load' }); // not `networkidle`: see the sibling test
	expect(await previewsAppear(page), 'the landing page must carry a live preview to control against').toBe(true);

	const frames = await slideFrames(page);
	expect(frames.length, 'no preview frame rendered a slide, so there is nothing to control').toBeGreaterThan(0);
	expect(frames.length, 'slide hosts that were not controlled').toBe(await page.locator(SLIDE_HOST).count());

	// A baked frame's control ran in the bake, on the live frame it was drawn from: its stamp says so.
	const baked: number[] = [];
	for (const i of frames) if (await page.locator(`${FRAME} >> nth=${i}`).evaluate((f) => f.hasAttribute('data-baked'))) baked.push(i);
	const unstamped: number[] = [];
	for (const i of baked) {
		const stamped = await page.frameLocator(`${FRAME} >> nth=${i}`).locator('html').evaluate((h) => h.hasAttribute('data-feybon-watched'));
		if (!stamped) unstamped.push(i);
	}
	expect(unstamped, 'these baked frames carry no data-feybon-watched stamp: the bake never proved a watcher ran where they were drawn').toEqual([]);

	const live = frames.filter((i) => !baked.includes(i));
	for (const i of live) {
		const frame = page.frameLocator(`${FRAME} >> nth=${i}`);
		await frame.locator('section[data-feybon-slide]').first().evaluate((s: Element) => {
			s.insertAdjacentHTML(
				'beforeend',
				'<svg viewBox="0 0 900 60" width="900" height="60"><text x="0" y="40" font-size="4">tiny</text></svg>',
			);
		});
	}
	// Not a settle (HARD RULE #32): the watcher is debounced, and what it does when it fires is the thing asserted, so
	// wait for that. Every frame must come to carry `section.illegible`; one that never does is reported by name.
	const notYetMarked = async () => {
		const left: number[] = [];
		for (const i of live) {
			const frame = page.frameLocator(`${FRAME} >> nth=${i}`);
			if ((await frame.locator('section.illegible').count().catch(() => 0)) === 0) left.push(i);
		}
		return left;
	};
	await expect.poll(notYetMarked, { timeout: 30_000, message: 'the watcher never marked these frames: it is not running there, so the "zero alarms" assertion proves nothing about them' }).toEqual([]);
	// …AND the helper the sibling test's assertions run through must SEE it.
	//
	// This half is the control on the CONTROL. Every `paintedMarkers()` assertion in
	// this suite (and in gallery-preview-budget and consultant-rebrand) is `toBe(0)`,
	// so a helper that always reported "no alarms" would leave all three specs green
	// — demonstrated by stubbing it to return zeros and watching the suite pass. A
	// gate keyed on something nothing proves is live is the exact hollow shape this
	// file's own header warns about, one level up. So the same injected 4px figure
	// that proves the watcher runs also has to make the helper's own count non-zero.
	const blind: number[] = [];
	for (const i of live) {
		const frame = page.frameLocator(`${FRAME} >> nth=${i}`);
		const m = await frame.locator('body').evaluate(paintedMarkers).catch(() => null);
		if (!m || m.total === 0) blind.push(i);
	}

	expect(
		blind,
		`paintedMarkers() reported NO alarm in frame(s) ${blind.join(', ')} that the watcher demonstrably marked — `
			+ 'the helper cannot see what it is asked to assert the absence of, so every `toBe(0)` built on it is vacuous',
	).toEqual([]);

});
