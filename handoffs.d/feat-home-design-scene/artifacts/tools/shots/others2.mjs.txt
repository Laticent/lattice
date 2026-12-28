// Every scene of the home page but the Thursday one, and the footer, from main (4323) and the branch
// (4321), for a pixel comparison (read-only). Motion reduced, so each scene is at rest.
// usage: node others.mjs <out-dir>
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire('/home/user/feybon/docs/');
const { chromium } = require('playwright');
const [out] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const HEIGHT = { 1440: 900, 820: 1180, 390: 844 };
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/opt/pw-browsers/chromium' });
const index = [];
// `main2` is a second capture of main: what two captures of one page differ by is the noise floor.
for (const [name, base] of [['main', 'http://localhost:4323/'], ['main2', 'http://localhost:4323/'], ['branch', 'http://localhost:4321/']]) {
	for (const w of [1440, 820, 390]) {
		for (const mode of ['light', 'dark']) {
			const ctx = await b.newContext({ viewport: { width: w, height: HEIGHT[w] }, deviceScaleFactor: 1, hasTouch: w < 1024, colorScheme: mode, reducedMotion: 'reduce' });
			await ctx.addInitScript(([m]) => { try { localStorage.setItem('feybon-docs-palette', 'cuoio'); localStorage.setItem('feybon-docs-mode', m); } catch {} }, [mode]);
			const p = await ctx.newPage();
			await p.goto(base, { waitUntil: 'load' });
			// Walk the page so every island mounts, then wait until every slide host holds a drawn frame.
			for (let pass = 0; pass < 2; pass++) {
				const H = await p.evaluate(() => document.documentElement.scrollHeight);
				for (let y = 0; y < H; y += 400) { await p.evaluate((yy) => scrollTo(0, yy), y); await p.waitForTimeout(pass ? 80 : 250); }
			}
			await p.waitForFunction(() => {
				const hosts = [...document.querySelectorAll('[data-bake-id]')];
				return hosts.length >= 6 && hosts.every((h) => { const f = h.querySelector('iframe'); return f?.contentDocument?.readyState === 'complete' && f.contentDocument.querySelector('section') && f.contentDocument.fonts?.status === 'loaded'; });
			}, null, { timeout: 60000 });
			await p.evaluate(() => document.fonts.ready);
			// The Thursday scene is taller on the branch, by a fraction of a pixel among other things, and a scene
			// that sits a fraction lower is drawn with other edge pixels. Out of both pages, every other scene
			// sits at the same place, and a difference left is a difference in the scene itself.
			await p.evaluate(() => {
				const scene = [...document.querySelectorAll('main > section')].find((s) => [...s.querySelectorAll('.st-line')].some((l) => l.textContent.includes('9:02')));
				scene.style.display = 'none';
				scene.setAttribute('data-out', '');
			});
			await p.evaluate(() => scrollTo(0, 0));
			await p.waitForTimeout(1500);
			const n = await p.locator('main > section').count();
			for (let i = 0; i < n; i++) {
				const sec = p.locator('main > section').nth(i);
				const thursday = (await sec.getAttribute('data-out')) !== null;
				if (thursday) continue;
				await sec.scrollIntoViewIfNeeded();
				await p.waitForTimeout(350);
				const file = `${name}-${w}-${mode}-s${i + 1}.png`;
				await sec.screenshot({ path: `${out}/${file}`, animations: 'disabled' });
				index.push({ name, w, mode, part: `s${i + 1}`, thursday, file });
			}
			const foot = p.locator('footer.foot');
			await foot.scrollIntoViewIfNeeded();
			await p.waitForTimeout(350);
			await foot.screenshot({ path: `${out}/${name}-${w}-${mode}-foot.png`, animations: 'disabled' });
			index.push({ name, w, mode, part: 'foot', thursday: false, file: `${name}-${w}-${mode}-foot.png` });
			await ctx.close();
		}
	}
}
await b.close();
fs.writeFileSync(`${out}/index.json`, JSON.stringify(index, null, 1));
console.log(index.length, 'pictures');
