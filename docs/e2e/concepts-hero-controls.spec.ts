import { expect, type Page, test } from '@playwright/test';

// The two 3D graphs on /model/concepts/ (components/model/ConceptWalkthrough.astro, the scroll-driven hero, and
// components/model/ConceptGraph.astro, the explorable graph below it). An iPhone walk-through found four defects:
//   1. The hero's sticky stage pinned at top: 0, under Starlight's header and mobile "On this page" bar, so the
//      graph's top row of nodes sat under that chrome on a phone.
//   2. The hero's Explode slider switched to a manual mode that ignored scrolling, so after one nudge the graph
//      never came back: scrolling up did nothing.
//   3. Both stages set touch-action: none, so a finger on either one could not scroll the page.
//   4. The graphs' auto-orbit turned the node cards past 90 degrees, and a reader saw their backs, mirrored. The
//      cards now turn to face the reader, about their graph point, so they stay on their edges' ends.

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
	await expect(cw.locator('[data-cap]')).toContainText('the concept lattice');
});

test('@crosswidth a vertical swipe on either graph scrolls the page', async ({ page }) => {
	await page.goto('/model/concepts/');
	// pan-y: the browser takes vertical pans (the page scrolls) and hands sideways drags to the orbit handler.
	for (const stage of ['[data-cw] [data-stage]', '.cg-stage']) {
		await expect(page.locator(stage)).toHaveCSS('touch-action', 'pan-y');
	}
});

test('@crosswidth the graphs face every node card to the reader, on its point, as they turn', async ({ page }) => {
	await page.goto('/model/concepts/');
	const stage = page.locator('.cg-stage');
	await expect(stage.locator('.cg-gnode')).toHaveCount(8);
	await page.locator('[data-orbit]').click(); // pause the auto-orbit so each angle is the one the drag set
	await stage.evaluate((el) => el.scrollIntoView({ block: 'center' }));
	const box = (await stage.boundingBox())!;
	const cx = box.x + box.width / 2;
	const cy = box.y + box.height / 2;
	// 0.4 degrees per dragged pixel: five drags of 100px turn the graph 200 degrees, through side-on and past it.
	for (let turn = 0; turn < 5; turn++) {
		await page.mouse.move(cx - 50, cy);
		await page.mouse.down();
		await page.mouse.move(cx + 50, cy, { steps: 4 });
		await page.mouse.up();
		expect(await mirroredLabels(page, '.cg-graph', '.cg-gnode'), `explorable graph, turn ${turn}`).toEqual([]);
		expect(await offTheirPoint(page, '.cg-graph', '.cg-gnode'), `explorable graph, turn ${turn}`).toEqual([]);
	}
	// The hero turns the same way: drag its stage while the graph is on screen at the top of the page.
	await page.evaluate(() => scrollTo(0, 0));
	const hero = (await page.locator('[data-cw] [data-stage]').boundingBox())!;
	for (let turn = 0; turn < 5; turn++) {
		await page.mouse.move(hero.x + hero.width / 2 - 50, hero.y + hero.height / 2);
		await page.mouse.down();
		await page.mouse.move(hero.x + hero.width / 2 + 50, hero.y + hero.height / 2, { steps: 4 });
		await page.mouse.up();
		expect(await mirroredLabels(page, '[data-cw] [data-graph]', '[data-cw] .cw-gnode'), `hero graph, turn ${turn}`).toEqual([]);
		expect(await offTheirPoint(page, '[data-cw] [data-graph]', '[data-cw] .cw-gnode'), `hero graph, turn ${turn}`).toEqual([]);
	}
});
