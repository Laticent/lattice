// The home page's height on main (4323) and on the branch (4321), every island in (read-only).
import { createRequire } from 'node:module';
const require = createRequire('/home/user/feybon/docs/');
const { chromium } = require('playwright');
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/opt/pw-browsers/chromium' });
const CASES = [[1440, 900, false], [820, 1180, true], [390, 844, true], [390, 844, false], [360, 800, true], [320, 720, true], [320, 720, false]];
const rows = [];
for (const [w, h, touch] of CASES) {
	const got = {};
	for (const [name, base] of [['main', 'http://localhost:4323/'], ['branch', 'http://localhost:4321/']]) {
		const ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: touch, reducedMotion: 'reduce' });
		const p = await ctx.newPage();
		await p.goto(base, { waitUntil: 'load' });
		for (let pass = 0; pass < 2; pass++) {
			const H = await p.evaluate(() => document.documentElement.scrollHeight);
			for (let y = 0; y < H; y += 400) { await p.evaluate((yy) => scrollTo(0, yy), y); await p.waitForTimeout(pass ? 60 : 200); }
		}
		await p.waitForFunction(() => { const hosts = [...document.querySelectorAll('[data-bake-id]')]; return hosts.length >= 6 && hosts.every((x) => x.querySelector('iframe')?.contentDocument?.querySelector('section')); }, null, { timeout: 60000 });
		await p.evaluate(() => document.fonts.ready);
		await p.waitForTimeout(600);
		got[name] = await p.evaluate(() => {
			const r = (el) => Math.round(el.getBoundingClientRect().height * 100) / 100;
			const scene = [...document.querySelectorAll('main > section')].find((s) => [...s.querySelectorAll('.st-line')].some((l) => l.textContent.includes('9:02')));
			return { page: document.documentElement.scrollHeight, scene: r(scene), foot: r(document.querySelector('footer.foot')), over: document.documentElement.scrollWidth - document.documentElement.clientWidth, hosts: document.querySelectorAll('[data-bake-id]').length };
		});
		await ctx.close();
	}
	const { main: m, branch: n } = got;
	rows.push(`${w}x${h} ${touch ? 'touch' : 'mouse'}: page ${m.page} -> ${n.page} (${n.page - m.page >= 0 ? '+' : ''}${n.page - m.page}); scene ${m.scene} -> ${n.scene}; footer ${m.foot} -> ${n.foot}; sideways ${m.over} -> ${n.over}; slide hosts ${m.hosts} -> ${n.hosts}`);
}
await b.close();
console.log(rows.join('\n'));
