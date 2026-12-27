import { expect, type Page, test } from '@playwright/test';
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

/** Two clocks end a wait that nothing else ended: the preview's 3 seconds for a file (parts-lazy.js PATCH_WAIT_MS) and the
 *  Studio's 4-second watchdog on a render (frame-scheduler.ts `watchdogMs`). Hold both until `window.__capHeld` is false: a
 *  slow machine cannot run them out under a test, and neither can hide that the wait did not end by itself. */
const holdTheCap = (page: Page) =>
	page.addInitScript(() => {
		const top = window.top as unknown as { __capHeld?: boolean };
		const inPreview = window !== window.top;
		if (!inPreview) top.__capHeld = true;
		const later = window.setTimeout;
		const held = inPreview ? 3000 : 4000;
		window.setTimeout = ((fn: TimerHandler, ms?: number, ...a: unknown[]) => (top.__capHeld && ms === held ? 0 : later(fn, ms, ...a))) as typeof window.setTimeout;
		if (!inPreview) return;
		const now = Date.now;
		const at = now();
		Date.now = () => (top.__capHeld ? at : now());
	});

test('the slide before a first flowchart stays up until the flowchart can draw, and it appears laid out, once', async ({ page }) => {
	await holdTheCap(page);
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

test('files on their way do not hold up the slide clicked next, and a slide whose files never come still shows', async ({ page }) => {
	await holdTheCap(page);
	const files = routeHolds();
	await page.route(/feybon-(?:part-graph|dagre)\.js/, async (route) => {
		await files.hold();
		await route.continue();
	});
	await writeDeck(page, `${DECK}\n---\n\n## After the chart\n\nAnother plain slide.\n`, 3);
	const slide = page.frameLocator(LIVE_PREVIEW).locator('.feybon section').first();
	await railButtons(page).first().click();
	await expect(slide).toContainText('A plain slide.');

	// The cap is off, so only the newer click can end the flowchart's wait.
	await railButtons(page).nth(1).click();
	await files.held();
	await railButtons(page).nth(2).click();
	await expect(slide).toContainText('Another plain slide.');

	// The cap is back: the slide shows with its own words, though its files are still held.
	await page.evaluate(() => {
		(window as unknown as { __capHeld: boolean }).__capHeld = false;
	});
	await railButtons(page).nth(1).click();
	await expect(slide).toContainText('The flow');
	files.releaseAll();
	await expect(page.frameLocator(LIVE_PREVIEW).locator('.flowchart-figure[data-fc-drawn]')).toContainText('Severity?');
});
