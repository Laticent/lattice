// The frame's expand button in forced colors: main's venue frame and the branch's design frame.
import { createRequire } from 'node:module';
const require = createRequire('/home/user/feybon/docs/');
const { chromium } = require('playwright');
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/opt/pw-browsers/chromium' });
for (const [name, base] of [['main', 'http://localhost:4323/'], ['branch', 'http://localhost:4321/']]) {
	for (const forced of [false, true]) {
		const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: 'light', reducedMotion: 'reduce', forcedColors: forced ? 'active' : 'none' });
		const p = await ctx.newPage();
		await p.goto(base, { waitUntil: 'load' });
		const H = await p.evaluate(() => document.documentElement.scrollHeight);
		for (let y = 0; y < H; y += 450) { await p.evaluate((yy) => scrollTo(0, yy), y); await p.waitForTimeout(200); }
		await p.waitForFunction(() => [...document.querySelectorAll('[data-bake-id]')].every((x) => x.querySelector('iframe')?.contentDocument?.querySelector('section')), null, { timeout: 60000 });
		await p.waitForTimeout(500);
		const out = await p.evaluate(() => [...document.querySelectorAll('.live-frame-expand')].map((btn) => {
			const cs = getComputedStyle(btn); const svg = btn.querySelector('svg'); const ss = svg ? getComputedStyle(svg) : null;
			const frame = btn.closest('.live-frame');
			return { frame: frame.className.replace('live-frame', '').trim().slice(0, 20), vis: cs.visibility, disp: cs.display, opacity: cs.opacity, color: cs.color, bg: getComputedStyle(frame.querySelector('.live-frame-bar')).backgroundColor, svg: ss ? { color: ss.color, stroke: ss.stroke, fill: ss.fill, w: Math.round(svg.getBoundingClientRect().width) } : null, text: btn.textContent.trim().slice(0, 12) };
		}));
		console.log(name, forced ? 'FORCED' : 'normal', JSON.stringify(out.slice(0, 2)), out.length);
		if (forced) { const bar = p.locator('.live-frame-bar').first(); await bar.scrollIntoViewIfNeeded(); await bar.screenshot({ path: `/tmp/claude-0/s/295132634508/scratchpad/s2/probe/forced-${name}.png` }); }
		await ctx.close();
	}
}
await b.close();
