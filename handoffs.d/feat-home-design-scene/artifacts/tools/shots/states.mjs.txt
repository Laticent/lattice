// The Thursday scene's other states (read-only): before the island is in, its script failed, JavaScript
// off, the live fallback, and the expanded slide. usage: node states.mjs <base-url> <out-dir>
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire('/home/user/feybon/docs/');
const { chromium } = require('playwright');
const [base, out] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/opt/pw-browsers/chromium' });
const HEIGHT = { 1440: 900, 390: 844 };
const log = [];
for (const w of [1440, 390]) {
	for (const mode of ['light', 'dark']) {
		for (const state of ['held', 'failed', 'nojs', 'live', 'expanded']) {
			const ctx = await b.newContext({ viewport: { width: w, height: HEIGHT[w] }, deviceScaleFactor: 2, hasTouch: w < 1024, colorScheme: mode, reducedMotion: 'reduce', javaScriptEnabled: state !== 'nojs' });
			await ctx.addInitScript(([m]) => { try { localStorage.setItem('feybon-docs-palette', 'cuoio'); localStorage.setItem('feybon-docs-mode', m); } catch {} }, [mode]);
			const p = await ctx.newPage();
			if (state === 'held') await p.route(/\/_astro\/HomeDemo\.[^/]+\.js$/, () => {});
			if (state === 'failed') await p.route(/\/_astro\/HomeDemo\.[^/]+\.js$/, (r) => r.abort());
			if (state === 'live') await p.route('**/home-bake/bake.json', (r) => r.abort());
			await p.goto(base, { waitUntil: state === 'held' ? 'domcontentloaded' : 'load' });
			const sec = p.locator('section', { has: p.locator('.ds-frame') }).first();
			const frame = p.locator('.ds-frame');
			await frame.scrollIntoViewIfNeeded();
			if (state === 'failed') await p.locator('.ds-failed').waitFor({ state: 'visible', timeout: 30000 });
			if (state === 'held') await p.waitForTimeout(2500);
			if (state === 'nojs') await p.waitForTimeout(800);
			if (state === 'live' || state === 'expanded') {
				await p.locator('.ds-frame[data-ready]').waitFor({ timeout: 30000 });
				const sel = state === 'live' ? '.ds-stage iframe.live' : '.ds-stage iframe[data-baked]';
				await p.waitForFunction((s) => { const f = [...document.querySelectorAll(s)]; return f.length === 3 && f.every((x) => x.contentDocument?.querySelector('section')); }, sel, { timeout: 60000 });
				await p.waitForTimeout(state === 'live' ? 2500 : 600);
			}
			await p.evaluate(() => document.querySelector('.site-header')?.style.setProperty('visibility', 'hidden', 'important'));
			let target = sec;
			if (state === 'expanded') {
				await frame.getByRole('radio', { name: 'Bars' }).click();
				await p.locator('astro-island[component-url*="SlideExpand"]:not([ssr])').waitFor({ state: 'attached', timeout: 30000 });
				await frame.locator('.live-frame-expand').click();
				const dialog = p.getByRole('dialog', { name: 'After · one slide · Bars' });
				await dialog.waitFor({ timeout: 30000 });
				await p.waitForFunction(() => { const f = document.querySelector('[role="dialog"] iframe'); return f?.contentDocument?.querySelector('section') && f.contentDocument.fonts?.status === 'loaded'; }, null, { timeout: 30000 });
				await p.waitForTimeout(900);
				target = null;
			}
			const file = `${out}/${state}-${w}-${mode}.png`;
			if (target) await target.screenshot({ path: file });
			else await p.screenshot({ path: file });
			log.push(`${state}-${w}-${mode} ` + JSON.stringify(await p.evaluate(() => {
				const f = document.querySelector('.ds-frame');
				const vis = (s) => { const el = f.querySelector(s); if (!el) return 'absent'; const cs = getComputedStyle(el); return cs.display === 'none' ? 'display:none' : cs.visibility === 'hidden' ? 'hidden' : 'shown'; };
				return { ready: f.hasAttribute('data-ready'), tools: vis('.live-frame-tools'), expand: vis('.live-frame-expand'), failed: vis('.ds-failed'), frames: f.querySelectorAll('iframe').length };
			})));
			await ctx.close();
		}
	}
}
await b.close();
console.log(log.join('\n'));
