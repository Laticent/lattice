import { expect, type Page, test } from '@playwright/test';

// The concept graph on /model/concepts/ (components/model/ConceptGraph.astro) draws its edges behind its node
// cards. When edges and cards shared one 3D rendering context, the browser depth-sorted them together, and an edge,
// which starts at its node's center, struck through that node's label at most orbit angles. A reader saw a line
// through "LAYOUT", and axe read the label as `incomplete: bgOverlap`, so its contrast went ungraded (#3633). The
// edges now sit in a layer of their own, under the node layer.
//
// The check: at several orbit angles and drill depths, the center of every visible node label hit-tests to a node
// card, never to an edge. A card in front of another card may cover it; that is depth, not a defect.

/** Labels whose center hits something in the stage other than a node card (an edge, in practice). */
function labelsUnderAnEdge(page: Page): Promise<string[]> {
	return page.evaluate(() => {
		const stageEl = document.querySelector('.cg-stage')!;
		const stage = stageEl.getBoundingClientRect();
		const out: string[] = [];
		for (const node of document.querySelectorAll<HTMLElement>('.cg-gnode')) {
			if (Number(getComputedStyle(node).opacity) < 0.5) continue; // faded out by the drill
			const r = node.querySelector('span')!.getBoundingClientRect();
			const x = r.left + r.width / 2;
			const y = r.top + r.height / 2;
			if (x < stage.left || x > stage.right || y < stage.top || y > stage.bottom) continue;
			const hit = document.elementFromPoint(x, y);
			// Page chrome over the stage (a sticky header on a phone) is not this check's concern.
			if (!hit || !stageEl.contains(hit)) continue;
			if (!hit.closest('.cg-gnode')) out.push(`${node.textContent} hit ${hit.className || hit.tagName}`);
		}
		return out;
	});
}

test('@a11y @crosswidth @gecko the concept graph draws its edges behind the node labels at every angle and depth', async ({ page }) => {
	// Reduced motion stops the auto-orbit (drag and Drill still work), so each angle below is the one the drag set.
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.goto('/model/concepts/');
	const stage = page.locator('.cg-stage');
	await expect(stage.locator('.cg-gnode')).toHaveCount(9);
	await expect(stage.locator('.cg-gedge')).toHaveCount(14);
	await stage.evaluate((el) => el.scrollIntoView({ block: 'center' }));
	const drill = page.locator('[data-drill]');
	const box = (await stage.boundingBox())!;
	const cx = box.x + box.width / 2;
	const cy = box.y + box.height / 2;
	// Six turns of 36 degrees (the graph turns 0.4 degrees per dragged pixel), each at three drill depths.
	for (let turn = 0; turn < 6; turn++) {
		if (turn > 0) {
			await page.mouse.move(cx, cy);
			await page.mouse.down();
			await page.mouse.move(cx + 90, cy + 6, { steps: 4 });
			await page.mouse.up();
		}
		for (const depth of ['0', '45', '90']) {
			await drill.fill(depth);
			await expect
				.poll(() => labelsUnderAnEdge(page), { message: `turn ${turn}, drill ${depth}` })
				.toEqual([]);
		}
	}
});
