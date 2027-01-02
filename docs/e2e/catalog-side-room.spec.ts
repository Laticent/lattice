import { expect, type Page, test } from '@playwright/test';
import { openWithCutout, underCutout } from './side-cutout';

// A PHONE HELD SIDEWAYS: NOTHING TO READ OR PRESS UNDER THE CAMERA, IN THE CATALOG AND ON THE LIBRARY DEMOS.
//
// These pages draw to the screen's edges (`viewport-fit=cover`), and an iPhone held sideways hands them 62 px on each side
// that the camera can cover. Only Chromium can set those insets from a test. The site header and its menu are checked with
// the home page.

const PHONES = [
	{ width: 874, height: 402 },
	{ width: 956, height: 440 }, // the larger iPhone gets the catalog's two-column form
];

async function expectClear(page: Page, root: string, least: number) {
	const { read, covered } = await underCutout(page, root);
	expect(read, `${root} has something to check`).toBeGreaterThan(least);
	expect(covered, `${root}: under the camera`).toEqual([]);
}

test.use({ hasTouch: true });

for (const phone of PHONES) {
	test.describe(`${phone.width} px wide`, () => {
		test.use({ viewport: phone });
		for (const route of ['/layouts/', '/layouts/anchor/title/']) {
			test(`@smoke ${route} keeps its bar, list and text clear of the camera`, async ({ page }) => {
				await openWithCutout(page, route);
				if (phone.width < 880) await expectClear(page, '.csub', 0);
				await expectClear(page, '.clayout', 20);
			});
		}
		// A plain demo, and two with content that can run past its column.
		for (const lib of ['mosaico', 'fluido', 'vetrina']) {
			test(`@smoke the ${lib} demo keeps clear of the camera`, async ({ page }) => {
				await openWithCutout(page, `/libraries/${lib}/`);
				await expectClear(page, 'body', 20);
				// Another machine's font can be wider: a line that cannot wrap then runs out of its column.
				await page.addStyleTag({ content: '* { letter-spacing: 0.06em !important; }' });
				await expectClear(page, 'body', 20);
			});
		}
		test('@smoke the Playground keeps its bar and slide clear of the camera', async ({ page }) => {
			await openWithCutout(page, '/playground/');
			await expect(page.locator('iframe').first()).toBeVisible({ timeout: 30_000 });
			await expectClear(page, 'body', 3);
		});
	});
}

test.describe('a panel that slides in', () => {
	test.use({ viewport: PHONES[0] });
	test("@smoke the catalog's list, opened from its button, keeps clear of the camera", async ({ page }) => {
		await openWithCutout(page, '/layouts/anchor/title/');
		const open = page.locator('body.cnav-open');
		await expect(page.locator('#cnav-aside'), 'closed, it casts no shadow on the page').toHaveCSS('box-shadow', 'none');
		await expect(async () => {
			if ((await open.count()) === 0) await page.locator('#cnav-toggle').tap();
			await expect(open).toHaveCount(1, { timeout: 1000 });
		}).toPass();
		await page.locator('#cnav-aside').evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
		await expectClear(page, '#cnav-aside', 20);
	});

	test('@smoke Send feedback keeps clear of the camera', async ({ page }) => {
		await openWithCutout(page, '/layouts/');
		const menu = page.getByRole('dialog', { name: 'Feybon' });
		await expect(async () => {
			if (!(await menu.isVisible())) await page.getByRole('button', { name: 'Menu', exact: true }).tap();
			await expect(menu).toBeVisible({ timeout: 1000 });
		}).toPass();
		await menu.getByRole('button', { name: 'Send feedback' }).tap();
		const panel = page.locator('[role="dialog"]:has(textarea)');
		await expect(panel).toBeVisible();
		await panel.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
		await expectClear(page, '[role="dialog"]:has(textarea)', 5);
	});
});
