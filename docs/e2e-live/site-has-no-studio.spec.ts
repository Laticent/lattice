import { expect, test } from '@playwright/test';
import { LIVE_STUDIO_URL, LIVE_URL } from './origins';

// feybon.com serves no Studio (#4223; the owner, 2026-12-26: "it can't be a thing. no forwarding"). Against the
// deployed site: every old Studio address is a plain 404 with no forward, none of the Studio's own build files is
// served, and the site's links, menus and sitemap name the Studio on its own origin. LIVE_QUERY busts the CDN's cached
// copy right after a deploy (live-check.yml); a 404 is cached the same way.
const BUST = process.env.LIVE_QUERY ?? '';
const site = (p: string) => `${LIVE_URL}${p}${BUST && !p.includes('?') ? BUST : ''}`;

test.describe('feybon.com serves no Studio', () => {
	test('every old Studio address is a plain 404: no page, no redirect, no forward', async ({ request }) => {
		for (const p of ['/studio/', '/studio', '/studio/?deck=abc', '/studio/component-catalog.json', '/drawing-board/', '/workbench/']) {
			const r = await request.get(site(p), { maxRedirects: 0 });
			expect(r.status(), `${p} answers ${r.status()}`).toBe(404);
			const body = await r.text();
			expect(body, `${p} carries the Studio page`).not.toContain('studio-ssr-shell');
			expect(body, `${p} forwards somewhere`).not.toMatch(/http-equiv="refresh"|location\.replace\(/i);
		}
	});

	test("none of the Studio's own build files is served on feybon.com", async ({ request }) => {
		// The Studio page as feybon.studio serves it names its build files. The ones only the Studio uses carry its name;
		// a shared file (React, the preview) is served on both origins by design.
		const html = await (await request.get(`${LIVE_STUDIO_URL}/${BUST}`)).text();
		expect(html, 'feybon.studio serves the Studio page').toContain('studio-ssr-shell');
		const own = [...new Set([...html.matchAll(/\/_astro\/(Studio[\w-]*\.[\w-]+\.js)/g)].map((m) => m[1]))];
		expect(own.length, 'the Studio page names its own build files').toBeGreaterThan(0);
		for (const f of own) {
			expect((await request.get(`${LIVE_STUDIO_URL}/_astro/${f}`)).status(), `feybon.studio serves ${f}`).toBe(200);
			expect((await request.get(site(`/_astro/${f}`))).status(), `feybon.com serves ${f}`).toBe(404);
		}
	});

	test('the home page, the menu and the sitemap name the Studio on its own origin', async ({ page, request }) => {
		await page.goto(site('/'), { waitUntil: 'domcontentloaded' });
		const hrefs = await page.locator('a[href]').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href));
		const studio = hrefs.filter((h) => /studio/i.test(new URL(h).hostname + new URL(h).pathname));
		expect(studio.filter((h) => h.startsWith(`${LIVE_STUDIO_URL}/`)).length, `Studio links: ${studio.join(', ')}`).toBeGreaterThanOrEqual(3);
		expect(studio.filter((h) => new URL(h).origin === new URL(LIVE_URL).origin && /^\/studio(?:\/|$)/.test(new URL(h).pathname))).toEqual([]);
		const sitemap = await (await request.get(site('/sitemap-0.xml'))).text();
		expect(sitemap).toContain('<loc>');
		expect(sitemap).not.toMatch(/\/studio\/</);
	});
});
