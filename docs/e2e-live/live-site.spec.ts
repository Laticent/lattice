import { appendToEditor, expect, gotoStudio, persistedSource, pickTheme, readStorage, test, waitForStudioPaint } from '../e2e/studio-fixture';
import { journey } from './journeys';

// The live subset of the core journeys, against the deployed Studio at the root of its own origin (playwright.live.config.ts).
// One test walks them in order, because each step needs the one before it and a cold load of the
// live site costs more than the steps themselves. A failure names its journey in the step title.
// Text is a per-run marker, so a stale store from another run cannot pass the check.
test.use({ serviceWorkers: 'allow' });

test('the live Studio: open, type, reload, theme, PDF, offline', async ({ page, context }) => {
	const marker = `LIVECHECK${Date.now().toString(36)}`;

	// Watch theme files from the first request: the Studio warms them during boot (studio-warm.ts), so a listener
	// added at J6 would miss a 404 the warm-up already met.
	const themeFailures: string[] = [];
	page.on('response', (r) => {
		if (r.status() >= 400 && /\/themes?\//.test(r.url())) themeFailures.push(`${r.status()} ${r.url()}`);
	});

	await test.step(journey(1), async () => {
		// LIVE_QUERY busts the CDN's cached HTML right after a deploy (live-check.yml).
		await gotoStudio(page, { path: '/', query: process.env.LIVE_QUERY ?? '' });
	});

	await test.step(journey(2), async () => {
		await appendToEditor(page, `\n\n---\n\n# ${marker}\n`);
		await expect.poll(() => persistedSource(page)).toContain(marker);
		await page.reload({ waitUntil: 'domcontentloaded' });
		await page.getByLabel('Deck source').waitFor({ state: 'visible' });
		await waitForStudioPaint(page);
		await expect.poll(() => persistedSource(page)).toContain(marker);
	});

	await test.step(journey(6), async () => {
		// Themes load from the deploy at pick time (the stale-tab 404s, followups.d/2375).
		await pickTheme(page, 'Burgundy');
		await expect.poll(() => readStorage(page, 'feybon-studio-palette')).toBe('burgundy');
		expect(themeFailures, 'theme files the deploy should serve').toEqual([]);
	});

	await test.step(journey(8), async () => {
		await page.getByRole('button', { name: 'Share', exact: true }).click();
		const dialog = page.getByRole('dialog');
		await expect(dialog).toBeVisible();
		await dialog.getByRole('button', { name: /^PDF/ }).click();
		const download = page.waitForEvent('download', { timeout: 120_000 });
		await dialog.getByRole('button', { name: /^Download PDF/ }).click();
		const file = await (await download).createReadStream();
		const head = await new Promise<string>((resolve, reject) => {
			file.once('data', (b) => resolve(String(b).slice(0, 5)));
			file.once('error', reject);
		});
		expect(head).toBe('%PDF-');
		await page.keyboard.press('Escape');
	});

	await test.step(journey(13), async () => {
		// Offline, users reopen the plain URL, not the cache-busted one J1 used; load it online first.
		await page.goto('/', { waitUntil: 'domcontentloaded' });
		await page.getByLabel('Deck source').waitFor({ state: 'visible' });
		await waitForStudioPaint(page);
		// The service worker must control the page before the cut, or "offline" tests nothing.
		await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 60_000 });
		await context.setOffline(true);
		try {
			await page.reload({ waitUntil: 'domcontentloaded' });
			await page.getByLabel('Deck source').waitFor({ state: 'visible' });
			await waitForStudioPaint(page);
			await expect.poll(() => persistedSource(page)).toContain(marker);
		} finally {
			await context.setOffline(false);
		}
	});
});
