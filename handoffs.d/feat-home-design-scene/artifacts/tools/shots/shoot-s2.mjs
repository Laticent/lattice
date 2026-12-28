// Screenshots of the home page's Thursday scene from a served build (read-only).
// Usage: node shoot-s2.mjs <base-url> <out-dir> <label> <dsf> [palette] [--widths=1440,820,390] [--modes=light,dark] [--layouts]
// Touch (a coarse pointer) at 820 and 390, a mouse at 1440: what a tablet, a phone and a desktop draw.
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire('/home/user/feybon/docs/');
const { chromium } = require('playwright');
const [base, out, label, dsf = '1', palette = 'cuoio', ...flags] = process.argv.slice(2);
const flag = (name, dflt) => (flags.find((f) => f.startsWith(`--${name}=`)) ?? `--${name}=${dflt}`).split('=')[1];
const widths = flag('widths', '1440,820,390').split(',').map(Number);
const modes = flag('modes', 'light,dark').split(',');
const layouts = flags.includes('--layouts');
const HEIGHT = { 1440: 900, 820: 1180, 390: 844 };
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/opt/pw-browsers/chromium' });
const rows = [];
for (const w of widths) {
	for (const mode of modes) {
		const ctx = await b.newContext({ viewport: { width: w, height: HEIGHT[w] ?? 900 }, deviceScaleFactor: Number(dsf), hasTouch: w < 1024, colorScheme: mode, reducedMotion: 'reduce' });
		await ctx.addInitScript(([p, m]) => { try { localStorage.setItem('feybon-docs-palette', p); localStorage.setItem('feybon-docs-mode', m); } catch {} }, [palette, mode]);
		const p = await ctx.newPage();
		await p.goto(base, { waitUntil: 'load' });
		const sec = p.locator('section', { has: p.locator('.st-line', { hasText: '9:02' }) }).first();
		await sec.scrollIntoViewIfNeeded();
		const isNew = (await sec.locator('.ds-frame').count()) > 0;
		const settle = async () => {
			if (isNew) {
				await sec.locator('.ds-frame[data-ready]').waitFor({ timeout: 30000 });
				await p.waitForFunction(() => {
					const f = [...document.querySelectorAll('.ds-stage iframe[data-baked], .ds-stage iframe.live')];
					return f.length === 3 && f.every((x) => getComputedStyle(x).visibility === 'visible' && x.contentDocument?.fonts?.status === 'loaded');
				}, null, { timeout: 30000 });
			}
			await p.evaluate(() => document.fonts.ready);
			await p.waitForTimeout(700);
		};
		await settle();
		// The sticky site header would cover the top of a scene taller than the window: hidden for the picture.
		await p.evaluate(() => document.querySelector('.site-header')?.style.setProperty('visibility', 'hidden', 'important'));
		const shot = async (suffix) => {
			await sec.scrollIntoViewIfNeeded();
			const file = `${out}/${label}-${w}-${mode}${suffix}.png`;
			await sec.screenshot({ path: file });
			const m = await p.evaluate(() => {
				const scene = [...document.querySelectorAll('.st-scene')].find((s) => s.querySelector('.st-line')?.textContent.includes('9:02'));
				const h = (el) => (el ? Math.round(el.getBoundingClientRect().height * 100) / 100 : null);
				const frame = scene.querySelector('.ds-frame, .wt-still');
				return { page: document.documentElement.scrollHeight, section: h(scene.closest('section')), frame: h(frame), bar: h(frame?.querySelector('.live-frame-bar, .wt-bar')), dataMode: document.documentElement.getAttribute('data-mode'), palette: document.documentElement.getAttribute('data-palette') };
			});
			rows.push({ file: file.split('/').pop(), w, mode, ...m });
		};
		await shot('');
		if (isNew && layouts) {
			for (const name of ['Bars', 'Table']) {
				await sec.getByRole('radio', { name }).click();
				await p.waitForTimeout(300);
				await shot(`-${name.toLowerCase()}`);
			}
		}
		await ctx.close();
	}
}
await b.close();
for (const r of rows) console.log(JSON.stringify(r));
