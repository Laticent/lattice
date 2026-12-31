import { expect, type Page, test } from '@playwright/test';
import { pastWindow } from './barriers';
import { gotoStudio, LIVE_PREVIEW, setEditorContent } from './studio-fixture';

/**
 * The Studio map's POSTER tier (studio/StudioMap.tsx over map-rail/poster-cache.ts and the pool's capture,
 * studio/preview-pool.tsx). Once a live tile's picture has rendered and the rail is still, the pool rasterizes it,
 * and a tile past the live budget shows that still instead of a sketch.
 *
 * The pool's ceiling is lowered to 3 with the diagnostic key, so a 40-slide deck has tiles past the live budget on
 * every screen. No shipped setting lowers it (audit §11l), which is why the tier rarely shows in production.
 */

const RAIL = '[data-map-rail]';
const FORTY = Array.from({ length: 40 }, (_, i) => `# Slide ${i + 1}\n\nBody ${i + 1}.`).join('\n\n---\n\n');

async function open(page: Page, deck = FORTY, beforeMap?: () => Promise<void>) {
	await page.addInitScript(() => window.localStorage.setItem('feybon-studio-map-slots', '3'));
	await gotoStudio(page);
	await setEditorContent(page, deck);
	await beforeMap?.();
	await page.getByRole('button', { name: 'Slide map' }).click();
	await expect(page.locator(`${RAIL} button[data-unit]`).first()).toBeVisible({ timeout: 40_000 });
	// Every scroll of the rail, on the page's own clock, so a capture's start can be checked against them.
	await page.evaluate(() => {
		const w = window as unknown as { __scrolls: number[] };
		w.__scrolls = [];
		const sc = document.querySelector('[data-map-rail] .overflow-y-scroll, [data-map-rail] .overflow-x-scroll');
		sc?.addEventListener('scroll', () => w.__scrolls.push(performance.now()), { passive: true });
	});
}
// The map sits in the slide strip, so it scrolls sideways; a rail beside the slide would scroll down. Both read the
// same: an offset along the rail, its visible length and its full length.
const scrollRail = (page: Page, to: number) =>
	page.evaluate((y) => {
		const sc = document.querySelector<HTMLElement>('[data-map-rail] .overflow-y-scroll, [data-map-rail] .overflow-x-scroll');
		if (!sc) return;
		const across = sc.classList.contains('overflow-x-scroll');
		const at = y === -1 ? (across ? sc.scrollWidth : sc.scrollHeight) : y;
		if (across) sc.scrollLeft = at;
		else sc.scrollTop = at;
	}, to);
const railLength = (page: Page) =>
	page.evaluate(() => {
		const sc = document.querySelector<HTMLElement>('[data-map-rail] .overflow-y-scroll, [data-map-rail] .overflow-x-scroll');
		const across = !!sc?.classList.contains('overflow-x-scroll');
		return { view: (across ? sc?.clientWidth : sc?.clientHeight) ?? 600, full: (across ? sc?.scrollWidth : sc?.scrollHeight) ?? 4000 };
	});
// Focus the first slide: bring the start of the rail into view and pick its tile, as a reader would.
async function focusFirst(page: Page) {
	await scrollRail(page, 0);
	await page.locator(`${RAIL} button[data-unit="0"]`).click();
	await expect(page.locator(`${RAIL} button[data-unit="0"]`)).toHaveAttribute('aria-current', 'true');
}
// The rail's tiers follow a scroll a frame later (scroll → requestAnimationFrame → plan → commit). Wait until the plan on
// screen is the one asked for at the rail's current offset (`data-plan-at`, map-rail/MapRail.tsx), so a read of
// `data-tier` after a scroll is this position's, not the last one's. Without it the walk below read the previous stop's
// live tiles, all already captured, and moved on before the tile going live here was captured (a sketch after the jump,
// about 1 run in 40 under load, #3045).
const railSettled = (page: Page) =>
	expect
		.poll(() =>
			page.evaluate(() => {
				const sc = document.querySelector<HTMLElement>('[data-map-rail] .overflow-y-scroll, [data-map-rail] .overflow-x-scroll');
				if (!sc) return false;
				const at = sc.classList.contains('overflow-x-scroll') ? sc.scrollLeft : sc.scrollTop;
				return sc.dataset.planAt === String(Math.round(at));
			}),
		)
		.toBe(true);
const captures = (page: Page) => page.evaluate(() => performance.getEntriesByName('feybon-poster-capture').map((e) => ({ start: e.startTime, ms: e.duration, kept: (e as PerformanceMeasure).detail?.kept === true })));

async function postersPastTheCap(page: Page) {
	test.setTimeout(180_000);
	await open(page);
	// Focus the first slide: on screen, Veduta gives the live budget to the tiles nearest the focus, so each stop of the
	// walk below makes its top tiles live (typing the deck leaves the focus on the last slide).
	await focusFirst(page);
	// Walk the rail down slowly, so each stop's live tiles render and are captured once the rail is still.
	const { view: height, full: walk } = await railLength(page);
	for (let y = 0; y < walk; y += Math.round(height / 3)) {
		await scrollRail(page, y);
		await railSettled(page);
		// The stop is done when every live tile on screen has been captured: its poster then sits under its frame.
		await expect
			.poll(() => page.evaluate(() => [...document.querySelectorAll('[data-map-rail] button[data-tier="live"]')].every((b) => b.querySelector('img'))), { timeout: 15_000 })
			.toBe(true);
	}
	await expect.poll(async () => (await captures(page)).filter((c) => c.kept).length, { timeout: 30_000 }).toBeGreaterThan(6);
	// A fast jump back to the top: the tiles there are past the live cap of 3, and were captured on the way down.
	await scrollRail(page, 0);
	await railSettled(page);
	await expect.poll(() => page.locator(`${RAIL} button[data-tier="poster"] img`).count(), { message: 'no tile past the live cap showed a poster' }).toBeGreaterThan(2);
	// And no tile past the cap is a sketch: each was live at some stop of the walk, so each was captured.
	expect(
		await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-map-rail] button[data-tier="poster"]')].filter((b) => !b.querySelector('img')).map((b) => Number(b.dataset.unit))),
		'tiles past the live cap still showing a sketch after the walk',
	).toEqual([]);
	// Every poster on screen is a decoded picture, not a broken or empty image. Polled, not read once: a poster that has
	// just come on screen is still decoding (`complete` false), while a broken one never gets a width (#3045).
	await expect
		.poll(() => page.evaluate(() => [...document.querySelectorAll<HTMLImageElement>('[data-map-rail] button[data-tier="poster"] img')].every((i) => i.complete && i.naturalWidth > 0)))
		.toBe(true);
	const live = await page.locator(`${RAIL} button[data-tier="live"]`).count();
	expect(live).toBeLessThanOrEqual(3);

	// No capture started while the reader was scrolling: no scroll in the quiet window before any capture began.
	const scrolls = await page.evaluate(() => (window as unknown as { __scrolls: number[] }).__scrolls);
	const list = await captures(page);
	const mid = list.filter((c) => scrolls.some((t) => t > c.start - 250 && t <= c.start));
	expect(mid, 'a capture began within 250 ms of a scroll').toEqual([]);
	const ms = list.map((c) => c.ms).sort((a, b) => a - b);
	test.info().annotations.push({ type: 'capture', description: `${list.length} captures (${list.filter((c) => c.kept).length} kept); wall ms per capture (clone to JPEG, across awaits) median ${ms[Math.floor(ms.length / 2)]?.toFixed(1)}, max ${ms[ms.length - 1]?.toFixed(1)}; ${await page.locator(`${RAIL} button[data-tier="poster"] img`).count()} posters on screen after the jump` });
}
test('a long deck shows posters, not sketches, on the tiles past the live cap, and no capture starts mid-scroll', async ({ page }) => postersPastTheCap(page));
// Playwright's WebKit, not Safari on a device: it gives the capture's cost on WebKit's engine, and the device number is
// still owed (followups.d/2782-p3-veduta-poster-tile.md).
test('@webkit-tablet on WebKit, posters fill the tiles past the live cap', async ({ page }) => postersPastTheCap(page));

// ── THE RIGHT SLIDE ──────────────────────────────────────────────────────────────────────────────────────────────
// Each slide paints its own full-bleed background (`_backgroundColor`, a hue 9 degrees from its neighbor's), so a poster
// says which slide it is a picture of. Every seventh slide is a Mermaid diagram, which needs another frame document (the
// pool's shape key), so re-pointing a slot across it takes the full write path whose old document a capture must never
// read (audit §11q, slotShows). The walk mixes a slow pass, which captures, with fast jumps, which re-point slots while
// renders are in flight. Then every poster on the rail is sampled in the page: its color must be nearest to its own
// tile's slide out of all forty.
const hue = (i: number) => (i * 9) % 360;
const COLORED = Array.from({ length: 40 }, (_, i) =>
	i % 7 === 3
		? `<!-- @meta{background-color="hsl(${hue(i)} 70% 50%)"} -->\n\n# Slide ${i + 1}\n\n\`\`\`mermaid\nflowchart LR\n  A --> B\n\`\`\``
		: `<!-- @meta{background-color="hsl(${hue(i)} 70% 50%)"} -->\n\n# Slide ${i + 1}`,
).join('\n\n---\n\n');

/** For each poster on the rail: its tile, and which slide its pixels are nearest to (a patch at 85% across, 80% down). */
const posterSlides = (page: Page) =>
	page.evaluate(async () => {
		const hsl = (h: number, s: number, l: number) => {
			const k = (n: number) => (n + h / 30) % 12;
			const a = s * Math.min(l, 1 - l);
			const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
			return [f(0) * 255, f(8) * 255, f(4) * 255];
		};
		const palette = Array.from({ length: 40 }, (_, i) => hsl((i * 9) % 360, 0.7, 0.5));
		const out: Array<{ unit: number; nearest: number; distance: number }> = [];
		for (const img of document.querySelectorAll<HTMLImageElement>('[data-map-rail] button[data-unit] img')) {
			if (!img.complete || !img.naturalWidth) continue;
			const unit = Number(img.closest<HTMLElement>('button[data-unit]')?.dataset.unit);
			const c = document.createElement('canvas');
			c.width = img.naturalWidth;
			c.height = img.naturalHeight;
			const g = c.getContext('2d');
			if (!g) continue;
			g.drawImage(img, 0, 0);
			const x = Math.floor(c.width * 0.85);
			const y = Math.floor(c.height * 0.8);
			const d = g.getImageData(x - 2, y - 2, 5, 5).data;
			const px = [0, 1, 2].map((k) => {
				let t = 0;
				for (let p = k; p < d.length; p += 4) t += d[p];
				return t / (d.length / 4);
			});
			let nearest = -1;
			let distance = Infinity;
			palette.forEach((rgb, i) => {
				const e = Math.hypot(rgb[0] - px[0], rgb[1] - px[1], rgb[2] - px[2]);
				if (e < distance) {
					distance = e;
					nearest = i;
				}
			});
			out.push({ unit, nearest, distance: Math.round(distance) });
		}
		return out;
	});

async function postersShowTheirSlide(page: Page) {
	test.setTimeout(240_000);
	await open(page, COLORED);
	await focusFirst(page);
	const { view: height, full } = await railLength(page);
	const seen: Array<{ unit: number; nearest: number; distance: number }> = [];
	const sample = async () => {
		for (const p of await posterSlides(page)) seen.push(p);
	};
	// The slow pass: each stop waits until its live tiles have been captured.
	for (let y = 0; y < full; y += Math.round(height / 3)) {
		await scrollRail(page, y);
		await railSettled(page);
		await expect
			.poll(() => page.evaluate(() => [...document.querySelectorAll('[data-map-rail] button[data-tier="live"]')].every((b) => b.querySelector('img'))), { timeout: 20_000 })
			.toBe(true);
		await sample();
	}
	// The fast jumps: slots re-point while their renders are in flight, across the Mermaid slides' other frame shape.
	// Paced in animation frames in the page (about 6 and 27 frames, a flick and a pause), not by a wall-clock sleep:
	// this is how fast a reader scrolls, not a guess at when something has finished.
	await page.evaluate(async (h) => {
		const sc = document.querySelector<HTMLElement>('[data-map-rail] .overflow-y-scroll, [data-map-rail] .overflow-x-scroll');
		const across = !!sc?.classList.contains('overflow-x-scroll');
		const frames = (n: number) => new Promise<void>((r) => { const tick = (k: number) => (k <= 0 ? r() : requestAnimationFrame(() => tick(k - 1))); tick(n); });
		for (let n = 0; n < 24 && sc; n++) {
			const at = Math.round((((n * 7919) % 97) / 97) * h);
			if (across) sc.scrollLeft = at;
			else sc.scrollTop = at;
			await frames(n % 3 === 0 ? 27 : 6);
		}
	}, full);
	// Let the last renders and captures land, without a fixed sleep: until the capture count stops moving.
	let last = -1;
	await expect
		.poll(async () => {
			const now = (await captures(page)).length;
			const still = now === last;
			last = now;
			return still;
		}, { timeout: 30_000, intervals: [1500] })
		.toBe(true);
	for (const y of [0, full / 3, (2 * full) / 3, full]) {
		await scrollRail(page, Math.round(y));
		await railSettled(page);
		await expect.poll(() => page.locator(`${RAIL} button[data-unit] img`).count()).toBeGreaterThan(0);
		await sample();
	}
	expect(seen.length, 'no poster was sampled, so this test proved nothing').toBeGreaterThan(20);
	const wrong = seen.filter((p) => p.nearest !== p.unit);
	expect(wrong, 'a poster shows another slide').toEqual([]);
	const worst = Math.max(...seen.map((p) => p.distance));
	test.info().annotations.push({ type: 'right-slide', description: `${seen.length} posters sampled, ${wrong.length} wrong; worst color distance ${worst} (neighbors are about 40 apart)` });
}
test('every poster shows its own slide, through slow and fast scrolls across two frame shapes', async ({ page }) => postersShowTheirSlide(page));
test('@webkit-tablet on WebKit, every poster shows its own slide', async ({ page }) => postersShowTheirSlide(page));

// ── CHARTS LOOK LIKE THE SLIDE ───────────────────────────────────────────────────────────────────────────────────
// A chart draws its marks and labels inside one `<svg>`, styled by class from the deck's stylesheet. html-to-image
// clones an `<svg>` whole and copies no style onto its children, so every chart poster came out with black fills and
// oversized, overlapping labels while the slide itself was right (engineering/gotchas/export.md). The oracle is the
// slide as the Studio's live preview draws it, so it is palette-blind. Two checks per poster, each against the preview's
// picture of the same slide brought to the poster's size:
//   · CELLS: both averaged onto a coarse grid, where a black fill or an oversized label moves a cell and text antialiasing
//     at two sizes does not. Measured at 1440, 390 and in WebKit at the iPhone 15 Pro descriptor, at 4 workers: 0.015 to 0.048 of cells off
//     with the camera, the same on every repeat; html-to-image 0.080 (WebKit's line chart) to 0.173 in light. In dark a
//     black mark on a dark slide moves few cells (0.018 to 0.098), so the color check carries dark.
//   · COLOR, for the filled charts: the share of strongly colored pixels. html-to-image: none at all, in every mode; the
//     camera: 0.8 to 1.05 times the preview's. A line's strokes are thinner than a pixel at a tile's size, so its color
//     washes out in both pictures, and only the cells check, in light, holds the line chart.
// The three charts are the shipped Q3 Board Review's (studio/decks.ts), where it was seen.
const CHARTS = [
	'<!-- @meta{line} -->\n\n`Monthly revenue · $M`\n\n## Revenue has beaten plan every month since March.\n\n- Jan\n  - Plan `$3.2M`\n  - Actual `$3.1M`\n- Feb\n  - Plan `$3.2M`\n  - Actual `$3.2M`\n- Mar\n  - Plan `$3.2M`\n  - Actual `$3.3M`\n- Apr\n  - Plan `$3.3M`\n  - Actual `$3.4M`',
	'<!-- @meta{waterfall, class=zoom} -->\n\n`ARR bridge · Q2 to Q3`\n\n## Expansion added more ARR than new customers did.\n\n- Q2 close `$43.1M`\n- New customers `+$3.2M`\n- Expansion `+$3.6M`\n- Contraction `-$0.6M`\n- Churn `-$1.1M`\n- Q3 close `$48.2M`',
	'<!-- @meta{funnel} -->\n\n`Q3 trial cohort`\n\n## Activation is where trials leak.\n\n- Trials started `4,200`\n- Activated in 14 days `1,640`\n- Converted to paid `610`',
];
const CHART_TITLES = ['Revenue has beaten plan', 'Expansion added more ARR', 'Activation is where trials leak'];
const FILLED = [false, true, true];
const chartDeck = (mode: 'light' | 'dark') => `---\npalette: ardesia\ncolor-mode: ${mode}\n---\n\n${CHARTS.join('\n\n---\n\n')}`;
/** The cells grid and how far apart (summed over RGB) a cell may be; how colored a pixel must be (max minus min channel). */
const CHECK = { w: 24, h: 14, levels: 80, chroma: 30 };
/** The share of cells a poster may have off: midway between the camera's worst (0.048) and html-to-image's best in light
 *  (0.080, WebKit's line chart). */
const CELLS_OFF = 0.064;

type Likeness = { cells: number; color: number; previewColor: number };

/** How a tile's poster compares with the preview's picture of the same slide (see the note above). */
async function posterVersusPreview(page: Page, unit: number, titles = CHART_TITLES, names = ['line', 'waterfall', 'funnel']): Promise<Likeness> {
	const chart = names[unit];
	const slide = page.frameLocator(LIVE_PREVIEW).locator('.feybon > section').first();
	await page.locator(`${RAIL} button[data-unit="${unit}"]`).click();
	await expect(slide.locator('h2')).toContainText(titles[unit]);
	const shot = await slide.screenshot({ animations: 'disabled' });
	const got = await page.evaluate(
		async ({ b64, unit, check }) => {
			const img = document.querySelector<HTMLImageElement>(`[data-map-rail] button[data-unit="${unit}"] img`);
			if (!img) return null;
			const preview = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
			const pixels = (src: CanvasImageSource, w: number, h: number) => {
				const c = document.createElement('canvas');
				c.width = w;
				c.height = h;
				const g = c.getContext('2d') as CanvasRenderingContext2D;
				g.imageSmoothingQuality = 'high';
				g.drawImage(src, 0, 0, w, h);
				return g.getImageData(0, 0, w, h).data;
			};
			const p = pixels(img, check.w, check.h);
			const q = pixels(preview, check.w, check.h);
			let off = 0;
			for (let i = 0; i < p.length; i += 4) if (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]) > check.levels) off++;
			const colored = (d: Uint8ClampedArray) => {
				let n = 0;
				for (let i = 0; i < d.length; i += 4) if (Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) > check.chroma) n++;
				return n / (d.length / 4);
			};
			const w = img.naturalWidth;
			const h = img.naturalHeight;
			return { cells: off / (check.w * check.h), color: colored(pixels(img, w, h)), previewColor: colored(pixels(preview, w, h)) };
		},
		{ b64: shot.toString('base64'), unit, check: CHECK },
	);
	expect(got, `the ${chart} tile lost its poster before it was compared`).not.toBeNull();
	return got as Likeness;
}

async function chartPostersLookLikeTheSlide(page: Page, mode: 'light' | 'dark') {
	test.setTimeout(120_000);
	await page.addInitScript(() => window.localStorage.setItem('feybon-studio-map-slots', '3'));
	await gotoStudio(page);
	// A phone shows one pane at a time: the source to type the deck, then the preview the map sits under.
	const phone = (page.viewportSize()?.width ?? 1440) < 600;
	if (phone) await page.getByRole('button', { name: 'Markdown source' }).first().click();
	await setEditorContent(page, chartDeck(mode));
	if (phone) await page.getByRole('button', { name: 'Preview', exact: true }).first().click();
	await page.getByRole('button', { name: 'Slide map' }).click();
	// Every chart tile has a decoded poster. Three tiles and three slots: each was live, and was captured.
	await expect
		.poll(() => page.evaluate(() => [0, 1, 2].every((u) => { const i = document.querySelector<HTMLImageElement>(`[data-map-rail] button[data-unit="${u}"] img`); return !!i && i.complete && i.naturalWidth > 0; })), { timeout: 40_000 })
		.toBe(true);
	const got: Likeness[] = [];
	for (const unit of [0, 1, 2]) got.push(await posterVersusPreview(page, unit));
	const said = got.map((g, i) => `${['line', 'waterfall', 'funnel'][i]} cells ${g.cells.toFixed(3)} color ${g.color.toFixed(3)}/${g.previewColor.toFixed(3)}`).join('; ');
	test.info().annotations.push({ type: 'chart-posters', description: `${mode}: ${said}` });
	// Each check has its own line, so a failure says which chart and which check.
	const verdict = got.map((g, i) => ({ chart: ['line', 'waterfall', 'funnel'][i], cells: g.cells <= CELLS_OFF, color: !FILLED[i] || (g.previewColor > 0.01 && g.color >= 0.5 * g.previewColor) }));
	expect(verdict, `chart posters that do not look like their slide (${mode}: ${said})`).toEqual(verdict.map((v) => ({ chart: v.chart, cells: true, color: true })));
}
// @crosswidth: the desktop rail at 1440 and the phone strip at 390. On WebKit, Playwright's iPhone 15 Pro descriptor (an
// emulation, not a device), where it was reported; in light too, where the cells check holds the line chart.
test('@crosswidth chart posters look like their slide, in light', async ({ page }) => chartPostersLookLikeTheSlide(page, 'light'));
test('@crosswidth chart posters look like their slide, in dark', async ({ page }) => chartPostersLookLikeTheSlide(page, 'dark'));
test('@webkit-phone on WebKit, chart posters look like their slide, in light', async ({ page }) => chartPostersLookLikeTheSlide(page, 'light'));
test('@webkit-phone on WebKit, chart posters look like their slide, in dark', async ({ page }) => chartPostersLookLikeTheSlide(page, 'dark'));

// ── LAYOUT POSTERS KEEP THEIR PAPER ──────────────────────────────────────────────────────────────────────────────
// The Studio frame links the engine sheet as a `blob:`, and the camera used to rebuild it from Chrome's read-back of its
// rules. Chrome reads back a shorthand that holds a `var()` and is followed by one of its own longhands as empty longhands,
// so the slide's own background was lost: a content slide's poster came out black while the slide showed its paper. The
// chart posters above kept their color, which is why it shipped (engineering/gotchas/export.md). The camera now reads
// the blob's own text. The oracle is again the live preview, through the cells check: a black poster on a light paper
// moves nearly every cell. Three content slides of the layout gallery's theme, where it was seen.
const PROSE_TITLES = ['The window for differentiation is narrowing', 'Switching costs are rising in every segment', 'Release cycles have halved since 2024'];
const proseSlide = (title: string) =>
	`<!-- @meta{layout=content} -->\n\n\`Context · Competitive Dynamics\`\n\n## ${title}.\n\nThree converging forces have reduced the average durable advantage window from 36 months to under 14. Teams that cannot split signal from noise inside that window miss the timing.`;
const proseDeck = (mode: 'light' | 'dark') => `---\npalette: mustard\ncolor-mode: ${mode}\n---\n\n${PROSE_TITLES.map(proseSlide).join('\n\n---\n\n')}`;

async function layoutPostersKeepTheirPaper(page: Page, mode: 'light' | 'dark') {
	test.setTimeout(120_000);
	await page.addInitScript(() => window.localStorage.setItem('feybon-studio-map-slots', '3'));
	await gotoStudio(page);
	const phone = (page.viewportSize()?.width ?? 1440) < 600;
	if (phone) await page.getByRole('button', { name: 'Markdown source' }).first().click();
	await setEditorContent(page, proseDeck(mode));
	if (phone) await page.getByRole('button', { name: 'Preview', exact: true }).first().click();
	await page.getByRole('button', { name: 'Slide map' }).click();
	await expect
		.poll(() => page.evaluate(() => [0, 1, 2].every((u) => { const i = document.querySelector<HTMLImageElement>(`[data-map-rail] button[data-unit="${u}"] img`); return !!i && i.complete && i.naturalWidth > 0; })), { timeout: 40_000 })
		.toBe(true);
	const names = ['first', 'second', 'third'];
	const got: Likeness[] = [];
	for (const unit of [0, 1, 2]) got.push(await posterVersusPreview(page, unit, PROSE_TITLES, names));
	const said = got.map((g, i) => `${names[i]} cells ${g.cells.toFixed(3)}`).join('; ');
	test.info().annotations.push({ type: 'layout-posters', description: `${mode}: ${said}` });
	expect(got.map((g, i) => ({ slide: names[i], like: g.cells <= CELLS_OFF })), `layout posters that do not look like their slide (${mode}: ${said})`).toEqual(names.map((slide) => ({ slide, like: true })));
}
test('@crosswidth layout posters keep their slide\'s paper, in light', async ({ page }) => layoutPostersKeepTheirPaper(page, 'light'));
test('@webkit-phone on WebKit, layout posters keep their slide\'s paper, in light', async ({ page }) => layoutPostersKeepTheirPaper(page, 'light'));

// ── A POSTER SHOWS WHAT THE SLIDE SHOWS ─────────────────────────────────────────────────────────────────────────────
// The camera reads a picture through the Studio's reader, which takes same-origin, `blob:` and `data:` addresses only
// (export/studio-data-uri.js), and a slide showing a picture it cannot read gets no poster (pool-capture.ts
// `captureSlot`, `drawnBySlide`), since a poster drawn without that picture would be kept for good (StudioMap.tsx).
// Under the Studio's strict policy (#4042) no slide can show a web picture: the page's `img-src` refuses it, so the
// slide shows the blocked-picture placeholder until the author imports it into the Library ("Import them"). The camera
// reads exactly that, so the web-picture slide's poster matches its live tile, beside the same-origin library photo's
// (`sample:`) and the words-only slide's. A real local server stands in for the web host, as in web-images.spec.ts.
const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

async function posterShowsWhatTheSlideShows(page: Page) {
	test.setTimeout(120_000);
	const http = await import('node:http');
	let hits = 0;
	const server = http.createServer((_req, res) => {
		hits++;
		res.writeHead(200, { 'Content-Type': 'image/png', 'Access-Control-Allow-Origin': '*' });
		res.end(PNG_1X1);
	});
	await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
	const { port } = server.address() as { port: number };
	const origin = `http://127.0.0.1:${port}`;
	const deck = [
		`# A photo from the web\n\n![team photo](${origin}/team.png)`,
		'# A library photo\n\n![A figure by a lake under a low sun](sample:photo-wide.svg)',
		'# Words only\n\nNo picture here.',
	].join('\n\n---\n\n');
	try {
		await page.addInitScript(() => window.localStorage.setItem('feybon-studio-map-slots', '3'));
		await gotoStudio(page);
		const phone = (page.viewportSize()?.width ?? 1440) < 600;
		if (phone) await page.getByRole('button', { name: 'Markdown source' }).first().click();
		await setEditorContent(page, deck);
		if (phone) await page.getByRole('button', { name: 'Preview', exact: true }).first().click();
		// The web picture stays blocked (the policy refuses it until it is imported), so the slide shows the placeholder.
		const notice = page.locator('[data-slot="web-images"]');
		await expect(notice).toHaveAttribute('data-state', 'blocked', { timeout: 30_000 });
		await page.getByRole('button', { name: 'Slide map' }).click();
		await expect(page.locator(`${RAIL} button[data-unit]`).first()).toBeVisible({ timeout: 40_000 });
		// Every slide the camera reads gets its poster, the blocked web picture's included: the camera reads the placeholder
		// the slide shows, so the poster matches the live tile.
		await expect
			.poll(() => page.evaluate(() => [0, 1, 2].every((u) => { const i = document.querySelector<HTMLImageElement>(`[data-map-rail] button[data-unit="${u}"] img`); return !!i && i.complete && i.naturalWidth > 0; })), { timeout: 40_000 })
			.toBe(true);
		await expect.poll(() => captures(page).then((c) => c.length), { timeout: 20_000 }).toBeGreaterThanOrEqual(3);
		// The page never asked the web host for the picture: the policy refused it before the network.
		expect(hits, 'the web host was never asked for the picture').toBe(0);
	} finally {
		server.close();
	}
}
test('a slide with a blocked web picture gets the poster of what it shows, and the web host is never asked', async ({ page }) => posterShowsWhatTheSlideShows(page));
test('@webkit-phone on WebKit, a slide with a blocked web picture gets the poster of what it shows', async ({ page }) => posterShowsWhatTheSlideShows(page));

// ── A SLOW TILE STILL ENDS IN A POSTER ──────────────────────────────────────────────────────────────────────────────
// A tile's poster is a capture of its live frame, so it has to wait for the frame's document, and for its diagram. The pool
// used to ask 8 times, 250 ms apart, and then never again: a tile whose document took over about 3 s showed its slide and
// never got a poster, and one captured between its document and its diagram kept a poster with a hole in it.
// A tile is made slow by a script in its document's head that a real server holds (on `localhost`: the Studio's policy
// refuses `127.0.0.1`), so the document is truly still loading.
type Holder = { held: () => number; release: () => void; hold: (which: 'all' | number) => Promise<void>; close: () => void };
async function tileHolder(page: Page): Promise<Holder> {
	const http = await import('node:http');
	let open = false;
	const waiting: Array<() => void> = [];
	const server = http.createServer((_req, res) => {
		const answer = () => {
			res.writeHead(200, { 'Content-Type': 'text/javascript', 'Access-Control-Allow-Origin': '*', 'Cross-Origin-Resource-Policy': 'cross-origin' });
			res.end('');
		};
		if (open) answer();
		else waiting.push(answer);
	});
	await new Promise<void>((r) => server.listen(0, 'localhost', () => r()));
	const { port } = server.address() as { port: number };
	await page.addInitScript((src) => {
		const w = window as unknown as { __hold: 'all' | number | null; __heldFrame: HTMLIFrameElement | null };
		w.__hold = null;
		w.__heldFrame = null;
		// Its own address per frame: WebKit fetches one shared address once, for all of them.
		let n = 0;
		const own = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'srcdoc') as PropertyDescriptor;
		Object.defineProperty(HTMLIFrameElement.prototype, 'srcdoc', {
			...own,
			set(this: HTMLIFrameElement, doc: string) {
				const slow = w.__hold !== null && (w.__hold === 'all' || w.__hold === n);
				if (w.__hold !== null) n++;
				if (slow) w.__heldFrame = this;
				own.set?.call(this, slow ? String(doc).replace('<head>', `<head><script src="${src}?${n}"></script>`) : doc);
			},
		});
	}, `http://localhost:${port}/held.js`);
	const release = () => {
		open = true;
		for (const answer of waiting.splice(0)) answer();
	};
	return {
		held: () => waiting.length,
		release,
		hold: (which) => page.evaluate((which) => { (window as unknown as { __hold: 'all' | number }).__hold = which; }, which),
		close: () => {
			release();
			server.close();
		},
	};
}
const tilesWithoutPoster = (page: Page, units: number[]) =>
	page.evaluate((units) => units.filter((u) => { const i = document.querySelector<HTMLImageElement>(`[data-map-rail] button[data-unit="${u}"] img`); return !(i?.complete && i.naturalWidth > 0); }), units);

// Held for longer than the 8 asks lasted, on the page's clock. No poster can exist meanwhile; every tile has one after.
const HELD_MS = 5_000;
async function slowLoadStillGetsAPoster(page: Page) {
	test.setTimeout(120_000);
	const tiles = await tileHolder(page);
	try {
		await page.addInitScript(() => window.localStorage.setItem('feybon-studio-map-slots', '3'));
		await gotoStudio(page);
		await setEditorContent(page, ['# One', '# Two', '# Three'].join('\n\n---\n\n'));
		await tiles.hold('all');
		await page.getByRole('button', { name: 'Slide map' }).click();
		await expect.poll(tiles.held, { message: 'the three tiles never asked for the held script', timeout: 40_000 }).toBeGreaterThanOrEqual(3);
		await pastWindow(page, HELD_MS);
		expect(await page.locator(`${RAIL} button[data-unit] img`).count(), 'a poster was taken of a tile that was still loading').toBe(0);
		tiles.release();
		await expect.poll(() => tilesWithoutPoster(page, [0, 1, 2]), { message: 'tiles with no poster after their slow load ended', timeout: 20_000 }).toEqual([]);
	} finally {
		tiles.close();
	}
}
test('a tile whose load is slow still gets its poster', async ({ page }) => slowLoadStillGetsAPoster(page));
test('@webkit-tablet on WebKit, a tile whose load is slow still gets its poster', async ({ page }) => slowLoadStillGetsAPoster(page));

// The reader scrolls away from a tile whose frame is still loading and back, and the tile lands on another frame, which is
// ready: its poster comes from that one, while the first frame is still held.
async function slowFrameDoesNotBlockTheTile(page: Page) {
	test.setTimeout(120_000);
	const tiles = await tileHolder(page);
	// The engine gives a held load up after 30 s (`DOC_LOAD_WAIT_MS`), and the still would come from that. Here it never does.
	await page.addInitScript(() => {
		const set = window.setTimeout.bind(window) as (f: TimerHandler, ms?: number, ...rest: unknown[]) => number;
		window.setTimeout = ((f: TimerHandler, ms?: number, ...rest: unknown[]) => set(ms === 30_000 ? () => {} : f, ms, ...rest)) as typeof window.setTimeout;
	});
	try {
		await open(page, Array.from({ length: 24 }, (_, i) => `# Slide ${i + 1}\n\nBody ${i + 1}.`).join('\n\n---\n\n'), () => tiles.hold(1));
		await expect.poll(tiles.held, { message: 'no tile asked for the held script', timeout: 40_000 }).toBe(1);
		/** The tile the held frame stands over now, or -1. */
		const under = () =>
			page.evaluate(() => {
				const box = (window as unknown as { __heldFrame: HTMLElement }).__heldFrame.closest('[data-slide-frame]')?.getBoundingClientRect();
				if (!box || box.width === 0) return -1;
				const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
				const tile = [...document.querySelectorAll<HTMLElement>('[data-map-rail] button[data-unit]')].find((b) => { const r = b.getBoundingClientRect(); return x > r.left && x < r.right && y > r.top && y < r.bottom; });
				return tile ? Number(tile.dataset.unit) : -1;
			});
		await expect.poll(under).toBeGreaterThanOrEqual(0);
		const held = Date.now();
		await railSettled(page);
		const slow = await under();
		expect(slow, 'the held frame stands over no tile').toBeGreaterThanOrEqual(0);
		// The tile must have had its turn to ask for a picture. The map has three frames, so it has when the other two tiles have
		// theirs. Leaving sooner tests nothing.
		await expect.poll(() => page.locator(`${RAIL} button[data-unit] img`).count(), { message: 'the two tiles beside the held one never got a poster', timeout: 20_000 }).toBeGreaterThanOrEqual(2);
		await pastWindow(page, 500);
		const { full } = await railLength(page);
		// Away and back. Which frame the pool puts on the tile is its own choice, and it can be the held one again, then or a
		// moment later, several times running: only that earns another round. With another frame there, the still is due at
		// once.
		let state = 'back';
		while (state === 'back' && Date.now() - held < 40_000) {
			await scrollRail(page, 0);
			await railSettled(page);
			await expect.poll(under, { message: 'the held frame never left its tile', timeout: 15_000 }).not.toBe(slow);
			await pastWindow(page, 500);
			await scrollRail(page, full);
			await railSettled(page);
			await pastWindow(page, 500);
			const look = async () => ((await under()) === slow ? 'back' : (await tilesWithoutPoster(page, [slow])).length ? 'no still' : 'still');
			await expect.poll(async () => { state = await look(); return state; }, { message: 'the tile waits on a frame it left', timeout: 15_000 }).not.toBe('no still');
		}
		expect(state, 'the held frame kept coming back to the slow tile').toBe('still');
		expect(tiles.held(), 'the first frame was released, so this proved nothing').toBe(1);
	} finally {
		tiles.close();
	}
}
test('a tile that left a slow frame gets its poster from the next one', async ({ page }) => slowFrameDoesNotBlockTheTile(page));
test('@webkit-tablet on WebKit, a tile that left a slow frame gets its poster from the next one', async ({ page }) => slowFrameDoesNotBlockTheTile(page));

/** Per poster, the pixels unlike the slide's own paper in its lower part, under the title, where the drawing is. */
const posterInk = (page: Page) =>
	page.evaluate(() =>
		[...document.querySelectorAll<HTMLImageElement>('[data-map-rail] button[data-unit] img')].map((i) => {
			const c = document.createElement('canvas');
			c.width = i.naturalWidth;
			c.height = i.naturalHeight;
			const g = c.getContext('2d') as CanvasRenderingContext2D;
			g.drawImage(i, 0, 0);
			const top = Math.round(c.height * 0.4);
			const d = g.getImageData(Math.round(c.width * 0.1), top, Math.round(c.width * 0.8), Math.round(c.height * 0.45)).data;
			let n = 0;
			for (let p = 0; p < d.length; p += 4) if (Math.abs(d[p] - d[0]) + Math.abs(d[p + 1] - d[1]) + Math.abs(d[p + 2] - d[2]) > 60) n++;
			return n;
		}),
	);

// The frame that draws the diagrams (`/frames/mermaid/`, lib/preview-draw-host.ts) is held, so each slide is loaded and undrawn.
async function posterWaitsForTheDiagram(page: Page) {
	test.setTimeout(120_000);
	await page.addInitScript(() => window.localStorage.setItem('feybon-studio-map-slots', '3'));
	let draw = () => {};
	const gate = new Promise<void>((go) => { draw = go; });
	let asked = 0;
	await page.route(/\/frames\/mermaid\//, async (route) => {
		asked++;
		await gate;
		await route.continue();
	});
	await gotoStudio(page);
	await setEditorContent(page, ['Alpha', 'Beta', 'Gamma'].map((k) => `# ${k}\n\n\`\`\`mermaid\nflowchart LR\n  A[${k} start] --> B[Middle] --> C[End]\n\`\`\``).join('\n\n---\n\n'));
	await page.getByRole('button', { name: 'Slide map' }).click();
	await expect.poll(() => asked, { message: 'no diagram asked to be drawn', timeout: 40_000 }).toBeGreaterThan(0);
	// Each of the map's three frames has loaded, and holds a diagram that is not drawn.
	await expect
		.poll(() => page.evaluate((rail) => [...document.querySelectorAll<HTMLIFrameElement>(`${rail} [data-slide-frame] iframe`)].filter((f) => f.contentDocument?.querySelector('[data-feybon-hydrate]:is([data-feybon-settle="pending"], [data-feybon-settle="hydrating"])')).length, RAIL), { message: 'the three tiles never loaded with their diagram undrawn', timeout: 40_000 })
		.toBe(3);
	await pastWindow(page, HELD_MS);
	expect(await page.locator(`${RAIL} button[data-unit] img`).count(), 'a poster was taken of a slide whose diagram was not drawn').toBe(0);
	draw();
	await expect.poll(() => tilesWithoutPoster(page, [0, 1, 2]), { message: 'tiles with no poster after their diagram was drawn', timeout: 20_000 }).toEqual([]);
	const ink = await posterInk(page);
	test.info().annotations.push({ type: 'diagram-ink', description: `pixels unlike the paper, per poster: ${ink.join(', ')}` });
	expect(ink.filter((n) => n < 50), `posters with no diagram (${ink.join(', ')})`).toEqual([]);
}
test('a poster waits for the slide\'s diagram', async ({ page }) => posterWaitsForTheDiagram(page));
test('@webkit-tablet on WebKit, a poster waits for the slide\'s diagram', async ({ page }) => posterWaitsForTheDiagram(page));

// A native flowchart is laid out in the frame by a script at the end of its document (`feybon-dagre`). The slide's markup is
// there before it, as a row of loose boxes, and the engine calls the slide loaded then.
async function posterWaitsForTheLayout(page: Page) {
	test.setTimeout(120_000);
	await page.addInitScript(() => window.localStorage.setItem('feybon-studio-map-slots', '3'));
	let lay = () => {};
	const gate = new Promise<void>((go) => { lay = go; });
	let asked = 0;
	await page.route(/\/feybon-dagre[^/]*\.js/, async (route) => {
		asked++;
		await gate;
		await route.continue();
	});
	await gotoStudio(page);
	await setEditorContent(page, ['Alpha', 'Beta', 'Gamma'].map((k) => `<!-- @meta{layout=flowchart} -->\n\n## ${k} reaches a human.\n\n- Alert => Triage\n- Triage -real-> Page on-call\n- Triage -noise-> Close\n- Page on-call -> Close`).join('\n\n---\n\n'));
	await page.getByRole('button', { name: 'Slide map' }).click();
	await expect.poll(() => asked, { message: 'no slide asked for the layout script', timeout: 40_000 }).toBeGreaterThan(0);
	const charts = (sel: string) => page.evaluate(([rail, sel]) => [...document.querySelectorAll<HTMLIFrameElement>(`${rail} [data-slide-frame] iframe`)].filter((f) => f.contentDocument?.querySelector(sel)).length, [RAIL, sel]);
	await expect.poll(() => charts('[data-fc-model]:not([data-fc-drawn])'), { message: 'the three tiles never showed an undrawn chart', timeout: 40_000 }).toBe(3);
	await pastWindow(page, HELD_MS);
	expect(await page.locator(`${RAIL} button[data-unit] img`).count(), 'a poster was taken of a chart before its layout').toBe(0);
	lay();
	await expect.poll(() => tilesWithoutPoster(page, [0, 1, 2]), { message: 'tiles with no poster after their chart was drawn', timeout: 20_000 }).toEqual([]);
	expect(await charts('[data-fc-drawn]')).toBe(3);
}
test('a poster waits for a flowchart\'s layout', async ({ page }) => posterWaitsForTheLayout(page));
test('@webkit-tablet on WebKit, a poster waits for a flowchart\'s layout', async ({ page }) => posterWaitsForTheLayout(page));
