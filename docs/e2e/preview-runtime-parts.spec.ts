import { expect, test } from '@playwright/test';
import { routeHolds } from './route-hold';
import { LIVE_PREVIEW, railButtons, writeDeck } from './studio-fixture';

// A SLIDE THAT NEEDS MORE OF THE RUNTIME NEVER SHOWS HALF-DRAWN. The preview runtime carries what every slide needs; a
// flowchart's drawing code, and the layout engine behind it, load on the first slide that has one (lib/runtime/parts/table.mjs).
// On a slow link that load takes a while. The slide before must stay up until everything is there, and the flowchart must
// then be laid out once: not on the fallback grid it uses without a layout engine, which it would jump out of a moment later.
//
// The link is held, not slowed: the files arrive when the test says so, so nothing here depends on the machine's speed.
test.use({ serviceWorkers: 'block' });

const DECK = '# Before the chart\n\nA plain slide.\n\n---\n\n<!-- @meta{layout=flowchart} -->\n\n## The flow\n\n- Alert => Severity?\n- Severity? `diamond`\n  - =SEV1=> Page\n  - -SEV2-> Ticket -> Fix\n- Page => Fix\n';

test('the slide before a first flowchart stays up until the flowchart can draw, and it appears laid out, once', async ({ page }) => {
	const asked: string[] = [];
	const files = routeHolds();
	await page.route(/feybon-(?:part-graph|dagre)\.js/, async (route) => {
		// The preview's own requests only: the Studio's warm-up fetches the same files from the page.
		if (route.request().resourceType() === 'script') asked.push(new URL(route.request().url()).pathname.replace(/.*\//, ''));
		await files.hold();
		await route.continue();
	});
	await writeDeck(page, DECK, 2);
	await railButtons(page).first().click();
	const frame = page.frameLocator(LIVE_PREVIEW);
	await expect(frame.locator('.feybon section').first()).toContainText('A plain slide.');

	// Every state of the live slide that gets PAINTED from here on: read in a task queued from an animation frame, so after
	// the frame's own callbacks (the runtime draws in one) and after the paint.
	await page.evaluate((sel) => {
		const seen: string[] = [];
		(window as unknown as { __seen: string[] }).__seen = seen;
		const look = () => {
			const d = document.querySelector<HTMLIFrameElement>(sel)?.contentDocument;
			const figure = d?.querySelector('.feybon .flowchart-figure');
			const now = !figure ? 'no flowchart' : figure.hasAttribute('data-fc-drawn') ? [...figure.querySelectorAll('svg path')].map((p) => p.getAttribute('d')).join(' ') : 'undrawn';
			if (now !== seen.at(-1)) seen.push(now);
			requestAnimationFrame(() => painted.port2.postMessage(0));
		};
		const painted = new MessageChannel();
		painted.port1.onmessage = look;
		look();
	}, LIVE_PREVIEW);
	const seen = () => page.evaluate(() => (window as unknown as { __seen: string[] }).__seen);

	await railButtons(page).nth(1).click();
	await expect.poll(() => asked.filter((f) => f === 'feybon-part-graph.js').length, { message: 'the flowchart asked for its part' }).toBeGreaterThan(0);
	await expect.poll(() => asked.filter((f) => f === 'feybon-dagre.js').length, { message: 'and for the layout engine' }).toBeGreaterThan(0);
	expect(await seen(), 'nothing moved while the files were on their way').toEqual(['no flowchart']);

	files.releaseAll();
	await expect(frame.locator('.flowchart-figure[data-fc-drawn] svg').first()).toBeVisible();
	await expect(frame.locator('.flowchart-figure[data-fc-drawn]')).toContainText('Severity?');
	// The runtime's own follow-up passes run inside two frames of the draw; a second layout would show here.
	await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))));
	const states = await seen();
	expect(states.filter((s) => s.startsWith('M')), 'one layout, the final one').toHaveLength(1);
});

test('a slide whose part never arrives still shows, and its files on the way do not hold up the slide clicked next', async ({ page }) => {
	const files = routeHolds();
	await page.route(/feybon-(?:part-graph|dagre)\.js/, async (route) => {
		await files.hold();
		await route.continue();
	});
	await writeDeck(page, `${DECK}\n---\n\n## After the chart\n\nAnother plain slide.\n`, 3);
	const slide = page.frameLocator(LIVE_PREVIEW).locator('.feybon section').first();
	await railButtons(page).first().click();
	await expect(slide).toContainText('A plain slide.');

	await railButtons(page).nth(1).click();
	await files.held();
	await railButtons(page).nth(2).click();
	await expect(slide).toContainText('Another plain slide.');

	// Held for good: the wait runs out and the slide shows with its own words.
	await railButtons(page).nth(1).click();
	await expect(slide).toContainText('The flow');
	files.releaseAll();
	await expect(page.frameLocator(LIVE_PREVIEW).locator('.flowchart-figure[data-fc-drawn]')).toContainText('Severity?');
});
