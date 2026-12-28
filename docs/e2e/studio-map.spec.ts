import { expect, type Page, test } from '@playwright/test';
import { gotoStudio, railButtons, setEditorContent, typeDeck, waitForStudioPaint } from './studio-fixture';

/**
 * The Studio's slide map: the deck's slides as thumbnails in the slide strip under the preview, in
 * place of the pills, at every width (studio/StudioMap.tsx, over map-rail/MapRail.tsx and Veduta's
 * map window). ONE picker at a time: the owner's call (2026-10-21), so the pills go while the map is
 * on and come back when it is off. It reads the Studio's own focus hub and picks through the same call
 * a pill makes, so these specs read what a person reads: the "Slide N / M" label and the rail's
 * current tile, and the pills once the map is closed again.
 * Off until the reader turns it on; the Playground has its own spec (playground-map.spec.ts).
 */

const RAIL = '[data-map-rail]';
// `fit: heal`: this deck needs the COUNT-based split (one row a page); measuring is the default
// (lib/core/resolve-fit.js fitPacks) and keeps a short list whole.
const SPLIT = `---
palette: indaco
size: portrait
fit: heal
---

<!-- @meta{class=title} -->

# A deck

---

<!-- @meta{class=inventory} -->

\`Eyebrow\`

## Four parts.

- **One.** First body.
- **Two.** Second body.
- **Three.** Third body.
- **Four.** Fourth body.

> The insight.

---

<!-- @meta{class=title} -->

# The end
`;

async function mapOn(page: Page) {
	await page.getByRole('button', { name: 'Slide map' }).click();
	await expect(page.locator(`${RAIL} button[data-unit]`).first()).toBeVisible({ timeout: 40_000 });
	// The map replaces the pills: one way to pick a slide, never two.
	await expect(railButtons(page)).toHaveCount(0);
}
/** The pill count, read BEFORE the map opens, since the pills leave while it is on. */
const pillsBefore = async (page: Page) => {
	await expect(railButtons(page).first()).toBeVisible({ timeout: 40_000 });
	return railButtons(page).count();
};
const current = (page: Page) => page.locator(`${RAIL} button[aria-current="true"]`).getAttribute('data-unit');
const label = (page: Page, text: string) => expect(page.getByText(text, { exact: true })).toBeVisible();

test('@crosswidth the map is off until asked, and then lists one tile per slide the pills list', async ({ page }) => {
	await gotoStudio(page);
	await expect(page.locator(RAIL)).toHaveCount(0);
	const pills = await pillsBefore(page);
	expect(pills).toBeGreaterThan(2);
	await mapOn(page);
	// The map replaces the pills, so what a pill labeled a slide with outside Read, its layout class, rides on the
	// tile instead (audit §11p, kept in the strip by §11s). The fixture's stop is Craft, which is outside Read.
	await expect(railButtons(page)).toHaveCount(0);
	await expect(page.locator(`${RAIL} button[data-unit="0"]`)).toContainText('title');
	// One tile per pill: the rail's last tile is the pills' last slide, and there is none after it.
	await page.locator(`${RAIL} button[aria-current="true"]`).focus();
	await page.keyboard.press('End');
	await expect(page.locator(`${RAIL} button[data-unit="${pills - 1}"]`)).toHaveAttribute('aria-current', 'true');
	await expect(page.locator(`${RAIL} button[data-unit="${pills}"]`)).toHaveCount(0);
	await page.keyboard.press('Home');
	await expect(page.locator(`${RAIL} button[data-unit]`).first()).toHaveAttribute('data-unit', '0');
	expect(await current(page)).toBe('0');
	// A live picture is a pooled frame, and never more than the pool's ceiling (HARD_MAX_SLOTS).
	await expect.poll(() => page.locator(`${RAIL} button[data-tier="live"]`).count()).toBeGreaterThan(0);
	expect(await page.locator(`${RAIL} button[data-tier="live"]`).count()).toBeLessThanOrEqual(28);
	await page.getByRole('button', { name: 'Slide map' }).click();
	await expect(page.locator(RAIL)).toBeHidden();
	await expect(railButtons(page)).toHaveCount(pills);
});

test('@crosswidth a tile moves the focus: the label and the tile agree, and the pills follow once the map closes', async ({ page }) => {
	await gotoStudio(page);
	const total = await pillsBefore(page);
	await mapOn(page);
	await page.locator(`${RAIL} button[data-unit="2"]`).click();
	await label(page, `Slide 3 / ${total}`);
	expect(await current(page)).toBe('2');
	// The shell's own verbs move the rail too (a pick hands keyboard focus to the editor, as a pill does).
	await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
	await page.keyboard.press('ArrowRight');
	await expect.poll(() => current(page)).toBe('3');
	await page.getByRole('button', { name: 'Slide map' }).click();
	await expect(railButtons(page).nth(3)).toHaveAttribute('aria-current', 'true');
});

// The strip carries no first/last/previous/next buttons of its own (MapRail `controls` is the column's): the preview
// bar's navigator steps the deck, and Home / End on the rail reach the ends (the arrow-keys spec below).
test('the preview bar steps the deck and the map follows', async ({ page }) => {
	await gotoStudio(page);
	const total = await pillsBefore(page);
	await mapOn(page);
	const bar = page.locator('[data-slot="preview-bar"]');
	await bar.getByRole('button', { name: 'Next slide' }).click();
	await label(page, `Slide 2 / ${total}`);
	await expect.poll(() => current(page)).toBe('1');
	await bar.getByRole('button', { name: 'Previous slide' }).click();
	await label(page, `Slide 1 / ${total}`);
	await expect.poll(() => current(page)).toBe('0');
});

test('the rail follows the deck as it is edited', async ({ page }) => {
	await gotoStudio(page);
	await mapOn(page);
	await setEditorContent(page, '# One\n\n---\n\n# Two\n\n---\n\n# Three\n\n---\n\n# Four\n');
	await expect(page.locator(`${RAIL} button[data-unit]`)).toHaveCount(4, { timeout: 15_000 });
	await expect(page.locator(`${RAIL} button[aria-label^="Slide 4, Four"]`)).toBeVisible();
});

test('a blank slide is a pill and a tile, and the slide after it is picked as itself', async ({ page }) => {
	await gotoStudio(page);
	await mapOn(page);
	// The engine renders the empty chunk between the two separators as slide 2, and the PDF counts it.
	await setEditorContent(page, '# One\n\n---\n\n---\n\n# Three\n');
	await expect(page.locator(`${RAIL} button[data-unit]`)).toHaveCount(3, { timeout: 15_000 });
	await page.locator(`${RAIL} button[aria-label^="Slide 3, Three"]`).click();
	await label(page, 'Slide 3 / 3');
	await expect(page.locator(`${RAIL} button[aria-current="true"]`)).toHaveAttribute('data-unit', '2');
	await page.getByRole('button', { name: 'Slide map' }).click();
	await expect(railButtons(page)).toHaveCount(3);
});

test('a slide the structural split cuts into pages is still one tile', async ({ page }) => {
	await gotoStudio(page);
	await mapOn(page);
	await setEditorContent(page, SPLIT);
	await expect(page.locator(`${RAIL} button[data-unit]`)).toHaveCount(3, { timeout: 15_000 });
	await page.locator(`${RAIL} button[data-unit="2"]`).click();
	await label(page, 'Slide 3 / 3');
});

test('@mobile on a phone the map is a strip a tap can use', async ({ page }) => {
	await gotoStudio(page);
	const total = await pillsBefore(page);
	await mapOn(page);
	expect(await page.locator(RAIL).getAttribute('data-map-rail')).toBe('horizontal');
	await page.locator(`${RAIL} button[data-unit="2"]`).click();
	await label(page, `Slide 3 / ${total}`);
});

test('@parity every control of the Studio map clears the 44px touch floor on a coarse pointer', async ({ page }) => {
	await gotoStudio(page);
	await mapOn(page);
	const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
	test.skip(!coarse, 'fine pointer: the compact controls are right here');
	// The HIT area, not the drawn box: the preview bar's controls stay at the row's height and reach
	// 44px through a transparent positioned `::after` (chrome-parts.tsx `TOUCH_HIT`), so that box counts.
	const small = await page.evaluate(() =>
		[...document.querySelectorAll<HTMLElement>('[data-map-rail] button, [data-slot="preview-bar"] button[aria-label="Slide map"], [data-slot="preview-bar"] button[aria-label="Previous slide"], [data-slot="preview-bar"] button[aria-label="Next slide"]')]
			.filter((b) => b.getBoundingClientRect().width > 0)
			.map((b) => {
				const r = b.getBoundingClientRect();
				const a = getComputedStyle(b, '::after');
				const grow = (v: string) => (a.position === 'absolute' && a.content !== 'none' ? Math.max(0, -parseFloat(v) || 0) : 0);
				return { label: b.getAttribute('aria-label'), w: Math.round(r.width + grow(a.left) + grow(a.right)), h: Math.round(r.height + grow(a.top) + grow(a.bottom)) };
			})
			.filter((c) => c.w < 44 || c.h < 44),
	);
	expect(small).toEqual([]);
});

// A story deck's picture is 40px wide, but its tile keeps the 16:9 width (the owner's call, 2026-10-30): the picture sits
// centered with room either side, and the caption keeps its number, name and ⋯, so nothing is laid over the slide.
test('@parity a story deck keeps 16:9 tiles: the picture is centered and the caption keeps its name and ⋯', async ({ page }) => {
	await gotoStudio(page);
	await typeDeck(page, ['---\nsize: story\n---\n\n<!-- @meta{layout=title} -->\n\n# One', '<!-- @meta{layout=cards-grid} -->\n\n# Two\n\n- A\n  - a\n- B\n  - b', '# Three'].join('\n\n---\n\n'));
	await mapOn(page);
	await page.locator(`${RAIL} button[data-unit="1"]`).click();
	await expect(page.locator(`${RAIL} button[aria-current="true"]`)).toHaveAttribute('data-unit', '1');
	const menu = page.locator(RAIL).getByRole('button', { name: 'Slide actions' });
	await expect(menu).toBeVisible();
	const geo = await page.evaluate((rail) => {
		const tile = document.querySelector<HTMLElement>(`${rail} button[aria-current="true"]`);
		const m = document.querySelector<HTMLElement>(`${rail} button[aria-label="Slide actions"]`);
		const pic = tile?.firstElementChild?.getBoundingClientRect();
		if (!tile || !m || !pic) return null;
		const t = tile.getBoundingClientRect();
		const r = m.getBoundingClientRect();
		return { tileW: t.width, picW: pic.width, leftRoom: pic.left - t.left, rightRoom: t.right - pic.right, menuBelowPic: r.top >= pic.bottom - 0.5, menuInside: r.right <= t.right + 0.5, caption: tile.lastElementChild?.textContent };
	}, RAIL);
	expect(geo).not.toBeNull();
	expect(geo?.tileW).toBeGreaterThan(110);
	expect(geo?.picW).toBeLessThan(50);
	expect(Math.abs((geo?.leftRoom ?? 0) - (geo?.rightRoom ?? 1))).toBeLessThanOrEqual(1);
	expect(geo?.menuBelowPic).toBe(true);
	expect(geo?.menuInside).toBe(true);
	expect(geo?.caption).toBe('2cards-grid');
});

test('the arrow keys walk the rail slide by slide and keyboard focus stays on it', async ({ page }) => {
	await gotoStudio(page);
	const total = await pillsBefore(page);
	await mapOn(page);
	await page.locator(`${RAIL} button[aria-current="true"]`).focus();
	for (const n of [2, 3, 4]) {
		await page.keyboard.press('ArrowDown');
		await label(page, `Slide ${n} / ${total}`);
	}
	expect(await page.evaluate(() => document.activeElement?.closest('[data-map-rail]') !== null)).toBe(true);
	await page.keyboard.press('End');
	await label(page, `Slide ${total} / ${total}`);
});

// An arrow at the deck's end moves nothing, and used to stay pending: the next change of the map then took the focus from the editor.
test('an arrow at the deck’s end does not pull the focus out of the editor later', async ({ page }) => {
	await gotoStudio(page);
	const total = await pillsBefore(page);
	await mapOn(page);
	await page.locator(`${RAIL} button[aria-current="true"]`).focus();
	await page.keyboard.press('End');
	await label(page, `Slide ${total} / ${total}`);
	await expect(page.locator(`${RAIL} button[aria-current="true"]`)).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await page.locator('.cm-content').first().click();
	await page.keyboard.press('ControlOrMeta+Home');
	await label(page, `Slide 1 / ${total}`);
	await page.keyboard.press('ControlOrMeta+End');
	await page.keyboard.type('\n\n---\n\n# Typed after the arrow', { delay: 40 });
	await label(page, `Slide ${total + 1} / ${total + 1}`);
	await expect(page.locator('.cm-content').first()).toBeFocused();
	await expect(page.locator('.cm-content').first()).toContainText('# Typed after the arrow');
});

/**
 * Wait until the pool has framed every live tile inside its observer's band, so the count read next is the map's whole
 * first fill and not part of it.
 *
 * "At least one frame" was the wait here, and the pool fills over more than one pass: the tile just past the strip's
 * edge gets its frame a pass later. Measured at 1180x703 on WebKit, 5 frames at the read and the 6th 1.1 s later, every
 * run; at 1440x900 on Chromium, 6 then 7 in about half the runs. A close that came first left that frame to the reopen,
 * which then read as a reopen making a document. In every one of those runs the frame was added before the first close.
 *
 * The band is the one `PooledThumbFace` observes (preview-pool.tsx): the rail's own horizontal scroller, which is the
 * observer's root (`scrollParent`), grown by its 150px `rootMargin`. A tile within 8px of that edge is left out, so a
 * sub-pixel disagreement with the observer cannot hold the wait open. Live tiles there sit 60px or more from it.
 */
async function poolFilled(page: Page) {
	// The rail promotes its live tiles one at a time after load (MapRail `ramp`), so the map is full only once the ramp is done.
	await expect(page.locator(`${RAIL} [data-ramp="done"]`)).toHaveCount(1, { timeout: 30_000 });
	await expect
		.poll(
			() =>
				page.evaluate(() => {
					const band = 150 - 8;
					// What SHOWS a frame, not what the plan calls live: a tile with a fresh poster shows the poster (StudioMap.tsx).
					const tiles = [...document.querySelectorAll('[data-map-rail] button[data-shows="live"]')];
					// The observer's root: the nearest scrolling ancestor of a tile, as `scrollParent` finds it.
					let root: Element | null = tiles[0]?.parentElement ?? null;
					while (root && !/(auto|scroll|overlay)/.test(getComputedStyle(root).overflowX + getComputedStyle(root).overflowY)) root = root.parentElement;
					const box = root ? root.getBoundingClientRect() : { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
					const due = tiles.filter((b) => {
						const r = b.getBoundingClientRect();
						return r.width > 0 && r.right > box.left - band && r.left < box.right + band && r.bottom > box.top - band && r.top < box.bottom + band;
					}).length;
					const frames = document.querySelectorAll('[data-map-rail] iframe').length;
					return frames >= due ? 'filled' : `${frames} frames for ${due} live tiles in the band`;
				}),
			{ message: 'the pool never framed every live tile in its band' },
		)
		.toBe('filled');
}

// On WebKit a destroyed frame is never given back, so the same check runs there too (desktop drops a webkit-only title).
async function reusesFrames(page: Page) {
	await gotoStudio(page);
	await page.evaluate(() => {
		(window as unknown as { __frames: number }).__frames = 0;
		new MutationObserver((ms) => {
			for (const m of ms) for (const n of Array.from(m.addedNodes)) if ((n as Element).querySelectorAll) (window as unknown as { __frames: number }).__frames += (n as Element).tagName === 'IFRAME' ? 1 : (n as Element).querySelectorAll('iframe').length;
		}).observe(document.body, { childList: true, subtree: true });
	});
	await mapOn(page);
	await expect.poll(() => page.locator(`${RAIL} button[data-tier="live"]`).count()).toBeGreaterThan(0);
	await expect.poll(() => page.evaluate(() => document.querySelectorAll('[data-map-rail] iframe').length)).toBeGreaterThan(0);
	await poolFilled(page);
	const first = await page.evaluate(() => (window as unknown as { __frames: number }).__frames);
	for (let i = 0; i < 3; i++) {
		await page.getByRole('button', { name: 'Slide map' }).click();
		await expect(page.locator(RAIL)).toBeHidden();
		await page.getByRole('button', { name: 'Slide map' }).click();
		await expect(page.locator(`${RAIL} button[data-unit]`).first()).toBeVisible();
	}
	const after = await page.evaluate(() => (window as unknown as { __frames: number }).__frames);
	expect(after).toBe(first);
	// The pool reports its capacity to Veduta, so the rail never asks for more live tiles than there are frames to show
	// them. Counted IN VIEW: the strip keeps a live tile ready just past its edge, and the pool frames what can be seen.
	const live = await page.evaluate(() => {
		const rail = document.querySelector('[data-map-rail]')?.getBoundingClientRect();
		return [...document.querySelectorAll('[data-map-rail] button[data-shows="live"]')].filter((b) => {
			const r = b.getBoundingClientRect();
			return rail && r.right > rail.left && r.left < rail.right && r.bottom > rail.top && r.top < rail.bottom;
		}).length;
	});
	const frames = await page.evaluate(() => document.querySelectorAll('[data-map-rail] iframe').length);
	expect(live).toBeLessThanOrEqual(frames);
	test.info().annotations.push({ type: 'retained', description: `frames created ${first}, after 3 toggles ${after}; live tiles ${live}, rail frames ${frames}` });
}
test('closing and reopening the map re-uses its preview frames instead of creating new documents', async ({ page }) => reusesFrames(page));
test('@webkit-tablet on WebKit, closing and reopening the map creates no new documents', async ({ page }) => reusesFrames(page));

test('the map sits in the slide strip at every width, under the slide, never in a column beside it', async ({ page }) => {
	await gotoStudio(page);
	await mapOn(page);
	for (const [width, height] of [[1440, 900], [820, 1180], [390, 844]] as const) {
		await page.setViewportSize({ width, height });
		await expect.poll(() => page.locator(RAIL).getAttribute('data-map-rail')).toBe('horizontal');
		const box = await page.locator(RAIL).boundingBox();
		const frame = await page.locator('[data-slide-frame]').first().boundingBox();
		expect(box && frame && box.y >= frame.y + frame.height, `the map is under the slide at ${width}px`).toBe(true);
		// The slide actions sit ON the map (the current tile's menu button), at every width.
		const actionsOnMap = await page.evaluate(() => {
			const map = document.querySelector('[data-map-rail]')?.getBoundingClientRect();
			return [...document.querySelectorAll('[data-map-rail] button[aria-label="Slide actions"]')].some((b) => {
				const r = b.getBoundingClientRect();
				return !!map && r.width > 0 && r.top < map.bottom && r.bottom > map.top;
			});
		});
		expect(actionsOnMap, `the slide actions sit on the map at ${width}px`).toBe(true);
	}
});

// THE CAPACITY REPORT BINDING ON THE REAL STUDIO. The pool reports its ceiling to the rail, and the rail passes it to
// Veduta's `settle`, which caps the live tiles it asks for. No shipped setting lowers the ceiling below 28, so the
// diagnostic key does (StudioMap.tsx `diagnosticSlots`); the arm without it shows the same deck asks for more.
// Each slide shows a library photo (`asset:`), and a slide that does keeps its live frame even once its poster exists
// (StudioMap.tsx: the photo can change under the same text). So these tiles hold their frames, and the frame count
// measures the pool's ceiling. A deck of plain slides would hand each frame back as its poster arrived, and the uncapped
// arm would never see more than 3 frames at once, which would leave the capped test proving nothing.
const TEN = Array.from({ length: 10 }, (_, i) => `# Slide ${i + 1}\n\n![](asset:photo-${i + 1})`).join('\n\n---\n\n');
async function openTen(page: Page, slots: string | null) {
	if (slots) await page.addInitScript((n) => window.localStorage.setItem('feybon-studio-map-slots', n), slots);
	await gotoStudio(page);
	await setEditorContent(page, TEN);
	await mapOn(page);
	// The strip renders a WINDOW of tiles, so the deck's size is read off the counter, not the tile count.
	await expect(page.getByText(/^Slide \d+ \/ 10$/)).toBeVisible({ timeout: 15_000 });
	await expect.poll(() => page.locator(`${RAIL} button[data-unit]`).count()).toBeGreaterThan(3);
}
const liveTiles = (page: Page) => page.locator(`${RAIL} button[data-tier="live"]`).count();
// The PEAK of rail frames mounted at once. A reading is not enough: a tile gives its frame back once its poster is
// captured (StudioMap.tsx, stills stay stills), so the count rises while the ramp promotes tiles and falls as their
// posters arrive. Installed before the page loads.
async function trackPeakFrames(page: Page) {
	await page.addInitScript(() => {
		const w = window as unknown as { __peakFrames: number };
		w.__peakFrames = 0;
		new MutationObserver(() => {
			w.__peakFrames = Math.max(w.__peakFrames, document.querySelectorAll('[data-map-rail] iframe').length);
		}).observe(document, { childList: true, subtree: true });
	});
}
const peakFrames = (page: Page) => page.evaluate(() => (window as unknown as { __peakFrames: number }).__peakFrames);

test('a pool ceiling lowered to 3 caps the live tiles at 3 through settle, and the frames with them', async ({ page }) => {
	await trackPeakFrames(page);
	await openTen(page, '3');
	await expect.poll(() => peakFrames(page), { message: 'the pool never mounted its frames' }).toBe(3);
	// Read once the ramp is done: it promotes one tile at a time, so mid-ramp an uncapped map also reads 3.
	await expect(page.locator(`${RAIL} [data-ramp="done"]`)).toHaveCount(1, { timeout: 30_000 });
	await expect.poll(() => liveTiles(page), { message: 'the rail asked for more live tiles than the pool reported it holds' }).toBe(3);
	// And never past it: the ceiling held for the whole fill, not only at the moment it was read.
	expect(await peakFrames(page)).toBe(3);
	test.info().annotations.push({ type: 'capped', description: `live ${await liveTiles(page)}, peak frames ${await peakFrames(page)}` });
});

test('THE ARM: the same deck without the ceiling asks for more than 3 live tiles', async ({ page }) => {
	await trackPeakFrames(page);
	await openTen(page, null);
	await expect(page.locator(`${RAIL} [data-ramp="done"]`)).toHaveCount(1, { timeout: 30_000 });
	await expect.poll(() => liveTiles(page)).toBeGreaterThan(3);
	await expect.poll(() => peakFrames(page)).toBeGreaterThan(3);
	test.info().annotations.push({ type: 'uncapped', description: `live ${await liveTiles(page)}, peak frames ${await peakFrames(page)}` });
});

// The Article view unmounts the preview pane, and the way back mounts a new one. The map comes back in the slide
// strip, still in place of the pills, and stays there at every width.
test('after a round trip to the Article view the map is back in the strip, in place of the pills', async ({ page }) => {
	await gotoStudio(page);
	// The fixture seeds the Craft stop on every load, so the Read stop (where "Read as an article" lives) goes in after it.
	await page.addInitScript(() => {
		const k = 'feybon-studio-settings';
		localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k) || '{}'), posture: 'read' }));
		localStorage.setItem('feybon-studio-map', '1');
	});
	await page.reload();
	await waitForStudioPaint(page); // `reload` returns at the load event, before the Studio hydrates (F3)
	await expect(page.locator(`${RAIL} button[data-unit]`).first()).toBeVisible({ timeout: 40_000 });
	await page.getByRole('button', { name: 'Read as an article' }).click();
	await page.getByRole('button', { name: 'Back to the deck' }).click();
	await expect(page.locator(`${RAIL} button[data-unit]`).first()).toBeVisible({ timeout: 40_000 });
	for (const [width, height] of [[1440, 900], [390, 844], [1440, 900]] as const) {
		await page.setViewportSize({ width, height });
		await expect.poll(() => page.locator(RAIL).getAttribute('data-map-rail')).toBe('horizontal');
		await expect(railButtons(page)).toHaveCount(0);
	}
});

// The map mounts a window of a long deck, so each tile says where it sits in the whole list, as the pills did by
// listing every slide.
test('a tile tells a screen reader its place in the whole deck', async ({ page }) => {
	await openTen(page, null);
	const li = page.locator(`${RAIL} li`).filter({ has: page.locator('button[data-unit="3"]') });
	await expect(li).toHaveAttribute('aria-setsize', '10');
	await expect(li).toHaveAttribute('aria-posinset', '4');
});
