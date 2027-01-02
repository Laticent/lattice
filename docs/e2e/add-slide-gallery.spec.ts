import { expectCutout, reserveCutout, SIDE_INSET, underCutout } from './side-cutout';
import { CHROME, expect, expectAddedNote, gotoStudio, livePreview, openAddSlide, persistedSource, railButtons, slideCount, test } from './studio-fixture';

// The add-slide gallery over the layout catalog: open, search, insert → a new
// slide carrying that layout's skeleton (rail count +1). The gallery replaced
// the old cmdk text list — tiles are live-preview buttons named "Insert <name>"
// (the tile action names the layout; the DOOR says "New slide").

test('inserting a layout adds a slide from the catalog @journey-6', async ({ page }) => {
	await gotoStudio(page);
	const n = await slideCount(page);

	await openAddSlide(page);

	// One door, one name: the launcher says "New slide" and what opens is titled
	// "New slide" too. Asserted HERE, on the real built Studio, and not only in jsdom —
	// the launcher/panel disagreement this fixes is exactly the class of defect a
	// React component test can miss because it never renders the shipped chrome together.
	await expect(page.getByRole('dialog', { name: CHROME.addSlideDialog })).toBeVisible();

	const search = page.getByPlaceholder(/Search \d+ slides/);
	await expect(search).toBeVisible();
	await search.fill('divider');

	// Pick the matching tile — each tile is a button labeled "Insert <name> — …".
	await expectAddedNote(page, 'Added after', () => page.getByRole('button', { name: /^Insert divider/i }).first().click());
	await expect(railButtons(page)).toHaveCount(n + 1);
});

// A phone held sideways keeps a strip at each side for its camera. The box asked for 1120 px and took the whole width, so
// its title and its tiles started under the camera (#4859). Chromium only: no other browser can set the strips.
test('on a phone held sideways the New slide box keeps clear of the camera, on both sides', async ({ page }) => {
	await reserveCutout(page);
	await page.setViewportSize({ width: 874, height: 292 });
	await gotoStudio(page);
	await expectCutout(page);
	await openAddSlide(page);
	const dialog = page.getByRole('dialog', { name: CHROME.addSlideDialog });
	await expect(dialog.getByRole('button', { name: /^Insert / }).first()).toBeVisible();
	const { read, covered } = await underCutout(page, `[role=dialog]:has(:text("${CHROME.addSlideDialog}"))`);
	expect(read).toBeGreaterThan(5);
	expect(covered).toEqual([]);
	const box = await dialog.boundingBox();
	expect(box && [Math.round(box.x), Math.round(874 - box.x - box.width)]).toEqual([SIDE_INSET, SIDE_INSET]);
});

// On a tablet the box opened with its search focused, and the keyboard rose over the tiles. The `webkit-tablet` project has
// a mouse, so this plays a touch tablet in Chromium; the phone's sheet never focused it.
test.describe('on a touch tablet', () => {
	test.use({ hasTouch: true, isMobile: true, viewport: { width: 820, height: 1180 } });
	test('the New slide box opens on its tiles, with the keyboard down until the search is tapped', async ({ page }) => {
		await gotoStudio(page);
		await openAddSlide(page);
		const search = page.getByPlaceholder(/Search \d+ slides/);
		await expect(search).toBeVisible();
		// The focus was asked for one frame after the box opened: look two frames later.
		await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
		await expect(search).not.toBeFocused();
		await search.tap();
		await expect(search).toBeFocused();
	});
});

// A re-ranked result list never shows one layout's preview on another's tile (followup 3507-p2). The gallery's
// previews come from a pool of frames that move between tiles; a moved frame used to keep the last tile's picture
// until its patch painted, so `movie` then `science` put the video slide's poster on the `math` tile for a beat.
// The check runs on EVERY animation frame from the second query until every tile has painted, so a single frame of
// the wrong picture fails it. Counted in frames, not milliseconds (HARD RULE #32).
const VIDEO_POSTER = 'Watch the 90-second';
test('a new search never shows the previous result’s preview on a tile @crosswidth @webkit-phone @gecko', async ({ page }) => {
	await gotoStudio(page);
	await openAddSlide(page);
	const search = page.getByPlaceholder(/Search/).filter({ visible: true }).first();
	const shown = () =>
		page.evaluate(() =>
			[...document.querySelectorAll<HTMLElement>('[data-slide-frame]')]
				.filter((f) => f.parentElement && getComputedStyle(f.parentElement).visibility === 'visible')
				.map((f) => f.querySelector('iframe')?.contentDocument?.body?.innerText ?? ''),
		);
	await search.fill('movie');
	await expect.poll(async () => (await shown()).some((t) => t.includes(VIDEO_POSTER))).toBe(true);

	// Watch every frame: a visible pool frame holding the video slide once `science` is in is the defect.
	await page.evaluate((needle) => {
		const w = window as unknown as { __stale: number; __watch: boolean };
		w.__stale = 0;
		w.__watch = true;
		const tick = () => {
			if (!w.__watch) return;
			// Only once `video` has left the results: before that its poster on its own tile is right.
			const videoListed = [...document.querySelectorAll('button')].some((b) => /^Insert video\b/i.test(b.getAttribute('aria-label') ?? b.textContent ?? ''));
			if (videoListed) {
				requestAnimationFrame(tick);
				return;
			}
			for (const f of document.querySelectorAll<HTMLElement>('[data-slide-frame]')) {
				if (f.parentElement && getComputedStyle(f.parentElement).visibility === 'visible' && (f.querySelector('iframe')?.contentDocument?.body?.innerText ?? '').includes(needle)) w.__stale++;
			}
			requestAnimationFrame(tick);
		};
		requestAnimationFrame(tick);
	}, VIDEO_POSTER);
	await search.fill('science');
	await expect(page.getByRole('button', { name: /^Insert math/i }).first()).toBeVisible();
	// Settled: three tiles painted, none of them the video slide.
	await expect.poll(async () => (await shown()).filter((t) => t.trim()).length).toBeGreaterThanOrEqual(3);
	const stale = await page.evaluate(() => {
		const w = window as unknown as { __stale: number; __watch: boolean };
		w.__watch = false;
		return w.__stale;
	});
	expect(stale, 'frames in which a visible tile showed the video slide after the search changed').toBe(0);
});

// A look inserts its OWN documented slide, never "base skeleton + token" (the add-slide census, 2026-12-07). The owner
// picked list · roman on a phone and got `list roman` over a `-` list: inert without `principles`, so no numerals at
// all. The tile now writes `principles roman` over a `1.` list, and the live preview draws
// roman numerals: asserted on the painted slide's `::before`, the counter the reader sees.
test('the list · roman look inserts a principles list that draws roman numerals @crosswidth @webkit-phone', async ({ page }) => {
	await gotoStudio(page);
	const n = await slideCount(page);
	await openAddSlide(page);
	await page.getByPlaceholder(/Search/).filter({ visible: true }).first().fill('list');
	await page.getByRole('button', { name: /^list looks/ }).first().click();
	await expectAddedNote(page, 'Added after', () => page.getByRole('button', { name: 'Insert list · roman' }).click());
	await expect(railButtons(page)).toHaveCount(n + 1);

	// The store holds the source JSON-encoded.
	await expect.poll(async () => JSON.parse((await persistedSource(page)) || '""')).toMatch(/<!-- @meta\{list, class=principles roman\} -->\n\n## [^\n]+\n\n1\. /);
	const rows = livePreview(page).locator('section.list.principles.roman li');
	await expect(rows.first()).toBeVisible();
	await rows.first().locator('xpath=ancestor::section[1]').screenshot({ path: test.info().outputPath('list-roman-inserted.png') });
	// The computed `content` is the counter function itself (the engine resolves it at paint), so it names the style.
	const counters = await rows.evaluateAll((lis) => lis.map((li) => getComputedStyle(li, '::before').content));
	expect(counters.length).toBeGreaterThanOrEqual(3);
	for (const c of counters) expect(c).toMatch(/counter\(list-principle-counter, upper-roman\)/);
});
