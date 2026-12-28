// The Thursday frame in every palette the header offers, light and dark, at 1440 (read-only).
// Per palette and mode: the whole frame with Bars chosen by a click, and the caption bar after an arrow
// key (Table chosen, keyboard ring on). usage: node palettes.mjs <base-url> <out-dir>
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire('/home/user/feybon/docs/');
const { chromium } = require('playwright');
const [base, out] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/opt/pw-browsers/chromium' });
let ids = null;
const rows = [];
for (const mode of ['light', 'dark']) {
	for (let i = 0; ; i++) {
		const palette = ids ? ids[i] : 'cuoio';
		if (ids && i >= ids.length) break;
		const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: mode, reducedMotion: 'reduce' });
		await ctx.addInitScript(([p, m]) => { try { localStorage.setItem('feybon-docs-palette', p); localStorage.setItem('feybon-docs-mode', m); } catch {} }, [palette, mode]);
		const p = await ctx.newPage();
		await p.goto(base, { waitUntil: 'load' });
		if (!ids) {
			// The palettes the header offers, in its order.
			ids = await p.evaluate(() => [...new Set([...document.querySelectorAll('.sh-actions [data-palette-label]')].map((el) => el.getAttribute('data-palette-label')))]);
			if (ids.length < 18) throw new Error(`the header lists ${ids.length} palettes`);
			await ctx.close();
			i = -1;
			continue;
		}
		const frame = p.locator('.ds-frame');
		await frame.scrollIntoViewIfNeeded();
		await p.locator('.ds-frame[data-ready]').waitFor({ timeout: 30000 });
		await frame.getByRole('radio', { name: 'Bars' }).click();
		await p.waitForFunction(() => {
			const f = [...document.querySelectorAll('.ds-stage iframe[data-baked]')];
			return f.length === 3 && f.every((x) => x.contentDocument?.readyState === 'complete' && x.contentDocument.fonts?.status === 'loaded');
		}, null, { timeout: 30000 });
		await p.evaluate(() => document.fonts.ready);
		await p.mouse.move(5, 5);
		await p.waitForTimeout(500);
		const stamped = await p.evaluate(() => [document.documentElement.getAttribute('data-palette'), document.documentElement.getAttribute('data-mode')]);
		await frame.screenshot({ path: `${out}/frame-${mode}-${palette}.png` });
		await p.keyboard.press('ArrowRight');
		await p.waitForTimeout(200);
		await frame.locator('.live-frame-bar').screenshot({ path: `${out}/bar-${mode}-${palette}.png` });
		rows.push(`${mode} ${palette} stamped=${stamped.join('/')}`);
		await ctx.close();
	}
}
await b.close();
fs.writeFileSync(`${out}/list.txt`, `${ids.join('\n')}\n`);
console.log(rows.length, 'palette and mode pairs;', rows.filter((r) => !/stamped=[a-z0-9-]+\/(light|dark)$/.test(r)).length, 'not stamped');
for (const r of rows) { const [mode, palette, st] = r.split(' '); if (st !== `stamped=${palette}/${mode}`) console.log('MISMATCH', r); }
