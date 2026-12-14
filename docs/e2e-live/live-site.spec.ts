import { appendToEditor, expect, gotoStudio, persistedSource, pickTheme, readStorage, test, waitForStudioPaint } from '../e2e/studio-fixture';
import { journey } from './journeys';

// The live subset of the core journeys, against the deployed site (playwright.live.config.ts).
// One test walks them in order, because each step needs the one before it and a cold load of the
// live site costs more than the steps themselves. A failure names its journey in the step title.
// Text is a per-run marker, so a stale store from another run cannot pass the check.
test.use({ serviceWorkers: 'allow' });

test('the live Studio: open, type, reload, theme, PDF, offline', async ({ page, context }) => {
	const marker = `LIVECHECK${Date.now().toString(36)}`;

	await test.step(journey(1), async () => {
		await gotoStudio(page);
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
		const failed: string[] = [];
		page.on('response', (r) => {
			if (r.status() >= 400 && /\/themes?\//.test(r.url())) failed.push(`${r.status()} ${r.url()}`);
		});
		await pickTheme(page, 'Burgundy');
		await expect.poll(() => readStorage(page, 'lattice-studio-palette')).toBe('burgundy');
		expect(failed, 'theme files the deploy should serve').toEqual([]);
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
