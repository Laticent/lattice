import type { Server, ServerResponse } from 'node:http';
import { expect, type Page, test } from '@playwright/test';
import { DIST, serveDist } from './serve-dist';

declare global {
	var lengths: number[];
}

// A page whose HTML breaks off halfway starts nothing, and no browser says so (src/lib/whole-page.js). Each case has a server of its
// own that sends a page in part, over a connection it then closes, or holds its end back.

const line = (page: Page) => page.getByRole('alert').filter({ hasText: 'Part of this page is missing. Reload if it stays that way.' });

/** `cut` gives the byte where a page stops, or null for a whole one; `late` keeps the connection open there, until `release`.
 *  Otherwise it closes once the browser asks for a file that the page names, so once it has read what came: cut in the same
 *  moment as the answer, Chromium can throw all of it away and show a blank page. */
async function site(cut: (body: Buffer) => number | null, late = false) {
	const held: (() => void)[] = [];
	const broken: ServerResponse[] = [];
	const { server, origin } = await serveDist(DIST, undefined, {
		gone(url) {
			if (url.pathname.startsWith('/_astro/')) for (const res of broken.splice(0)) res.socket?.end();
			return false;
		},
		sends(res: ServerResponse, body: Buffer) {
			const at = cut(body);
			if (at === null) return false;
			res.write(body.subarray(0, at));
			if (!late) broken.push(res);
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

test('@crosswidth @gecko @webkit-tablet Close takes the line away, and it stays away when the rest comes in', async ({ page }) => {
	const { server, origin, release } = await site(half, true);
	try {
		const seen = opens(page);
		await visit(page, `${origin}/`);
		await expect(line(page)).toBeVisible({ timeout: 30_000 });
		await line(page).getByRole('button', { name: 'Close' }).focus();
		await page.keyboard.press('Enter');
		await expect(line(page)).toHaveCount(0);
		release();
		await expect(page.locator('#page-end')).toBeAttached();
		await expect(line(page)).toHaveCount(0);
		expect(seen).toHaveLength(1);
	} finally {
		stop(server);
	}
});

// Both are kept back for good, not cut: a cut also takes along what the browser has not read yet.
const markEnd = (body: Buffer) => {
	const at = body.indexOf('id="page-end"');
	return at < 0 ? null : body.indexOf('</i>', at) + 4;
};
test('@crosswidth @gecko @webkit-tablet the Studio works without what follows its mark, and then no line shows', async ({ page }) => {
	const { server, origin } = await site(markEnd, true);
	try {
		await visit(page, `${origin}/studio/`);
		const editor = page.locator('.cm-content, .ProseMirror').first();
		// A phone opens on the slide.
		await page.getByRole('button', { name: 'Compose — rich editor', exact: true }).first().click({ timeout: 30_000 });
		await expect(editor).toBeVisible({ timeout: 30_000 });
		await editor.focus();
		await page.keyboard.type('kept ');
		await expect(editor).toContainText('kept');
		expect(await page.evaluate(() => document.readyState), 'the end is still missing').toBe('loading');
		// The mark ends the watch for good (whole-page.test.ts), so the line can't come later.
		await expect(page.locator('#page-end.alone')).toBeAttached();
		await expect(line(page)).toHaveCount(0);
	} finally {
		stop(server);
	}
});

test('@crosswidth @gecko @webkit-tablet the line lies on no button, upright or sideways, and leaves the focus alone', async ({ page }) => {
	test.setTimeout(180_000);
	const { server, origin } = await site(markEnd, true);
	try {
		await page.setViewportSize({ width: 390, height: 844 });
		await visit(page, `${origin}/playground/`);
		await expect(line(page)).toBeVisible({ timeout: 120_000 });
		expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
		const next = page.getByRole('button', { name: 'Next slide' });
		for (const [width, height] of [[390, 844], [320, 568], [874, 338], [1440, 900]]) {
			await page.setViewportSize({ width, height });
			// It looks for its place once a second.
			await expect
				.poll(async () => {
					const [a, b] = [await line(page).boundingBox(), await next.boundingBox()];
					if (!a || !b) return 'gone';
					if (a.x < 0 || a.y < 0 || a.x + a.width > width || a.y + a.height > height) return 'off the screen';
					return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height ? 'on Next' : 'free';
				}, { message: `${width} by ${height}` })
				.toBe('free');
		}
	} finally {
		stop(server);
	}
});

test('@crosswidth @gecko @webkit-tablet a page that scrolls can be scrolled clear of the line, and is as long as before once it is closed', async ({ page }) => {
	test.setTimeout(180_000);
	const { server, origin } = await site(markEnd, true);
	try {
		await page.setViewportSize({ width: 874, height: 338 });
		await visit(page, `${origin}/`);
		await expect(line(page)).toBeVisible({ timeout: 120_000 });
		const long = () => page.evaluate(() => document.documentElement.scrollHeight);
		const before = await long();
		await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
		const github = page.locator('footer a', { hasText: 'GitHub' });
		const [card, last] = [await line(page).boundingBox(), await github.boundingBox()];
		expect(card && last && last.y + last.height < card.y).toBe(true);
		// At the foot, not climbing over the links.
		expect(card && card.y + card.height).toBeGreaterThan(300);
		await page.getByRole('button', { name: 'Close' }).click();
		expect(before - (await long())).toBeGreaterThan(60);
	} finally {
		stop(server);
	}
});

test('@crosswidth @gecko @webkit-tablet in a window too low for a free place Next can be scrolled clear of the line, and the page keeps still', async ({ page }) => {
	test.setTimeout(180_000);
	const { server, origin } = await site(markEnd, true);
	try {
		await page.setViewportSize({ width: 667, height: 280 });
		// The card looks for its place once a second; the page's length is noted after each look.
		await page.addInitScript(() => {
			const every = setInterval;
			window.lengths = [];
			window.setInterval = ((look: () => void, ms?: number) =>
				every(() => {
					look();
					if (ms === 1000) lengths.push(document.documentElement.scrollHeight);
				}, ms)) as typeof setInterval;
		});
		await visit(page, `${origin}/playground/`);
		await expect(line(page)).toBeVisible({ timeout: 120_000 });
		const from = await page.evaluate(() => lengths.length);
		await page.waitForFunction((n) => lengths.length >= n + 4, from);
		expect(new Set(await page.evaluate((n) => lengths.slice(n), from)).size).toBe(1);
		await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
		const [card, next] = [await line(page).boundingBox(), await page.getByRole('button', { name: 'Next slide' }).boundingBox()];
		expect(card && next && (next.y + next.height <= card.y || next.x >= card.x + card.width || next.y >= card.y + card.height)).toBe(true);
	} finally {
		stop(server);
	}
});

test('@crosswidth @gecko @webkit-tablet the home page shows the line while its last scripts wait for the end, and it leaves when they run', async ({ page }) => {
	test.setTimeout(180_000);
	const { server, origin, release } = await site(markEnd, true);
	try {
		const seen = opens(page);
		await visit(page, `${origin}/`);
		// The closing section stays invisible until the page's last script lets it play.
		const close = page.locator('#cl');
		await close.scrollIntoViewIfNeeded();
		await expect(line(page)).toBeVisible({ timeout: 120_000 });
		await expect(close).toHaveClass(/cl-wait/);
		release();
		await expect(line(page)).toHaveCount(0);
		await close.scrollIntoViewIfNeeded();
		await expect(close).not.toHaveClass(/cl-wait/);
		expect(seen).toHaveLength(1);
	} finally {
		stop(server);
	}
});
