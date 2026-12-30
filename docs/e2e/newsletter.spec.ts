import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from '@playwright/test';

// The newsletter page and the two pages Buttondown sends a reader back to. Buttondown is answered here, so no address
// reaches the real list.
const LIST = 'https://buttondown.com/api/emails/embed-subscribe/feybon';
const LANDINGS = [
	{ path: '/news/check-your-inbox/', heading: 'Check your inbox to confirm.' },
	{ path: '/news/confirmed/', heading: "You're in." },
];

test('@smoke @crosswidth @gecko @webkit-phone @webkit-tablet the newsletter page’s form posts to Buttondown, and the page keeps its content', async ({ page, context }) => {
	const posts: (string | null)[] = [];
	await context.route('https://buttondown.com/**', async (route) => {
		if (route.request().url() === LIST) posts.push(route.request().postData());
		await route.fulfill({ status: 200, contentType: 'text/html', body: '<title>stand-in</title>' });
	});
	await page.goto('/news/');
	await expect(page.getByRole('link', { name: 'Read the release notes' })).toHaveAttribute('href', /\/releases\/[\d.]+[^/]*\/$/);
	expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'no sideways scroll').toBeLessThanOrEqual(0);
	await page.getByLabel('Email address').fill('reader@example.com');
	const opened = context.waitForEvent('page');
	await page.getByRole('button', { name: 'Email me' }).press('Enter');
	await expect(await opened).toHaveTitle('stand-in');
	expect(posts).toEqual(['email=reader%40example.com&embed=1']);
});

// Chrome holds the redirects after a form post to `form-action` too (this Firefox and WebKit do not), so the way back has
// to be allowed by the policy of the page the form was on. A real server stands in for Buttondown, because WebKit cannot be
// handed a made-up redirect: its address replaces Buttondown's in the page, in the form and in the policy alike.
for (const from of ['/', '/news/']) {
	test(`@crosswidth @gecko @webkit-phone @webkit-tablet the form on ${from} may be sent back to “check your inbox”, and in Chrome nowhere else`, async ({ page, context, baseURL, browserName }) => {
		let to = `${baseURL}${LANDINGS[0].path}`;
		let posts = 0;
		const list = createServer((req, res) => {
			if (req.method === 'POST') posts++;
			res.writeHead(302, { location: to }).end();
		});
		const other = createServer((_, res) => res.writeHead(200, { 'content-type': 'text/html' }).end('<title>elsewhere</title>'));
		const listen = (s: Server) => new Promise<string>((done) => s.listen(0, '127.0.0.1', () => done(`http://127.0.0.1:${(s.address() as AddressInfo).port}`)));
		try {
			const [listUrl, otherUrl] = [await listen(list), await listen(other)];
			await page.route(`${baseURL}${from}`, async (route) => {
				const response = await route.fetch();
				await route.fulfill({ response, body: (await response.text()).replaceAll(LIST, `${listUrl}/feybon`) });
			});
			const send = async () => {
				await page.goto(from);
				await page.getByLabel('Email address').fill('reader@example.com');
				await page.getByRole('button', { name: 'Email me' }).press('Enter');
			};
			const opened = context.waitForEvent('page');
			await send();
			await expect((await opened).getByRole('heading', { level: 1 })).toHaveText(LANDINGS[0].heading);
			expect(posts).toBe(1);
			if (browserName !== 'chromium') return;
			to = otherUrl;
			const refused = page.waitForEvent('console', (m) => m.text().includes('form-action'));
			await send();
			await refused;
		} finally {
			list.close();
			other.close();
		}
	});
}

for (const { path, heading } of LANDINGS) {
	test(`@crosswidth @gecko @webkit-phone @webkit-tablet ${path} drops anything added to its address, before any script can read it`, async ({ page }) => {
		await page.goto(`${path}?email=reader%40example.com#reader@example.com`);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
		await expect(page).toHaveURL(new RegExp(`${path}$`));
		expect(await page.content()).not.toMatch(/reader(@|%40)example/);
		// Every script that runs comes after the one that cleans the address, or could not have read it.
		const order = await page.evaluate(() => {
			const scripts = [...document.scripts];
			return { clean: scripts.findIndex((s) => s.text.includes('history.replaceState(null')), counter: scripts.findIndex((s) => s.hasAttribute('data-feybon-analytics')) };
		});
		expect(order.clean).toBeGreaterThanOrEqual(0);
		if (order.counter >= 0) expect(order.clean).toBeLessThan(order.counter);
		// The next page is not told where the reader came from.
		await page.getByRole('contentinfo').getByRole('link', { name: 'Privacy' }).evaluate((a: HTMLAnchorElement) => a.click());
		await page.waitForURL(/\/privacy\//);
		expect(await page.evaluate(() => document.referrer)).toBe('');
	});
}

test.describe('with JavaScript off', () => {
	// No saved storage: writing it back needs a script, and Firefox waits for one forever.
	test.use({ javaScriptEnabled: false, storageState: { cookies: [], origins: [] } });
	for (const { path, heading } of LANDINGS) {
		test(`@crosswidth @gecko @webkit-phone @webkit-tablet ${path} says the same`, async ({ page }) => {
			await page.goto(path);
			await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
		});
	}
});
