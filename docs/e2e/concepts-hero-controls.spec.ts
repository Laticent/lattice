import { type Browser, expect, type Page, test } from '@playwright/test';

// The two 3D graphs on /model/concepts/ (components/model/ConceptWalkthrough.astro, the scroll-driven hero, and
// components/model/ConceptGraph.astro, the explorable graph below it). An iPhone walk-through found four defects:
//   1. The hero's sticky stage pinned at top: 0, under Starlight's header and mobile "On this page" bar, so the
//      graph's top row of nodes sat under that chrome on a phone.
//   2. The hero's Explode slider switched to a manual mode that ignored scrolling, so after one nudge the graph
//      never came back: scrolling up did nothing.
//   3. Both stages set touch-action: none, so a finger on either one could not scroll the page. With pan-y, the
//      moves sent before the browser takes the scroll (pointercancel) must not tilt the graph either.
//   (and sideways, on a short screen, the pinned stage spilled the graph over its own caption)
//   4. The graphs' auto-orbit turned the node cards past 90 degrees, and a reader saw their backs, mirrored. The
//      cards now turn to face the reader, about their graph point, so they stay on their edges' ends.
//   5. The hero's first paint showed the slide for ~100 ms: the markup drew Act 2 and the script swapped in the graph.
//      The server now draws the graph's opening pose and the CSS hides the slide, so the page opens on Act 1.

/** How far the hero's pinned stage top sits below the bottom of the site chrome (negative: under it). */
function heroClearOfChrome(page: Page): Promise<number> {
	return page.evaluate(() => {
		const bars = [...document.querySelectorAll('header.header, mobile-starlight-toc nav')];
		if (!bars.length) throw new Error('no site chrome found: the selectors drifted');
		const chrome = Math.max(...bars.map((el) => el.getBoundingClientRect().bottom));
		return document.querySelector('[data-cw] [data-stage]')!.getBoundingClientRect().top - chrome;
	});
}

/** Node labels whose on-screen x axis is flipped (the card shows its back), in the given graph. */
function mirroredLabels(page: Page, graph: string, node: string): Promise<string[]> {
	return page.evaluate(
		([graph, node]) => {
			const g = new DOMMatrix(getComputedStyle(document.querySelector(graph)!).transform);
			return [...document.querySelectorAll<HTMLElement>(node)]
				.filter((n) => g.multiply(new DOMMatrix(getComputedStyle(n).transform)).m11 <= 0)
				.map((n) => n.querySelector('b')!.textContent!);
		},
		[graph, node],
	);
}

/**
 * Node cards whose on-screen center is off their graph point by more than 6px, in the given graph. The point is a
 * zero-size probe placed at the card's translate3d, in the same 3D layer, so the edges, which run from point to point,
 * end under the card. A card that turns about its own center (instead of its graph point) swings 18-39px off its
 * edges; ConceptGraph's 12px lift toward the viewer (it keeps the cards in front of the edge layer in Gecko's hit
 * test) adds about 2.5px of parallax, so 6px sits between the two.
 */
function offTheirPoint(page: Page, graph: string, node: string): Promise<string[]> {
	return page.evaluate(
		([graph, node]) => {
			const layer = document.querySelector(graph)!;
			const out: string[] = [];
			for (const n of document.querySelectorAll<HTMLElement>(node)) {
				const t = /translate3d\(([^)]*)\)/.exec(n.style.transform)![1];
				const probe = document.createElement('i');
				probe.style.cssText = `position:absolute;top:0;left:0;width:0;height:0;transform:translate3d(${t})`;
				layer.appendChild(probe);
				const p = probe.getBoundingClientRect();
				const c = n.getBoundingClientRect();
				probe.remove();
				const off = Math.hypot(c.left + c.width / 2 - p.left, c.top + c.height / 2 - p.top);
				if (off > 6) out.push(`${n.querySelector('b')!.textContent} ${off.toFixed(1)}px`);
			}
			return out;
		},
		[graph, node],
	);
}

test('@crosswidth the walkthrough hero pins below the site chrome', async ({ page }) => {
	await page.goto('/model/concepts/');
	await expect(page.locator('[data-cw] .cw-gnode')).toHaveCount(8);
	// Scroll into the pinned run (the stage is sticky for most of the hero's height).
	await page.evaluate(() => {
		const cw = document.querySelector('[data-cw]') as HTMLElement;
		scrollTo(0, cw.getBoundingClientRect().top + scrollY + 200);
	});
	await expect.poll(() => heroClearOfChrome(page)).toBeGreaterThanOrEqual(0);
});

test('@crosswidth scrolling after the Explode slider brings the walkthrough graph back', async ({ page }) => {
	await page.goto('/model/concepts/');
	const cw = page.locator('[data-cw]');
	await expect(cw.locator('.cw-gnode')).toHaveCount(8);
	const graphOpacity = () => cw.locator('[data-gscene]').evaluate((el) => Number(getComputedStyle(el).opacity));
	await expect.poll(graphOpacity).toBe(1);
	// The slider takes over: the slide shows, the graph hides.
	await cw.locator('[data-slider]').fill('20');
	await expect.poll(graphOpacity).toBe(0);
	await expect(cw.locator('[data-cap]')).toContainText('The slide');
	// Any scroll hands control back to the page; back at the top, the graph returns.
	await page.mouse.wheel(0, 120);
	await page.evaluate(() => scrollTo(0, 0));
	await expect.poll(graphOpacity).toBe(1);
	await expect(cw.locator('[data-cap]')).toContainText('the concept map');
});

test.describe('on a touch screen', () => {
	test.use({ hasTouch: true });

	test('@crosswidth a vertical swipe on either graph scrolls the page and leaves the graph level', async ({ page, context }) => {
		await page.goto('/model/concepts/');
		await expect(page.locator('[data-cw] .cw-gnode')).toHaveCount(8);
		const cdp = await context.newCDPSession(page);
		const swipe = async (x: number, y0: number, y1: number) => {
			await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0 }] });
			for (let i = 1; i <= 10; i++) {
				await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y0 + ((y1 - y0) * i) / 10 }] });
			}
			await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
		};
		const tilt = (graph: string) =>
			page.evaluate((g) => /rotateX\(([-\d.]+)deg\)/.exec(document.querySelector<HTMLElement>(g)!.style.transform)![1], graph);
		for (const [stage, graph] of [
			['[data-cw] [data-stage]', '[data-cw] [data-graph]'],
			['.cg-stage', '.cg-graph[data-graph]'],
		]) {
			// The hero's stage is sticky: park inside its pinned run; the explorable graph: center it.
			await page.locator(stage).evaluate((el) => el.scrollIntoView({ block: 'center' }));
			const box = (await page.locator(stage).boundingBox())!;
			const level = await tilt(graph);
			const y = await page.evaluate(() => scrollY);
			// Three upward swipes of 160px, starting on the drawing.
			for (let i = 0; i < 3; i++) await swipe(box.x + box.width / 2, box.y + box.height / 2 + 80, box.y + box.height / 2 - 80);
			await expect.poll(() => page.evaluate(() => scrollY), { message: `${stage}: the page scrolled` }).toBeGreaterThan(y + 100);
			await expect.poll(() => tilt(graph), { message: `${stage}: the graph kept its tilt` }).toBe(level);
		}
	});
});

// A scroll is reported up to a frame after the page moved. The late report of a scroll the reader made BEFORE the slider
// used to put the slider back (on a busy machine the test below saw it snap from 40 to 92). Both happen in one task here,
// so the report always comes second.
test('@crosswidth a scroll reported after the Explode slider moved does not put it back', async ({ page }) => {
	await page.goto('/model/concepts/');
	await expect(page.locator('[data-cw] .cw-gnode')).toHaveCount(8);
	const value = await page.locator('[data-cw] [data-slider]').evaluate(async (el) => {
		const slider = el as HTMLInputElement;
		const reported = new Promise<void>((done) => addEventListener('scroll', () => done(), { once: true }));
		scrollBy({ top: 40, behavior: 'instant' });
		slider.value = '40';
		slider.dispatchEvent(new Event('input', { bubbles: true }));
		await reported;
		// The hero draws in the frame after the report.
		await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
		return slider.value;
	});
	expect(value).toBe('40');
	await expect.poll(() => page.locator('[data-cw] [data-gscene]').evaluate((el) => Number(getComputedStyle(el).opacity))).toBe(0);
});

// The other side of the test above: a scroll made AFTER the slider hands control back, even one that comes back to where it
// started before the browser reports it (one report, at the slider's own position).
test('@crosswidth a scroll away and back after the Explode slider still brings the graph back', async ({ page }) => {
	await page.goto('/model/concepts/');
	await expect(page.locator('[data-cw] .cw-gnode')).toHaveCount(8);
	const graph = () => page.locator('[data-cw] [data-gscene]').evaluate((el) => Number(getComputedStyle(el).opacity));
	await page.locator('[data-cw] [data-slider]').evaluate((el) => {
		(el as HTMLInputElement).value = '40';
		el.dispatchEvent(new Event('input', { bubbles: true }));
	});
	await expect.poll(graph).toBe(0);
	await page.evaluate(() => {
		const y = scrollY;
		scrollTo({ top: y + 120, behavior: 'instant' });
		scrollTo({ top: y, behavior: 'instant' });
	});
	await expect.poll(graph, 'the graph stayed hidden after a scroll').toBe(1);
});

test.describe('on a phone held sideways', () => {
	test.use({ viewport: { width: 844, height: 390 } });

	test('@crosswidth the walkthrough graph stays clear of the site chrome and its own caption', async ({ page }) => {
		await page.goto('/model/concepts/');
		await expect(page.locator('[data-cw] .cw-gnode')).toHaveCount(8);
		await page.locator('[data-cw] [data-stage]').evaluate((el) => el.scrollIntoView({ block: 'end' }));
		const clash = () =>
			page.evaluate(() => {
				const bars = [...document.querySelectorAll('header.header, mobile-starlight-toc nav')];
				if (!bars.length) throw new Error('no site chrome found: the selectors drifted');
				const chrome = Math.max(...bars.map((el) => el.getBoundingClientRect().bottom));
				const caption = document.querySelector('[data-cw] .cw-controls')!.getBoundingClientRect().top;
				const stage = document.querySelector('[data-cw] [data-stage]')!.getBoundingClientRect();
				// The stage itself must fit between the chrome and the caption; a node card must sit above the caption.
				const out = stage.top < chrome ? [`stage top ${Math.round(stage.top)} under chrome ${Math.round(chrome)}`] : [];
				for (const n of document.querySelectorAll<HTMLElement>('[data-cw] .cw-gnode')) {
					if (Number(getComputedStyle(n).opacity) < 0.5) continue;
					if (n.getBoundingClientRect().bottom > caption) out.push(`${n.querySelector('b')!.textContent} over the caption`);
				}
				return out;
			});
		await expect.poll(clash).toEqual([]);
		// With no pinned run to scroll through, the hero stays on the graph (Act 1); the slider still shows the slide.
		const graphOpacity = () => page.locator('[data-cw] [data-gscene]').evaluate((el) => Number(getComputedStyle(el).opacity));
		await expect.poll(graphOpacity).toBe(1);
		// A reader scrolls down to the slider first (any scroll hands control back to the page), then moves it.
		const slider = page.locator('[data-cw] [data-slider]');
		await slider.scrollIntoViewIfNeeded();
		await expect.poll(graphOpacity).toBe(1);
		await slider.fill('40');
		await expect.poll(graphOpacity).toBe(0);
	});
});

/** Drag 100px left to right across the middle of a stage: 0.4 degrees per pixel turns its graph 40 degrees. */
async function dragAcross(page: Page, stage: string) {
	const box = (await page.locator(stage).boundingBox())!;
	const y = box.y + box.height / 2;
	await page.mouse.move(box.x + box.width / 2 - 50, y);
	await page.mouse.down();
	await page.mouse.move(box.x + box.width / 2 + 50, y, { steps: 4 });
	await page.mouse.up();
}

test('@crosswidth the graphs face every node card to the reader, on its point, as they turn', async ({ page }) => {
	await page.goto('/model/concepts/');
	await expect(page.locator('.cg-stage .cg-gnode')).toHaveCount(8);
	await page.locator('[data-orbit]').click(); // pause the auto-orbit so each angle is the one the drag set
	await page.locator('.cg-stage').evaluate((el) => el.scrollIntoView({ block: 'center' }));
	// Five drags turn the graph 200 degrees, through side-on and past it.
	for (let turn = 0; turn < 5; turn++) {
		await dragAcross(page, '.cg-stage');
		expect(await mirroredLabels(page, '.cg-graph[data-graph]', '.cg-gnode'), `explorable graph, turn ${turn}`).toEqual([]);
		expect(await offTheirPoint(page, '.cg-graph[data-graph]', '.cg-gnode'), `explorable graph, turn ${turn}`).toEqual([]);
	}
	// The hero turns the same way: drag its stage while the graph is on screen at the top of the page.
	await page.evaluate(() => scrollTo(0, 0));
	const heroTurn = () =>
		page.evaluate(() => Number(/rotateY\(([-\d.]+)deg\)/.exec(document.querySelector<HTMLElement>('[data-cw] [data-graph]')!.style.transform)![1]));
	const turn0 = await heroTurn();
	for (let turn = 0; turn < 5; turn++) {
		await dragAcross(page, '[data-cw] [data-stage]');
		expect(await mirroredLabels(page, '[data-cw] [data-graph]', '[data-cw] .cw-gnode'), `hero graph, turn ${turn}`).toEqual([]);
		expect(await offTheirPoint(page, '[data-cw] [data-graph]', '[data-cw] .cw-gnode'), `hero graph, turn ${turn}`).toEqual([]);
	}
	// The drags landed: the hero turned well past side-on (the idle turn alone adds a few degrees).
	expect((await heroTurn()) - turn0, 'the drags turned the hero graph').toBeGreaterThan(150);
});

/** The hero's node cards' on-screen centers, by label, and whether the slide scene shows. */
function heroPose(page: Page) {
	return page.evaluate(() => ({
		slide: getComputedStyle(document.querySelector('[data-cw] [data-scene]')!).opacity,
		// the caption as shown (innerText skips the hidden opening caption; its lead is uppercased)
		caption: (document.querySelector('[data-cw] [data-cap]') as HTMLElement).innerText.trim(),
		nodes: Object.fromEntries(
			[...document.querySelectorAll<HTMLElement>('[data-cw] .cw-gnode')].map((n) => {
				const r = n.getBoundingClientRect();
				return [n.querySelector('b')!.textContent!, [r.left + r.width / 2, r.top + r.height / 2]];
			}),
		),
	}));
}

/** The hero as it paints before any script runs: the same page with JavaScript off. */
async function heroWithoutScript(browser: Browser, page: Page, reducedMotion: 'reduce' | 'no-preference' = 'no-preference') {
	// No storage pin: seeding it navigates and runs script, which hangs Gecko with script off, and a page with no
	// script cannot read it.
	const context = await browser.newContext({
		viewport: page.viewportSize(),
		javaScriptEnabled: false,
		reducedMotion,
		storageState: { cookies: [], origins: [] },
	});
	const bare = await context.newPage();
	// (no wait on document.fonts.ready: it never settles in Gecko with script off; the load event covers the fonts,
	// and a card's center is its graph point whatever its text measures)
	await bare.goto('/model/concepts/');
	const pose = await heroPose(bare);
	await context.close();
	return pose;
}

test('@crosswidth @gecko @webkit-phone the walkthrough hero opens on the graph, before its script runs', async ({ browser, page }) => {
	const before = await heroWithoutScript(browser, page);
	// Act 1 is on the page: the slide is hidden, the graph's eight cards are drawn, and the caption names Act 1.
	expect(before.slide).toBe('0');
	expect(Object.keys(before.nodes).sort()).toEqual(['Bucket', 'Cell', 'Content', 'Frame', 'Layout', 'Purpose', 'Theme', 'Tile']);
	expect(before.caption).toMatch(/^Scroll — the concept map, a 3D map/i);

	// and it is the pose the script's first frame draws, so nothing jumps when it runs. The clock is paused so the
	// idle turn (driven by requestAnimationFrame) does not move the cards before they are read.
	await page.clock.install();
	await page.clock.pauseAt(Date.now() + 60_000);
	await page.goto('/model/concepts/');
	await page.evaluate(() => document.fonts.ready);
	await expect(page.locator('[data-cw]')).toHaveAttribute('data-cw-init', '1');
	const after = await heroPose(page);
	expect(after.slide).toBe('0');
	expect(after.caption).toBe(before.caption);
	for (const [label, [x, y]] of Object.entries(after.nodes)) {
		const [x0, y0] = before.nodes[label];
		expect(Math.hypot(x - x0, y - y0), `${label} moved when the script ran`).toBeLessThan(1.5);
	}
});

test.describe('under reduced motion', () => {
	test.use({ reducedMotion: 'reduce' });

	test('@crosswidth @gecko @webkit-phone the walkthrough hero opens on the static slide, with its caption, before and after its script', async ({
		browser,
		page,
	}) => {
		const before = await heroWithoutScript(browser, page, 'reduce');
		expect(before.slide).toBe('1');
		expect(before.caption).toMatch(/^The slide — /i);

		await page.goto('/model/concepts/');
		await expect(page.locator('[data-cw]')).toHaveAttribute('data-cw-init', '1');
		const after = await heroPose(page);
		expect(after.slide).toBe('1');
		expect(after.caption).toBe(before.caption);
	});
});

test('@crosswidth @gecko @webkit-phone both graphs\' control bars line their controls up, row by row', async ({ page }) => {
	await page.goto('/model/concepts/');
	// Starlight's prose rule (`* + *` gets a top margin) pushed each bar's buttons 16px off its center line. Controls
	// are grouped into rows (a control that starts below the row's lowest edge opens the next row), and every control in
	// a row must share its vertical center. The hero's bar is one row at every width; the explorable graph's wraps its
	// buttons below the slider on a phone (two rows, at 520px and narrower).
	const bars = await page.evaluate(() =>
		['[data-cw] .cw-bar', '.cg-bar'].map((sel) => {
			const bar = document.querySelector<HTMLElement>(sel)!;
			const items = [...bar.children]
				.map((c) => c.getBoundingClientRect())
				.filter((r) => r.width > 0)
				.sort((a, b) => a.top - b.top);
			const rows: DOMRect[][] = [];
			for (const r of items) {
				const row = rows.at(-1);
				if (row && r.top < Math.max(...row.map((x) => x.bottom))) row.push(r);
				else rows.push([r]);
			}
			const mid = (r: DOMRect) => r.top + r.height / 2;
			const off = rows.flatMap((row) => row.filter((r) => Math.abs(mid(r) - mid(row[0])) > 1).map((r) => (mid(r) - mid(row[0])).toFixed(1)));
			return { sel, rows: rows.length, off };
		}),
	);
	const narrow = page.viewportSize()!.width <= 520;
	expect(bars).toEqual([
		{ sel: '[data-cw] .cw-bar', rows: 1, off: [] },
		{ sel: '.cg-bar', rows: narrow ? 2 : 1, off: [] },
	]);
});
