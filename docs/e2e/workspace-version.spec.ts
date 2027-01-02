import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cutNetwork, DIST, serveDist, workerInControl, workerStoreSettled } from './serve-dist';
import { expect, gotoStudio, openSettings, settingsSection, test, waitForStudioPaint } from './studio-fixture';

// Settings › Tours and help › Version: the running page's own version and build (src/lib/running-build.mjs).

const repo = join(import.meta.dirname, '../..');
const { version } = JSON.parse(readFileSync(join(repo, 'packages/feybon/package.json'), 'utf8'));

test('Settings names the version and the build this page is @webkit-phone @webkit-tablet @gecko @crosswidth', async ({ page }) => {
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
	// "Send feedback" takes the same tag along, so nobody copies it by hand.
	await page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Send feedback' }).click();
	const report = page.getByRole('dialog', { name: 'Send feedback' });
	await report.getByRole('textbox').fill('The export stops');
	const link = new URL((await report.getByRole('link', { name: 'Open on GitHub' }).getAttribute('href')) ?? '');
	expect(link.searchParams.get('diagnostics')).toContain(`**App version:** ${tag}`);
});

test.describe('beside a newer build on the server', () => {
	test.use({ serviceWorkers: 'allow' });

	test('an open tab and the offline copy name their own build, and a reload names the new one', async ({ page }) => {
		let published = false;
		const newer = (html: string) => html.replace(/(name="feybon-build" content="\S+ )\S+/, '$1deadbee');
		const site = await serveDist(DIST, undefined, { gone: () => false, page: (html) => (published ? newer(html) : html) });
		const shows = async (commit: string) => {
			await openSettings(page);
			await settingsSection(page, 'Tours and help');
			await expect(page.getByTestId('version')).toContainText(`Build ${commit}, `);
		};
		try {
			await page.goto(`${site.origin}/studio/`);
			await waitForStudioPaint(page);
			await workerInControl(page);
			await page.reload(); // through the worker, which keeps the page
			await waitForStudioPaint(page);
			await workerStoreSettled(page);
			const mine = (await page.locator('meta[name="feybon-build"]').getAttribute('content'))?.split(' ')[1] ?? '';
			published = true;
			await shows(mine);

			const port = Number(new URL(site.origin).port);
			await cutNetwork(site.server);
			await page.reload();
			await waitForStudioPaint(page);
			await shows(mine);

			site.server.listen(port, 'localhost');
			await once(site.server, 'listening');
			await page.reload();
			await waitForStudioPaint(page);
			await shows('deadbee');
		} finally {
			site.server.closeAllConnections();
			site.server.close();
		}
	});
});
