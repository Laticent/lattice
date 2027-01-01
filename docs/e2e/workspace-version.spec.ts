import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, gotoStudio, openSettings, settingsSection, test } from './studio-fixture';

// Settings › Tours and help › Version: the running page's own version and build (src/lib/running-build.mjs).

const repo = join(import.meta.dirname, '../..');
const { version } = JSON.parse(readFileSync(join(repo, 'packages/feybon/package.json'), 'utf8'));

test('Settings names the version and the build this page is @webkit-phone @webkit-tablet @gecko', async ({ page }) => {
	await gotoStudio(page);
	await openSettings(page);
	await settingsSection(page, 'Tours and help');
	const shown = page.getByTestId('version');
	await expect(shown.getByText(`Feybon ${version}`, { exact: true })).toBeVisible();
	const tag = (await page.locator('meta[name="feybon-build"]').getAttribute('content')) ?? '';
	const commit = tag.split(' ')[1];
	// The commit is one this checkout has: the build read it from git, not from a clock or a counter.
	expect(execFileSync('git', ['cat-file', '-t', commit], { cwd: repo, encoding: 'utf8' }).trim()).toBe('commit');
	await expect(shown).toContainText(`Build ${commit}, `);
});

test.describe('beside a newer build on the server', () => {
	test.use({ serviceWorkers: 'allow' });

	test('an open tab and the offline copy name their own build, and a reload names the new one', async ({ page, context }) => {
		await gotoStudio(page);
		await page.evaluate(() => navigator.serviceWorker.ready);
		const mine = (await page.locator('meta[name="feybon-build"]').getAttribute('content'))?.split(' ')[1] ?? '';
		await page.reload(); // through the worker, which keeps the page
		await expect.poll(() => page.evaluate(async () => Boolean(await caches.match(location.pathname)))).toBe(true);

		// The server publishes another build of the page.
		let online = true;
		await context.route((url) => url.pathname === '/studio/', async (route) => {
			if (!online) return route.abort('internetdisconnected');
			const response = await route.fetch();
			return route.fulfill({ response, body: (await response.text()).replace(/(name="feybon-build" content="\S+ )\S+/, '$1deadbee') });
		});
		const shows = async (commit: string) => {
			await openSettings(page);
			await settingsSection(page, 'Tours and help');
			await expect(page.getByTestId('version')).toContainText(`Build ${commit}, `);
		};
		await shows(mine);
		online = false;
		await page.reload();
		await shows(mine);
		online = true;
		await page.reload();
		await shows('deadbee');
	});
});
