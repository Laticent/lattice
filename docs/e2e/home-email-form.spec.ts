import { expect, test } from '@playwright/test';

// The home page's email form, submitted under the page's own security policy. `form-action 'self'` refused the post
// to Buttondown (found live on 2026-12-29): the address went nowhere, and no test pressed the button. The request is
// answered here, so no address reaches the real list.
const LIST = 'https://buttondown.com/api/emails/embed-subscribe/feybon';

test('@smoke @phone-smoke @crosswidth @gecko @webkit-phone @webkit-tablet the home page email form posts the address to Buttondown, in a new tab', async ({ page, context }) => {
	const posts: { method: string; body: string | null }[] = [];
	await context.route('https://buttondown.com/**', async (route) => {
		const request = route.request();
		if (request.url() === LIST) posts.push({ method: request.method(), body: request.postData() });
		await route.fulfill({ status: 200, contentType: 'text/html', body: '<title>stand-in</title>' });
	});
	await page.goto('/');
	await page.getByLabel('Email address').fill('reader@example.com');
	const opened = context.waitForEvent('page');
	// From the keyboard: the scene above the form grows while it loads, and a button that moves mid-click gets no click
	// (followups.d/4751-p1-home-close-scene-grows.md; seen once in ten on a loaded WebKit).
	await page.getByRole('button', { name: 'Email me' }).press('Enter');
	const tab = await opened;
	await expect(tab).toHaveTitle('stand-in');
	expect(posts).toEqual([{ method: 'POST', body: 'email=reader%40example.com&embed=1' }]);
	await expect(page, 'the home page stays put').toHaveURL(/\/$/);
});
