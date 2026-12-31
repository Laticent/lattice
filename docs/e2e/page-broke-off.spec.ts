import type { Server, ServerResponse } from 'node:http';
import { expect, type Page, test } from '@playwright/test';
import { DIST, serveDist } from './serve-dist';

// A page whose HTML breaks off halfway starts nothing, and no browser says so (src/lib/whole-page.js). Each case has a server of its
// own that sends a page in part, over a connection it then closes, or holds its end back.

const line = (page: Page) => page.getByRole('alert').filter({ hasText: 'Part of this page has not arrived.' });

/** `cut` gives the byte where a page stops, or null for a whole one; `late` keeps the connection open there, until `release`. */
async function site(cut: (body: Buffer) => number | null, late = false) {
	const held: (() => void)[] = [];
	const { server, origin } = await serveDist(DIST, undefined, {
		gone: () => false,
		sends(res: ServerResponse, body: Buffer) {
			const at = cut(body);
			if (at === null) return false;
			res.write(body.subarray(0, at), () => !late && res.socket?.end());
			held.push(() => late && res.end(body.subarray(at)));
			return true;
		},
	});
	return { server, origin, release: () => held.forEach((go) => void go()) };
}
function stop(server: Server) {
	server.closeAllConnections();
	server.close();
}
const half = (body: Buffer) => body.length >> 1;
/** Firefox calls it an error when a page breaks off; the page is there all the same. */
const visit = (page: Page, url: string) => page.goto(url, { waitUntil: 'commit' }).catch(() => {});
/** How often this tab opened a page. */
function opens(page: Page) {
	const seen: string[] = [];
	page.on('request', (r) => {
		if (r.isNavigationRequest() && r.frame() === page.mainFrame()) seen.push(r.url());
	});
	return seen;
}

test.use({ serviceWorkers: 'block' });

for (const path of ['/', '/studio/', '/playground/']) {
	test(`@crosswidth @gecko @webkit-tablet ${path}: a page that broke off says so, and Reload opens it at its address`, async ({ page }) => {
		let good = false;
		const { server, origin } = await site((body) => (good ? null : half(body)));
		try {
			const seen = opens(page);
			await visit(page, `${origin}${path}#kept`);
			await expect(line(page)).toBeVisible({ timeout: 30_000 });
			expect(seen, 'it never reloads by itself').toHaveLength(1);
			good = true;
			// By keyboard: Playwright's click waits for the page to settle, and in Chromium a page that broke off never does.
			await line(page).getByRole('button', { name: 'Reload' }).focus();
			await page.keyboard.press('Enter');
			await expect(page.locator('#page-end')).toBeAttached({ timeout: 30_000 });
			await expect(line(page)).toHaveCount(0);
			expect(new URL(page.url()).hash).toBe('#kept');
			expect(seen).toHaveLength(2);
		} finally {
			stop(server);
		}
	});
}

test('@crosswidth @gecko @webkit-tablet a page that lacks only its last bit keeps running, and what was typed stays', async ({ page }) => {
	test.setTimeout(180_000);
	// Kept back for good, not cut: a cut also takes along what the browser has not read yet, so the app might never start.
	const { server, origin } = await site((body) => body.lastIndexOf('<i id="page-end"'), true);
	try {
		const seen = opens(page);
		await visit(page, `${origin}/studio/`);
		const editor = page.locator('.cm-content, .ProseMirror').first();
		// A phone opens on the slide.
		await page.getByRole('button', { name: 'Compose — rich editor', exact: true }).first().click({ timeout: 30_000 });
		await expect(editor).toBeVisible({ timeout: 30_000 });
		await editor.focus();
		await page.keyboard.type('kept ');
		// The app fetches files ahead, and each one counts as a sign of life: the line comes after five times as long as that took.
		await expect(line(page)).toBeVisible({ timeout: 120_000 });
		await expect(editor).toContainText('kept');
		await line(page).getByRole('button', { name: 'Close' }).click();
		await expect(line(page)).toHaveCount(0);
		await expect(editor).toContainText('kept');
		expect(seen).toHaveLength(1);
	} finally {
		stop(server);
	}
});

test('@crosswidth @gecko @webkit-tablet the line leaves when the end of the page comes in after all', async ({ page }) => {
	const { server, origin, release } = await site(half, true);
	try {
		const seen = opens(page);
		await visit(page, `${origin}/`);
		await expect(line(page)).toBeVisible({ timeout: 30_000 });
		release();
		await expect(line(page)).toHaveCount(0);
		await expect(page.locator('#page-end')).toBeAttached();
		expect(seen).toHaveLength(1);
	} finally {
		stop(server);
	}
});
