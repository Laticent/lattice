import { expect, type Page, test } from '@playwright/test';

// The concept graph on /model/concepts/ (components/model/ConceptGraph.astro) draws its edges behind its node
// cards. When edges and cards shared one 3D rendering context, the browser depth-sorted them together, and an edge,
// which starts at its node's center, struck through that node's label at most orbit angles. A reader saw a line
// through "LAYOUT", and axe read the label as `incomplete: bgOverlap`, so its contrast went ungraded (#3633). The
// edges now sit in a layer of their own, under the node layer. The walkthrough hero above it
// (ConceptWalkthrough.astro) had the same shared context, so its edges struck through Layout, Content, Theme, Frame and
// Cell; it now draws them the same way.
//
// The check: at several orbit angles and drill depths, the center of every visible node label hit-tests to a node
// card, never to an edge. A card in front of another card may cover it; that is depth, not a defect.

/** Labels whose center hits something in the stage other than a node card (an edge, in practice). */
function labelsUnderAnEdge(page: Page, stageSel = '.cg-stage', nodeSel = '.cg-gnode'): Promise<string[]> {
	return page.evaluate(([stageSel, nodeSel]) => {
		const stageEl = document.querySelector(stageSel)!;
		const stage = stageEl.getBoundingClientRect();
		const out: string[] = [];
		for (const node of stageEl.querySelectorAll<HTMLElement>(nodeSel)) {
			if (Number(getComputedStyle(node).opacity) < 0.5) continue; // faded out by the drill
			const r = node.querySelector('span')!.getBoundingClientRect();
			const x = r.left + r.width / 2;
			const y = r.top + r.height / 2;
			if (x < stage.left || x > stage.right || y < stage.top || y > stage.bottom) continue;
			const hit = document.elementFromPoint(x, y);
			// Page chrome over the stage (a sticky header on a phone) is not this check's concern.
			if (!hit || !stageEl.contains(hit)) continue;
			if (!hit.closest(nodeSel)) out.push(`${node.textContent} hit ${hit.className || hit.tagName}`);
		}
		return out;
	}, [stageSel, nodeSel]);
}

/** Drag across the stage's center: the graph turns 0.4 degrees per dragged pixel. */
async function dragAcross(page: Page, cx: number, cy: number) {
	await page.mouse.move(cx, cy);
	await page.mouse.down();
	await page.mouse.move(cx + 90, cy + 6, { steps: 4 });
	await page.mouse.up();
}

test('@a11y @crosswidth @gecko the concept graph draws its edges behind the node labels at every angle and depth', async ({ page }) => {
	// Reduced motion stops the auto-orbit (drag and Drill still work), so each angle below is the one the drag set.
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.goto('/model/concepts/');
	const stage = page.locator('.cg-stage');
	await expect(stage.locator('.cg-gnode')).toHaveCount(8);
	await expect(stage.locator('.cg-gedge')).toHaveCount(12);
	await stage.evaluate((el) => el.scrollIntoView({ block: 'center' }));
	const drill = page.locator('[data-drill]');
	const box = (await stage.boundingBox())!;
	const cx = box.x + box.width / 2;
	const cy = box.y + box.height / 2;
	// Six turns of 36 degrees (the graph turns 0.4 degrees per dragged pixel), each at three drill depths.
	for (let turn = 0; turn < 6; turn++) {
		if (turn > 0) await dragAcross(page, cx, cy);
		for (const depth of ['0', '45', '90']) {
			await drill.fill(depth);
			await expect
				.poll(() => labelsUnderAnEdge(page), { message: `turn ${turn}, drill ${depth}` })
				.toEqual([]);
		}
	}
});

test('@a11y @crosswidth @gecko @webkit-phone the walkthrough hero draws its edges behind the node labels as it turns and drills', async ({ page }) => {
	// A paused clock holds the hero's idle turn (each one-frame step below adds a few hundredths of a degree), so each
	// angle is the one the drag set.
	await page.clock.install();
	await page.clock.pauseAt(Date.now() + 60_000);
	await page.goto('/model/concepts/');
	const cw = page.locator('[data-cw]');
	await expect(cw).toHaveAttribute('data-cw-init', '1');
	await expect(cw.locator('.cw-gedge')).toHaveCount(12);
	const stage = cw.locator('[data-stage]');
	// Pinned at the top of its run (Act 1), clear of the site chrome.
	await page.evaluate(() => scrollTo(0, document.querySelector('[data-cw]')!.getBoundingClientRect().top + scrollY));
	const box = (await stage.boundingBox())!;
	for (let turn = 0; turn < 6; turn++) {
		if (turn > 0) await dragAcross(page, box.x + box.width / 2, box.y + box.height / 2);
		await page.clock.runFor(50); // one frame: the drag schedules its render
		await expect
			.poll(() => labelsUnderAnEdge(page, '[data-cw] [data-stage]', '.cw-gnode'), { message: `turn ${turn}` })
			.toEqual([]);
	}
	// Part way into the drill (a quarter of the pinned run: the graph still shows, Layout opening into Frame, Cell, Tile).
	await page.evaluate(() => {
		const cw = document.querySelector<HTMLElement>('[data-cw]')!;
		const sticky = cw.querySelector<HTMLElement>('.cw-sticky')!;
		scrollBy(0, (cw.offsetHeight - sticky.offsetHeight) * 0.25);
	});
	await page.clock.runFor(50);
	await expect.poll(() => labelsUnderAnEdge(page, '[data-cw] [data-stage]', '.cw-gnode'), { message: 'drilling' }).toEqual([]);
});
