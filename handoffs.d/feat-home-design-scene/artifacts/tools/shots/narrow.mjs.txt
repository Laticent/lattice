// The home page at 320 px, main against the branch (read-only): the Thursday scene and the footer,
// and how far the page scrolls sideways. usage: node narrow.mjs <out-dir>
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire('/home/user/feybon/docs/');
const { chromium } = require('playwright');
const [out] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/opt/pw-browsers/chromium' });
for (const [name, base] of [['main', 'http://localhost:4323/'], ['branch', 'http://localhost:4321/']]) {
	for (const touch of [true, false]) {
		const ctx = await b.newContext({ viewport: { width: 320, height: 720 }, deviceScaleFactor: 2, hasTouch: touch, colorScheme: 'light', reducedMotion: 'reduce' });
		const p = await ctx.newPage();
		await p.goto(base, { waitUntil: 'load' });
		await p.evaluate(() => document.fonts.ready);
		const tag = `${name}-${touch ? 'touch' : 'mouse'}`;
		const foot = p.locator('footer.foot');
		await foot.scrollIntoViewIfNeeded();
		await p.waitForTimeout(500);
		const over = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
		// The viewport, not the element: a footer wider than the window shows as it would on the phone.
		await p.screenshot({ path: `${out}/foot-${tag}.png` });
		// The sticky site header would cover the top of anything taller than the window: hidden from here on.
		await p.evaluate(() => document.querySelector('.site-header')?.style.setProperty('visibility', 'hidden', 'important'));
		// And the whole footer, as tall as it is (wider than the window where it overflows).
		await foot.screenshot({ path: `${out}/footfull-${tag}.png` });
		const scene = p.locator('section', { has: p.locator('.st-line', { hasText: '9:02' }) }).first();
		await scene.scrollIntoViewIfNeeded();
		if (await p.locator('.ds-frame').count()) {
			await p.locator('.ds-frame[data-ready]').waitFor({ timeout: 30000 });
			await p.waitForFunction(() => { const f = [...document.querySelectorAll('.ds-stage iframe[data-baked]')]; return f.length === 3 && f.every((x) => x.contentDocument?.querySelector('section')); }, null, { timeout: 30000 });
		}
		await p.waitForTimeout(700);
		await scene.screenshot({ path: `${out}/scene-${tag}.png` });
		console.log(tag, 'sideways scroll', over, 'px; page', await p.evaluate(() => document.documentElement.scrollHeight), 'px tall');
		await ctx.close();
	}
}
await b.close();
