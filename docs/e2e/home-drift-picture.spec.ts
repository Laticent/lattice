import { expect, type Page, test } from '@playwright/test';

// THE DRIFT PICTURE SHOWS EVERY SMALL SLIDE WHOLE, AT EVERY WIDTH (#4224, from #3771).
//
// The home page's 9:40 PM scene draws eight small slides in CSS: four made on blank canvases, then the
// same four made in Feybon (sections.tsx DriftDemo, landing.css "The drift picture"). The grid makes a
// slide anywhere from 107px wide (four across beside the copy, at 1024px) to 223px (four across at 1023px).
// The drawing was in fixed pixels, so on a small slide a two-line title used up the box. Measured on main
// on 2026-12-28: at 1280px and wider three or four of the eight (it depends on the browser) lost their
// chart or cut their list, and at 1024px all eight did. One of them was a slide in the row that says
// "they already match".
//
// The drawing now scales with its slide, and a list drops a row that does not fit instead of cutting it.
// This spec holds both at eight widths, either side of the two breakpoints (640 and 1024):
//   1. the title sits inside the slide;
//   2. a chart slide shows its four bars inside the slide: the tallest is at least 15% of the slide's
//      height and the shortest at least 5%;
//   3. a list slide shows at least two whole rows, and no row is cut by an edge;
//   4. the logo and the page number sit inside the slide, and no title, bar or list row touches them.
// It waits for the fonts and, after each resize, for the window to report the new width. The picture is
// static HTML, so that is all there is to wait for.
//
// TWO STATES OF THE TITLES. Which font draws a title, and so whether it takes one line or two, is not
// the page's to choose: the web fonts are `font-display: optional` (fonts.css), so a slow first visit
// keeps the fallback face, and each browser hints text its own way. The first test measures the page as
// served. The second pins the worst case so no run depends on that race: the web fonts never load, and
// every one-line title is squeezed onto two lines.
//
// THREE ENGINES. The fix leans on container units, percentage padding and a wrapping flex column, and
// each engine lays those out itself. `@gecko` adds Firefox to the desktop Chromium run; the WebKit
// tests are separate because a `@webkit-*` title runs only in WebKit (playwright.config.ts). The
// iPhone profile keeps its own screen: it is a phone, so it measures once, at the width it loads at.

const WIDTHS = [390, 640, 820, 1023, 1024, 1280, 1440, 1920];

type Mini = {
	title: string;
	lines: number;
	height: number;
	titleInside: boolean;
	/** Bar heights in px, shortest first; empty on a list slide. */
	bars: number[];
	barsInside: boolean;
	/** List rows that show whole, and rows an edge cuts; both 0 on a chart slide. */
	wholeRows: number;
	cutRows: number;
	/** The logo and the page number, where the slide has them: inside the slide? */
	marksInside: boolean;
	/** Each place where a title line, a bar or a shown list row touches the logo or the page number. */
	touches: string[];
	kind: 'chart' | 'list';
};

/** Squeeze every title that sits on one line onto two, the way a wider font would. */
const squeezeTitles = (page: Page) =>
	page.evaluate(() => {
		for (const title of document.querySelectorAll<HTMLElement>('.drift-title')) {
			title.style.maxWidth = '';
			const oneLine = title.getBoundingClientRect().height < parseFloat(getComputedStyle(title).lineHeight) * 1.5;
			if (!oneLine) continue;
			// The title's own text, laid on one line. Four fifths of that cannot hold it, so it wraps.
			title.style.whiteSpace = 'nowrap';
			const text = document.createRange();
			text.selectNodeContents(title);
			const natural = text.getBoundingClientRect().width;
			title.style.whiteSpace = '';
			const style = getComputedStyle(title);
			title.style.maxWidth = `${natural * 0.8 + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)}px`;
		}
	});

const measure = (page: Page): Promise<Mini[]> =>
	page.evaluate(() => {
		const SLACK = 0.5; // sub-pixel rounding, never a visible cut
		type Box = { top: number; right: number; bottom: number; left: number };
		const within = (r: Box, b: Box) =>
			r.top >= b.top - SLACK && r.bottom <= b.bottom + SLACK && r.left >= b.left - SLACK && r.right <= b.right + SLACK;
		const overlaps = (r: Box, b: Box) =>
			Math.min(r.right, b.right) - Math.max(r.left, b.left) > SLACK && Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top) > SLACK;
		return [...document.querySelectorAll<HTMLElement>('.drift-mini')].map((li) => {
			// What the slide shows: its padding box (it clips at `overflow: hidden`).
			const outer = li.getBoundingClientRect();
			const slide: Box = {
				top: outer.top + li.clientTop,
				left: outer.left + li.clientLeft,
				bottom: outer.top + li.clientTop + li.clientHeight,
				right: outer.left + li.clientLeft + li.clientWidth,
			};
			const title = li.querySelector<HTMLElement>('.drift-title');
			const chart = li.querySelector<HTMLElement>('.drift-chart');
			const list = li.querySelector<HTMLElement>('.drift-list');
			const bars = [...(chart?.querySelectorAll<HTMLElement>('.drift-col') ?? [])].map((b) => b.getBoundingClientRect());
			// A list that clips its own overflow narrows what shows to its box.
			let shown = slide;
			if (list && getComputedStyle(list).overflowY !== 'visible') {
				const l = list.getBoundingClientRect();
				shown = { top: Math.max(slide.top, l.top), left: Math.max(slide.left, l.left), bottom: Math.min(slide.bottom, l.bottom), right: Math.min(slide.right, l.right) };
			}
			const rows = [...(list?.querySelectorAll<HTMLElement>('.drift-item') ?? [])]
				.map((el) => ({ el, box: el.getBoundingClientRect() }))
				.filter((r) => r.box.width > 0 && r.box.height > 0);
			const titleBox = title?.getBoundingClientRect();
			// The ink a reader sees: each line of the title's text, each bar, and the dot and line of each row
			// that shows. A row's own box is as wide as the list, so its marks are measured, not the row.
			const textLines = (el: Element): Box[] => {
				const text = document.createRange();
				text.selectNodeContents(el);
				return [...text.getClientRects()];
			};
			const ink: { what: string; box: Box }[] = [
				...(title ? textLines(title).map((box) => ({ what: 'the title', box })) : []),
				...bars.map((box) => ({ what: 'a bar', box })),
				...rows
					.filter((r) => within(r.box, shown))
					.flatMap((r) => [...r.el.querySelectorAll('.drift-dot, .drift-line')].map((mark) => ({ what: 'a list row', box: mark.getBoundingClientRect() as Box }))),
			];
			const touches: string[] = [];
			let marksInside = true;
			// The logo is a square turned 45 degrees, so its ink is a diamond: half its bounding box's width
			// from its center, measured along x plus along y. A box touches it when its nearest point is closer.
			const logo = li.querySelector<HTMLElement>('.drift-logo');
			if (logo) {
				const b = logo.getBoundingClientRect();
				marksInside &&= within(b, slide);
				const cx = (b.left + b.right) / 2;
				const cy = (b.top + b.bottom) / 2;
				for (const { what, box } of ink) {
					const nearX = Math.min(Math.max(cx, box.left), box.right);
					const nearY = Math.min(Math.max(cy, box.top), box.bottom);
					if (Math.abs(nearX - cx) + Math.abs(nearY - cy) < b.width / 2 - SLACK) touches.push(`${what} touches the logo`);
				}
			}
			const pageNumber = li.querySelector<HTMLElement>('.drift-page');
			if (pageNumber) {
				const b = textLines(pageNumber)[0] ?? pageNumber.getBoundingClientRect();
				marksInside &&= within(b, slide);
				for (const { what, box } of ink) if (overlaps(box, b)) touches.push(`${what} touches the page number`);
			}
			return {
				title: title?.textContent ?? '',
				lines: title && titleBox ? Math.round(titleBox.height / parseFloat(getComputedStyle(title).lineHeight)) : 0,
				height: outer.height,
				titleInside: !!titleBox && within(titleBox, slide),
				bars: bars.map((b) => b.height).sort((a, b) => a - b),
				barsInside: bars.every((b) => within(b, slide)),
				wholeRows: rows.filter((r) => within(r.box, shown)).length,
				cutRows: rows.filter((r) => overlaps(r.box, shown) && !within(r.box, shown)).length,
				marksInside,
				touches,
				kind: chart ? 'chart' : 'list',
			};
		});
	});

async function everySlideIsWhole(page: Page, state: 'as served' | 'worst case', widths: number[] | 'the device') {
	if (state === 'worst case') await page.route(/\.woff2?(\?.*)?$/, (route) => route.abort());
	await page.goto('/');
	await page.evaluate(async () => {
		await document.fonts.ready;
	});
	for (const width of widths === 'the device' ? [page.viewportSize()?.width ?? 0] : widths) {
		if (widths !== 'the device') {
			await page.setViewportSize({ width, height: 900 });
			// The signal that the resize landed: the window reports the new width (HARD RULE #32).
			await expect.poll(() => page.evaluate(() => window.innerWidth), { message: `${width}px: the window took the new width` }).toBe(width);
		}
		if (state === 'worst case') await squeezeTitles(page);
		const minis = await measure(page);
		expect(minis.length, `${width}px: the picture has eight small slides`).toBe(8);
		for (const [i, m] of minis.entries()) {
			const at = `${width}px, slide ${i + 1} "${m.title}"`;
			// The worst case is only a worst case if the squeeze took: every title on two lines.
			if (state === 'worst case') expect.soft(m.lines, `${at}: the title takes two lines`).toBe(2);
			expect.soft(m.titleInside, `${at}: the title sits inside the slide`).toBe(true);
			expect.soft(m.marksInside, `${at}: the logo and the page number sit inside the slide`).toBe(true);
			expect.soft(m.touches, `${at}: nothing touches the logo or the page number`).toEqual([]);
			if (m.kind === 'chart') {
				expect.soft(m.bars.length, `${at}: four bars`).toBe(4);
				expect.soft(m.barsInside, `${at}: every bar sits inside the slide`).toBe(true);
				expect.soft(m.bars.at(-1) ?? 0, `${at}: the tallest bar is at least 15% of the slide's height`).toBeGreaterThanOrEqual(m.height * 0.15);
				expect.soft(m.bars[0] ?? 0, `${at}: the shortest bar is at least 5% of the slide's height`).toBeGreaterThanOrEqual(m.height * 0.05);
			} else {
				expect.soft(m.wholeRows, `${at}: at least two whole list rows`).toBeGreaterThanOrEqual(2);
				expect.soft(m.cutRows, `${at}: no list row is cut by an edge`).toBe(0);
			}
		}
	}
}

const RUNS = [
	{ tag: '@gecko', where: 'at eight widths', widths: WIDTHS },
	{ tag: '@webkit-tablet', where: 'at eight widths in WebKit', widths: WIDTHS },
	{ tag: '@webkit-phone', where: 'on an iPhone-size WebKit', widths: 'the device' },
] as const;

for (const { tag, where, widths } of RUNS) {
	test(`every small slide of the drift picture is whole ${where} ${tag}`, async ({ page }) => {
		await everySlideIsWhole(page, 'as served', widths === 'the device' ? widths : [...widths]);
	});

	test(`the drift picture holds with no web fonts and every title on two lines, ${where} ${tag}`, async ({ page }) => {
		await everySlideIsWhole(page, 'worst case', widths === 'the device' ? widths : [...widths]);
	});
}
