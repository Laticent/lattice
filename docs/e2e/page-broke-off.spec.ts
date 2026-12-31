import type { Server, ServerResponse } from 'node:http';
import { expect, type Page, test } from '@playwright/test';
import { DIST, serveDist } from './serve-dist';

// A page whose HTML breaks off halfway starts nothing, and no browser says so (src/lib/whole-page.js). Each case has a server of its
// own that sends a page in part, over a connection it then closes, or holds its end back.

const LINE = 'Part of this page did not arrive.';

/** `sends` gets each request for a page, with how many pages came before it, and says what goes out. */
async function site(sends: (n: number, copy: boolean) => 'whole' | 'half' | 'late') {
	const late: (() => void)[] = [];
	const asked = { pages: 0, copies: 0 };
	let n = 0;
	const { server, origin } = await serveDist(DIST, undefined, {
		gone: () => false,
		sends(res: ServerResponse, body: Buffer, url: URL) {
			// The worker's own copies come once a page is whole, and are none of this.
			if (res.req.headers['sec-fetch-dest'] === 'serviceworker' || url.pathname.startsWith('/playground/v/')) return false;
			const copy = url.searchParams.has('__fresh');
			const how = sends(n++, copy);
			asked[copy ? 'copies' : 'pages']++;
			if (how === 'whole') return false;
			const at = how === 'half' ? body.length >> 1 : body.lastIndexOf('<i id="page-end"');
			res.write(body.subarray(0, at), () => how === 'half' && res.socket?.end());
			late.push(() => how === 'late' && res.end(body.subarray(at)));
			return true;
		},
	});
	return { server, origin, asked, release: () => late.forEach((go) => void go()) };
}
function stop(server: Server) {
	server.closeAllConnections();
	server.close();
}
const whole = (page: Page) => expect(page.locator('#page-end')).toBeAttached({ timeout: 30_000 });
/** Firefox calls it an error when a page breaks off; the page is there all the same. */
const visit = (page: Page, url: string) => page.goto(url, { waitUntil: 'commit' }).catch(() => {});
/** Every page this tab opened, by its request. */
function opens(page: Page) {
	const seen: string[] = [];
	page.on('request', (r) => {
		if (r.isNavigationRequest() && r.frame() === page.mainFrame()) seen.push(new URL(r.url()).search);
	});
	return seen;
}

test.use({ serviceWorkers: 'block' });

for (const path of ['/', '/studio/', '/playground/']) {
	test(`@crosswidth @gecko @webkit-tablet ${path}: a page that broke off comes back by itself, once, at its address`, async ({ page }) => {
		const { server, origin } = await site((n) => (n === 0 ? 'half' : 'whole'));
		try {
			const seen = opens(page);
			await visit(page, `${origin}${path}#kept`);
			await whole(page);
			await expect.poll(() => page.evaluate(() => location.href)).not.toContain('__fresh');
			expect(new URL(page.url()).hash).toBe('#kept');
			expect(seen).toEqual(['', expect.stringMatching(/^\?__fresh=\d+$/)]);
			await expect(page.getByText(LINE)).toHaveCount(0);
		} finally {
			stop(server);
		}
	});
}

test('@crosswidth @gecko @webkit-tablet when the second copy breaks off too, a line offers Reload, and the page opens once the line is good', async ({ page }) => {
	let good = false;
	const { server, origin } = await site(() => (good ? 'whole' : 'half'));
	try {
		const seen = opens(page);
		await visit(page, `${origin}/studio/`);
		const line = page.getByRole('alert').filter({ hasText: LINE });
		await expect(line).toBeVisible({ timeout: 30_000 });
		expect(seen).toEqual(['']);
		good = true;
		// By keyboard: Playwright's click waits for the page to settle, and in Chromium a page that broke off never does.
		await line.getByRole('button', { name: 'Reload' }).focus();
		await page.keyboard.press('Enter');
		await whole(page);
		expect(seen).toHaveLength(2);
	} finally {
		stop(server);
	}
});

test('@crosswidth @gecko @webkit-tablet a page that is itself the second copy never opens a third by itself', async ({ page }) => {
	// Marked in the address, so it holds with storage blocked.
	const { server, origin } = await site(() => 'half');
	try {
		const seen = opens(page);
		await visit(page, `${origin}/studio/?__fresh=1`);
		await expect(page.getByRole('alert').filter({ hasText: LINE })).toBeVisible({ timeout: 30_000 });
		expect(seen).toEqual(['?__fresh=1']);
	} finally {
		stop(server);
	}
});

test('@crosswidth @gecko @webkit-tablet a whole page whose end the server holds back is left alone', async ({ page }) => {
	const { server, origin, asked, release } = await site(() => 'late');
	try {
		const seen = opens(page);
		await visit(page, `${origin}/studio/`);
		await expect.poll(() => asked.copies, { timeout: 30_000 }).toBe(1);
		await expect(page.getByText(LINE)).toHaveCount(0);
		release();
		await whole(page);
		expect(seen).toEqual(['']);
	} finally {
		stop(server);
	}
});
